import { CheckOutlined, KeyOutlined, LockOutlined, MinusOutlined, PlusOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Drawer,
  Divider,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Row,
  QRCode,
  Select,
  Skeleton,
  Switch,
  Table,
  Tabs,
  Tooltip,
  Typography,
} from 'antd'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SePayTrangThai } from './SePayTrangThai.tsx'
import { ApiError } from '../../api/client.ts'
import {
  useAiDuBao,
  useCauHinh,
  useCuaHangHienTai,
  useDoiPhuongPhapDuBao,
  useDatMatKhauTam,
  useNguoiDungList,
  useSaveNguoiDung,
  useSaveThuongHieu,
  useThuongHieuList,
  useUpdateCauHinh,
  useUpdateMauIn,
  useUpdateCuaHang,
  useVaiTroList,
} from '../../api/hooks.ts'
import {
  type CauHinhBody,
  type CuaHangBody,
  type HoaDon,
  type NguoiDung,
  type NguoiDungBody,
  PHUONG_PHAP_DU_BAO,
  type PhuongPhapDuBao,
  type ThuongHieu,
} from '../../api/types.ts'
import { formatInstant } from '../../domain/date.ts'
import { PHUONG_PHAP_TEN } from '../ai/aiLabels.ts'
import { BRAND } from '../../app/brand.ts'
import { QUYEN_NHOM } from '../../app/labels.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { generateTemporaryPassword, passwordError } from '../../domain/password.ts'
import { normalizePhone, phoneError } from '../../domain/phone.ts'
import { NGAN_HANG, tenChuTaiKhoanChuan, vietQrPayload } from '../../domain/vietqr.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DateText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { HoaDonIn } from '../pos/HoaDonIn.tsx'
import { MAU_IN_MAC_DINH, type MauIn, useMauIn } from '../pos/printSettings.ts'

