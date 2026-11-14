import {
  ArrowLeftOutlined,
  CheckOutlined,
  DeleteOutlined,
  PlusOutlined,
  StopOutlined,
} from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Flex,
  Input,
  Radio,
  Result,
  Skeleton,
  Table,
  type TableColumnsType,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, apiGet } from '../../api/client.ts'
import {
  useCauHinh,
  useDatHangNhap,
  useHuyPhieuNhap,
  useNccSanPham,
  usePhieuNhap,
  usePhieuNhapList,
  useSavePhieuNhap,
} from '../../api/hooks.ts'
import type {
  DonViHienThi,
  ItemResponse,
  PhieuNhap,
  PhieuNhapTomTat,
  SanPhamChiTiet,
  SanPhamListItem,
} from '../../api/types.ts'
import { LOAI_PHIEU_NHAP_LABEL, PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { NccSelect } from '../../components/NccSelect.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { addDecimal, compareDecimal, mulDecimal, normalizeDecimal, subDecimal } from '../../domain/decimal.ts'
import { floorDivDecimal } from '../../domain/promotion.ts'
import { meetsMarginFloor } from '../../domain/pricing.ts'
import { computePhieuNhap, movingAverageCost } from '../../domain/purchase.ts'
import { qtyError } from '../kho/docRules.ts'
import { TrangThaiPhieuTag } from '../kho/TrangThaiPhieuTag.tsx'
import {
  type UnitOption,
  heSoOf,
  lineErrorsFromServer,
  suggestedPrice,
  unitOptions,
  unitRule,
} from './purchaseLines.ts'
import { UnitSelect } from './UnitSelect.tsx'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const TRANG_THAI = ['PHIEU_TAM', 'HOAN_THANH', 'DA_HUY'] as const

interface Line {
  key: string
  maSKU: string
  tenSanPham: string
  donViCoBan: DonViHienThi
  units: UnitOption[]
  theoDoiHanSuDung: boolean
  tonHienTai: string
  giaVonBQ: number | null
  giaBan: number
  maDonVi: string
  soLuong?: string
  donGia?: number
  giamGia: number
  ngaySanXuat: string | null
  hanSuDung: string | null
  soLoNhaSanXuat: string
}

const newKey = () => crypto.randomUUID()

function fromProduct(sp: SanPhamListItem, over: Partial<Line> = {}): Line {
  return {
    key: newKey(),
    maSKU: sp.maSKU,
    tenSanPham: sp.tenSanPham,
    donViCoBan: sp.donVi,
    units: unitOptions(sp),
    theoDoiHanSuDung: sp.theoDoiHanSuDung,
    tonHienTai: sp.soLuongTon,
    giaVonBQ: sp.giaVonBinhQuan ?? null,
    giaBan: sp.giaBan,
    maDonVi: sp.maDonVi,
    giamGia: 0,
    ngaySanXuat: null,
    hanSuDung: null,
    soLoNhaSanXuat: '',
    ...over,
  }
}

const fetchProducts = async (skus: string[]) =>
  new Map(
    (
      await Promise.all(
        [...new Set(skus)].map((s) =>
          apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${encodeURIComponent(s)}`).then((r) => r.data),
        ),
      )
    ).map((p) => [p.maSKU, p]),
  )

function DateCell({
  value,
  onChange,
  label,
  status,
}: {
  value: string | null
  onChange: (v: string | null) => void
  label: string
  status?: 'error'
}) {
  return (
    <DatePicker
      size="small"
      format="DD/MM/YYYY"
      value={value ? dayjs(value) : null}
      onChange={(d) => onChange(d ? d.format('YYYY-MM-DD') : null)}
      aria-label={label}
      status={status}
      style={{ width: '100%' }}
    />
  )
}

// ---------------------------------------------------------------- Xem phiếu đã chốt
function PhieuNhapView({ doc }: { doc: PhieuNhap }) {
  const withCost = doc.tongCong !== undefined
  const columns: TableColumnsType<PhieuNhap['chiTiet'][number]> = [
    { title: '#', dataIndex: 'dong', width: 44 },
    {
      title: 'Hàng hóa',
      render: (_: unknown, l) => (
        <div>
          <Link to={`/hang-hoa/${l.maSKU}`} className="rs-mono">
            {l.maSKU}
          </Link>{' '}
          {l.tenSanPham}
        </div>
      ),
    },
    {
      title: 'Số lượng',
      width: 150,
      align: 'right',
      render: (_: unknown, l) => (
        <span>
          <QtyText value={l.soLuong} unit={l.tenDonVi.toLowerCase()} />
          {l.heSoQuyDoi !== '1' ? (
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
              = <QtyText value={l.soLuongQuyDoi} unit={l.donViCoBan.tenDonVi.toLowerCase()} />
            </Typography.Text>
          ) : null}
        </span>
      ),
    },
    ...(withCost
      ? [
          {
            title: 'Đơn giá',
            dataIndex: 'donGia',
            width: 110,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
          {
            title: 'Giảm giá',
            dataIndex: 'giamGia',
            width: 100,
            align: 'right' as const,
            render: (v?: number) => (v ? <MoneyText value={v} /> : ''),
          },
          {
            title: 'Thành tiền',
            dataIndex: 'thanhTien',
            width: 120,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
    {
      title: 'Lô',
      dataIndex: 'maLoHang',
      width: 140,
      render: (v: string | null) => (v ? <span className="rs-mono">{v}</span> : '—'),
    },
    {
      title: 'NSX',
      dataIndex: 'ngaySanXuat',
      width: 105,
      render: (v: string | null) => <DateText date={v} />,
    },
    { title: 'HSD', dataIndex: 'hanSuDung', width: 105, render: (v: string | null) => <DateText date={v} /> },
  ]
  return (
    <Card>
      <Descriptions
        size="small"
        column={{ xs: 1, md: 3 }}
        style={{ marginBottom: 16 }}
        items={[
          { label: 'Trạng thái', children: <TrangThaiPhieuTag trangThai={doc.trangThai} /> },
          {
            label: 'Loại',
            children:
              doc.loaiPhieu === 'TON_DAU_KY' ? (
                'Tồn đầu kỳ (khởi tạo hệ thống)'
              ) : doc.loaiPhieu === 'KIEM_KE_THUA' && doc.maPhieuKiemKho ? (
                <span>
                  Kiểm kê thừa — từ phiếu{' '}
                  <Link to={`/hang-hoa/kiem-kho/${doc.maPhieuKiemKho}`} className="rs-mono">
                    {doc.maPhieuKiemKho}
                  </Link>
                </span>
              ) : (
                LOAI_PHIEU_NHAP_LABEL[doc.loaiPhieu]
              ),
          },
          { label: 'Nhà cung cấp', children: doc.tenNhaCungCap ?? '—' },
          { label: 'Ngày nhập', children: <DateText instant={doc.thoiDiemNhap} /> },
          {
            label: 'Đơn đặt hàng',
            children: doc.maDatHangNhap ? (
              <Link to={`/giao-dich/dat-hang-nhap/${doc.maDatHangNhap}`} className="rs-mono">
                {doc.maDatHangNhap}
              </Link>
            ) : (
              '—'
            ),
          },
          { label: 'Người tạo', children: doc.nguoiTao },
          ...(withCost
            ? [
                { label: 'Tổng tiền hàng', children: <MoneyText value={doc.tongTienHang ?? 0} /> },
                { label: 'Giảm giá phiếu', children: <MoneyText value={doc.giamGiaPhieu ?? 0} /> },
                { label: 'Chi phí nhập', children: <MoneyText value={doc.chiPhiNhap ?? 0} /> },
                {
                  label: 'Tổng cộng',
                  children: (
                    <strong>
                      <MoneyText value={doc.tongCong ?? 0} />
                    </strong>
                  ),
                },
                { label: 'Đã trả NCC', children: <MoneyText value={doc.daTra ?? 0} /> },
                { label: 'Còn nợ', children: <MoneyText value={doc.conNo ?? 0} /> },
              ]
            : []),
          {
            label: 'Phiếu chi',
            children: doc.phieuChi.length
              ? doc.phieuChi.map((p) => `${p.maPhieu} (${PHUONG_THUC_LABEL[p.phuongThuc]})`).join(', ')
              : '—',
          },
          { label: 'Ghi chú', children: doc.ghiChu ?? doc.lyDoHuy ?? '—', span: 'filled' },
        ]}
      />
      {doc.trangThai === 'HOAN_THANH' && doc.loaiPhieu === 'NHAP_MUA' ? (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Đã nhập kho ${doc.soDong} lô; giá vốn bình quân cập nhật; bút toán "Nhập hàng" ghi trong thẻ kho với chứng từ ${doc.maPhieuNhap}.`}
        />
      ) : null}
      <Table
        rowKey="dong"
        size="small"
        columns={columns}
        dataSource={doc.chiTiet}
        scroll={{ x: 900 }}
        pagination={doc.chiTiet.length > 50 ? { pageSize: 50 } : false}
      />
    </Card>
  )
}

