import {
  ArrowLeftOutlined,
  DeleteOutlined,
  EyeOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  StopOutlined,
} from '@ant-design/icons'
import {
  Alert,
  App,
  Breadcrumb,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Descriptions,
  Flex,
  Input,
  InputNumber,
  Radio,
  Result,
  Select,
  Skeleton,
  Switch,
  Table,
  type TableColumnsType,
  TimePicker,
  TreeSelect,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../../api/client.ts'
import {
  previewKhuyenMai,
  useCauHinh,
  useDanhMucList,
  useDoiTrangThaiKhuyenMai,
  useKhuyenMai,
  useKhuyenMaiList,
  useNhomKhachHang,
  useSaveKhuyenMai,
} from '../../api/hooks.ts'
import type {
  KhuyenMai,
  KhuyenMaiBody,
  KhuyenMaiXemTruoc,
  MarginRow,
  SanPhamListItem,
  TinhTrangKhuyenMai,
} from '../../api/types.ts'
import { HINH_THUC_KM_LABEL, THU_LABEL, TINH_TRANG_KM } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { CtaButton } from '../../components/CtaButton.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { useUnsavedGuard } from '../../components/form/useUnsavedGuard.ts'
import { DateText, MoneyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout, SummaryBar } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { ProvenanceBanner } from '../../components/ProvenanceBanner.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { businessDate } from '../../domain/date.ts'
import { validateKhuyenMai } from '../../domain/promotionRules.ts'
import { describeOffer, describeSchedule, describeScope } from '../../domain/promotionText.ts'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const TINH_TRANG = Object.keys(TINH_TRANG_KM) as TinhTrangKhuyenMai[]

/** 4 hình thức theo plan.md 2.16 → (hình thức DB, kiểu ưu đãi). */
type Kieu = 'PHAN_TRAM_DONG' | 'TIEN_DONG' | 'HOA_DON' | 'TANG_HANG'
const KIEU: Record<Kieu, { label: string; help: string }> = {
  PHAN_TRAM_DONG: {
    label: 'Giảm % theo dòng',
    help: 'Mỗi dòng hàng trong phạm vi được giảm %, có thể đặt trần tiền giảm mỗi dòng.',
  },
  TIEN_DONG: {
    label: 'Giảm tiền theo dòng',
    help: 'Mỗi dòng hàng trong phạm vi được giảm một số tiền cố định.',
  },
  HOA_DON: {
    label: 'Giảm giá hóa đơn',
    help: 'Giảm % hoặc số tiền trên tiền hàng thuộc phạm vi khi hóa đơn đạt giá trị tối thiểu.',
  },
  TANG_HANG: {
    label: 'Mua X tặng Y',
    help: 'Mua đủ X (đơn vị cơ bản, tính riêng từng mặt hàng) được tặng Y; mua bội số X được tặng bội số Y.',
  },
}

interface Picked {
  maSKU: string
  tenSanPham: string
  dangKinhDoanh: boolean
  choPhepSoLe: boolean
  soChuSoThapPhan: number
}
const pickedOf = (sp: SanPhamListItem): Picked => ({
  maSKU: sp.maSKU,
  tenSanPham: sp.tenSanPham,
  dangKinhDoanh: sp.dangKinhDoanh,
  choPhepSoLe: sp.donVi.choPhepSoLe,
  soChuSoThapPhan: sp.donVi.soChuSoThapPhan,
})

interface FormState {
  tenKhuyenMai: string
  moTa: string
  kieu: Kieu
  hoaDonTheo: 'PHAN_TRAM' | 'SO_TIEN'
  phanTramGiam: string | null
  soTienGiam: number | null
  giamToiDa: number | null
  loai: 'TAT_CA' | 'DANH_MUC' | 'SAN_PHAM'
  maDanhMuc: string[]
  baoGomDanhMucCon: boolean
  maDanhMucLoaiTru: string[]
  sanPham: Picked[]
  soLuongToiThieu: string | null
  giaTriDonToiThieu: number | null
  hangTang: Array<Picked & { soLuong: string | null }>
  tuNgay: string
  denNgay: string
  thu: number[]
  khungGio: Array<{ tu: string; den: string }>
  nhomKhach: string[]
  choPhepCongDon: boolean
  uuTien: number
  gioiHanLuotMoiKhach: number | null
  tongLuotToiDa: number | null
}

function initialState(today: string, km?: KhuyenMai): FormState {
  if (!km)
    return {
      tenKhuyenMai: '',
      moTa: '',
      kieu: 'PHAN_TRAM_DONG',
      hoaDonTheo: 'PHAN_TRAM',
      phanTramGiam: null,
      soTienGiam: null,
      giamToiDa: null,
      loai: 'DANH_MUC',
      maDanhMuc: [],
      baoGomDanhMucCon: true,
      maDanhMucLoaiTru: [],
      sanPham: [],
      soLuongToiThieu: null,
      giaTriDonToiThieu: null,
      hangTang: [],
      tuNgay: today,
      denNgay: today,
      thu: [],
      khungGio: [],
      nhomKhach: [],
      choPhepCongDon: false,
      uuTien: 100,
      gioiHanLuotMoiKhach: null,
      tongLuotToiDa: null,
    }
  const u = km.uuDai
  const kieu: Kieu =
    km.hinhThuc === 'GIAM_GIA_HOA_DON'
      ? 'HOA_DON'
      : km.hinhThuc === 'MUA_HANG_TANG_HANG'
        ? 'TANG_HANG'
        : u.phanTramGiam !== null
          ? 'PHAN_TRAM_DONG'
          : 'TIEN_DONG'
  const gifts = new Map(km.hangTangChiTiet.map((g) => [g.maSKU, g]))
  return {
    tenKhuyenMai: km.tenKhuyenMai,
    moTa: km.moTa ?? '',
    kieu,
    hoaDonTheo: u.phanTramGiam !== null ? 'PHAN_TRAM' : 'SO_TIEN',
    phanTramGiam: u.phanTramGiam,
    soTienGiam: u.soTienGiam,
    giamToiDa: u.giamToiDaMoiDong ?? u.giamToiDaHoaDon,
    loai: km.apDungCho.loai,
    maDanhMuc: km.apDungCho.maDanhMuc,
    baoGomDanhMucCon: km.apDungCho.baoGomDanhMucCon,
    maDanhMucLoaiTru: km.apDungCho.maDanhMucLoaiTru,
    sanPham: km.apDungCho.maSKU.map((m) => ({
      maSKU: m,
      tenSanPham: m,
      dangKinhDoanh: true,
      choPhepSoLe: false,
      soChuSoThapPhan: 0,
    })),
    soLuongToiThieu: km.dieuKien.soLuongToiThieuMoiDong,
    giaTriDonToiThieu: km.dieuKien.giaTriDonToiThieu,
    hangTang: (u.hangTang ?? []).map((g) => ({
      maSKU: g.maSKU,
      tenSanPham: gifts.get(g.maSKU)?.tenSanPham ?? g.maSKU,
      dangKinhDoanh: true,
      choPhepSoLe: false,
      soChuSoThapPhan: 0,
      soLuong: g.soLuong,
    })),
    tuNgay: businessDate(km.hieuLucTu),
    denNgay: businessDate(km.hieuLucDen),
    thu: km.lichApDung.thuTrongTuan ?? [],
    khungGio: km.lichApDung.khungGio ?? [],
    nhomKhach: km.nhomKhachHangApDung ?? [],
    choPhepCongDon: km.choPhepCongDon,
    uuTien: km.uuTien,
    gioiHanLuotMoiKhach: km.gioiHanLuotMoiKhach,
    tongLuotToiDa: km.tongLuotToiDa,
  }
}

function toBody(f: FormState): Omit<KhuyenMaiBody, 'kichHoat'> {
  const hd = f.kieu === 'HOA_DON'
  const pct = f.kieu === 'PHAN_TRAM_DONG' || (hd && f.hoaDonTheo === 'PHAN_TRAM')
  const gift = f.kieu === 'TANG_HANG'
  return {
    tenKhuyenMai: f.tenKhuyenMai,
    moTa: f.moTa.trim() || null,
    hinhThuc: hd ? 'GIAM_GIA_HOA_DON' : gift ? 'MUA_HANG_TANG_HANG' : 'GIAM_GIA_HANG',
    apDungCho: {
      loai: f.loai,
      maDanhMuc: f.loai === 'DANH_MUC' ? f.maDanhMuc : [],
      baoGomDanhMucCon: f.baoGomDanhMucCon,
      maDanhMucLoaiTru: f.maDanhMucLoaiTru,
      maSKU: f.loai === 'SAN_PHAM' ? f.sanPham.map((s) => s.maSKU) : [],
    },
    dieuKien: {
      soLuongToiThieuMoiDong: hd ? null : f.soLuongToiThieu || null,
      giaTriDonToiThieu: f.giaTriDonToiThieu || null,
    },
    uuDai: {
      phanTramGiam: !gift && pct ? f.phanTramGiam : null,
      soTienGiam: !gift && !pct ? f.soTienGiam : null,
      giamToiDaMoiDong: f.kieu === 'PHAN_TRAM_DONG' ? f.giamToiDa || null : null,
      giamToiDaHoaDon: hd && pct ? f.giamToiDa || null : null,
      hangTang: gift ? f.hangTang.map((g) => ({ maSKU: g.maSKU, soLuong: g.soLuong ?? '' })) : null,
    },
    tuNgay: f.tuNgay,
    denNgay: f.denNgay,
    lichApDung: {
      thuTrongTuan: f.thu.length ? [...f.thu].sort() : null,
      khungGio: f.khungGio.length ? f.khungGio : null,
    },
    nhomKhachHangApDung: f.nhomKhach.length ? f.nhomKhach : null,
    choPhepCongDon: f.choPhepCongDon,
    uuTien: f.uuTien,
    gioiHanLuotMoiKhach: f.gioiHanLuotMoiKhach,
    tongLuotToiDa: f.tongLuotToiDa,
  }
}

function FieldError({ e }: { e?: string }) {
  return e ? (
    <Typography.Text type="danger" style={{ fontSize: 12, display: 'block' }}>
      {e}
    </Typography.Text>
  ) : null
}

function PreviewPanel({
  preview,
  loading,
  onExclude,
}: {
  preview: KhuyenMaiXemTruoc | null
  loading: boolean
  onExclude: (ma: string[]) => void
}) {
  if (!preview)
    return (
      <Typography.Text type="secondary">
        {loading ? 'Đang tính…' : 'Nhập đủ ưu đãi & phạm vi để xem trước.'}
      </Typography.Text>
    )
  // Cột phải hẹp (320px): gộp đơn vị & giá vào dòng phụ, để cột "Biên" luôn thấy được
  const columns: TableColumnsType<MarginRow> = [
    {
      title: 'Hàng hóa · giá bán → sau KM',
      render: (_: unknown, r) => (
        <div>
          <span className="rs-mono" style={{ fontSize: 12 }}>
            {r.maSKU}
          </span>{' '}
          {r.tenSanPham}
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            {r.tenDonVi}: <MoneyText value={r.giaBan} /> → <MoneyText value={r.giaSauKm} />
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Biên',
      dataIndex: 'bienSauKmBps',
      width: 72,
      align: 'right',
      render: (v: number, r) => (
        <Typography.Text type={r.datSan ? undefined : 'danger'} strong={!r.datSan}>
          {(v / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
        </Typography.Text>
      ),
    },
  ]
  return (
    <Flex vertical gap={8}>
      <Typography.Text>
        Áp dụng cho <strong>{preview.soSKU}</strong> mặt hàng đang kinh doanh ({preview.soDongDonVi} đơn vị
        bán).
      </Typography.Text>
      {preview.soViPham ? (
        <Alert
          type="error"
          showIcon
          title={`${preview.soViPham} mặt hàng sẽ có biên lãi gộp dưới ${preview.bienToiThieuPhanTram}% — không kích hoạt được`}
          description={
            <Flex vertical gap={6}>
              <span>
                Nhóm vi phạm: {preview.nhomViPham.map((n) => `${n.tenDanhMuc} (${n.soSKU})`).join(', ')}
              </span>
              <div>
                <Button size="small" onClick={() => onExclude(preview.nhomViPham.map((n) => n.maDanhMuc))}>
                  Loại trừ các nhóm này
                </Button>
              </div>
            </Flex>
          }
        />
      ) : preview.soSKU ? (
        <Alert
          type="success"
          showIcon
          title={`Mọi mặt hàng giữ biên ≥ ${preview.bienToiThieuPhanTram}% ở tình huống xấu nhất.`}
        />
      ) : null}
      <Table
        rowKey={(r) => `${r.maSKU}-${r.maDonVi}`}
        size="small"
        columns={columns}
        dataSource={preview.mau}
        pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true, size: 'small' }}
      />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Sắp xếp biên thấp nhất trước (tối đa 50 dòng). Giá vốn = max(giá vốn tham khảo, giá vốn bình quân).
      </Typography.Text>
    </Flex>
  )
}

function KhuyenMaiForm({ km }: { km?: KhuyenMai }) {
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const today = useToday()
  const cfg = useCauHinh().data
  const danhMuc = useDanhMucList()
  const nhom = useNhomKhachHang()
  const save = useSaveKhuyenMai()
  const [f, setF] = useState<FormState>(() => initialState(today, km))
  const [dirty, setDirty] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [previewState, setPreviewState] = useState<{ key: string; data: KhuyenMaiXemTruoc | null } | null>(
    null,
  )
  useUnsavedGuard(dirty && !save.isPending)
  const set = (patch: Partial<FormState>) => {
    setF((p) => ({ ...p, ...patch }))
    setDirty(true)
    setServerErrors({})
  }
  const tree = useMemo(() => {
    const list = danhMuc.data ?? []
    const build = (parent: string | null): Array<Record<string, unknown>> =>
      list
        .filter((d) => d.maDanhMucCha === parent)
        .map((d) => ({
          value: d.maDanhMuc,
          title: `${d.tenDanhMuc} (${d.soSanPham})`,
          children: build(d.maDanhMuc),
        }))
    return build(null)
  }, [danhMuc.data])
  const body = toBody(f)
  const errors = {
    ...(cfg && danhMuc.data && nhom.data
      ? validateKhuyenMai(body, {
          today,
          tranGiamToiDaPhanTram: cfg.quyTacGiamGia.tranGiamToiDaPhanTram,
          danhMuc: new Set(danhMuc.data.map((d) => d.maDanhMuc)),
          sanPham: new Map([...f.sanPham, ...f.hangTang].map((p) => [p.maSKU, p])),
          nhomKhachHang: new Set(nhom.data.map((n) => n.maNhom)),
          denNgayCu: km ? businessDate(km.hieuLucDen) : null,
        })
      : {}),
    ...serverErrors,
  }
  const valid = Object.keys(errors).length === 0
  const bodyKey = JSON.stringify(body)

  // Xem trước tự động (chậm 500 ms sau lần sửa cuối)
  useEffect(() => {
    if (!valid) return
    let alive = true
    const t = setTimeout(() => {
      previewKhuyenMai(JSON.parse(bodyKey) as Omit<KhuyenMaiBody, 'kichHoat'>)
        .then((p) => alive && setPreviewState({ key: bodyKey, data: p }))
        .catch(() => alive && setPreviewState({ key: bodyKey, data: null }))
    }, 500)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [bodyKey, valid])
  const preview = previewState?.key === bodyKey ? previewState.data : null
  const previewing = valid && previewState?.key !== bodyKey

  const submit = async (kichHoat: boolean) => {
    if (!valid) return message.error('Còn thông tin chưa hợp lệ')
    const run = async () => {
      try {
        const saved = await save.mutateAsync({ ma: km?.maKhuyenMai, body: { ...body, kichHoat } })
        flushSync(() => setDirty(false))
        message.success(
          kichHoat
            ? `Đã kích hoạt ${saved.maKhuyenMai} — POS tự áp dụng`
            : `Đã lưu nháp ${saved.maKhuyenMai}`,
        )
        navigate(`/khuyen-mai/${saved.maKhuyenMai}`, { replace: true })
      } catch (e) {
        if (e instanceof ApiError) setServerErrors(e.fieldErrors)
        message.error(errorText(e))
      }
    }
    if (!kichHoat) return run()
    modal.confirm({
      title: 'Kích hoạt khuyến mại?',
      content: `POS sẽ tự áp dụng từ ${dayjs(f.tuNgay).format('DD/MM/YYYY')} đến hết ${dayjs(f.denNgay).format('DD/MM/YYYY')}. Sau khi có hóa đơn áp dụng, quy tắc không sửa được nữa.`,
      okText: 'Kích hoạt',
      cancelText: 'Xem lại',
      onOk: run,
    })
  }

  const hd = f.kieu === 'HOA_DON'
  const pct = f.kieu === 'PHAN_TRAM_DONG' || (hd && f.hoaDonTheo === 'PHAN_TRAM')
  return (
    <div className="rs-doc-layout">
      <Flex vertical gap={12}>
        {km?.maLoHangApDung.length ? (
          <Alert
            type="info"
            showIcon
            title={`Khuyến mại theo lô cận hạn ${km.maLoHangApDung.join(', ')}${km.nguonDeXuat === 'AI-03' ? ' (từ đề xuất AI-03 đã duyệt)' : ''}`}
            description="Chỉ giảm cho số lượng bán ra lấy từ lô này theo FEFO; hàng của lô khác bán giá thường. Lô hết hàng hoặc tới hạn ngừng bán thì khuyến mại tự hết tác dụng."
          />
        ) : null}
        <Card title="Thông tin & ưu đãi">
          <Flex vertical gap={12}>
            <div>
              <Typography.Text strong>Tên chương trình</Typography.Text>
              <Input
                value={f.tenKhuyenMai}
                onChange={(e) => set({ tenKhuyenMai: e.target.value })}
                maxLength={150}
                placeholder="VD Giảm 10% bánh kẹo cuối tuần"
                status={errors.tenKhuyenMai && f.tenKhuyenMai ? 'error' : undefined}
                aria-label="Tên khuyến mại"
              />
              {f.tenKhuyenMai ? <FieldError e={errors.tenKhuyenMai} /> : null}
            </div>
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
                Hình thức
              </Typography.Text>
              <Radio.Group
                value={f.kieu}
                onChange={(e) => set({ kieu: e.target.value as Kieu })}
                optionType="button"
                buttonStyle="solid"
                aria-label="Hình thức khuyến mại"
                options={(Object.keys(KIEU) as Kieu[]).map((k) => ({ value: k, label: KIEU[k].label }))}
              />
              <Typography.Text type="secondary" style={{ display: 'block', marginTop: 6, fontSize: 13 }}>
                {KIEU[f.kieu].help}
              </Typography.Text>
            </div>
            {f.kieu === 'TANG_HANG' ? (
              <Flex vertical gap={8}>
                <Flex gap={12} align="center" wrap>
                  <Typography.Text>Mua từ (X, đơn vị cơ bản)</Typography.Text>
                  <div style={{ width: 120 }}>
                    <QtyInput
                      value={f.soLuongToiThieu}
                      onChange={(v) => set({ soLuongToiThieu: v || null })}
                      aria-label="Số lượng mua X"
                      status={errors['dieuKien.soLuongToiThieuMoiDong'] ? 'error' : undefined}
                    />
                  </div>
                  <FieldError e={errors['dieuKien.soLuongToiThieuMoiDong']} />
                </Flex>
                <Typography.Text>Hàng tặng (Y)</Typography.Text>
                {f.hangTang.map((g, i) => (
                  <Flex key={g.maSKU} gap={8} align="center">
                    <span style={{ flex: 1 }}>
                      <span className="rs-mono">{g.maSKU}</span> {g.tenSanPham}
                    </span>
                    <div style={{ width: 100 }}>
                      <QtyInput
                        value={g.soLuong}
                        onChange={(v) =>
                          set({ hangTang: f.hangTang.map((x, j) => (j === i ? { ...x, soLuong: v } : x)) })
                        }
                        aria-label={`Số lượng tặng ${g.tenSanPham}`}
                        status={errors[`uuDai.hangTang.${i}.soLuong`] ? 'error' : undefined}
                      />
                    </div>
                    <Button
                      type="text"
                      icon={<DeleteOutlined />}
                      aria-label={`Bỏ hàng tặng ${g.tenSanPham}`}
                      onClick={() => set({ hangTang: f.hangTang.filter((_, j) => j !== i) })}
                    />
                    <FieldError
                      e={errors[`uuDai.hangTang.${i}.soLuong`] ?? errors[`uuDai.hangTang.${i}.maSKU`]}
                    />
                  </Flex>
                ))}
                {f.hangTang.length < 5 ? (
                  <SanPhamPicker
                    placeholder="Thêm hàng tặng: gõ tên hoặc mã"
                    onPick={(sp) =>
                      f.hangTang.some((g) => g.maSKU === sp.maSKU)
                        ? null
                        : set({ hangTang: [...f.hangTang, { ...pickedOf(sp), soLuong: '1' }] })
                    }
                  />
                ) : null}
                <FieldError e={errors['uuDai.hangTang']} />
              </Flex>
            ) : (
              <Flex gap={12} wrap align="flex-start">
                {hd ? (
                  <Radio.Group
                    value={f.hoaDonTheo}
                    onChange={(e) => set({ hoaDonTheo: e.target.value as 'PHAN_TRAM' | 'SO_TIEN' })}
                    options={[
                      { value: 'PHAN_TRAM', label: 'Giảm %' },
                      { value: 'SO_TIEN', label: 'Giảm số tiền' },
                    ]}
                  />
                ) : null}
                {pct ? (
                  <div style={{ width: 160 }}>
                    <Typography.Text>
                      % giảm (≤ {cfg?.quyTacGiamGia.tranGiamToiDaPhanTram ?? 30}%)
                    </Typography.Text>
                    <QtyInput
                      value={f.phanTramGiam}
                      onChange={(v) => set({ phanTramGiam: v || null })}
                      suffix="%"
                      aria-label="Phần trăm giảm"
                      status={errors['uuDai.phanTramGiam'] && f.phanTramGiam ? 'error' : undefined}
                    />
                    {f.phanTramGiam ? <FieldError e={errors['uuDai.phanTramGiam']} /> : null}
                  </div>
                ) : (
                  <div style={{ width: 180 }}>
                    <Typography.Text>Số tiền giảm{hd ? '' : ' / dòng'}</Typography.Text>
                    <MoneyInput
                      value={f.soTienGiam}
                      onChange={(v) => set({ soTienGiam: v ?? null })}
                      step={1000}
                      aria-label="Số tiền giảm"
                    />
                    {f.soTienGiam ? <FieldError e={errors['uuDai.soTienGiam']} /> : null}
                  </div>
                )}
                {pct ? (
                  <div style={{ width: 180 }}>
                    <Typography.Text>Giảm tối đa{hd ? ' / hóa đơn' : ' / dòng'}</Typography.Text>
                    <MoneyInput
                      value={f.giamToiDa}
                      onChange={(v) => set({ giamToiDa: v ?? null })}
                      step={1000}
                      placeholder="Không giới hạn"
                      aria-label="Giảm tối đa"
                    />
                  </div>
                ) : null}
                {hd ? null : (
                  <div style={{ width: 160 }}>
                    <Typography.Text>SL tối thiểu / dòng</Typography.Text>
                    <QtyInput
                      value={f.soLuongToiThieu}
                      onChange={(v) => set({ soLuongToiThieu: v || null })}
                      placeholder="Không yêu cầu"
                      aria-label="Số lượng tối thiểu mỗi dòng"
                    />
                  </div>
                )}
              </Flex>
            )}
            <div style={{ width: 220 }}>
              <Typography.Text>Giá trị hóa đơn tối thiểu</Typography.Text>
              <MoneyInput
                value={f.giaTriDonToiThieu}
                onChange={(v) => set({ giaTriDonToiThieu: v ?? null })}
                step={10000}
                placeholder="Không yêu cầu"
                aria-label="Giá trị hóa đơn tối thiểu"
                status={errors['dieuKien.giaTriDonToiThieu'] ? 'error' : undefined}
              />
              <FieldError e={errors['dieuKien.giaTriDonToiThieu']} />
            </div>
          </Flex>
        </Card>

        <Card title="Phạm vi hàng hóa">
          <Flex vertical gap={10}>
            <Radio.Group
              value={f.loai}
              onChange={(e) => set({ loai: e.target.value as FormState['loai'] })}
              aria-label="Phạm vi áp dụng"
              options={[
                { value: 'TAT_CA', label: 'Mọi hàng hóa' },
                { value: 'DANH_MUC', label: 'Theo nhóm hàng' },
                { value: 'SAN_PHAM', label: 'Chọn từng hàng' },
              ]}
            />
            {f.loai === 'DANH_MUC' ? (
              <div>
                <TreeSelect
                  multiple
                  value={f.maDanhMuc}
                  onChange={(v: string[]) => set({ maDanhMuc: v })}
                  treeData={tree}
                  showSearch={{ treeNodeFilterProp: 'title' }}
                  placeholder="Chọn nhóm hàng"
                  style={{ width: '100%' }}
                  aria-label="Nhóm hàng áp dụng"
                />
                <Checkbox
                  checked={f.baoGomDanhMucCon}
                  onChange={(e) => set({ baoGomDanhMucCon: e.target.checked })}
                  style={{ marginTop: 6 }}
                >
                  Gồm mọi nhóm con
                </Checkbox>
                <FieldError e={errors['apDungCho.maDanhMuc']} />
              </div>
            ) : null}
            {f.loai === 'SAN_PHAM' ? (
              <div>
                <SanPhamPicker
                  placeholder="Thêm hàng áp dụng: gõ tên, mã hoặc quét mã vạch"
                  onPick={(sp) =>
                    f.sanPham.some((p) => p.maSKU === sp.maSKU)
                      ? null
                      : set({ sanPham: [...f.sanPham, pickedOf(sp)] })
                  }
                />
                <Flex gap={6} wrap style={{ marginTop: 8 }}>
                  {f.sanPham.map((p) => (
                    <BrandTag key={p.maSKU} tone="neutral">
                      {p.tenSanPham}{' '}
                      <Button
                        type="link"
                        size="small"
                        style={{ padding: 0, height: 'auto' }}
                        aria-label={`Bỏ ${p.tenSanPham}`}
                        onClick={() => set({ sanPham: f.sanPham.filter((x) => x.maSKU !== p.maSKU) })}
                      >
                        ×
                      </Button>
                    </BrandTag>
                  ))}
                </Flex>
                <FieldError e={errors['apDungCho.maSKU']} />
              </div>
            ) : null}
            <div>
              <Typography.Text>Loại trừ nhóm hàng</Typography.Text>
              <TreeSelect
                multiple
                value={f.maDanhMucLoaiTru}
                onChange={(v: string[]) => set({ maDanhMucLoaiTru: v })}
                treeData={tree}
                showSearch={{ treeNodeFilterProp: 'title' }}
                placeholder="Không loại trừ"
                style={{ width: '100%' }}
                aria-label="Nhóm hàng loại trừ"
              />
            </div>
          </Flex>
        </Card>

        <Card title="Thời gian & đối tượng">
          <Flex vertical gap={12}>
            <div>
              <Typography.Text style={{ display: 'block' }}>
                Hiệu lực (theo ngày giờ Việt Nam, từ 00:00 ngày đầu đến 23:59 ngày cuối)
              </Typography.Text>
              <DatePicker.RangePicker
                format="DD/MM/YYYY"
                value={[dayjs(f.tuNgay), dayjs(f.denNgay)]}
                onChange={(r) =>
                  r?.[0] &&
                  r[1] &&
                  set({ tuNgay: r[0].format('YYYY-MM-DD'), denNgay: r[1].format('YYYY-MM-DD') })
                }
                allowClear={false}
                aria-label="Thời gian hiệu lực"
              />
              <FieldError e={errors.denNgay ?? errors.tuNgay} />
            </div>
            <div>
              <Typography.Text style={{ display: 'block' }}>
                Ngày trong tuần (bỏ trống = mọi ngày)
              </Typography.Text>
              <Checkbox.Group
                value={f.thu}
                onChange={(v) => set({ thu: v as number[] })}
                options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: THU_LABEL[d] }))}
              />
            </div>
            <div>
              <Typography.Text style={{ display: 'block' }}>
                Khung giờ (giờ vàng; bỏ trống = cả ngày; được vắt qua nửa đêm)
              </Typography.Text>
              <Flex vertical gap={6}>
                {f.khungGio.map((k, i) => (
                  <Flex key={i} gap={8} align="center">
                    <TimePicker.RangePicker
                      format="HH:mm"
                      order={false}
                      value={[dayjs(`2000-01-01T${k.tu}`), dayjs(`2000-01-01T${k.den}`)]}
                      onChange={(r) =>
                        r?.[0] &&
                        r[1] &&
                        set({
                          khungGio: f.khungGio.map((x, j) =>
                            j === i
                              ? { tu: r[0]?.format('HH:mm') ?? x.tu, den: r[1]?.format('HH:mm') ?? x.den }
                              : x,
                          ),
                        })
                      }
                      allowClear={false}
                      aria-label={`Khung giờ ${i + 1}`}
                    />
                    <Button
                      type="text"
                      icon={<DeleteOutlined />}
                      aria-label={`Bỏ khung giờ ${i + 1}`}
                      onClick={() => set({ khungGio: f.khungGio.filter((_, j) => j !== i) })}
                    />
                    <FieldError e={errors[`lichApDung.khungGio.${i}`]} />
                  </Flex>
                ))}
                {f.khungGio.length < 3 ? (
                  <div>
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      onClick={() => set({ khungGio: [...f.khungGio, { tu: '17:00', den: '19:00' }] })}
                    >
                      Thêm khung giờ
                    </Button>
                  </div>
                ) : null}
              </Flex>
            </div>
            <div>
              <Typography.Text style={{ display: 'block' }}>
                Nhóm khách hàng (bỏ trống = mọi khách, kể cả khách lẻ)
              </Typography.Text>
              <Select
                mode="multiple"
                value={f.nhomKhach}
                onChange={(v: string[]) => set({ nhomKhach: v })}
                style={{ width: '100%' }}
                placeholder="Mọi khách"
                aria-label="Nhóm khách hàng áp dụng"
                options={(nhom.data ?? []).map((n) => ({ value: n.maNhom, label: n.tenNhom }))}
              />
            </div>
            <Flex gap={16} wrap>
              <div>
                <Typography.Text style={{ display: 'block' }}>Ưu tiên (số lớn xét trước)</Typography.Text>
                <InputNumber
                  min={0}
                  max={1000}
                  precision={0}
                  value={f.uuTien}
                  onChange={(v) => set({ uuTien: v ?? 0 })}
                  aria-label="Ưu tiên"
                />
              </div>
              <div>
                <Typography.Text style={{ display: 'block' }}>Lượt / khách</Typography.Text>
                <InputNumber
                  min={1}
                  precision={0}
                  value={f.gioiHanLuotMoiKhach}
                  onChange={(v) => set({ gioiHanLuotMoiKhach: v ?? null })}
                  placeholder="Không giới hạn"
                  aria-label="Giới hạn lượt mỗi khách"
                  style={{ width: 150 }}
                />
              </div>
              <div>
                <Typography.Text style={{ display: 'block' }}>Tổng lượt</Typography.Text>
                <InputNumber
                  min={1}
                  precision={0}
                  value={f.tongLuotToiDa}
                  onChange={(v) => set({ tongLuotToiDa: v ?? null })}
                  placeholder="Không giới hạn"
                  aria-label="Tổng lượt tối đa"
                  style={{ width: 150 }}
                />
              </div>
              <Flex align="center" gap={8}>
                <Switch
                  checked={f.choPhepCongDon}
                  onChange={(v) => set({ choPhepCongDon: v })}
                  aria-label="Cho phép cộng dồn"
                />
                <Typography.Text>Cho cộng dồn với KM khác</Typography.Text>
              </Flex>
            </Flex>
            {f.gioiHanLuotMoiKhach ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Có giới hạn lượt/khách thì chỉ áp dụng khi hóa đơn có chọn khách hàng.
              </Typography.Text>
            ) : null}
          </Flex>
        </Card>
      </Flex>

      <Flex vertical gap={12} className="rs-doc-summary">
        <Card
          title={km ? km.maKhuyenMai : 'Khuyến mại mới'}
          extra={
            km ? (
              <BrandTag tone={TINH_TRANG_KM[km.tinhTrang].tone}>{TINH_TRANG_KM[km.tinhTrang].label}</BrandTag>
            ) : null
          }
        >
          <Flex vertical gap={10}>
            <Input.TextArea
              value={f.moTa}
              onChange={(e) => set({ moTa: e.target.value })}
              rows={2}
              maxLength={500}
              placeholder="Mô tả (bỏ trống = hệ thống tự sinh từ quy tắc)"
              aria-label="Mô tả khuyến mại"
            />
            {Object.keys(errors).length && f.tenKhuyenMai ? (
              <Alert
                type="warning"
                showIcon
                title={`${Object.keys(errors).length} mục chưa hợp lệ`}
                description={Object.values(errors).slice(0, 4).join(' · ')}
              />
            ) : null}
            <Button onClick={() => void submit(false)} loading={save.isPending} disabled={!f.tenKhuyenMai}>
              Lưu nháp
            </Button>
            <CtaButton
              icon={<PlayCircleOutlined />}
              onClick={() => void submit(true)}
              loading={save.isPending}
              disabled={!valid || Boolean(preview?.soViPham)}
            >
              Lưu & kích hoạt
            </CtaButton>
          </Flex>
        </Card>
        <Card
          title={
            <span>
              <EyeOutlined /> Xem trước phạm vi & biên lãi
            </span>
          }
        >
          <PreviewPanel
            preview={valid ? preview : null}
            loading={previewing}
            onExclude={(ma) => set({ maDanhMucLoaiTru: [...new Set([...f.maDanhMucLoaiTru, ...ma])] })}
          />
        </Card>
      </Flex>
    </div>
  )
}