/** SĐT cửa hàng / nhân viên: di động 10 số hoặc máy bàn 11 số (DMC-20) — cùng luật với máy chủ. */
const phoneRule = {
  validator: (_: unknown, v: string | undefined) => {
    const sdt = normalizePhone(v)
    const err = sdt ? phoneError(sdt, 'LIEN_HE') : null
    return err ? Promise.reject(new Error(err)) : Promise.resolve()
  },
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** Lỗi theo trường từ API → ô nhập tương ứng ("a.b" → ["a", "b"]). */
const fieldData = (e: unknown) =>
  e instanceof ApiError
    ? Object.entries(e.fieldErrors).map(([name, err]) => ({ name: name.split('.') as never, errors: [err] }))
    : []

// ================================================================ Cửa hàng
type CuaHangForm = CuaHangBody & {
  coVietQr?: boolean
  vietQr?: { bin?: string; binKhac?: string; soTaiKhoan?: string; tenChuTaiKhoan?: string }
}

export function CuaHangPage() {
  const { message } = App.useApp()
  const q = useCuaHangHienTai()
  const save = useUpdateCuaHang()
  const [form] = Form.useForm<CuaHangForm>()
  const open24 = Form.useWatch('hoatDong24h', form)
  const coVietQr = Form.useWatch('coVietQr', form)
  const binChon = Form.useWatch(['vietQr', 'bin'], form)
  const binKhac = Form.useWatch(['vietQr', 'binKhac'], form)
  const stk = Form.useWatch(['vietQr', 'soTaiKhoan'], form)
  useEffect(() => {
    if (!q.data) return
    const tk = q.data.taiKhoanNhanTien
    const coTrongDs = !!tk && NGAN_HANG.some((n) => n.bin === tk.maNganHang)
    form.setFieldsValue({
      ...q.data,
      coVietQr: !!tk,
      vietQr: tk
        ? {
            bin: coTrongDs ? tk.maNganHang : 'KHAC',
            binKhac: coTrongDs ? undefined : tk.maNganHang,
            soTaiKhoan: tk.soTaiKhoan,
            tenChuTaiKhoan: tk.tenChuTaiKhoan,
          }
        : undefined,
    })
  }, [q.data, form])
  const binThu = binChon === 'KHAC' ? binKhac : binChon
  const qrThu = (() => {
    try {
      return coVietQr && binThu && stk
        ? vietQrPayload({
            maNganHang: binThu,
            soTaiKhoan: String(stk).replace(/\s/g, ''),
            soTien: 1000,
            noiDung: 'RSM THU',
          })
        : null
    } catch {
      return null
    }
  })()
  const submit = async () => {
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    try {
      await save.mutateAsync({
        tenCuaHang: v.tenCuaHang,
        diaChi: v.diaChi ?? null,
        tinhThanh: v.tinhThanh ?? null,
        soDienThoai: v.soDienThoai ?? null,
        maSoThue: v.maSoThue ?? null,
        hoatDong24h: v.hoatDong24h,
        gioMoCua: v.hoatDong24h ? null : (v.gioMoCua ?? null),
        gioDongCua: v.hoatDong24h ? null : (v.gioDongCua ?? null),
        taiKhoanNhanTien:
          v.coVietQr && v.vietQr
            ? {
                maNganHang: (v.vietQr.bin === 'KHAC' ? v.vietQr.binKhac : v.vietQr.bin) ?? '',
                soTaiKhoan: v.vietQr.soTaiKhoan ?? '',
                tenChuTaiKhoan: v.vietQr.tenChuTaiKhoan ?? '',
              }
            : null,
      })
      message.success('Đã lưu thông tin cửa hàng')
    } catch (e) {
      form.setFields(fieldData(e))
      message.error(errorText(e))
    }
  }
  return (
    <PageContainer
      title="Thông tin cửa hàng"
      description="Tên, địa chỉ, liên hệ in trên hóa đơn; giờ hoạt động."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {!q.data ? (
        <Skeleton active />
      ) : (
        <Card size="small" style={{ maxWidth: 760 }}>
          <Form form={form} layout="vertical" requiredMark="optional" onFinish={() => void submit()}>
            <Row gutter={16}>
              <Col xs={24} md={16}>
                <Form.Item
                  name="tenCuaHang"
                  label="Tên cửa hàng"
                  rules={[{ required: true, min: 2, max: 100, whitespace: true }]}
                >
                  <Input maxLength={100} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="Mã cửa hàng">
                  <Input value={q.data.maCuaHang} disabled />
                </Form.Item>
              </Col>
              <Col xs={24} md={16}>
                <Form.Item name="diaChi" label="Địa chỉ">
                  <Input maxLength={200} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="tinhThanh" label="Tỉnh/thành">
                  <Input maxLength={60} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="soDienThoai" label="Số điện thoại" rules={[phoneRule]}>
                  <Input maxLength={15} inputMode="tel" placeholder="0905 123 456 hoặc 0236 3888 999" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="maSoThue"
                  label="Mã số thuế"
                  rules={[{ pattern: /^\d{10}(-\d{3})?$/, message: 'MST gồm 10 số (chi nhánh: thêm -xxx)' }]}
                  extra="Hộ kinh doanh nộp thuế theo % doanh thu."
                >
                  <Input maxLength={14} />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item name="hoatDong24h" label="Mở cửa 24/7" valuePropName="checked">
                  <Switch />
                </Form.Item>
              </Col>
              {open24 === false ? (
                <>
                  <Col xs={12} md={6}>
                    <Form.Item
                      name="gioMoCua"
                      label="Giờ mở cửa"
                      rules={[{ required: true, pattern: /^([01]\d|2[0-3]):[0-5]\d$/, message: 'HH:mm' }]}
                    >
                      <Input placeholder="06:00" maxLength={5} />
                    </Form.Item>
                  </Col>
                  <Col xs={12} md={6}>
                    <Form.Item
                      name="gioDongCua"
                      label="Giờ đóng cửa"
                      rules={[{ required: true, pattern: /^([01]\d|2[0-3]):[0-5]\d$/, message: 'HH:mm' }]}
                    >
                      <Input placeholder="22:00" maxLength={5} />
                    </Form.Item>
                  </Col>
                </>
              ) : null}
            </Row>
            <Divider style={{ margin: '4px 0 16px' }} />
            <Form.Item
              name="coVietQr"
              label="Nhận chuyển khoản qua VietQR"
              valuePropName="checked"
              extra="Màn thanh toán hiện mã QR đúng số tiền, nội dung = mã tham chiếu hóa đơn; khách quét bằng app ngân hàng bất kỳ. Có SePay (bên dưới): máy tự báo khi tiền về và tự đối soát; chưa có: thu ngân xác nhận khi thấy tiền về."
            >
              <Switch />
            </Form.Item>
            {coVietQr ? (
              <Row gutter={16}>
                <Col xs={24} md={12}>
                  <Form.Item
                    name={['vietQr', 'bin']}
                    label="Ngân hàng"
                    rules={[{ required: true, message: 'Chọn ngân hàng' }]}
                  >
                    <Select
                      showSearch
                      optionFilterProp="label"
                      options={[
                        ...NGAN_HANG.map((n) => ({ value: n.bin, label: `${n.ten} (${n.bin})` })),
                        { value: 'KHAC', label: 'Ngân hàng khác — nhập mã BIN' },
                      ]}
                    />
                  </Form.Item>
                </Col>
                {binChon === 'KHAC' ? (
                  <Col xs={24} md={12}>
                    <Form.Item
                      name={['vietQr', 'binKhac']}
                      label="Mã BIN ngân hàng (6 số)"
                      rules={[
                        {
                          required: true,
                          pattern: /^\d{6}$/,
                          message: 'Mã BIN gồm 6 số (tra trên trang NAPAS / hỏi ngân hàng)',
                        },
                      ]}
                    >
                      <Input maxLength={6} inputMode="numeric" />
                    </Form.Item>
                  </Col>
                ) : null}
                <Col xs={24} md={12}>
                  <Form.Item
                    name={['vietQr', 'soTaiKhoan']}
                    label="Số tài khoản"
                    rules={[{ required: true, pattern: /^\d{6,19}$/, message: 'Số tài khoản 6–19 chữ số' }]}
                    normalize={(v: string) => v.replace(/\s/g, '')}
                  >
                    <Input maxLength={19} inputMode="numeric" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item
                    name={['vietQr', 'tenChuTaiKhoan']}
                    label="Tên chủ tài khoản"
                    rules={[{ required: true, min: 2, max: 50 }]}
                    normalize={(v: string) => tenChuTaiKhoanChuan(v) + (/\s$/.test(v) ? ' ' : '')}
                    extra="In hoa không dấu, đúng như trên app ngân hàng."
                  >
                    <Input maxLength={50} />
                  </Form.Item>
                </Col>
                {qrThu ? (
                  <Col span={24}>
                    <Flex gap={16} align="center" style={{ marginBottom: 16 }}>
                      <QRCode
                        value={qrThu}
                        size={132}
                        bordered={false}
                        aria-label="QR thử 1.000đ"
                        style={{ flex: 'none' }}
                      />
                      <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
                        <b>Kiểm tra trước khi dùng:</b> mở app ngân hàng trên điện thoại, quét mã này — app
                        phải hiện đúng tên chủ tài khoản và số tiền 1.000 ₫. Chuyển thử rồi xem tiền về đúng
                        tài khoản cửa hàng. Sai ngân hàng / số tài khoản thì tiền của khách đi nhầm chỗ.
                      </Typography.Paragraph>
                    </Flex>
                  </Col>
                ) : null}
                <Col span={24}>
                  <SePayTrangThai soTaiKhoanDangNhap={stk ?? null} />
                </Col>
              </Row>
            ) : null}
            <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
              Múi giờ {q.data.muiGio} · tiền tệ {q.data.tienTe} — cố định cho cửa hàng tại Việt Nam.
            </Typography.Paragraph>
            <Button type="primary" htmlType="submit" loading={save.isPending} icon={<CheckOutlined />}>
              Lưu
            </Button>
          </Form>
        </Card>
      )}
    </PageContainer>
  )
}

// ================================================================ Quy tắc kinh doanh
type ViPham = { loai: 'GIA_BAN' | 'KHUYEN_MAI'; ma: string; ten: string; chiTiet: string }

/**
 * Phương pháp dự báo chính của AI-01 (DMC-22 — chủ dự án chốt 17/11/2026): AI chấm điểm các phương pháp trên hóa đơn
 * thật và chỉ BÁO khi một phương pháp đạt điều kiện; quản lý / chủ cửa hàng bật ở đây (máy chủ kiểm lại bảng điểm).
 */
function PhuongPhapDuBaoPanel({
  hienTai,
  ngayDoi,
  nguoiDoi,
}: {
  hienTai: PhuongPhapDuBao
  ngayDoi: string | null
  nguoiDoi: string | null
}) {
  const { message } = App.useApp()
  const { can } = usePermissions()
  const ai = useAiDuBao(null)
  const doi = useDoiPhuongPhapDuBao()
  // key={hienTai} ở chỗ dùng → đổi phương pháp xong panel khởi tạo lại từ giá trị mới
  const [chon, setChon] = useState<PhuongPhapDuBao>(hienTai)
  const bang = ai.data?.bangDiem ?? null
  const dat = (ma: PhuongPhapDuBao) => ma === 'BASELINE_MA14' || Boolean(bang?.datDieuKien.includes(ma))
  const duocSua = can('AI_DUYET')
  const apply = async () => {
    try {
      await doi.mutateAsync({ phuongPhapDuBao: chon })
      message.success(`Đã chọn ${PHUONG_PHAP_TEN[chon]} — AI dùng từ lần chạy tới`)
    } catch (e) {
      message.error(errorText(e))
    }
  }
  return (
    <Flex vertical gap={8} style={{ marginTop: 8 }}>
      <Typography.Text strong>Phương pháp dự báo chính</Typography.Text>
      <Typography.Text type="secondary">
        Đang dùng: {PHUONG_PHAP_TEN[hienTai]}
        {ngayDoi ? ` · đổi lúc ${formatInstant(ngayDoi)}${nguoiDoi ? ` bởi ${nguoiDoi}` : ''}` : ''}
      </Typography.Text>
      {bang ? (
        <Typography.Text type="secondary">
          Bảng điểm trên hóa đơn: {bang.soTuan} tuần đã chấm; đạt điều kiện:{' '}
          {bang.datDieuKien.length ? bang.datDieuKien.map((m) => PHUONG_PHAP_TEN[m]).join(', ') : 'chưa có'}.{' '}
          <Link to="/ai/du-bao">Xem bảng điểm</Link>
        </Typography.Text>
      ) : (
        <Alert
          type="info"
          showIcon
          title="Chưa có bảng điểm: AI chưa chạy trên hóa đơn thật — dự báo chính là trung bình 14 ngày."
        />
      )}
      <Flex gap={8} wrap>
        <Select<PhuongPhapDuBao>
          value={chon}
          onChange={setChon}
          disabled={!duocSua}
          style={{ minWidth: 320, maxWidth: '100%' }}
          aria-label="Phương pháp dự báo"
          options={PHUONG_PHAP_DU_BAO.map((ma) => ({
            value: ma,
            disabled: !dat(ma),
            label: `${PHUONG_PHAP_TEN[ma]}${ma === hienTai ? ' (đang dùng)' : ''}${dat(ma) ? '' : ' — chưa đạt điều kiện'}`,
          }))}
        />
        <Button onClick={() => void apply()} disabled={!duocSua || chon === hienTai} loading={doi.isPending}>
          Áp dụng phương pháp
        </Button>
      </Flex>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Chỉ bật được phương pháp đã thắng trung bình 14 ngày ít nhất 8 tuần trên hóa đơn thật (sai số thấp hơn
        ≥ 5%, lệch ≤ 5%, độ phủ mức cao 0,85–0,95). Có ghi nhật ký; về trung bình 14 ngày bất cứ lúc nào.
        {duocSua ? '' : ' Cần quyền duyệt đề xuất AI.'}
      </Typography.Text>
    </Flex>
  )
}

export function QuyTacKinhDoanhPage() {
  const { message } = App.useApp()
  const q = useCauHinh()
  const save = useUpdateCauHinh()
  const [form] = Form.useForm<CauHinhBody>()
  const [viPham, setViPham] = useState<{ list: ViPham[]; total: number } | null>(null)
  useEffect(() => {
    if (q.data)
      form.setFieldsValue({ quyTacGiamGia: q.data.quyTacGiamGia, tonKho: q.data.tonKho, ai: q.data.ai })
  }, [q.data, form])
  const submit = async () => {
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    setViPham(null)
    try {
      await save.mutateAsync({
        quyTacGiamGia: v.quyTacGiamGia,
        tonKho: {
          soNgayCanhBaoHetHan: v.tonKho.soNgayCanhBaoHetHan,
          soNgayNgungBanTruocHSD: v.tonKho.soNgayNgungBanTruocHSD,
        },
        ai: v.ai,
      })
      message.success('Đã lưu quy tắc kinh doanh — áp dụng ngay cho POS, khuyến mại và AI')
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VI_PHAM_QUY_TAC_MOI') {
        const d = e.details as { viPham: ViPham[]; soViPham: number }
        setViPham({ list: d.viPham, total: d.soViPham })
      } else {
        form.setFields(fieldData(e))
      }
      message.error(errorText(e))
    }
  }
  return (
    <PageContainer
      title="Quy tắc kinh doanh"
      description="Một nguồn duy nhất (Cau_hinh) dùng chung cho POS, thiết lập giá, khuyến mại và AI."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {viPham ? (
        <Alert
          type="error"
          showIcon
          closable={{ onClose: () => setViPham(null) }}
          title={`Chưa lưu: ${viPham.total} giá bán / khuyến mại đang chạy vi phạm quy tắc mới`}
          description={
            <Flex vertical gap={4}>
              <Typography.Text>
                Sửa giá ở <Link to="/hang-hoa/thiet-lap-gia">Thiết lập giá</Link> hoặc tạm dừng khuyến mại
                trước, rồi lưu lại.
              </Typography.Text>
              <ul style={{ margin: 0, paddingInlineStart: 18, maxHeight: 220, overflow: 'auto' }}>
                {viPham.list.map((x) => (
                  <li key={`${x.loai}-${x.ma}`}>
                    {x.loai === 'GIA_BAN' ? (
                      <Link to={`/hang-hoa/${x.ma}`}>{x.ten}</Link>
                    ) : (
                      <Link to={`/khuyen-mai/${x.ma}`}>{x.ten}</Link>
                    )}{' '}
                    — {x.chiTiet}
                  </li>
                ))}
              </ul>
              {viPham.total > viPham.list.length ? (
                <Typography.Text type="secondary">
                  … và {viPham.total - viPham.list.length} mục khác
                </Typography.Text>
              ) : null}
            </Flex>
          }
        />
      ) : null}
      {!q.data ? (
        <Skeleton active />
      ) : (
        <Form form={form} layout="vertical" onFinish={() => void submit()} style={{ maxWidth: 860 }}>
          <Flex vertical gap={16}>
            <Card size="small" title="Giảm giá & biên lãi">
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <Form.Item
                    name={['quyTacGiamGia', 'tranGiamToiDaPhanTram']}
                    label="Trần giảm giá tối đa"
                    rules={[{ required: true, type: 'integer', min: 1, max: 99, message: 'Từ 1 đến 99%' }]}
                    extra="Áp cho khuyến mại và đề xuất giảm giá của AI."
                  >
                    <InputNumber min={1} max={99} precision={0} suffix="%" style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name={['quyTacGiamGia', 'bienLaiGopToiThieuPhanTram']}
                    label={
                      <span>
                        Biên lãi gộp tối thiểu{' '}
                        <Tooltip title="Sàn cứng 5% — không cấu hình thấp hơn (chính sách hệ thống, validator database).">
                          <LockOutlined style={{ color: BRAND.textSecondary }} />
                        </Tooltip>
                      </span>
                    }
                    rules={[
                      {
                        required: true,
                        type: 'integer',
                        min: 5,
                        max: 99,
                        message: 'Từ 5% đến 99% (sàn cứng 5%)',
                      },
                    ]}
                    extra="Giá sau mọi khoản giảm phải còn lãi ít nhất mức này."
                  >
                    <InputNumber min={5} max={99} precision={0} suffix="%" style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name={['quyTacGiamGia', 'donViLamTronGia']}
                    label="Làm tròn giá sau giảm"
                    extra="Làm tròn 0,5 lên; nếu phá sàn biên thì làm tròn lên."
                  >
                    <Radio.Group
                      optionType="button"
                      options={[
                        { value: 100, label: '100 ₫' },
                        { value: 500, label: '500 ₫' },
                        { value: 1000, label: '1.000 ₫' },
                      ]}
                    />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <Form.Item
                    name={['quyTacGiamGia', 'nguongGiamGiaThuNganPhanTram']}
                    label="Ngưỡng giảm tay của thu ngân"
                    rules={[{ required: true, type: 'integer', min: 0, max: 99, message: 'Từ 0 đến 99%' }]}
                    extra="Giảm tay ở POS (trên dòng hoặc cả hóa đơn) vượt mức này cần quản lý. 0 = mọi mức giảm tay cần quản lý."
                  >
                    <InputNumber min={0} max={99} precision={0} suffix="%" style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
              </Row>
            </Card>
            <Card size="small" title="Tồn kho & hạn sử dụng">
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <Form.Item
                    name={['tonKho', 'soNgayCanhBaoHetHan']}
                    label="Cảnh báo sắp hết hạn trước"
                    rules={[
                      { required: true, type: 'integer', min: 1, max: 90, message: 'Từ 1 đến 90 ngày' },
                    ]}
                  >
                    <InputNumber min={1} max={90} precision={0} suffix="ngày" style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name={['tonKho', 'soNgayNgungBanTruocHSD']}
                    label="Ngừng bán trước HSD"
                    rules={[
                      { required: true, type: 'integer', min: 0, max: 30, message: 'Từ 0 đến 30 ngày' },
                    ]}
                    extra="0 = bán tới hết ngày trước HSD."
                  >
                    <InputNumber min={0} max={30} precision={0} suffix="ngày" style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item label="Bán âm kho">
                    <Tooltip title="Cửa hàng luôn chặn bán khi không đủ tồn (giữ sổ kho đúng).">
                      <Switch checked={q.data.tonKho.choPhepBanAm} disabled />
                    </Tooltip>
                  </Form.Item>
                </Col>
              </Row>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Giá vốn: bình quân gia quyền di động (cố định).
              </Typography.Text>
            </Card>
            <Card size="small" title="AI">
              <Form.Item
                name={['ai', 'soGioCanhBaoDuLieuCu']}
                label="Cảnh báo kết quả AI cũ sau"
                rules={[{ required: true, type: 'integer', min: 1, max: 720, message: 'Từ 1 đến 720 giờ' }]}
                extra="AI chạy 02:00 hằng ngày; mặc định 36 giờ."
                style={{ maxWidth: 280 }}
              >
                <InputNumber min={1} max={720} precision={0} suffix="giờ" style={{ width: '100%' }} />
              </Form.Item>
              <PhuongPhapDuBaoPanel
                key={q.data.ai.phuongPhapDuBao ?? 'BASELINE_MA14'}
                hienTai={q.data.ai.phuongPhapDuBao ?? 'BASELINE_MA14'}
                ngayDoi={q.data.ai.ngayDoiPhuongPhap ?? null}
                nguoiDoi={q.data.ai.nguoiDoiPhuongPhap ?? null}
              />
            </Card>
            <Flex gap={8}>
              <Button type="primary" htmlType="submit" loading={save.isPending} icon={<CheckOutlined />}>
                Lưu quy tắc
              </Button>
              <Typography.Text type="secondary" style={{ alignSelf: 'center', fontSize: 12 }}>
                Mọi thay đổi được ghi nhật ký (audit log).
              </Typography.Text>
            </Flex>
          </Flex>
        </Form>
      )}
    </PageContainer>
  )
}

