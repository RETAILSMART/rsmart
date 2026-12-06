import { ExclamationCircleOutlined, InboxOutlined, UserOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Descriptions,
  Flex,
  type GetRef,
  Input,
  InputNumber,
  type InputRef,
  Result,
  Skeleton,
  Tabs,
  Typography,
} from 'antd'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { ApiError } from '../../api/client.ts'
import {
  useCaHienTai,
  useCauHinh,
  useCreateHoaDon,
  useDanhMucList,
  useDatHangNhacViec,
  useKhuyenMaiDangApDung,
  useLoHangList,
  useMoCa,
} from '../../api/hooks.ts'
import { ENV } from '../../config/env.ts'
import { businessNow } from '../../domain/date.ts'
import { PosCustomerModal } from './PosCustomer.tsx'
import type { HoaDon, LoHangListItem, SanPhamListItem } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { useHotkey } from '../../app/useHotkey.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { CtaButton } from '../../components/CtaButton.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { isPositiveDecimal, mulDecimal } from '../../domain/decimal.ts'
import { formatVnd } from '../../domain/money.ts'
import { ReceiptModal } from './HoaDonIn.tsx'
import { OfflineBanner } from './OfflinePanel.tsx'
import { hoaDonTam, isNetworkError } from './offline.ts'
import { posNow, useOfflineQueue, useOfflineSync, usePosCatalog } from './useOffline.ts'
import { type KhachHoiHang, KhachHoiModal } from './KhachHoiModal.tsx'
import type { DonDatDaTai } from './donDat.ts'
import { LayDonDatModal } from './LayDonDatModal.tsx'
import { PaymentModal } from './PaymentModal.tsx'
import { PosCart } from './PosCart.tsx'
import { PosQuickPick } from './PosQuickPick.tsx'
import { PosSearch, type PosSearchHandle } from './PosSearch.tsx'
import {
  type PosState,
  activeTab,
  addProduct,
  cartLotAllocation,
  addTab,
  applyNewPrices,
  closeTab,
  completeTab,
  conPhaiTra,
  loadOrderTab,
  loadPosState,
  removeLine,
  priceTab,
  savePosState,
  setCustomer,
  setInvoice,
  setUnit,
  toHoaDonBody,
  unitForBarcode,
  updateLine,
} from './posStore.ts'

type Action = { type: 'set'; fn: (s: PosState) => PosState }
const reducer = (s: PosState, a: Action) => a.fn(s)

function OpenShift() {
  const { message } = App.useApp()
  const mo = useMoCa()
  const [tien, setTien] = useState<number | null>(0)
  return (
    <Flex justify="center" style={{ paddingTop: 48 }}>
      <Card title="Mở ca bán hàng" style={{ width: 420 }}>
        <Flex vertical gap={12}>
          <Typography.Text>
            Đếm và nhập tiền mặt có sẵn trong két trước khi bán. Khi kết ca, hệ thống đối chiếu với số này.
          </Typography.Text>
          <div>
            <Typography.Text strong>Tiền đầu ca</Typography.Text>
            <MoneyInput
              size="large"
              step={10000}
              value={tien}
              onChange={setTien}
              autoFocus
              aria-label="Tiền đầu ca"
            />
          </div>
          <CtaButton
            size="large"
            loading={mo.isPending}
            disabled={tien === null}
            onClick={() =>
              void mo
                .mutateAsync({ tienDauCa: tien ?? 0, ghiChu: null })
                .then((ca) => message.success(`Đã mở ca ${ca.maCa}`))
                .catch((e: unknown) => message.error(e instanceof Error ? e.message : String(e)))
            }
          >
            Mở ca
          </CtaButton>
        </Flex>
      </Card>
    </Flex>
  )
}