function KhuyenMaiView({ km }: { km: KhuyenMai }) {
  const { message, modal } = App.useApp()
  const danhMuc = useDanhMucList()
  const nhom = useNhomKhachHang()
  const doi = useDoiTrangThaiKhuyenMai()
  const names = {
    danhMuc: (m: string) => danhMuc.data?.find((d) => d.maDanhMuc === m)?.tenDanhMuc ?? m,
    sanPham: (m: string) => km.hangTangChiTiet.find((g) => g.maSKU === m)?.tenSanPham ?? m,
    nhomKhach: (m: string) => nhom.data?.find((n) => n.maNhom === m)?.tenNhom ?? m,
  }
  const act = (hanhDong: 'KICH_HOAT' | 'TAM_DUNG' | 'KET_THUC') => {
    const run = async () => {
      try {
        await doi.mutateAsync({ ma: km.maKhuyenMai, hanhDong })
        message.success(
          { KICH_HOAT: 'Đã kích hoạt — POS tự áp dụng', TAM_DUNG: 'Đã tạm dừng', KET_THUC: 'Đã kết thúc' }[
            hanhDong
          ],
        )
      } catch (e) {
        message.error(errorText(e))
      }
    }
    if (hanhDong !== 'KET_THUC') return void run()
    modal.confirm({
      title: `Kết thúc ${km.maKhuyenMai}?`,
      content: 'Kết thúc rồi không kích hoạt lại được (tạo KM mới nếu cần).',
      okText: 'Kết thúc',
      okButtonProps: { danger: true },
      cancelText: 'Không',
      onOk: run,
    })
  }
  return (
    <Card>
      {km.loaiDuLieu === 'MO_PHONG' ? (
        <ProvenanceBanner
          isSynthetic
          message="Khuyến mại mô phỏng (dữ liệu lịch sử của dự án) — đã kết thúc, chỉ để tham khảo và để AI đánh giá hiệu quả."
        />
      ) : null}
      <Descriptions
        size="small"
        column={{ xs: 1, md: 2 }}
        style={{ marginTop: 12 }}
        items={[
          {
            label: 'Tình trạng',
            children: (
              <BrandTag tone={TINH_TRANG_KM[km.tinhTrang].tone}>{TINH_TRANG_KM[km.tinhTrang].label}</BrandTag>
            ),
          },
          { label: 'Hình thức', children: HINH_THUC_KM_LABEL[km.hinhThuc] },
          { label: 'Ưu đãi', children: describeOffer(km, names), span: 'filled' },
          { label: 'Phạm vi', children: describeScope(km, names), span: 'filled' },
          {
            label: 'Hiệu lực',
            children: (
              <span>
                <DateText date={businessDate(km.hieuLucTu)} /> →{' '}
                <DateText date={businessDate(km.hieuLucDen)} />
              </span>
            ),
          },
          { label: 'Lịch', children: describeSchedule(km, names) },
          { label: 'Cộng dồn', children: km.choPhepCongDon ? 'Cho cộng dồn' : 'Không cộng dồn' },
          { label: 'Ưu tiên', children: km.uuTien },
          {
            label: 'Lượt đã dùng',
            children: `${km.soLuotDaDung}${km.tongLuotToiDa ? ` / ${km.tongLuotToiDa}` : ''}${km.gioiHanLuotMoiKhach ? ` · tối đa ${km.gioiHanLuotMoiKhach}/khách` : ''}`,
          },
          { label: 'Nguồn', children: km.nguonDeXuat === 'AI-03' ? 'Đề xuất AI-03 (đã duyệt)' : 'Thủ công' },
          ...(km.maLoHangApDung.length
            ? [
                {
                  label: 'Lô áp dụng',
                  children: <span className="rs-mono">{km.maLoHangApDung.join(', ')}</span>,
                },
              ]
            : []),
          { label: 'Mô tả', children: km.moTa ?? '—', span: 'filled' },
        ]}
      />
      {km.soLuotDaDung > 0 && km.trangThai !== 'KET_THUC' ? (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 12 }}
          title="Đã có hóa đơn áp dụng — quy tắc giữ nguyên để hóa đơn cũ tra lại đúng; muốn đổi thì kết thúc và tạo khuyến mại mới."
        />
      ) : null}
      <Flex gap={8} style={{ marginTop: 12 }}>
        {km.trangThai === 'KICH_HOAT' ? (
          <Button icon={<PauseCircleOutlined />} loading={doi.isPending} onClick={() => act('TAM_DUNG')}>
            Tạm dừng
          </Button>
        ) : null}
        {km.trangThai === 'TAM_DUNG' ? (
          <CtaButton icon={<PlayCircleOutlined />} loading={doi.isPending} onClick={() => act('KICH_HOAT')}>
            Kích hoạt lại
          </CtaButton>
        ) : null}
        {km.trangThai !== 'KET_THUC' ? (
          <Button danger icon={<StopOutlined />} loading={doi.isPending} onClick={() => act('KET_THUC')}>
            Kết thúc
          </Button>
        ) : null}
      </Flex>
    </Card>
  )
}

