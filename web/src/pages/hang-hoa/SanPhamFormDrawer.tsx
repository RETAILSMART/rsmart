import { DeleteOutlined, InfoCircleOutlined, PlusOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Col,
  Divider,
  Drawer,
  Flex,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Tooltip,
  TreeSelect,
  Typography,
} from 'antd'
import { useMemo, useState } from 'react'
import { ApiError } from '../../api/client.ts'
import {
  useCauHinh,
  useCreateSanPham,
  useDanhMucList,
  useDonViTinhList,
  useThuongHieuList,
  useUpdateSanPham,
} from '../../api/hooks.ts'
import type { DanhMuc, SanPhamChiTiet, SanPhamInput, SanPhamListItem } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { SanPhamPicker } from '../../components/SanPhamPicker.tsx'
import { isDecimalString, isPositiveDecimal } from '../../domain/decimal.ts'
import { lineAmount } from '../../domain/money.ts'
import { QtyInput } from '../../components/form/QtyInput.tsx'
import { formatVnd } from '../../domain/money.ts'
import { grossMarginBps, minListPrice } from '../../domain/pricing.ts'
import { DANH_MUC_HAN_CHE_TUOI, type DieuKienBaoQuan, validateSanPham } from '../../domain/sanPhamRules.ts'

/** Một thành phần combo trên form (DMC-27). `giaVon` = giá vốn kiểm sàn của thành phần (chỉ khi xem được giá vốn). */
interface ThanhPhanRow {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  soLuong: string
  giaVon: number | null
}

interface UnitRow {
  maDonVi?: string
  heSoQuyDoi?: string
  giaBan?: number
  maVach?: string
}

interface FormValues {
  tenSanPham?: string
  maVach?: string
  maVachPhu: string[]
  maPLU?: string
  maDanhMuc?: string
  maThuongHieu?: string
  maDonVi?: string
  donViQuyDoi: UnitRow[]
  giaBan?: number
  giaVonThamKhao?: number
  quyCach?: string
  theoDoiHanSuDung: boolean
  deHong: boolean
  dieuKienBaoQuan: DieuKienBaoQuan
  soNgayCanhBaoHSD?: number | null
  thueSuatGTGT?: 0 | 5 | 8 | 10 | null
  moTa?: string
  dangKinhDoanh: boolean
  mucTonToiThieu?: string | null
  mucTonToiDa?: string | null
}

const DEFAULTS: FormValues = {
  maVachPhu: [],
  donViQuyDoi: [],
  theoDoiHanSuDung: true,
  deHong: false,
  dieuKienBaoQuan: 'THUONG',
  thueSuatGTGT: null,
  dangKinhDoanh: true,
}

function fromProduct(sp: SanPhamChiTiet): FormValues {
  return {
    tenSanPham: sp.tenSanPham,
    maVach: sp.maVach,
    maVachPhu: sp.maVachPhu,
    maPLU: sp.maPLU ?? undefined,
    maDanhMuc: sp.maDanhMuc,
    maThuongHieu: sp.maThuongHieu ?? undefined,
    maDonVi: sp.maDonVi,
    donViQuyDoi: sp.donViQuyDoi.map((d) => ({
      maDonVi: d.maDonVi,
      heSoQuyDoi: d.heSoQuyDoi,
      giaBan: d.giaBan,
      maVach: d.maVach,
    })),
    giaBan: sp.giaBan,
    giaVonThamKhao: sp.giaVonThamKhao,
    quyCach: sp.quyCach ?? undefined,
    theoDoiHanSuDung: sp.theoDoiHanSuDung,
    deHong: sp.deHong,
    dieuKienBaoQuan: sp.dieuKienBaoQuan,
    soNgayCanhBaoHSD: sp.soNgayCanhBaoHSD,
    thueSuatGTGT: sp.thueSuatGTGT,
    moTa: sp.moTa ?? undefined,
    dangKinhDoanh: sp.dangKinhDoanh,
    mucTonToiThieu: sp.tonKho.mucTonToiThieu,
    mucTonToiDa: sp.tonKho.mucTonToiDa,
  }
}

const nul = (s: string | undefined | null) => (s && s.trim() ? s.trim() : null)