function PosScreen({ userKey, hoTen }: { userKey: string; hoTen: string }) {
  const { message, modal } = App.useApp()
  const { can } = usePermissions()
  const ca = useCaHienTai().data
  // Bán khi mất mạng (Phase 5 · B6): hàng đợi trên máy + tự gửi lại + danh mục hàng trên máy để tìm hàng
  const offlineQ = useOfflineQueue(userKey)
  const offline = !offlineQ.snap.mangOn
  const catalog = usePosCatalog(!offline)
  useOfflineSync(userKey, (sent) => {
    message.success(`Đã ghi ${sent.length} hóa đơn bán offline vào hệ thống`)
    const notes = sent.flatMap((x) => x.canhBao.map((c) => `${x.maHoaDon} (${x.maTam}): ${c}`))
    if (notes.length) modal.warning({ title: 'Lưu ý sau khi gửi hóa đơn offline', content: notes.join('\n') })
  })
  const create = useCreateHoaDon()
  const [state, dispatch] = useReducer(reducer, userKey, loadPosState)
  const set = (fn: (s: PosState) => PosState) => dispatch({ type: 'set', fn })
  const [selected, setSelected] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)
  const [receipt, setReceipt] = useState<HoaDon | null>(null)
  const searchRef = useRef<PosSearchHandle>(null)
  const discountRef = useRef<GetRef<typeof InputNumber>>(null)
  const noteRef = useRef<InputRef>(null)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [khachHoiOpen, setKhachHoiOpen] = useState(false)
  const [layDonOpen, setLayDonOpen] = useState(false)
  const nhacViec = useDatHangNhacViec(!offline).data
  // Hàng vừa quét / chọn mà hết — F7 điền sẵn mặt hàng này
  const [vuaHet, setVuaHet] = useState<KhachHoiHang | null>(null)
  const promos = useKhuyenMaiDangApDung()
  const danhMuc = useDanhMucList()
  const cauHinh = useCauHinh()
  const today = useToday()
  // Nhịp 30 giây: khung giờ vàng bắt đầu/kết thúc thì tiền trên POS tự đổi theo
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30_000)
    return () => clearInterval(t)
  }, [])
  const onSearchNetworkError = useCallback(() => offlineQ.q.setMangOn(false), [offlineQ.q])
  const tab = activeTab(state)
  const parent = new Map((danhMuc.data ?? []).map((d) => [d.maDanhMuc, d.maDanhMucCha]))
  // KM theo lô cận hạn (AI-03): tải lô của các SKU trong giỏ có KM theo lô, dự đoán FEFO như máy chủ
  const lotPromoSkus = new Set(
    (promos.data ?? []).filter((k) => k.maLoHangApDung.length).flatMap((k) => k.apDungCho.maSKU),
  )
  const lotSkus = [...new Set(tab.lines.map((l) => l.maSKU))].filter((m) => lotPromoSkus.has(m)).sort()
  const cartLots = useLoHangList(
    { maSKU: lotSkus.join(','), conTon: true, pageSize: 100, currentItem: 0 },
    { enabled: lotSkus.length > 0 },
  )
  const lotsBySku = new Map<string, LoHangListItem[]>()
  for (const l of lotSkus.length ? (cartLots.data?.data ?? []) : [])
    lotsBySku.set(l.maSKU, [...(lotsBySku.get(l.maSKU) ?? []), l])
  const pricing = priceTab(tab, promos.data ?? [], {
    now: businessNow(new Date(), ENV.demoToday),
    danhMucCha: (m) => parent.get(m) ?? null,
    loTheoDong: lotsBySku.size
      ? cartLotAllocation(tab, lotsBySku, today, {
          soNgayNgungBanTruocHSD: cauHinh.data?.tonKho.soNgayNgungBanTruocHSD ?? 0,
        })
      : undefined,
  })
  const { totals, error: totalError } = pricing
  const kmDong = pricing.khuyenMaiDong.flat().reduce((sum, k) => sum + k.soTienGiam, 0)
  const modalOpen = paying || Boolean(receipt) || customerOpen || khachHoiOpen || layDonOpen
  // DMC-26: tab lấy hàng đơn đặt — khách trả phần còn lại sau tiền cọc
  const canThu = totals ? conPhaiTra(tab, totals.tongThanhToan) : 0

  useEffect(() => savePosState(userKey, state), [userKey, state])

  const add = (sp: SanPhamListItem, code?: string) => {
    if (tab.datHang)
      return void message.warning(
        `Hóa đơn này là đơn đặt ${tab.datHang.maDatHang} — hàng đã chốt. Bán thêm thì mở hóa đơn mới (F8).`,
      )
    const doAdd = () => {
      set((s) => addProduct(s, sp, unitForBarcode(sp, code)))
      setSelected(null)
      if (!isPositiveDecimal(sp.soLuongCoTheBan)) {
        const h = {
          maSKU: sp.maSKU,
          tenSanPham: sp.tenSanPham,
          donVi: sp.donVi,
          soLuongCoTheBan: sp.soLuongCoTheBan,
        }
        setVuaHet(h)
        message.warning(`${sp.tenSanPham} đã hết hàng — khách không mua được thì bấm F7 để ghi lại`)
      }
    }
    if (sp.hanCheDoTuoi && !tab.xacNhanDoTuoi) {
      // Luật 44/2019/QH14: không bán bia cho người dưới 18 tuổi — thu ngân xác nhận 1 phím (Enter)
      modal.confirm({
        title: `Khách mua từ ${sp.hanCheDoTuoi} tuổi trở lên?`,
        icon: <ExclamationCircleOutlined style={{ color: BRAND.orange }} />,
        content: `${sp.tenSanPham} chỉ bán cho người từ ${sp.hanCheDoTuoi} tuổi. Kiểm tra giấy tờ nếu chưa chắc.`,
        okText: 'Đã xác nhận đủ tuổi (Enter)',
        cancelText: 'Không bán',
        focusable: { autoFocusButton: 'ok' },
        onOk: () => {
          set((s) => setInvoice(s, { xacNhanDoTuoi: true }))
          doAdd()
        },
        afterClose: () => searchRef.current?.focus(),
      })
      return
    }
    doAdd()
  }

  const openPayment = () => {
    if (!tab.lines.length) return message.warning('Hóa đơn chưa có hàng')
    if (totalError || !totals) return message.error(totalError ?? 'Số lượng hoặc giảm giá chưa hợp lệ')
    if (tab.datHang) {
      if (offline) return message.warning('Đang mất mạng — lấy hàng đơn đặt cần có mạng')
      if (canThu < 0) return message.error('Giảm giá làm tổng nhỏ hơn tiền cọc — bỏ bớt giảm giá')
      if (canThu === 0)
        return modal.confirm({
          title: 'Khách đã cọc đủ',
          content: `Giao hàng đơn ${tab.datHang.maDatHang} và ghi hóa đơn (không thu thêm)?`,
          okText: 'Giao hàng',
          cancelText: 'Không',
          onOk: () => pay([], null),
        })
      return setPaying(true)
    }
    if (totals.tongThanhToan <= 0) return message.error('Khách cần trả phải lớn hơn 0')
    setPaying(true)
  }

  const pay = async (thanhToan: Parameters<typeof toHoaDonBody>[1], tienKhachDua: number | null) => {
    const body = toHoaDonBody(tab, thanhToan, tienKhachDua, mulDecimal)
    // Mất mạng: lưu hóa đơn trên máy (mã tạm), in cho khách; máy chủ ghi khi có mạng lại (giá & KM theo lúc bán)
    const sellOffline = () => {
      if (!totals) return
      const item = offlineQ.q.enqueue(body, totals.tongThanhToan, posNow())
      const tam = hoaDonTam({ item, tab, pricing, nguoiBan: { maNguoiDung: userKey, hoTen } })
      setPaying(false)
      set(completeTab)
      setSelected(null)
      setReceipt(tam)
    }
    if (offline || navigator.onLine === false) {
      if (tab.datHang) return void message.error('Đang mất mạng — lấy hàng đơn đặt cần có mạng')
      return sellOffline()
    }
    try {
      const hd = await create.mutateAsync(body)
      setPaying(false)
      set(completeTab)
      setSelected(null)
      setReceipt(hd)
      if (hd.canhBao?.length) modal.warning({ title: 'Lưu ý cho thu ngân', content: hd.canhBao.join('\n') })
    } catch (e) {
      if (isNetworkError(e)) {
        offlineQ.q.setMangOn(false)
        if (tab.datHang) {
          setPaying(false)
          message.error('Mất mạng — chưa ghi được hóa đơn đơn đặt; thử lại khi có mạng')
          return
        }
        sellOffline()
        return
      }
      if (e instanceof ApiError && e.code === 'TONG_TIEN_DA_THAY_DOI') {
        setPaying(false)
        await Promise.all([promos.refetch(), lotSkus.length ? cartLots.refetch() : null])
        modal.warning({
          title: 'Khuyến mại vừa thay đổi',
          content: 'POS đã cập nhật khuyến mại mới nhất. Báo lại số tiền khách cần trả rồi thanh toán lại.',
        })
        return
      }
      if (e instanceof ApiError && e.code === 'GIA_DA_THAY_DOI') {
        const giaMoi =
          (e.details as { giaMoi?: Array<{ dong: number; donGiaMoi: number }> } | undefined)?.giaMoi ?? []
        set((s) => applyNewPrices(s, giaMoi))
        setPaying(false)
        modal.warning({
          title: 'Giá bán vừa thay đổi',
          content: 'Đã cập nhật giá mới vào hóa đơn. Báo lại số tiền cho khách rồi thanh toán lại.',
        })
        return
      }
      // Lỗi nghiệp vụ (thiếu tồn, lô hết hạn…): đóng cửa sổ thanh toán, báo lỗi đến khi thu ngân xác nhận (FB-16)
      setPaying(false)
      modal.error({
        title: 'Chưa thanh toán được',
        content: e instanceof Error ? e.message : String(e),
        okText: 'Đã hiểu',
      })
    }
  }

  // ---- Phím tắt (CLAUDE.md §10)
  useHotkey('F2', () => searchRef.current?.focus(), !modalOpen)
  const pickCustomer = () =>
    offline ? message.warning('Đang mất mạng — chọn khách hàng cần có mạng') : setCustomerOpen(true)
  useHotkey('F4', pickCustomer, !modalOpen)
  useHotkey(
    'F6',
    () =>
      can('GIAM_GIA_DONG')
        ? discountRef.current?.focus()
        : message.warning('Vai trò này không được giảm giá'),
    !modalOpen,
  )
  useHotkey('F8', () => set(addTab), !modalOpen)
  useHotkey('F9', openPayment, !modalOpen)
  // Khách hỏi mà hết hàng: điền sẵn hàng vừa hết, hoặc dòng đang chọn (khách cần nhiều hơn số còn)
  const openKhachHoi = () => {
    if (offline) return message.warning('Đang mất mạng — ghi khách hỏi mà hết hàng cần có mạng')
    setKhachHoiOpen(true)
  }
  useHotkey('F7', openKhachHoi, !modalOpen)
  const openLayDon = () =>
    offline ? message.warning('Đang mất mạng — lấy đơn đặt cần có mạng') : setLayDonOpen(true)
  const onLoadDon = ({ don, products, khach }: DonDatDaTai) => {
    if (
      !state.tabs.some((t) => t.datHang?.maDatHang === don.maDatHang) &&
      state.tabs.length >= 10 &&
      activeTab(state).lines.length
    )
      return void message.warning('Đã mở tối đa 10 hóa đơn — đóng bớt rồi lấy đơn')
    set((s) => loadOrderTab(s, don, products, khach))
    setSelected(null)
    const tuoi = [...products.values()].find((sp) => sp.hanCheDoTuoi)
    if (tuoi)
      modal.confirm({
        title: `Khách lấy hàng từ ${tuoi.hanCheDoTuoi} tuổi trở lên?`,
        icon: <ExclamationCircleOutlined style={{ color: BRAND.orange }} />,
        content: `Đơn có ${tuoi.tenSanPham} — chỉ giao cho người từ ${tuoi.hanCheDoTuoi} tuổi.`,
        okText: 'Đã xác nhận đủ tuổi (Enter)',
        cancelText: 'Chưa',
        focusable: { autoFocusButton: 'ok' },
        onOk: () => set((s) => setInvoice(s, { xacNhanDoTuoi: true })),
      })
  }
  const selectedLine = tab.lines.find((l) => l.key === selected)
  const khachHoiInitial: KhachHoiHang | null = selectedLine
    ? {
        maSKU: selectedLine.maSKU,
        tenSanPham: selectedLine.tenSanPham,
        donVi: selectedLine.donViCoBan,
        soLuongCoTheBan: selectedLine.soLuongCoTheBan,
      }
    : vuaHet
  useEffect(() => {
    // Esc: xóa dòng đang chọn — chỉ khi không gõ trong ô nhập và không có hộp thoại nào đang mở
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || modalOpen || !selected) return
      const t = e.target
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      )
        return
      if (document.querySelector('.ant-modal-wrap:not([style*="display: none"])')) return
      set((s) => removeLine(s, selected))
      setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modalOpen, selected])

  const canDiscount = can('GIAM_GIA_DONG')
  return (
    <Flex vertical gap={8}>
      <OfflineBanner userKey={userKey} />
      <div className="rs-pos">
        <Card styles={{ body: { padding: 12 } }}>
          <Flex vertical gap={8}>
            <PosSearch
              ref={searchRef}
              onAdd={add}
              offline={offline}
              catalog={catalog.items}
              onNetworkError={onSearchNetworkError}
            />
            <PosQuickPick catalog={catalog.items} onAdd={(sp) => add(sp)} offline={offline} />
            <Tabs
              type="editable-card"
              size="small"
              activeKey={tab.id}
              onChange={(id) => set((s) => ({ ...s, activeId: id }))}
              onEdit={(key, action) => {
                if (action === 'add') set(addTab)
                else if (typeof key === 'string') {
                  const t = state.tabs.find((x) => x.id === key)
                  if (t?.lines.length) {
                    modal.confirm({
                      title: `Đóng Hóa đơn ${t.so}?`,
                      content: 'Hàng trong hóa đơn này sẽ bị bỏ.',
                      okText: 'Đóng',
                      cancelText: 'Không',
                      onOk: () => set((s) => closeTab(s, key)),
                    })
                  } else set((s) => closeTab(s, key))
                }
              }}
              addIcon={<span title="Hóa đơn mới (F8)">+</span>}
              items={state.tabs.map((t) => ({
                key: t.id,
                label: t.datHang
                  ? `Đơn ${t.datHang.maDatHang}`
                  : `Hóa đơn ${t.so}${t.lines.length ? ` (${t.lines.length})` : ''}`,
                closable: true,
              }))}
              tabBarStyle={{ marginBottom: 0 }}
            />
            <PosCart
              lines={tab.lines}
              pricing={pricing}
              selectedKey={selected}
              canDiscount={canDiscount}
              onSelect={setSelected}
              onQty={(key, soLuong) => set((s) => updateLine(s, key, { soLuong }))}
              onUnit={(key, maDonVi) => set((s) => setUnit(s, key, maDonVi))}
              onDiscount={(key, giam) => set((s) => updateLine(s, key, { giamGiaDong: giam }))}
              onLot={(key, maLoHang) => set((s) => updateLine(s, key, { maLoThuCong: maLoHang }))}
              onRemove={(key) => set((s) => removeLine(s, key))}
              locked={Boolean(tab.datHang)}
            />
          </Flex>
        </Card>

        <Card styles={{ body: { padding: 16 } }} style={{ position: 'sticky', top: 12 }}>
          <Flex vertical gap={12}>
            <Flex justify="space-between" align="center">
              <Button
                icon={<UserOutlined />}
                onClick={pickCustomer}
                disabled={offline || Boolean(tab.datHang)}
                title="Khách hàng (F4)"
                aria-label={`Khách hàng: ${tab.khachHang?.tenKhachHang ?? 'khách lẻ'} (F4)`}
                type={tab.khachHang ? 'primary' : 'default'}
                ghost={Boolean(tab.khachHang)}
              >
                {tab.khachHang
                  ? `${tab.khachHang.tenKhachHang}${tab.khachHang.soDienThoai ? ` · ${tab.khachHang.soDienThoai.slice(-4)}` : ''}`
                  : 'Khách lẻ (F4)'}
              </Button>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Ca {ca?.maCa} · mở <DateText instant={ca?.thoiDiemMo} />
              </Typography.Text>
            </Flex>
            {tab.datHang ? (
              <Alert
                type="info"
                showIcon
                title={`Lấy hàng đơn đặt ${tab.datHang.maDatHang}`}
                description="Hàng, số lượng và giá đã chốt lúc đặt — không sửa, không áp khuyến mại. Mua thêm: hóa đơn mới (F8)."
              />
            ) : null}
            {tab.xacNhanDoTuoi ? (
              <Alert type="warning" showIcon title="Đã xác nhận khách từ 18 tuổi" />
            ) : null}
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  label: `Tổng tiền hàng (${tab.lines.length} dòng)`,
                  children: totals ? <MoneyText value={totals.tongTienHang} /> : '—',
                },
                ...(kmDong
                  ? [
                      {
                        label: 'Khuyến mại trên hàng',
                        children: (
                          <span>
                            −<MoneyText value={kmDong} />
                          </span>
                        ),
                      },
                    ]
                  : []),
                ...pricing.khuyenMaiHoaDon.map((k) => ({
                  label: `KM hóa đơn: ${k.tenKhuyenMai}`,
                  children: (
                    <span>
                      −<MoneyText value={k.soTienGiam} />
                    </span>
                  ),
                })),
                ...(tab.datHang
                  ? [
                      {
                        label: 'Đã cọc',
                        children: (
                          <span>
                            −<MoneyText value={tab.datHang.tienCoc} />
                          </span>
                        ),
                      },
                    ]
                  : []),
                {
                  label: 'Giảm giá hóa đơn (F6)',
                  children: (
                    <InputNumber<number>
                      ref={discountRef}
                      size="small"
                      min={0}
                      step={1000}
                      precision={0}
                      value={tab.giamGiaHoaDon}
                      disabled={!canDiscount}
                      onChange={(v) => set((s) => setInvoice(s, { giamGiaHoaDon: v ?? 0 }))}
                      formatter={(v) => formatVnd(Number(v ?? 0), { symbol: false })}
                      parser={(v) => Number((v ?? '').replace(/\D/g, '') || 0)}
                      style={{ width: 140 }}
                      aria-label="Giảm giá hóa đơn"
                    />
                  ),
                },
              ]}
            />
            {totalError ? <Alert type="error" showIcon title={totalError} /> : null}
            <Flex justify="space-between" align="baseline">
              <Typography.Text strong style={{ fontSize: 16 }}>
                Khách cần trả
              </Typography.Text>
              <Typography.Text
                strong
                style={{ fontSize: 28, color: BRAND.green }}
                className="rs-num"
                aria-label="Khách cần trả"
              >
                {formatVnd(tab.datHang ? canThu : (totals?.tongThanhToan ?? 0))}
              </Typography.Text>
            </Flex>
            <Input.TextArea
              ref={noteRef}
              rows={2}
              value={tab.ghiChu}
              onChange={(e) => set((s) => setInvoice(s, { ghiChu: e.target.value }))}
              placeholder="Ghi chú hóa đơn"
              maxLength={200}
              aria-label="Ghi chú hóa đơn"
            />
            <CtaButton
              size="large"
              style={{ height: 56, fontSize: 18, fontWeight: 700 }}
              onClick={openPayment}
              disabled={!tab.lines.length}
            >
              Thanh toán (F9)
            </CtaButton>
            <Button onClick={openKhachHoi}>Khách hỏi mà hết hàng (F7)</Button>
            <Badge
              count={(nhacViec?.quaHen ?? 0) + (nhacViec?.denHanHomNay ?? 0)}
              size="small"
              offset={[-6, 2]}
              title="Đơn đến hẹn hôm nay + quá hẹn"
            >
              <Button icon={<InboxOutlined />} onClick={openLayDon} disabled={offline} block>
                Lấy đơn đặt{nhacViec?.dangGiu ? ` (${nhacViec.dangGiu} đang giữ)` : ''}
              </Button>
            </Badge>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              F2 tìm hàng · F4 khách hàng · F8 hóa đơn mới · F6 giảm giá · F7 khách hỏi hết hàng · F9 thanh
              toán · Esc xóa dòng đang chọn · F1 trợ lý
            </Typography.Text>
          </Flex>
        </Card>

        {khachHoiOpen && (
          <KhachHoiModal
            initial={khachHoiInitial}
            onClose={() => {
              setKhachHoiOpen(false)
              setVuaHet(null)
              searchRef.current?.focus()
            }}
          />
        )}
        <PaymentModal
          open={paying}
          total={tab.datHang ? canThu : (totals?.tongThanhToan ?? 0)}
          maThamChieu={tab.idempotencyKey.slice(0, 8)}
          loading={create.isPending}
          offline={offline}
          onCancel={() => setPaying(false)}
          onConfirm={(tt, khachDua) => void pay(tt, khachDua)}
        />
        <LayDonDatModal open={layDonOpen} onClose={() => setLayDonOpen(false)} onLoad={onLoadDon} />
        <PosCustomerModal
          open={customerOpen}
          current={tab.khachHang}
          onClose={() => {
            setCustomerOpen(false)
            setTimeout(() => searchRef.current?.focus(), 0)
          }}
          onPick={(k) => set((s) => setCustomer(s, k))}
        />
        <ReceiptModal
          hd={receipt}
          title={
            receipt?.maHoaDon.startsWith('TAM') ? `Đã lưu hóa đơn offline ${receipt.maHoaDon}` : undefined
          }
          onClose={() => {
            setReceipt(null)
            setTimeout(() => searchRef.current?.focus(), 0)
          }}
        />
      </div>
    </Flex>
  )
}

/** Màn hình bán hàng /ban-hang — phải mở ca trước. */
export function PosPage() {
  const perm = usePermissions()
  const ca = useCaHienTai(perm.can('KET_CA'))
  if (perm.status !== 'ready') return <Skeleton active />
  if (!perm.can('KET_CA')) {
    return (
      <Result status="403" title="Vai trò này không mở ca được" subTitle="Cần quyền KET_CA để bán hàng." />
    )
  }
  if (ca.isPending) return <Skeleton active />
  // Mất mạng giữa ca: tải lại ca thất bại nhưng vẫn còn dữ liệu ca đã tải → tiếp tục bán offline
  if (ca.isError && !ca.data) return <QueryError error={ca.error} onRetry={() => void ca.refetch()} />
  if (!ca.data) return <OpenShift />
  const nd = perm.taiKhoan.nguoiDung
  return <PosScreen key={nd.maNguoiDung} userKey={nd.maNguoiDung} hoTen={nd.hoTen} />
}