// ================================================================ Người dùng & phân quyền
const TRANG_THAI_ND: Record<NguoiDung['trangThai'], { label: string; tone: 'green' | 'neutral' | 'red' }> = {
  HOAT_DONG: { label: 'Hoạt động', tone: 'green' },
  CHO_KICH_HOAT: { label: 'Chờ kích hoạt', tone: 'neutral' },
  KHOA: { label: 'Đã khóa', tone: 'red' },
}

function NguoiDungDrawer({
  user,
  open,
  onClose,
}: {
  user: NguoiDung | null
  open: boolean
  onClose: () => void
}) {
  const { message } = App.useApp()
  const roles = useVaiTroList()
  const save = useSaveNguoiDung()
  const { taiKhoan } = usePermissions()
  const [form] = Form.useForm<NguoiDungBody>()
  const self = user?.maNguoiDung === taiKhoan?.nguoiDung.maNguoiDung
  const submit = async () => {
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    try {
      await save.mutateAsync({ ma: user?.maNguoiDung, body: { ...v, soDienThoai: v.soDienThoai || null } })
      message.success(
        user
          ? 'Đã lưu người dùng'
          : 'Đã thêm người dùng — bấm "Đặt mật khẩu tạm" để nhân viên đăng nhập được',
      )
      onClose()
    } catch (e) {
      form.setFields(fieldData(e))
      message.error(errorText(e))
    }
  }
  return (
    <Drawer
      open={open}
      title={user ? `Sửa người dùng ${user.maNguoiDung}` : 'Thêm người dùng'}
      onClose={onClose}
      size={460}
      destroyOnHidden
      afterOpenChange={(o) => {
        if (o)
          form.setFieldsValue(
            user ? { ...user } : { trangThai: 'CHO_KICH_HOAT', maVaiTro: 'THU_NGAN', soDienThoai: null },
          )
      }}
      extra={
        <Button type="primary" loading={save.isPending} onClick={() => void submit()}>
          Lưu
        </Button>
      }
    >
      <Form form={form} layout="vertical" requiredMark="optional">
        <Form.Item
          name="tenDangNhap"
          label="Tên đăng nhập"
          rules={[
            {
              required: true,
              pattern: /^[A-Za-z][A-Za-z0-9_.]{2,31}$/,
              message: '3–32 ký tự: chữ không dấu, số, _ hoặc .',
            },
          ]}
        >
          <Input maxLength={32} autoComplete="off" />
        </Form.Item>
        <Form.Item
          name="hoTen"
          label="Họ tên"
          rules={[{ required: true, whitespace: true, min: 2, max: 100 }]}
        >
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item
          name="maVaiTro"
          label="Vai trò"
          rules={[{ required: true }]}
          extra={self ? 'Không tự đổi vai trò của chính mình.' : undefined}
        >
          <Select
            disabled={self}
            options={(roles.data ?? []).map((r) => ({ value: r.maVaiTro, label: r.tenVaiTro }))}
          />
        </Form.Item>
        <Form.Item name="soDienThoai" label="Số điện thoại" rules={[phoneRule]}>
          <Input maxLength={15} inputMode="tel" />
        </Form.Item>
        <Form.Item
          name="trangThai"
          label="Trạng thái"
          extra={self ? 'Không tự khóa tài khoản đang dùng.' : undefined}
        >
          <Radio.Group
            disabled={self}
            options={(['CHO_KICH_HOAT', 'HOAT_DONG', 'KHOA'] as const).map((t) => ({
              value: t,
              label: TRANG_THAI_ND[t].label,
            }))}
          />
        </Form.Item>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
          Mật khẩu tạm đặt ở danh sách người dùng (nút "Đặt mật khẩu tạm"); nhân viên đổi mật khẩu ở lần đăng
          nhập đầu. Thông tin cá nhân nhân viên chỉ người quản lý người dùng xem được.
        </Typography.Paragraph>
      </Form>
    </Drawer>
  )
}