function toInput(v: FormValues): SanPhamInput {
  return {
    tenSanPham: v.tenSanPham ?? '',
    maVach: nul(v.maVach),
    maVachPhu: v.maVachPhu ?? [],
    maPLU: nul(v.maPLU),
    maDanhMuc: v.maDanhMuc ?? '',
    maThuongHieu: v.maThuongHieu ?? null,
    maDonVi: v.maDonVi ?? '',
    donViQuyDoi: (v.donViQuyDoi ?? []).map((d) => ({
      maDonVi: d.maDonVi ?? '',
      heSoQuyDoi: d.heSoQuyDoi ?? '',
      giaBan: d.giaBan ?? Number.NaN,
      maVach: nul(d.maVach),
    })),
    giaBan: v.giaBan ?? Number.NaN,
    giaVonThamKhao: v.giaVonThamKhao ?? Number.NaN,
    quyCach: nul(v.quyCach),
    theoDoiHanSuDung: v.theoDoiHanSuDung,
    deHong: v.deHong,
    dieuKienBaoQuan: v.dieuKienBaoQuan,
    soNgayCanhBaoHSD: v.soNgayCanhBaoHSD ?? null,
    thueSuatGTGT: v.thueSuatGTGT ?? null,
    moTa: nul(v.moTa),
    dangKinhDoanh: v.dangKinhDoanh,
    mucTonToiThieu: nul(v.mucTonToiThieu),
    mucTonToiDa: nul(v.mucTonToiDa),
  }
}

/** "donViQuyDoi.0.giaBan" → ['donViQuyDoi', 0, 'giaBan'] (đường dẫn field của Ant Design Form). */
const namePath = (path: string) =>
  path.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) as unknown as Parameters<
    ReturnType<typeof Form.useForm<FormValues>>[0]['setFields']
  >[0][number]['name']

function categoryTree(list: DanhMuc[]) {
  const build = (parent: string | null): Array<Record<string, unknown>> =>
    list
      .filter((d) => d.maDanhMucCha === parent)
      .map((d) => ({
        value: d.maDanhMuc,
        title: d.tenDanhMuc,
        selectable: d.laDanhMucLa,
        children: d.laDanhMucLa ? undefined : build(d.maDanhMuc),
      }))
  return build(null)
}