/** /khuyen-mai/tao-moi và /khuyen-mai/:ma */
export function KhuyenMaiEditorPage() {
  const { ma } = useParams()
  const isNew = !ma || ma === 'tao-moi'
  const q = useKhuyenMai(isNew ? undefined : ma)
  const navigate = useNavigate()
  let body: ReactNode
  if (isNew) body = <KhuyenMaiForm />
  else if (q.isPending) body = <Skeleton active />
  else if (q.isError)
    body =
      q.error instanceof ApiError && q.error.status === 404 ? (
        <Result status="404" title="Không tìm thấy khuyến mại" subTitle={q.error.message} />
      ) : (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      )
  else {
    const editable = ['NHAP', 'TAM_DUNG'].includes(q.data.trangThai) && q.data.soLuotDaDung === 0
    body = editable ? (
      <Flex vertical gap={12}>
        {q.data.trangThai === 'TAM_DUNG' ? <KhuyenMaiView km={q.data} /> : null}
        <KhuyenMaiForm key={q.data.ngayCapNhat} km={q.data} />
      </Flex>
    ) : (
      <KhuyenMaiView km={q.data} />
    )
  }
  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        style={{ marginBottom: 8 }}
        items={[{ title: <Link to="/khuyen-mai">Khuyến mại</Link> }, { title: isNew ? 'Tạo mới' : ma }]}
      />
      <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
        <Button icon={<ArrowLeftOutlined />} aria-label="Quay lại" onClick={() => navigate('/khuyen-mai')} />
        <Typography.Title level={3} style={{ margin: 0 }}>
          {isNew ? 'Tạo khuyến mại' : q.data ? `${q.data.maKhuyenMai} — ${q.data.tenKhuyenMai}` : ma}
        </Typography.Title>
      </Flex>
      {body}
    </div>
  )
}