function PermissionMatrix() {
  const roles = useVaiTroList()
  const list = roles.data ?? []
  const rows = QUYEN_NHOM.flatMap((g) => [
    { key: `g-${g.nhom}`, nhom: g.nhom, ma: null as string | null, nhan: g.nhom },
    ...g.quyen.map((x) => ({ key: x.ma, nhom: g.nhom, ma: x.ma as string | null, nhan: x.nhan })),
  ])
  return (
    <Flex vertical gap={8}>
      <Typography.Text type="secondary">
        4 vai trò cố định của cửa hàng (chỉ xem): chủ cửa hàng, quản lý, thu ngân, thủ kho.
      </Typography.Text>
      {roles.isError ? <QueryError error={roles.error} onRetry={() => void roles.refetch()} /> : null}
      <Table
        size="small"
        rowKey="key"
        loading={roles.isPending}
        pagination={false}
        dataSource={rows}
        scroll={{ x: 720 }}
        aria-label="Ma trận phân quyền"
        rowClassName={(r) => (r.ma ? '' : 'rs-row-group')}
        columns={[
          {
            title: 'Quyền',
            dataIndex: 'nhan',
            width: 280,
            onCell: (r) => (r.ma ? {} : { colSpan: list.length + 1 }),
            render: (t: string, r) =>
              r.ma ? <Tooltip title={r.ma}>{t}</Tooltip> : <Typography.Text strong>{t}</Typography.Text>,
          },
          ...list.map((role) => ({
            title: (
              <Flex vertical>
                <span>{role.tenVaiTro}</span>
                {role.laVaiTroHeThong ? (
                  <Typography.Text type="secondary" style={{ fontSize: 11, fontWeight: 400 }}>
                    hệ thống
                  </Typography.Text>
                ) : null}
              </Flex>
            ),
            key: role.maVaiTro,
            align: 'center' as const,
            onCell: (r: (typeof rows)[number]) => (r.ma ? {} : { colSpan: 0 }),
            render: (_v: unknown, r: (typeof rows)[number]) =>
              r.ma === null ? null : role.quyen.includes(r.ma as never) ? (
                <CheckOutlined style={{ color: BRAND.green }} aria-label="Có" />
              ) : (
                <MinusOutlined style={{ color: BRAND.border }} aria-label="Không" />
              ),
          })),
        ]}
      />
    </Flex>
  )
}