// ---------------------------------------------------------------- Soạn phiếu
function PhieuNhapEditor({ doc, tuDon }: { doc?: PhieuNhap; tuDon?: string }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const today = useToday()
  const cfg = useCauHinh().data
  const save = useSavePhieuNhap()
  const cancel = useHuyPhieuNhap()
  const po = useDatHangNhap(doc?.maDatHangNhap ?? tuDon)
  const [maNhaCungCap, setNcc] = useState<string | undefined>(doc?.maNhaCungCap ?? undefined)
  const ncsp = useNccSanPham(maNhaCungCap)
  const [lines, setLines] = useState<Line[]>([])
  const [loading, setLoading] = useState(Boolean(doc) || Boolean(tuDon))
  const [giamGiaPhieu, setGiamGiaPhieu] = useState(doc?.giamGiaPhieu ?? 0)
  const [chiPhiNhap, setChiPhiNhap] = useState(doc?.chiPhiNhap ?? 0)
  const [daTra, setDaTra] = useState<number | null>(doc?.daTra ?? null)
  const [phuongThucTra, setPhuongThucTra] = useState<'TIEN_MAT' | 'CHUYEN_KHOAN'>('CHUYEN_KHOAN')
  const [ghiChu, setGhiChu] = useState(doc?.ghiChu ?? '')
  const [dirty, setDirty] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, Record<string, string>>>({})
  useUnsavedGuard(dirty && !save.isPending)
  const maDatHangNhap = doc?.maDatHangNhap ?? tuDon ?? null
  const touch = () => setDirty(true)

  // Nạp dòng: phiếu tạm đã lưu, hoặc phần còn lại của đơn đặt hàng
  useEffect(() => {
    let alive = true
    const load = async () => {
      if (doc) {
        const products = await fetchProducts(doc.chiTiet.map((l) => l.maSKU))
        return doc.chiTiet.flatMap((l) => {
          const sp = products.get(l.maSKU)
          return sp
            ? [
                fromProduct(sp, {
                  maDonVi: l.maDonVi,
                  soLuong: l.soLuong,
                  donGia: l.donGia,
                  giamGia: l.giamGia ?? 0,
                  ngaySanXuat: l.ngaySanXuat,
                  hanSuDung: l.hanSuDung,
                  soLoNhaSanXuat: l.soLoNhaSanXuat ?? '',
                }),
              ]
            : []
        })
      }
      if (tuDon && po.data) {
        const products = await fetchProducts(po.data.chiTiet.map((l) => l.maSKU))
        return po.data.chiTiet.flatMap((l) => {
          const sp = products.get(l.maSKU)
          const remaining = subDecimal(l.soLuongQuyDoi, l.soLuongQuyDoiDaNhan)
          if (!sp || compareDecimal(remaining, '0') <= 0) return []
          // Còn lại chia hết cho hệ số → giữ đơn vị của đơn; không thì về đơn vị cơ bản
          const units = unitOptions(sp)
          const soThung = floorDivDecimal(remaining, l.heSoQuyDoi)
          const whole =
            l.heSoQuyDoi !== '1' && mulDecimal(String(soThung), l.heSoQuyDoi) === normalizeDecimal(remaining)
          return [
            fromProduct(sp, {
              maDonVi: whole || l.heSoQuyDoi === '1' ? l.maDonVi : sp.maDonVi,
              soLuong: whole ? String(soThung) : remaining,
              donGia: whole || l.heSoQuyDoi === '1' ? l.donGiaDuKien : undefined,
              units,
            }),
          ]
        })
      }
      return null
    }
    if (tuDon && !po.data) return
    void load()
      .then((ls) => {
        if (!alive || !ls) return
        setLines(ls)
        if (tuDon && po.data) setNcc(po.data.maNhaCungCap)
      })
      .catch((e: unknown) => message.error(errorText(e)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [doc, tuDon, po.data, message])

  const priceHint = (sp: { maSKU: string; giaVonBinhQuan?: number | null }, heSo: string) =>
    suggestedPrice(ncsp.data?.find((r) => r.maSKU === sp.maSKU)?.giaNhapGanNhat ?? sp.giaVonBinhQuan, heSo)

  const addProduct = (sp: SanPhamListItem) => {
    if (sp.loaiHang !== 'HANG_HOA') return message.warning(`${sp.tenSanPham} không quản lý tồn kho`)
    setLines((prev) => [...prev, fromProduct(sp, { donGia: priceHint(sp, '1') })])
    touch()
  }
  const update = (key: string, patch: Partial<Line>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
    setServerErrors((prev) => {
      const { [key]: _drop, ...rest } = prev
      void _drop
      return rest
    })
    touch()
  }

  const lineErrors = (l: Line): Record<string, string> => {
    const e: Record<string, string> = { ...serverErrors[l.key] }
    const q = qtyError(l.soLuong, unitRule(l.donViCoBan, l.units, l.maDonVi), { allowZero: false })
    if (q && !e.soLuong) e.soLuong = q
    if (l.donGia === undefined || l.donGia === null) e.donGia ??= 'Nhập đơn giá'
    if (l.theoDoiHanSuDung) {
      if (!l.hanSuDung) e.hanSuDung ??= 'Bắt buộc'
      else if (l.hanSuDung <= today) e.hanSuDung ??= 'Đã hết hạn'
    }
    if (l.ngaySanXuat) {
      if (l.ngaySanXuat > today) e.ngaySanXuat ??= 'Sau ngày nhập'
      else if (l.hanSuDung && l.ngaySanXuat >= l.hanSuDung) e.ngaySanXuat ??= 'Phải trước HSD'
    }
    return e
  }
  const issues = lines.filter((l) => Object.keys(lineErrors(l)).length)
  const missingHsd = lines.filter((l) => l.theoDoiHanSuDung && !l.hanSuDung)

  const calc = useMemo(() => {
    if (
      !lines.length ||
      lines.some(
        (l) =>
          !l.soLuong ||
          l.donGia == null ||
          qtyError(l.soLuong, unitRule(l.donViCoBan, l.units, l.maDonVi), { allowZero: false }),
      )
    )
      return null
    try {
      return computePhieuNhap(
        lines.map((l) => ({
          soLuong: l.soLuong as string,
          heSoQuyDoi: heSoOf(l.units, l.maDonVi),
          donGia: l.donGia as number,
          giamGia: l.giamGia,
        })),
        giamGiaPhieu,
        chiPhiNhap,
      )
    } catch {
      return null
    }
  }, [lines, giamGiaPhieu, chiPhiNhap])
  const tongCong = calc?.tongCong ?? 0
  const traNcc = daTra ?? tongCong
  const conNo = tongCong - traNcc

  // Xem trước giá vốn BQ mới theo SKU
  const preview = useMemo(() => {
    const out = new Map<string, { bqMoi: number; datSan: boolean }>()
    if (!calc) return out
    const bySku = new Map<string, { qty: string; value: number; l: Line }>()
    lines.forEach((l, i) => {
      const cur = bySku.get(l.maSKU)
      const t = calc.dong[i]
      if (!t) return
      bySku.set(l.maSKU, {
        qty: cur ? addDecimal(cur.qty, t.soLuongQuyDoi) : t.soLuongQuyDoi,
        value: (cur?.value ?? 0) + t.giaTriNhap,
        l,
      })
    })
    for (const [sku, { qty, value, l }] of bySku) {
      const bqMoi = movingAverageCost(l.tonHienTai, l.giaVonBQ, qty, value)
      out.set(sku, {
        bqMoi,
        datSan: meetsMarginFloor(l.giaBan, bqMoi, cfg?.quyTacGiamGia.bienLaiGopToiThieuPhanTram ?? 5),
      })
    }
    return out
  }, [calc, lines, cfg])

  const submit = async (hoanThanh: boolean) => {
    if (!maNhaCungCap) return message.warning('Chọn nhà cung cấp')
    if (!lines.length) return message.warning('Phiếu chưa có hàng')
    if (issues.length) return message.error(`Còn ${issues.length} dòng chưa hợp lệ`)
    if (traNcc > tongCong) return message.error('Số tiền trả lớn hơn tổng cộng')
    const run = async () => {
      try {
        const saved = await save.mutateAsync({
          ma: doc?.maPhieuNhap,
          body: {
            maNhaCungCap,
            maDatHangNhap,
            chiTiet: lines.map((l) => ({
              maSKU: l.maSKU,
              maDonVi: l.maDonVi,
              soLuong: l.soLuong as string,
              donGia: l.donGia as number,
              giamGia: l.giamGia,
              ngaySanXuat: l.ngaySanXuat,
              hanSuDung: l.theoDoiHanSuDung ? l.hanSuDung : null,
              soLoNhaSanXuat: l.soLoNhaSanXuat.trim() || null,
            })),
            giamGiaPhieu,
            chiPhiNhap,
            daTra: traNcc,
            phuongThucTra,
            ghiChu: ghiChu.trim() || null,
            hoanThanh,
          },
        })
        flushSync(() => setDirty(false))
        message.success(
          hoanThanh ? `Đã nhập kho — phiếu ${saved.maPhieuNhap}` : `Đã lưu phiếu tạm ${saved.maPhieuNhap}`,
        )
        navigate(`/giao-dich/nhap-hang/${saved.maPhieuNhap}`, { replace: true })
      } catch (e) {
        if (e instanceof ApiError) {
          const { byLine, other } = lineErrorsFromServer(
            e.fieldErrors,
            lines.map((l) => l.key),
          )
          setServerErrors(byLine)
          if (Object.keys(other).length) message.error(Object.values(other).join(' · '))
        }
        message.error(errorText(e))
      }
    }
    if (!hoanThanh) return run()
    modal.confirm({
      title: 'Hoàn thành nhập hàng?',
      content: (
        <span>
          Tạo {lines.length} lô mới, cộng tồn kho và cập nhật giá vốn bình quân. Tổng cộng{' '}
          <MoneyText value={tongCong} />, trả ngay <MoneyText value={traNcc} /> từ quỹ chung, ghi nợ NCC{' '}
          <MoneyText value={conNo} />. Không hoàn tác được (điều chỉnh bằng Trả hàng nhập).
        </span>
      ),
      okText: 'Nhập kho',
      cancelText: 'Xem lại',
      onOk: run,
    })
  }

  const unitShort = (l: Line) => l.donViCoBan.tenDonVi.toLowerCase()
  const columns: TableColumnsType<Line> = [
    {
      title: 'Hàng hóa',
      width: 160,
      render: (_: unknown, l) => (
        <div>
          <Typography.Text>{l.tenSanPham}</Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            <span className="rs-mono">{l.maSKU}</span> · tồn <QtyText value={l.tonHienTai} /> {unitShort(l)}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Đơn vị',
      width: 95,
      render: (_: unknown, l) => (
        <UnitSelect
          units={l.units}
          value={l.maDonVi}
          label={`Đơn vị ${l.tenSanPham}`}
          onChange={(maDonVi) =>
            update(l.key, {
              maDonVi,
              donGia: priceHint({ maSKU: l.maSKU, giaVonBinhQuan: l.giaVonBQ }, heSoOf(l.units, maDonVi)),
            })
          }
        />
      ),
    },
    {
      title: 'Số lượng',
      width: 85,
      render: (_: unknown, l) => {
        const err = l.soLuong !== undefined ? lineErrors(l).soLuong : serverErrors[l.key]?.soLuong
        return (
          <div>
            <QtyInput
              size="small"
              value={l.soLuong ?? null}
              onChange={(v) => update(l.key, { soLuong: v ?? undefined })}
              status={err ? 'error' : undefined}
              aria-label={`Số lượng ${l.tenSanPham}`}
            />
            {err ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {err}
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Đơn giá',
      width: 105,
      render: (_: unknown, l) => (
        <MoneyInput
          size="small"
          value={l.donGia ?? null}
          onChange={(v) => update(l.key, { donGia: v ?? undefined })}
          aria-label={`Đơn giá ${l.tenSanPham}`}
          status={l.donGia == null ? 'error' : undefined}
        />
      ),
    },
    {
      title: 'Giảm giá',
      width: 85,
      render: (_: unknown, l) => (
        <MoneyInput
          size="small"
          value={l.giamGia}
          onChange={(v) => update(l.key, { giamGia: v ?? 0 })}
          aria-label={`Giảm giá ${l.tenSanPham}`}
        />
      ),
    },
    {
      title: 'Lô: HSD · NSX · số lô',
      width: 170,
      render: (_: unknown, l) => {
        const e = lineErrors(l)
        const small = (t: string) => (
          <Typography.Text type="secondary" style={{ fontSize: 11, width: 30, flex: 'none' }}>
            {t}
          </Typography.Text>
        )
        return (
          <Flex vertical gap={4}>
            <Flex align="center" gap={4}>
              {small('HSD')}
              {l.theoDoiHanSuDung ? (
                <DateCell
                  value={l.hanSuDung}
                  onChange={(v) => update(l.key, { hanSuDung: v })}
                  label={`Hạn sử dụng ${l.tenSanPham}`}
                  status={e.hanSuDung ? 'error' : undefined}
                />
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Không theo dõi
                </Typography.Text>
              )}
            </Flex>
            {e.hanSuDung ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                HSD: {e.hanSuDung}
              </Typography.Text>
            ) : null}
            <Flex align="center" gap={4}>
              {small('NSX')}
              <DateCell
                value={l.ngaySanXuat}
                onChange={(v) => update(l.key, { ngaySanXuat: v })}
                label={`Ngày sản xuất ${l.tenSanPham}`}
                status={e.ngaySanXuat ? 'error' : undefined}
              />
            </Flex>
            {e.ngaySanXuat ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                NSX: {e.ngaySanXuat}
              </Typography.Text>
            ) : null}
            <Flex align="center" gap={4}>
              {small('Lô')}
              <Input
                size="small"
                value={l.soLoNhaSanXuat}
                onChange={(ev) => update(l.key, { soLoNhaSanXuat: ev.target.value })}
                maxLength={40}
                placeholder="Số lô in trên bao bì"
                aria-label={`Số lô nhà sản xuất ${l.tenSanPham}`}
              />
            </Flex>
          </Flex>
        )
      },
    },
    {
      title: 'Thành tiền',
      width: 100,
      align: 'right',
      render: (_: unknown, l) => {
        const i = lines.indexOf(l)
        return calc?.dong[i] ? <MoneyText value={calc.dong[i].thanhTien} /> : '—'
      },
    },
    {
      title: 'Giá vốn BQ',
      width: 135,
      align: 'right',
      render: (_: unknown, l) => {
        const p = preview.get(l.maSKU)
        const i = lines.indexOf(l)
        return (
          <div>
            {calc?.dong[i] ? (
              <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                nhập thực <MoneyText value={calc.dong[i].giaNhapDonViCoBan} />/{unitShort(l)}
              </Typography.Text>
            ) : null}
            {l.giaVonBQ !== null ? <MoneyText value={l.giaVonBQ} /> : '—'}
            {p ? (
              <>
                {' → '}
                <strong>
                  <MoneyText value={p.bqMoi} />
                </strong>
                {p.datSan ? null : (
                  <Typography.Text type="danger" style={{ display: 'block', fontSize: 12 }}>
                    Giá bán <MoneyText value={l.giaBan} /> dưới sàn biên — xem lại giá
                  </Typography.Text>
                )}
              </>
            ) : null}
          </div>
        )
      },
    },
    {
      title: '',
      width: 40,
      render: (_: unknown, l) => (
        <Button
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          aria-label={`Bỏ dòng ${l.tenSanPham}`}
          onClick={() => (setLines((p) => p.filter((x) => x.key !== l.key)), touch())}
        />
      ),
    },
  ]

  return (
    <div className="rs-doc-layout">
      <Card>
        <Flex vertical gap={12}>
          <Flex gap={12} wrap align="center">
            <div style={{ width: 320 }}>
              <NccSelect
                value={maNhaCungCap}
                onChange={(v) => (setNcc(v), touch())}
                disabled={Boolean(maDatHangNhap)}
                status={!maNhaCungCap && lines.length ? 'error' : undefined}
              />
            </div>
            {maDatHangNhap ? (
              <BrandTag tone="orange">
                Nhập theo đơn{' '}
                <Link to={`/giao-dich/dat-hang-nhap/${maDatHangNhap}`} className="rs-mono">
                  {maDatHangNhap}
                </Link>
              </BrandTag>
            ) : null}
          </Flex>
          <SanPhamPicker onPick={addProduct} />
          {missingHsd.length >= 2 ? (
            // FB-14: đơn nhiều dòng cùng một lần giao thường cùng HSD → chọn một lần cho mọi dòng còn trống
            <Flex align="center" gap={8} wrap>
              <Typography.Text type="secondary">
                Áp cùng HSD cho {missingHsd.length} dòng chưa có HSD:
              </Typography.Text>
              <DatePicker
                size="small"
                format="DD/MM/YYYY"
                placeholder="Chọn HSD"
                disabledDate={(d) => d.format('YYYY-MM-DD') <= today}
                onChange={(d) => {
                  if (!d) return
                  const v = d.format('YYYY-MM-DD')
                  for (const l of missingHsd) update(l.key, { hanSuDung: v })
                }}
                aria-label="Áp cùng HSD cho các dòng chưa có HSD"
              />
            </Flex>
          ) : null}
          <Table<Line>
            rowKey="key"
            size="small"
            columns={columns}
            dataSource={lines}
            loading={loading}
            tableLayout="fixed"
            scroll={{ x: 975 }}
            pagination={false}
            locale={{
              emptyText: loading ? (
                ' '
              ) : (
                <EmptyState title="Chưa có hàng — tìm hoặc quét mã vạch để thêm dòng nhập." />
              ),
            }}
          />
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            Mỗi dòng tạo một lô mới. Hàng theo dõi HSD bắt buộc nhập hạn sử dụng; giảm giá phiếu và chi phí
            nhập được phân bổ vào giá vốn theo tỷ lệ thành tiền.
          </Typography.Text>
        </Flex>
      </Card>

      <Card
        title={doc ? `Phiếu ${doc.maPhieuNhap}` : 'Phiếu nhập mới'}
        extra={doc ? <TrangThaiPhieuTag trangThai={doc.trangThai} /> : null}
        className="rs-doc-summary"
      >
        <Flex vertical gap={10}>
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: 'Số dòng', children: lines.length },
              { label: 'Tổng tiền hàng', children: <MoneyText value={calc?.tongTienHang ?? 0} /> },
            ]}
          />
          <label>
            <Typography.Text>Giảm giá phiếu</Typography.Text>
            <MoneyInput
              value={giamGiaPhieu}
              onChange={(v) => (setGiamGiaPhieu(v ?? 0), touch())}
              aria-label="Giảm giá phiếu"
            />
          </label>
          <label>
            <Typography.Text>Chi phí nhập (vận chuyển, bốc xếp…)</Typography.Text>
            <MoneyInput
              value={chiPhiNhap}
              onChange={(v) => (setChiPhiNhap(v ?? 0), touch())}
              aria-label="Chi phí nhập"
            />
          </label>
          <Flex justify="space-between" align="baseline">
            <Typography.Text strong>Tổng cộng</Typography.Text>
            <Typography.Text strong style={{ fontSize: 20 }}>
              <MoneyText value={tongCong} />
            </Typography.Text>
          </Flex>
          <label>
            <Typography.Text>Trả NCC ngay (từ quỹ chung)</Typography.Text>
            <MoneyInput
              value={traNcc}
              onChange={(v) => (setDaTra(v ?? 0), touch())}
              max={tongCong}
              aria-label="Tiền trả nhà cung cấp"
              status={traNcc > tongCong ? 'error' : undefined}
            />
          </label>
          <Radio.Group
            value={phuongThucTra}
            onChange={(e) => setPhuongThucTra(e.target.value as 'TIEN_MAT' | 'CHUYEN_KHOAN')}
            options={[
              { value: 'CHUYEN_KHOAN', label: 'Chuyển khoản' },
              { value: 'TIEN_MAT', label: 'Tiền mặt' },
            ]}
            disabled={!traNcc}
          />
          <Flex justify="space-between">
            <Typography.Text>Ghi nợ NCC</Typography.Text>
            <Typography.Text type={conNo > 0 ? 'danger' : undefined}>
              <MoneyText value={Math.max(0, conNo)} />
            </Typography.Text>
          </Flex>
          {issues.length ? <Alert type="error" showIcon title={`${issues.length} dòng chưa hợp lệ`} /> : null}
          <Input.TextArea
            value={ghiChu}
            onChange={(e) => (setGhiChu(e.target.value), touch())}
            rows={2}
            maxLength={500}
            placeholder="Ghi chú"
            aria-label="Ghi chú phiếu nhập"
          />
          <Button
            icon={<CheckOutlined />}
            onClick={() => void submit(false)}
            loading={save.isPending}
            disabled={!lines.length}
          >
            Lưu tạm
          </Button>
          <CtaButton onClick={() => void submit(true)} loading={save.isPending} disabled={!lines.length}>
            Hoàn thành — nhập kho
          </CtaButton>
          {doc ? (
            <Button
              danger
              icon={<StopOutlined />}
              loading={cancel.isPending}
              onClick={() =>
                modal.confirm({
                  title: `Hủy phiếu tạm ${doc.maPhieuNhap}?`,
                  okText: 'Hủy phiếu',
                  okButtonProps: { danger: true },
                  cancelText: 'Không',
                  onOk: async () => {
                    await cancel.mutateAsync({ ma: doc.maPhieuNhap, lyDo: 'Hủy phiếu tạm' })
                    setDirty(false)
                    message.success(`Đã hủy phiếu ${doc.maPhieuNhap}`)
                  },
                })
              }
            >
              Hủy phiếu
            </Button>
          ) : null}
        </Flex>
      </Card>
    </div>
  )
}

/** /giao-dich/nhap-hang/tao-moi (?tuDon=DHN…) và /giao-dich/nhap-hang/:ma */
export function NhapHangEditorPage() {
  const { ma } = useParams()
  const [search] = useSearchParams()
  const isNew = !ma || ma === 'tao-moi'
  const q = usePhieuNhap(isNew ? undefined : ma)
  const navigate = useNavigate()
  const tuDon = isNew ? search.get('tuDon') || undefined : undefined
  let body: ReactNode
  if (isNew) body = <PhieuNhapEditor tuDon={tuDon} />
  else if (q.isPending) body = <Skeleton active />
  else if (q.isError)
    body =
      q.error instanceof ApiError && q.error.status === 404 ? (
        <Result status="404" title="Không tìm thấy phiếu nhập" subTitle={q.error.message} />
      ) : (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      )
  else
    body =
      q.data.trangThai === 'PHIEU_TAM' ? (
        <PhieuNhapEditor key={q.data.maPhieuNhap} doc={q.data} />
      ) : (
        <PhieuNhapView doc={q.data} />
      )
  return (
    <div style={{ maxWidth: 1700, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[
          { title: <Link to="/giao-dich/nhap-hang">Nhập hàng</Link> },
          { title: isNew ? 'Tạo phiếu' : ma },
        ]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại"
          onClick={() => navigate('/giao-dich/nhap-hang')}
        />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Tạo phiếu nhập hàng' : `Phiếu nhập ${ma}`}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}

/** /giao-dich/nhap-hang — plan.md 2.13 */
export function NhapHangListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const trangThai = enumParam(params, 'trangThai', TRANG_THAI)
  const maNhaCungCap = params.get('ncc') || undefined
  const q = params.get('q')?.trim() || undefined
  const list = usePhieuNhapList({ pageSize: 20, currentItem: (page - 1) * 20, trangThai, maNhaCungCap, q })
  const { can } = usePermissions()
  const columns: TableColumnsType<PhieuNhapTomTat> = [
    {
      title: 'Mã phiếu',
      dataIndex: 'maPhieuNhap',
      width: 110,
      render: (v: string) => (
        <Link to={`/giao-dich/nhap-hang/${v}`} onClick={(e) => e.stopPropagation()} className="rs-mono">
          {v}
        </Link>
      ),
    },
    {
      title: 'Thời gian',
      dataIndex: 'thoiDiemNhap',
      width: 150,
      render: (v: string) => <DateText instant={v} />,
    },
    {
      title: 'Nhà cung cấp',
      dataIndex: 'tenNhaCungCap',
      ellipsis: true,
      render: (v: string | null) => v ?? '—',
    },
    {
      title: 'Loại',
      dataIndex: 'loaiPhieu',
      width: 110,
      render: (v: PhieuNhapTomTat['loaiPhieu'], r) =>
        v === 'NHAP_MUA' && r.maDatHangNhap ? `Theo ${r.maDatHangNhap}` : LOAI_PHIEU_NHAP_LABEL[v],
    },
    { title: 'Số dòng', dataIndex: 'soDong', width: 80, align: 'right' },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Tổng cộng',
            dataIndex: 'tongCong',
            width: 120,
            align: 'right' as const,
            render: (v?: number) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
          {
            title: 'Còn nợ',
            dataIndex: 'conNo',
            width: 110,
            align: 'right' as const,
            render: (v?: number) => (v ? <MoneyText value={v} /> : ''),
          },
        ]
      : []),
    {
      title: 'Trạng thái',
      dataIndex: 'trangThai',
      width: 120,
      render: (v: string) => <TrangThaiPhieuTag trangThai={v} />,
    },
  ]
  return (
    <ListPageLayout
      title="Nhập hàng"
      storageKey="nhap-hang"
      filters={
        <>
          <FilterSection title="Trạng thái">
            <Radio.Group
              aria-label="Lọc trạng thái phiếu nhập"
              value={trangThai ?? ''}
              onChange={(e) => patch({ trangThai: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'PHIEU_TAM', label: 'Phiếu tạm' },
                { value: 'HOAN_THANH', label: 'Hoàn thành' },
                { value: 'DA_HUY', label: 'Đã hủy' },
              ]}
            />
          </FilterSection>
          <FilterSection title="Nhà cung cấp">
            <NccSelect value={maNhaCungCap} onChange={(v) => patch({ ncc: v })} allowInactive />
          </FilterSection>
        </>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo mã phiếu"
            aria-label="Tìm phiếu nhập"
            style={{ width: 220 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/giao-dich/nhap-hang/tao-moi')}
          >
            Nhập hàng
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<PhieuNhapTomTat>
          className="rs-clickable-rows"
          rowKey="maPhieuNhap"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 950 }}
          onRow={(r) => ({ onClick: () => navigate(`/giao-dich/nhap-hang/${r.maPhieuNhap}`) })}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? ' ' : <EmptyState title="Không có phiếu nhập nào khớp bộ lọc" />,
          }}
        />
      )}
    </ListPageLayout>
  )
}