function MarginHint({
  gia,
  giaVon,
  heSo = 1,
  floor,
}: {
  gia?: number
  giaVon?: number
  heSo?: number
  floor: number
}) {
  if (!gia || gia <= 0 || giaVon === undefined || giaVon === null) return null
  const cost = Math.round(giaVon * heSo)
  const bps = grossMarginBps(gia, cost)
  const ok = bps >= floor * 100
  return (
    <Typography.Text style={{ fontSize: 12, color: ok ? BRAND.green : BRAND.red }}>
      Biên lãi gộp {(bps / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
    </Typography.Text>
  )
}

/**
 * Ngăn kéo thêm/sửa hàng hóa. Lỗi hiển thị ngay tại ô nhập: kiểm trước ở client bằng chính
 * domain/sanPhamRules.ts, rồi API kiểm lại (kể cả trùng tên/mã vạch toàn hệ thống) và trả lỗi theo field.
 */
export function SanPhamFormDrawer({
  open,
  sanPham,
  onClose,
  onSaved,
}: {
  open: boolean
  /** Có = sửa; không có = thêm mới. */
  sanPham?: SanPhamChiTiet
  onClose: () => void
  onSaved?: (sp: SanPhamChiTiet) => void
}) {
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const danhMuc = useDanhMucList()
  const donVi = useDonViTinhList()
  const thuongHieu = useThuongHieuList(true)
  const cauHinh = useCauHinh()
  const { can } = usePermissions()
  const create = useCreateSanPham()
  const update = useUpdateSanPham()
  const [formError, setFormError] = useState<string | null>(null)
  const editing = Boolean(sanPham)
  const hasLots = (sanPham?.lo.length ?? 0) > 0
  const canEditPrice = !editing || can('GIA_BAN_SUA')
  const floor = cauHinh.data?.quyTacGiamGia.bienLaiGopToiThieuPhanTram ?? 5
  const roundUnit = cauHinh.data?.quyTacGiamGia.donViLamTronGia ?? 100

  const values = Form.useWatch([], form) as FormValues | undefined
  const tree = useMemo(() => categoryTree(danhMuc.data ?? []), [danhMuc.data])
  const unitOptions = (donVi.data ?? []).map((d) => ({ value: d.maDonVi, label: d.tenDonVi }))
  const baseUnitName =
    donVi.data?.find((d) => d.maDonVi === values?.maDonVi)?.tenDonVi?.toLowerCase() ?? 'đơn vị cơ bản'
  const cost = Math.max(values?.giaVonThamKhao ?? 0, sanPham?.giaVonBinhQuan ?? 0)
  const ageLimit = values?.maDanhMuc ? DANH_MUC_HAN_CHE_TUOI[values.maDanhMuc] : undefined
  // DMC-27: combo — chọn khi TẠO (loại hàng không đổi sau khi tạo); thành phần + giá vốn tự tính
  const [laCombo, setLaCombo] = useState(sanPham?.loaiHang === 'COMBO')
  const [thanhPhan, setThanhPhan] = useState<ThanhPhanRow[]>(
    (sanPham?.thanhPhanComboChiTiet ?? []).map((c) => ({
      maSKU: c.maSKU,
      tenSanPham: c.tenSanPham,
      tenDonVi: c.tenDonVi,
      soLuong: c.soLuong,
      giaVon: null,
    })),
  )
  const addThanhPhan = (x: SanPhamListItem) => {
    if (x.loaiHang !== 'HANG_HOA') return void message.warning(`${x.tenSanPham} không phải hàng thường`)
    setThanhPhan((rows) =>
      rows.some((r) => r.maSKU === x.maSKU)
        ? rows
        : [
            ...rows,
            {
              maSKU: x.maSKU,
              tenSanPham: x.tenSanPham,
              tenDonVi: x.donVi.tenDonVi,
              soLuong: '1',
              giaVon: x.giaVonKiemSanBien ?? null,
            },
          ],
    )
  }
  const comboCost = thanhPhan.every((r) => r.giaVon !== null && isDecimalString(r.soLuong))
    ? thanhPhan.reduce((g, r) => g + lineAmount(r.soLuong, r.giaVon ?? 0), 0)
    : null
  const costShown = laCombo ? (comboCost ?? sanPham?.giaVonKiemSanBien ?? 0) : cost

  const submit = async () => {
    setFormError(null)
    let v: FormValues
    try {
      v = await form.validateFields()
    } catch {
      return // lỗi bắt buộc nhập đã hiện tại ô
    }
    const input = laCombo
      ? {
          ...toInput({ ...v, giaVonThamKhao: comboCost ?? sanPham?.giaVonKiemSanBien ?? 0 }),
          donViQuyDoi: [],
          theoDoiHanSuDung: false,
          deHong: false,
          dieuKienBaoQuan: 'THUONG' as const,
          soNgayCanhBaoHSD: null,
          mucTonToiThieu: null,
          mucTonToiDa: null,
          thanhPhanCombo: thanhPhan.map((r) => ({ maSKU: r.maSKU, soLuong: r.soLuong.trim() })),
        }
      : toInput(v)
    if (
      laCombo &&
      (thanhPhan.length < 2 || thanhPhan.some((r) => !isPositiveDecimal(r.soLuong.trim() || '0')))
    ) {
      setFormError('Combo cần ít nhất 2 mặt hàng thành phần, số lượng > 0')
      return
    }
    // Kiểm trước ở client (trùng tên/mã vạch toàn hệ thống do API kiểm)
    const errors = validateSanPham(input, {
      danhMuc: new Map((danhMuc.data ?? []).map((d) => [d.maDanhMuc, d])),
      donVi: new Map((donVi.data ?? []).map((d) => [d.maDonVi, d])),
      thuongHieu: new Set((thuongHieu.data ?? []).map((t) => t.maThuongHieu)),
      bienLaiGopToiThieuPhanTram: floor,
      donViLamTronGia: roundUnit,
      giaVonBinhQuan: sanPham?.giaVonBinhQuan ?? null,
      maVachDaDung: new Map(),
      tenDaDung: new Map(),
      pluDaDung: new Map(),
    })
    if (Object.keys(errors).length) {
      form.setFields(Object.entries(errors).map(([path, msg]) => ({ name: namePath(path), errors: [msg] })))
      return
    }
    try {
      const saved = sanPham
        ? await update.mutateAsync({
            maSKU: sanPham.maSKU,
            body: { ...input, phienBan: sanPham.ngayCapNhat },
          })
        : await create.mutateAsync(input)
      message.success(sanPham ? `Đã lưu ${saved.maSKU}` : `Đã thêm ${saved.maSKU} — ${saved.tenSanPham}`)
      onSaved?.(saved)
      onClose()
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) {
        form.setFields(
          Object.entries(e.fieldErrors).map(([path, msg]) => ({ name: namePath(path), errors: [msg] })),
        )
        setFormError(e.message)
      } else {
        setFormError(e instanceof Error ? e.message : String(e))
      }
    }
  }

  const required = (msg: string) => [{ required: true, message: msg }]
  const saving = create.isPending || update.isPending

  return (
    <Drawer
      open={open}
      onClose={onClose}
      destroyOnHidden
      size={920}
      title={sanPham ? `Sửa hàng hóa ${sanPham.maSKU}` : 'Thêm hàng hóa'}
      extra={
        <Space>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" onClick={() => void submit()} loading={saving}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        requiredMark
        initialValues={sanPham ? fromProduct(sanPham) : DEFAULTS}
        onValuesChange={() => setFormError(null)}
        disabled={saving}
      >
        {formError ? <Alert type="error" showIcon title={formError} style={{ marginBottom: 16 }} /> : null}
        <Form.Item label="Loại hàng" style={{ marginBottom: 8 }}>
          {editing ? (
            <BrandTag tone={laCombo ? 'orange' : 'neutral'}>{laCombo ? 'Combo' : 'Hàng thường'}</BrandTag>
          ) : (
            <Radio.Group
              optionType="button"
              value={laCombo ? 'COMBO' : 'HANG_HOA'}
              onChange={(e) => setLaCombo(e.target.value === 'COMBO')}
              aria-label="Loại hàng"
              options={[
                { value: 'HANG_HOA', label: 'Hàng thường' },
                { value: 'COMBO', label: 'Combo (gồm nhiều mặt hàng)' },
              ]}
            />
          )}
        </Form.Item>

        <Divider titlePlacement="start" style={{ marginTop: 0 }}>
          Thông tin chung
        </Divider>
        <Row gutter={16}>
          <Col xs={24} md={16}>
            <Form.Item name="tenSanPham" label="Tên hàng" rules={required('Nhập tên hàng')}>
              <Input placeholder="VD: Nước suối RSMart chai 500ml" maxLength={200} showCount />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item label="Mã hàng">
              <Input value={sanPham?.maSKU ?? 'Tự động (SP + 6 số)'} disabled />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="maDanhMuc"
              label="Nhóm hàng"
              rules={required('Chọn nhóm hàng')}
              extra="Chỉ chọn được nhóm cấp cuối"
            >
              <TreeSelect
                showSearch={{ treeNodeFilterProp: 'title' }}
                treeData={tree}
                placeholder="Chọn nhóm hàng"
                loading={danhMuc.isPending}
                treeDefaultExpandAll={false}
                aria-label="Nhóm hàng"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="maThuongHieu" label="Thương hiệu">
              <Select
                allowClear
                showSearch={{ optionFilterProp: 'label' }}
                placeholder="Không thương hiệu"
                options={(thuongHieu.data ?? [])
                  .filter((t) => t.dangKinhDoanh || t.maThuongHieu === sanPham?.maThuongHieu)
                  .map((t) => ({
                    value: t.maThuongHieu,
                    label: t.dangKinhDoanh ? t.tenThuongHieu : `${t.tenThuongHieu} (ngừng)`,
                  }))}
                aria-label="Thương hiệu"
              />
            </Form.Item>
          </Col>
          {ageLimit ? (
            <Col span={24}>
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
                title={`Nhóm hàng này tự động giới hạn: chỉ bán cho người từ ${ageLimit} tuổi (Luật 44/2019/QH14). POS sẽ nhắc thu ngân xác nhận.`}
              />
            </Col>
          ) : null}
          <Col xs={24} md={12}>
            <Form.Item
              name="maVach"
              label="Mã vạch"
              extra="Để trống: hệ thống tự sinh mã nội bộ 200… Mã nhà sản xuất (893…) nhập ở đây hoặc ở mã phụ."
            >
              <Input placeholder="EAN-13, 13 chữ số" inputMode="numeric" maxLength={13} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="maVachPhu" label="Mã vạch phụ">
              <Select
                mode="tags"
                tokenSeparators={[',', ' ']}
                placeholder="Gõ mã rồi Enter"
                open={false}
                aria-label="Mã vạch phụ"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="quyCach" label="Quy cách">
              <Input placeholder="VD: chai 500ml, lốc 4 hộp 180ml" maxLength={100} />
            </Form.Item>
          </Col>
        </Row>

        <Divider titlePlacement="start">Giá & đơn vị tính</Divider>
        {!canEditPrice ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="Vai trò này không có quyền sửa giá bán — các ô giá bị khóa."
          />
        ) : null}
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item
              name="maDonVi"
              label={
                <Space size={4}>
                  Đơn vị cơ bản
                  <Tooltip title="Đơn vị tồn kho nhỏ nhất (lon, chai, gói, kg…). Mọi số lượng trong kho tính theo đơn vị này.">
                    <InfoCircleOutlined />
                  </Tooltip>
                </Space>
              }
              rules={required('Chọn đơn vị')}
              extra={hasLots ? 'Hàng đã có lô — không đổi được đơn vị cơ bản' : undefined}
            >
              <Select
                showSearch={{ optionFilterProp: 'label' }}
                options={unitOptions}
                placeholder="Chọn đơn vị"
                disabled={hasLots}
                aria-label="Đơn vị cơ bản"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item
              name="giaBan"
              label="Giá bán"
              rules={required('Nhập giá bán')}
              extra={<MarginHint gia={values?.giaBan} giaVon={costShown} floor={floor} />}
            >
              <MoneyInput disabled={!canEditPrice} aria-label="Giá bán" />
            </Form.Item>
          </Col>
          {laCombo ? (
            <Col xs={24} md={8}>
              <Form.Item label="Giá vốn combo" extra="Tự tính = Σ giá vốn thành phần × số lượng">
                <Typography.Text className="rs-num" aria-label="Giá vốn combo">
                  {comboCost !== null || sanPham ? formatVnd(costShown) : 'Tự tính khi lưu'}
                </Typography.Text>
              </Form.Item>
            </Col>
          ) : (
            <Col xs={24} md={8}>
              <Form.Item
                name="giaVonThamKhao"
                label={
                  <Space size={4}>
                    Giá vốn tham khảo
                    <Tooltip title="Dùng khi chưa có tồn kho. Giá vốn thực tế là giá vốn bình quân tính khi nhập hàng.">
                      <InfoCircleOutlined />
                    </Tooltip>
                  </Space>
                }
                rules={required('Nhập giá vốn')}
                extra={
                  sanPham?.giaVonBinhQuan
                    ? `Giá vốn bình quân thực tế: ${formatVnd(sanPham.giaVonBinhQuan)}`
                    : undefined
                }
              >
                <MoneyInput step={100} aria-label="Giá vốn tham khảo" />
              </Form.Item>
            </Col>
          )}
          {values?.maDonVi === 'KG' ? (
            <Col xs={24} md={8}>
              <Form.Item
                name="maPLU"
                label="Mã PLU (cân điện tử)"
                extra="Để trống: lấy 5 số cuối của mã hàng"
              >
                <Input maxLength={5} inputMode="numeric" />
              </Form.Item>
            </Col>
          ) : null}
        </Row>

        {laCombo ? (
          <Flex vertical gap={8} style={{ marginBottom: 16 }} aria-label="Thành phần combo">
            <Typography.Text strong>Thành phần combo (2–20 mặt hàng)</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Combo không có tồn riêng: bán combo trừ kho từng thành phần theo FEFO; có thể bán = số bộ ghép
              được.
            </Typography.Text>
            {thanhPhan.map((r) => (
              <Flex key={r.maSKU} gap={8} align="center">
                <span style={{ flex: 1 }}>
                  {r.tenSanPham}{' '}
                  <Typography.Text type="secondary" className="rs-mono">
                    {r.maSKU}
                  </Typography.Text>
                </span>
                <div style={{ width: 120 }}>
                  <QtyInput
                    size="small"
                    value={r.soLuong}
                    aria-label={`Số lượng ${r.tenSanPham} trong combo`}
                    onChange={(v) =>
                      setThanhPhan((rows) =>
                        rows.map((x) => (x.maSKU === r.maSKU ? { ...x, soLuong: v ?? '' } : x)),
                      )
                    }
                  />
                </div>
                <span style={{ width: 70 }}>{r.tenDonVi}</span>
                <Button
                  type="text"
                  size="small"
                  icon={<DeleteOutlined />}
                  aria-label={`Bỏ ${r.tenSanPham} khỏi combo`}
                  onClick={() => setThanhPhan((rows) => rows.filter((x) => x.maSKU !== r.maSKU))}
                />
              </Flex>
            ))}
            {thanhPhan.length < 20 ? (
              <SanPhamPicker
                onPick={addThanhPhan}
                placeholder="Thêm thành phần: gõ tên, mã hàng hoặc quét mã vạch"
              />
            ) : null}
          </Flex>
        ) : null}

        {laCombo ? null : (
          <>
            <Form.List name="donViQuyDoi">
              {(fields, { add, remove }) => (
                <Flex vertical gap={8} style={{ marginBottom: 16 }}>
                  <Typography.Text strong>Đơn vị quy đổi (thùng, lốc…)</Typography.Text>
                  {fields.map((field) => {
                    const row = values?.donViQuyDoi?.[field.name]
                    const heSo = Number(row?.heSoQuyDoi ?? 0)
                    return (
                      <Row key={field.key} gutter={8} align="top">
                        <Col xs={12} md={5}>
                          <Form.Item
                            name={[field.name, 'maDonVi']}
                            rules={required('Chọn đơn vị')}
                            style={{ marginBottom: 0 }}
                          >
                            <Select
                              options={unitOptions}
                              showSearch={{ optionFilterProp: 'label' }}
                              placeholder="Đơn vị"
                              aria-label="Đơn vị quy đổi"
                            />
                          </Form.Item>
                        </Col>
                        <Col xs={12} md={4}>
                          <Form.Item
                            name={[field.name, 'heSoQuyDoi']}
                            rules={required('Nhập hệ số')}
                            style={{ marginBottom: 0 }}
                          >
                            <QtyInput placeholder="Hệ số" prefix="×" aria-label="Hệ số quy đổi" />
                          </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                          <Form.Item
                            name={[field.name, 'giaBan']}
                            rules={required('Nhập giá')}
                            style={{ marginBottom: 0 }}
                            extra={
                              heSo > 1 && values?.giaBan ? (
                                <span>
                                  <MarginHint gia={row?.giaBan} giaVon={cost} heSo={heSo} floor={floor} />
                                  <Typography.Text
                                    type="secondary"
                                    style={{ fontSize: 12, display: 'block' }}
                                  >
                                    Lẻ × hệ số: {formatVnd(Math.round(values.giaBan * heSo))}
                                  </Typography.Text>
                                </span>
                              ) : null
                            }
                          >
                            <MoneyInput disabled={!canEditPrice} aria-label="Giá bán đơn vị quy đổi" />
                          </Form.Item>
                        </Col>
                        <Col xs={10} md={7}>
                          <Form.Item name={[field.name, 'maVach']} style={{ marginBottom: 0 }}>
                            <Input
                              placeholder="Mã vạch (trống: tự sinh 201…)"
                              inputMode="numeric"
                              maxLength={13}
                            />
                          </Form.Item>
                        </Col>
                        <Col xs={2} md={2}>
                          <Button
                            icon={<DeleteOutlined />}
                            aria-label="Xóa đơn vị"
                            onClick={() => remove(field.name)}
                          />
                        </Col>
                        {heSo > 1 && row?.maDonVi ? (
                          <Col span={24}>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              1 {unitOptions.find((u) => u.value === row.maDonVi)?.label.toLowerCase()} ={' '}
                              {row.heSoQuyDoi} {baseUnitName}
                            </Typography.Text>
                          </Col>
                        ) : null}
                      </Row>
                    )
                  })}
                  <Button
                    type="dashed"
                    icon={<PlusOutlined />}
                    onClick={() => add({})}
                    disabled={!canEditPrice}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    Thêm đơn vị quy đổi
                  </Button>
                  {cost > 0 && values?.giaBan === undefined ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Giá bán tối thiểu để giữ biên {floor}%:{' '}
                      {formatVnd(minListPrice(cost, floor, roundUnit))}
                    </Typography.Text>
                  ) : null}
                </Flex>
              )}
            </Form.List>

            <Divider titlePlacement="start">Kho & hạn sử dụng</Divider>
            <Row gutter={16}>
              <Col xs={12} md={6}>
                <Form.Item
                  name="theoDoiHanSuDung"
                  label="Theo dõi HSD"
                  valuePropName="checked"
                  extra={hasLots ? 'Đã có lô — không đổi được' : 'Bắt nhập NSX/HSD khi nhập hàng'}
                >
                  <Switch disabled={hasLots} />
                </Form.Item>
              </Col>
              <Col xs={12} md={6}>
                <Form.Item name="deHong" label="Hàng dễ hỏng" valuePropName="checked">
                  <Switch />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="dieuKienBaoQuan" label="Bảo quản">
                  <Radio.Group
                    optionType="button"
                    options={[
                      { value: 'THUONG', label: 'Nhiệt độ thường' },
                      { value: 'MAT', label: 'Ngăn mát' },
                      { value: 'DONG_LANH', label: 'Đông lạnh' },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item
                  name="soNgayCanhBaoHSD"
                  label="Cảnh báo trước HSD (ngày)"
                  extra={`Để trống: theo cấu hình chung (${cauHinh.data?.tonKho.soNgayCanhBaoHetHan ?? '…'} ngày)`}
                >
                  <InputNumber
                    min={1}
                    max={365}
                    precision={0}
                    style={{ width: '100%' }}
                    disabled={!values?.theoDoiHanSuDung}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={8}>
                <Form.Item name="mucTonToiThieu" label={`Định mức tồn tối thiểu (${baseUnitName})`}>
                  <QtyInput placeholder="Không đặt" aria-label="Định mức tồn tối thiểu" />
                </Form.Item>
              </Col>
              <Col xs={12} md={8}>
                <Form.Item name="mucTonToiDa" label={`Định mức tồn tối đa (${baseUnitName})`}>
                  <QtyInput placeholder="Không đặt" aria-label="Định mức tồn tối đa" />
                </Form.Item>
              </Col>
            </Row>
          </>
        )}

        <Divider titlePlacement="start">Khác</Divider>
        <Row gutter={16}>
          <Col xs={12} md={8}>
            <Form.Item
              name="thueSuatGTGT"
              label="Thuế suất GTGT"
              extra="Chỉ dùng khi kê khai khấu trừ (cửa hàng đang là hộ kinh doanh)"
            >
              <Select
                allowClear
                placeholder="Không áp dụng"
                options={[0, 5, 8, 10].map((v) => ({ value: v, label: `${v}%` }))}
              />
            </Form.Item>
          </Col>
          <Col xs={12} md={8}>
            <Form.Item
              name="dangKinhDoanh"
              label="Đang kinh doanh"
              valuePropName="checked"
              extra="Tắt: ẩn khỏi màn hình bán hàng"
            >
              <Switch />
            </Form.Item>
          </Col>
          <Col span={24}>
            <Form.Item name="moTa" label="Mô tả">
              <Input.TextArea rows={3} maxLength={2000} showCount />
            </Form.Item>
          </Col>
        </Row>
        {sanPham && sanPham.loaiDuLieu === 'MO_PHONG' ? (
          <BrandTag tone="orange">Hàng hóa thuộc dữ liệu mô phỏng</BrandTag>
        ) : null}
      </Form>
    </Drawer>
  )
}