/**
 * Chủ cửa hàng đặt mật khẩu tạm cho nhân viên (mới thêm, quên mật khẩu): tài khoản chờ kích hoạt được kích hoạt, mọi phiên
 * cũ của nhân viên mất hiệu lực, nhân viên phải đổi mật khẩu ở lần đăng nhập đầu.
 */
function MatKhauTamModal({ user, onClose }: { user: NguoiDung | null; onClose: () => void }) {
  const { message } = App.useApp()
  const save = useDatMatKhauTam()
  const [form] = Form.useForm<{ matKhauTam: string }>()
  // Mật khẩu gợi ý sinh một lần mỗi lần mở (component được dựng lại theo người dùng — xem key ở NguoiDungPage)
  const [goiY] = useState(generateTemporaryPassword)
  const submit = async () => {
    if (!user) return
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    try {
      await save.mutateAsync({ ma: user.maNguoiDung, body: { matKhauTam: v.matKhauTam } })
      message.success(`Đã đặt mật khẩu tạm cho ${user.hoTen} — nhân viên đăng nhập rồi đổi mật khẩu riêng`)
      onClose()
    } catch (e) {
      form.setFields(fieldData(e))
      if (!(e instanceof ApiError && Object.keys(e.fieldErrors).length)) message.error(errorText(e))
    }
  }
  return (
    <Modal
      open={user !== null}
      title={user ? `Đặt mật khẩu tạm — ${user.hoTen}` : ''}
      okText="Đặt mật khẩu tạm"
      cancelText="Hủy"
      onOk={() => void submit()}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary">
        Đọc hoặc gửi mật khẩu này cho nhân viên. Khi đăng nhập lần đầu, họ phải đặt mật khẩu của riêng mình;
        phiên đăng nhập cũ của họ (nếu có) hết hiệu lực ngay.
        {user?.trangThai === 'CHO_KICH_HOAT' ? ' Tài khoản sẽ được kích hoạt.' : ''}
      </Typography.Paragraph>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ matKhauTam: goiY }}>
        <Form.Item
          name="matKhauTam"
          label="Mật khẩu tạm"
          rules={[
            { required: true, message: 'Nhập mật khẩu tạm' },
            {
              validator: (_, v: string | undefined) => {
                const err = v ? passwordError(v, user?.tenDangNhap) : null
                return err ? Promise.reject(new Error(err)) : Promise.resolve()
              },
            },
          ]}
        >
          <Input
            className="rs-mono"
            autoComplete="off"
            spellCheck={false}
            suffix={
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: 'auto' }}
                onClick={() => form.setFieldsValue({ matKhauTam: generateTemporaryPassword() })}
              >
                Tạo mật khẩu khác
              </Button>
            }
          />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export function NguoiDungPage() {
  const q = useNguoiDungList()
  const { taiKhoan, can } = usePermissions()
  const [editing, setEditing] = useState<NguoiDung | null>(null)
  const [open, setOpen] = useState(false)
  const [tamFor, setTamFor] = useState<NguoiDung | null>(null)
  const [tab, setTab] = useState('nguoi-dung')
  return (
    <PageContainer
      title="Người dùng & phân quyền"
      extra={
        tab === 'nguoi-dung' ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null)
              setOpen(true)
            }}
          >
            Thêm người dùng
          </Button>
        ) : null
      }
    >
      <Card size="small">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'nguoi-dung',
              label: 'Người dùng',
              children: (
                <>
                  {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
                  <Table<NguoiDung>
                    size="small"
                    rowKey="maNguoiDung"
                    loading={q.isPending}
                    dataSource={q.data ?? []}
                    pagination={false}
                    scroll={{ x: 800 }}
                    columns={[
                      {
                        title: 'Mã',
                        dataIndex: 'maNguoiDung',
                        width: 80,
                        render: (m: string) => <span className="rs-mono">{m}</span>,
                      },
                      {
                        title: 'Họ tên',
                        dataIndex: 'hoTen',
                        render: (t: string, r) => (
                          <Button
                            type="link"
                            style={{ padding: 0 }}
                            onClick={() => {
                              setEditing(r)
                              setOpen(true)
                            }}
                          >
                            {t}
                          </Button>
                        ),
                      },
                      {
                        title: 'Tên đăng nhập',
                        dataIndex: 'tenDangNhap',
                        render: (t: string) => <span className="rs-mono">{t}</span>,
                      },
                      { title: 'Vai trò', dataIndex: 'tenVaiTro' },
                      { title: 'SĐT', dataIndex: 'soDienThoai', render: (s: string | null) => s ?? '—' },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'trangThai',
                        render: (t: NguoiDung['trangThai']) => (
                          <BrandTag tone={TRANG_THAI_ND[t].tone}>{TRANG_THAI_ND[t].label}</BrandTag>
                        ),
                      },
                      {
                        title: 'Đăng nhập cuối',
                        dataIndex: 'lanDangNhapCuoi',
                        render: (i: string | null) => <DateText instant={i} />,
                      },
                      ...(can('NGUOI_DUNG_QUAN_LY')
                        ? [
                            {
                              title: 'Mật khẩu',
                              key: 'mat-khau',
                              width: 170,
                              render: (_: unknown, r: NguoiDung) => {
                                const self = r.maNguoiDung === taiKhoan?.nguoiDung.maNguoiDung
                                const why = self
                                  ? 'Đổi mật khẩu của chính bạn trong menu tài khoản'
                                  : r.trangThai === 'KHOA'
                                    ? 'Tài khoản đang khóa — mở khóa trước'
                                    : null
                                const btn = (
                                  <Button
                                    size="small"
                                    icon={<KeyOutlined />}
                                    disabled={why !== null}
                                    onClick={() => setTamFor(r)}
                                    aria-label={`Đặt mật khẩu tạm cho ${r.hoTen}`}
                                  >
                                    Đặt mật khẩu tạm
                                  </Button>
                                )
                                return why ? (
                                  <Tooltip title={why}>
                                    <span>{btn}</span>
                                  </Tooltip>
                                ) : (
                                  btn
                                )
                              },
                            },
                          ]
                        : []),
                    ]}
                  />
                </>
              ),
            },
            { key: 'vai-tro', label: 'Vai trò & ma trận quyền', children: <PermissionMatrix /> },
          ]}
        />
      </Card>
      <NguoiDungDrawer user={editing} open={open} onClose={() => setOpen(false)} />
      <MatKhauTamModal key={tamFor?.maNguoiDung ?? ''} user={tamFor} onClose={() => setTamFor(null)} />
    </PageContainer>
  )
}