/** /khuyen-mai — plan.md 2.16 */
export function KhuyenMaiListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const tinhTrang = enumParam(params, 'tinhTrang', TINH_TRANG)
  const hinhThuc = enumParam(params, 'hinhThuc', [
    'GIAM_GIA_HANG',
    'GIAM_GIA_HOA_DON',
    'MUA_HANG_TANG_HANG',
  ] as const)
  const q = params.get('q')?.trim() || undefined
  const list = useKhuyenMaiList({ pageSize: 20, currentItem: (page - 1) * 20, tinhTrang, hinhThuc, q })
  const danhMuc = useDanhMucList()
  const names = {
    danhMuc: (m: string) => danhMuc.data?.find((d) => d.maDanhMuc === m)?.tenDanhMuc ?? m,
    sanPham: (m: string) => m,
  }
  const columns: TableColumnsType<KhuyenMai> = [
    {
      title: 'Mã',
      dataIndex: 'maKhuyenMai',
      width: 130,
      render: (v: string) => (
        <Link to={`/khuyen-mai/${v}`} onClick={(e) => e.stopPropagation()} className="rs-mono">
          {v}
        </Link>
      ),
    },
    { title: 'Tên chương trình', dataIndex: 'tenKhuyenMai', ellipsis: true },
    {
      title: 'Hình thức',
      dataIndex: 'hinhThuc',
      width: 150,
      render: (v: KhuyenMai['hinhThuc']) => HINH_THUC_KM_LABEL[v],
    },
    {
      title: 'Ưu đãi · phạm vi',
      ellipsis: true,
      render: (_: unknown, r) => (
        <span
          title={`${describeOffer(r, { ...names, sanPham: (m) => r.hangTangChiTiet.find((g) => g.maSKU === m)?.tenSanPham ?? m })} — ${describeScope(r, names)}`}
        >
          {describeOffer(r, {
            ...names,
            sanPham: (m) => r.hangTangChiTiet.find((g) => g.maSKU === m)?.tenSanPham ?? m,
          })}{' '}
          — {describeScope(r, names)}
        </span>
      ),
    },
    {
      title: 'Hiệu lực',
      width: 200,
      render: (_: unknown, r) => (
        <span>
          <DateText date={businessDate(r.hieuLucTu)} /> → <DateText date={businessDate(r.hieuLucDen)} />
        </span>
      ),
    },
    { title: 'Lượt dùng', dataIndex: 'soLuotDaDung', width: 90, align: 'right' },
    {
      title: 'Tình trạng',
      dataIndex: 'tinhTrang',
      width: 120,
      render: (v: TinhTrangKhuyenMai) => (
        <BrandTag tone={TINH_TRANG_KM[v].tone}>{TINH_TRANG_KM[v].label}</BrandTag>
      ),
    },
  ]
  const meta = list.data?.meta
  return (
    <ListPageLayout
      title="Khuyến mại"
      storageKey="khuyen-mai"
      filters={
        <>
          <FilterSection title="Tình trạng">
            <Radio.Group
              aria-label="Lọc tình trạng khuyến mại"
              value={tinhTrang ?? ''}
              onChange={(e) => patch({ tinhTrang: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                ...TINH_TRANG.map((t) => ({ value: t, label: TINH_TRANG_KM[t].label })),
              ]}
            />
          </FilterSection>
          <FilterSection title="Hình thức">
            <Radio.Group
              aria-label="Lọc hình thức khuyến mại"
              value={hinhThuc ?? ''}
              onChange={(e) => patch({ hinhThuc: (e.target.value as string) || undefined })}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'GIAM_GIA_HANG', label: HINH_THUC_KM_LABEL.GIAM_GIA_HANG },
                { value: 'GIAM_GIA_HOA_DON', label: HINH_THUC_KM_LABEL.GIAM_GIA_HOA_DON },
                { value: 'MUA_HANG_TANG_HANG', label: HINH_THUC_KM_LABEL.MUA_HANG_TANG_HANG },
              ]}
            />
          </FilterSection>
        </>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo tên, mã"
            aria-label="Tìm khuyến mại"
            style={{ width: 240 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/khuyen-mai/tao-moi')}>
            Khuyến mại
          </Button>
        </>
      }
      banner={
        meta?.tongHop.coDuLieuMoPhong ? (
          <ProvenanceBanner
            isSynthetic
            message="34 khuyến mại mô phỏng (lịch sử 2025–2026) đều đã kết thúc — tạo chương trình mới để POS tự áp dụng."
          />
        ) : null
      }
      summary={
        meta ? (
          <SummaryBar
            items={[
              { label: 'Số chương trình', value: meta.total },
              { label: 'Đang chạy', value: meta.tongHop.dangChay },
            ]}
          />
        ) : null
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<KhuyenMai>
          className="rs-clickable-rows"
          rowKey="maKhuyenMai"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          tableLayout="fixed"
          scroll={{ x: 1100 }}
          onRow={(r) => ({ onClick: () => navigate(`/khuyen-mai/${r.maKhuyenMai}`) })}
          pagination={{
            current: page,
            pageSize: 20,
            total: meta?.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? ' ' : <EmptyState title="Không có khuyến mại nào khớp bộ lọc" />,
          }}
        />
      )}
    </ListPageLayout>
  )
}