// ================================================================ Mẫu in
const SAMPLE: HoaDon = {
  maHoaDon: 'HD000123',
  thoiDiemBan: '2026-11-13T08:15:00.000Z',
  ngayNghiepVu: '2026-11-13',
  maCa: 'CA000001',
  maNguoiBan: 'ND003',
  tenNguoiBan: 'Thu ngân mẫu',
  maKhachHang: null,
  tenKhachHang: 'Khách lẻ',
  soDong: 2,
  tongTienHang: 76_000,
  giamGiaHoaDon: 0,
  tongThanhToan: 71_600,
  phuongThuc: ['TIEN_MAT'],
  trangThai: 'HOAN_THANH',
  coTraHang: false,
  banOffline: false,
  maDatHang: null,
  tienCocTru: 0,
  chiTiet: [
    {
      dong: 1,
      maSKU: 'SP000001',
      tenSanPham: 'Mì gói (hàng mẫu)',
      maDonVi: 'GOI',
      tenDonVi: 'Gói',
      heSoQuyDoi: '1',
      soLuong: '2',
      soLuongQuyDoi: '2',
      donGia: 22_000,
      giamGiaDong: 0,
      khuyenMai: [{ maKhuyenMai: 'KM_MAU', tenKhuyenMai: 'Giảm 10% (mẫu)', soTienGiam: 4_400 }],
      laHangTang: false,
      giamGiaHoaDonPhanBo: 0,
      thanhTien: 39_600,
      lo: [],
      soLuongDaTra: '0',
      daHoan: 0,
    },
    {
      dong: 2,
      maSKU: 'SP000002',
      tenSanPham: 'Nước suối (hàng mẫu)',
      maDonVi: 'CHAI',
      tenDonVi: 'Chai',
      heSoQuyDoi: '1',
      soLuong: '4',
      soLuongQuyDoi: '4',
      donGia: 8_000,
      giamGiaDong: 0,
      khuyenMai: [],
      laHangTang: false,
      giamGiaHoaDonPhanBo: 0,
      thanhTien: 32_000,
      lo: [],
      soLuongDaTra: '0',
      daHoan: 0,
    },
  ],
  khuyenMaiHoaDon: [],
  thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 71_600, maGiaoDich: null }],
  tienKhachDua: 100_000,
  tienThua: 28_400,
  lyDoHuy: null,
  ghiChu: null,
  traHang: [],
}

export function MauInPage() {
  const { message } = App.useApp()
  const cauHinh = useCauHinh()
  const saved = useMauIn()
  const save = useUpdateMauIn()
  // Bản nháp chỉ tạo khi người dùng sửa — trước đó hiện đúng mẫu đang lưu trên máy chủ
  const [edited, setDraft] = useState<MauIn | null>(null)
  const draft = edited ?? saved
  const set = <K extends keyof MauIn>(k: K, v: MauIn[K]) => setDraft({ ...draft, [k]: v })
  return (
    <PageContainer
      title="Mẫu in hóa đơn"
      description="Khổ giấy và nội dung hóa đơn bán lẻ in ở quầy (máy in nhiệt 58/80 mm)."
    >
      {cauHinh.isError ? <QueryError error={cauHinh.error} onRetry={() => void cauHinh.refetch()} /> : null}
      <Alert
        type="info"
        showIcon
        title="Mẫu in dùng chung cho mọi máy bán hàng của cửa hàng"
        description="Lưu trong quy tắc của cửa hàng (Cau_hinh) — thu ngân ở máy nào cũng in cùng một mẫu."
      />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="Tùy chọn">
            <Flex vertical gap={12}>
              <div>
                <Typography.Text strong>Khổ giấy</Typography.Text>
                <div>
                  <Radio.Group
                    optionType="button"
                    value={draft.khoGiay}
                    onChange={(e) => set('khoGiay', e.target.value as MauIn['khoGiay'])}
                    options={[
                      { value: '80', label: '80 mm' },
                      { value: '58', label: '58 mm' },
                    ]}
                  />
                </div>
              </div>
              <Checkbox checked={draft.hienDiaChi} onChange={(e) => set('hienDiaChi', e.target.checked)}>
                In địa chỉ cửa hàng
              </Checkbox>
              <Checkbox
                checked={draft.hienSoDienThoai}
                onChange={(e) => set('hienSoDienThoai', e.target.checked)}
              >
                In số điện thoại
              </Checkbox>
              <Checkbox checked={draft.hienMaSoThue} onChange={(e) => set('hienMaSoThue', e.target.checked)}>
                In mã số thuế
              </Checkbox>
              <div>
                <Typography.Text strong>Lời cảm ơn</Typography.Text>
                <Input
                  maxLength={120}
                  showCount
                  value={draft.loiCamOn}
                  onChange={(e) => set('loiCamOn', e.target.value)}
                  aria-label="Lời cảm ơn"
                />
              </div>
              <div>
                <Typography.Text strong>Ghi chú cuối hóa đơn</Typography.Text>
                <Input.TextArea
                  maxLength={200}
                  showCount
                  rows={2}
                  value={draft.ghiChuCuoi}
                  onChange={(e) => set('ghiChuCuoi', e.target.value)}
                  aria-label="Ghi chú cuối hóa đơn"
                />
              </div>
              <Flex gap={8}>
                <Button
                  type="primary"
                  icon={<CheckOutlined />}
                  loading={save.isPending}
                  disabled={!cauHinh.data || !edited}
                  onClick={() =>
                    void save.mutateAsync(draft).then(
                      () => {
                        setDraft(null)
                        message.success('Đã lưu mẫu in cho cả cửa hàng')
                      },
                      (e: unknown) => message.error(e instanceof Error ? e.message : String(e)),
                    )
                  }
                >
                  Lưu mẫu in
                </Button>
                <Button onClick={() => setDraft(MAU_IN_MAC_DINH)}>Khôi phục mặc định</Button>
              </Flex>
            </Flex>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Xem trước (hóa đơn mẫu)">
            <div style={{ background: BRAND.neutralBg, padding: 16, borderRadius: 8 }}>
              <div style={{ background: '#fff', padding: '12px 0', boxShadow: '0 1px 3px rgba(0,0,0,0.12)' }}>
                <HoaDonIn hd={SAMPLE} mau={draft} />
              </div>
            </div>
          </Card>
        </Col>
      </Row>
    </PageContainer>
  )
}

// ================================================================ Thương hiệu
export function ThuongHieuPage() {
  const { message } = App.useApp()
  const q = useThuongHieuList(true)
  const save = useSaveThuongHieu()
  const [editing, setEditing] = useState<ThuongHieu | null>(null)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [form] = Form.useForm<{ tenThuongHieu: string; laNhanHangRieng: boolean }>()
  const rows = (q.data ?? []).filter(
    (t) => !search || `${t.maThuongHieu} ${t.tenThuongHieu}`.toLowerCase().includes(search.toLowerCase()),
  )
  const submit = async () => {
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    try {
      await save.mutateAsync({
        ma: editing?.maThuongHieu,
        body: { tenThuongHieu: v.tenThuongHieu, laNhanHangRieng: v.laNhanHangRieng },
      })
      message.success(editing ? 'Đã lưu thương hiệu' : 'Đã thêm thương hiệu')
      setOpen(false)
    } catch (e) {
      form.setFields(fieldData(e))
      message.error(errorText(e))
    }
  }
  return (
    <PageContainer
      title="Thương hiệu"
      description="Danh mục thương hiệu dùng khi thêm/sửa hàng hóa và lọc danh sách."
      extra={
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(null)
            setOpen(true)
          }}
        >
          Thêm thương hiệu
        </Button>
      }
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      <Input.Search
        allowClear
        placeholder="Tìm thương hiệu"
        style={{ width: 280 }}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Tìm thương hiệu"
      />
      <Table<ThuongHieu>
        size="small"
        rowKey="maThuongHieu"
        loading={q.isPending}
        dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        columns={[
          {
            title: 'Tên thương hiệu',
            dataIndex: 'tenThuongHieu',
            render: (t: string, r) => (
              <Button
                type="link"
                style={{ padding: 0 }}
                onClick={() => {
                  setEditing(r)
                  setOpen(true)
                }}
              >
                {t}
              </Button>
            ),
          },
          {
            title: 'Mã',
            dataIndex: 'maThuongHieu',
            render: (m: string) => <span className="rs-mono">{m}</span>,
          },
          {
            title: 'Số mặt hàng',
            dataIndex: 'soSanPham',
            align: 'right',
            render: (n: number, r) =>
              n ? <Link to={`/hang-hoa?maThuongHieu=${r.maThuongHieu}`}>{n}</Link> : 0,
          },
          {
            title: 'Nhãn hàng riêng',
            dataIndex: 'laNhanHangRieng',
            render: (b: boolean) => (b ? 'Có' : '—'),
          },
          {
            title: 'Trạng thái',
            dataIndex: 'dangKinhDoanh',
            render: (b: boolean) =>
              b ? <BrandTag tone="green">Đang dùng</BrandTag> : <BrandTag tone="neutral">Ngừng</BrandTag>,
          },
        ]}
      />
      <Drawer
        open={open}
        title={editing ? `Sửa thương hiệu ${editing.maThuongHieu}` : 'Thêm thương hiệu'}
        onClose={() => setOpen(false)}
        size={420}
        destroyOnHidden
        afterOpenChange={(o) => {
          if (o)
            form.setFieldsValue(
              editing
                ? { tenThuongHieu: editing.tenThuongHieu, laNhanHangRieng: editing.laNhanHangRieng }
                : { tenThuongHieu: '', laNhanHangRieng: false },
            )
        }}
        extra={
          <Button type="primary" loading={save.isPending} onClick={() => void submit()}>
            Lưu
          </Button>
        }
      >
        <Form form={form} layout="vertical" requiredMark="optional">
          <Form.Item
            name="tenThuongHieu"
            label="Tên thương hiệu"
            rules={[{ required: true, whitespace: true, min: 2, max: 80 }]}
          >
            <Input maxLength={80} />
          </Form.Item>
          <Form.Item name="laNhanHangRieng" valuePropName="checked">
            <Checkbox>Nhãn hàng riêng của cửa hàng</Checkbox>
          </Form.Item>
          {!editing ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Mã tự sinh từ tên (ví dụ TH_SUA_DA_LAT). Tên không được trùng (không phân biệt dấu, hoa thường).
            </Typography.Text>
          ) : null}
        </Form>
      </Drawer>
    </PageContainer>
  )
}
