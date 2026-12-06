import { Alert, App, Button, Flex, Input, Modal, QRCode, Segmented, Spin, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useCuaHangHienTai } from '../../api/hooks.ts'
import { useTienVeSePay, useTrangThaiSePay } from '../../api/sepay.ts'
import type { HoaDonBody, PhuongThucThanhToan, TienVeSePay } from '../../api/types.ts'
import { BRAND } from '../../app/brand.ts'
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import { MoneyInput } from '../../components/form/MoneyInput.tsx'
import { vnTimeOfDay } from '../../domain/date.ts'
import { cashSuggestions } from '../../domain/invoice.ts'
import { formatVnd } from '../../domain/money.ts'
import { noiDungChuyenKhoan, tenNganHang, vietQrPayload } from '../../domain/vietqr.ts'

type Mode = PhuongThucThanhToan | 'KET_HOP'

/** Tiền đã về qua SePay (đủ hoặc thừa) → cho hoàn tất không cần hỏi lại. */
const daNhanTien = (t: TienVeSePay | undefined) => t?.trangThai === 'DU' || t?.trangThai === 'THUA'

/** Ô trạng thái tiền về (SePay) dưới mã VietQR. */
function TienVe({ q, canTra }: { q: ReturnType<typeof useTienVeSePay>; canTra: number }) {
  const t = q.data
  if (!t) {
    if (q.isError)
      return (
        <Alert
          type="warning"
          showIcon
          title="Chưa kiểm được tiền về qua SePay"
          description={`${q.error instanceof Error ? q.error.message : 'Lỗi'} — thu ngân tự kiểm tra thông báo ngân hàng.`}
        />
      )
    return null
  }
  const luc = t.thoiDiem ? ` lúc ${vnTimeOfDay(t.thoiDiem).slice(0, 5)}` : ''
  const nh = t.nganHang ? ` · ${t.nganHang}` : ''
  switch (t.trangThai) {
    case 'DU':
      return (
        <Alert
          type="success"
          showIcon
          role="status"
          title={`Đã nhận đủ ${formatVnd(t.soTienDaNhan)}${luc}${nh} (SePay)`}
          description="Bấm Enter để hoàn tất và in hóa đơn."
        />
      )
    case 'THUA':
      return (
        <Alert
          type="warning"
          showIcon
          role="status"
          title={`Đã nhận ${formatVnd(t.soTienDaNhan)}${luc} — khách chuyển THỪA ${formatVnd(t.soTienDaNhan - canTra)}`}
          description="Trả lại khách phần thừa, rồi bấm Enter để hoàn tất."
        />
      )
    case 'THIEU':
      return (
        <Alert
          type="warning"
          showIcon
          role="status"
          title={`Mới nhận ${formatVnd(t.soTienDaNhan)}${luc} — còn THIẾU ${formatVnd(canTra - t.soTienDaNhan)}`}
          description="Chờ khách chuyển thêm (cùng mã), hoặc thu phần thiếu bằng tiền mặt (Kết hợp)."
        />
      )
    case 'CHUA_THAY':
      return (
        <Alert
          type="info"
          showIcon
          icon={<Spin size="small" />}
          role="status"
          title="Đang chờ tiền về…"
          description="Máy tự kiểm tài khoản qua SePay mỗi 3 giây — tiền về sẽ báo xanh ở đây."
        />
      )
    default:
      return null
  }
}

/**
 * Thanh toán (F9): tiền mặt (gợi ý mệnh giá, tiền thừa), chuyển khoản (VietQR động theo số tiền khi cửa hàng đã khai tài
 * khoản nhận tiền — Thiết lập › Cửa hàng; chưa khai: QR minh họa), thẻ, ví, hoặc kết hợp tiền mặt + 1 phương thức khác.
 * Enter = xác nhận khi hợp lệ.
 */
function PaymentBody({
  total,
  maThamChieu,
  loading,
  offline = false,
  onCancel,
  onConfirm,
}: {
  total: number
  /** Đang mất mạng: hóa đơn lưu trên máy, tự gửi khi có mạng; thẻ / chuyển khoản do thu ngân tự xác nhận. */
  offline?: boolean
  /** Mã tham chiếu hiển thị trong QR minh họa (idempotencyKey của tab). */
  maThamChieu: string
  loading: boolean
  onCancel: () => void
  onConfirm: (thanhToan: HoaDonBody['thanhToan'], tienKhachDua: number | null) => void
}) {
  // Thân cửa sổ bị hủy khi đóng (destroyOnHidden) → mỗi lần mở lại khởi tạo lại từ số tiền mới
  const [mode, setMode] = useState<Mode>('TIEN_MAT')
  const [khachDua, setKhachDua] = useState<number | null>(total)
  const [cashPart, setCashPart] = useState<number | null>(0)
  const [other, setOther] = useState<Exclude<PhuongThucThanhToan, 'TIEN_MAT'>>('CHUYEN_KHOAN')
  const [maGiaoDich, setMaGiaoDich] = useState('')
  // VietQR: sinh trên máy (không cần mạng); thông tin tài khoản nằm trong bản sao dữ liệu POS khi mất mạng
  const tk = useCuaHangHienTai().data?.taiKhoanNhanTien ?? null
  const noiDung = noiDungChuyenKhoan(`RSM ${maThamChieu}`)
  const { modal } = App.useApp()
  const nutHoanTat = useRef<HTMLButtonElement>(null)
  // SePay: máy chủ bật → tự kiểm tiền mang mã "RSM xxxxxxxx" đã về chưa (mất mạng → thu ngân tự kiểm như cũ)
  const sePay = useTrangThaiSePay({ enabled: !offline }).data
  const maRsm = maThamChieu.toUpperCase()

  const cash = mode === 'TIEN_MAT' ? total : mode === 'KET_HOP' ? Math.min(cashPart ?? 0, total) : 0
  const nonCashMethod: PhuongThucThanhToan | null =
    mode === 'TIEN_MAT' ? null : mode === 'KET_HOP' ? other : mode
  const nonCash = total - cash
  const tendered = cash > 0 ? (mode === 'TIEN_MAT' ? (khachDua ?? 0) : (khachDua ?? cash)) : 0
  const change = cash > 0 ? tendered - cash : 0
  const valid =
    total > 0 && (cash === 0 || tendered >= cash) && (mode !== 'KET_HOP' || (cash > 0 && nonCash > 0))
  const theoDoiSePay =
    !offline &&
    !!sePay?.bat &&
    !!tk &&
    nonCashMethod === 'CHUYEN_KHOAN' &&
    nonCash > 0 &&
    /^[0-9A-F]{8}$/.test(maRsm)
  const tienVe = useTienVeSePay(maRsm, nonCash, theoDoiSePay)
  const daNhan = theoDoiSePay && daNhanTien(tienVe.data)
  // Tiền về đủ → đưa con trỏ vào nút Hoàn tất (Enter = in hóa đơn)
  useEffect(() => {
    if (daNhan) nutHoanTat.current?.focus()
  }, [daNhan])

  const confirm = () => {
    if (!valid || loading) return
    if (theoDoiSePay && !daNhan) {
      modal.confirm({
        title: 'SePay chưa thấy đủ tiền về',
        content:
          'Chỉ hoàn tất khi bạn đã tự thấy tiền về tài khoản (thông báo ngân hàng) — ngân hàng đôi khi báo chậm vài phút.',
        okText: 'Đã thấy tiền — hoàn tất',
        cancelText: 'Chờ thêm',
        onOk: hoanTat,
      })
      return
    }
    hoanTat()
  }

  const hoanTat = () => {
    const tt: HoaDonBody['thanhToan'] = []
    if (cash > 0) tt.push({ phuongThuc: 'TIEN_MAT', soTien: cash, maGiaoDich: null })
    if (nonCash > 0 && nonCashMethod)
      tt.push({
        phuongThuc: nonCashMethod,
        soTien: nonCash,
        // Chuyển khoản VietQR: mặc định lưu nội dung chuyển khoản → đối chiếu sao kê ngân hàng
        maGiaoDich: maGiaoDich.trim() || (nonCashMethod === 'CHUYEN_KHOAN' && tk ? noiDung : null),
      })
    onConfirm(tt, cash > 0 ? tendered : null)
  }

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault()
          confirm()
        }
      }}
    >
      <Flex vertical gap={16}>
        {offline ? (
          <Alert
            type="warning"
            showIcon
            title="Đang mất mạng — bán offline"
            description="Hóa đơn lưu trên máy (mã tạm) và tự gửi khi có mạng lại. Chuyển khoản / thẻ: thu ngân tự kiểm tra đã nhận đủ tiền trước khi hoàn tất."
          />
        ) : null}
        <Segmented<Mode>
          block
          value={mode}
          onChange={(m) => {
            setMode(m)
            if (m === 'KET_HOP') {
              setCashPart(Math.floor(total / 2 / 1000) * 1000 || Math.min(total, 1000))
              setKhachDua(null)
            } else setKhachDua(total)
          }}
          options={[
            { value: 'TIEN_MAT', label: 'Tiền mặt' },
            { value: 'CHUYEN_KHOAN', label: 'Chuyển khoản' },
            { value: 'THE', label: 'Thẻ' },
            { value: 'VI_DIEN_TU', label: 'Ví' },
            { value: 'KET_HOP', label: 'Kết hợp' },
          ]}
        />

        {mode === 'KET_HOP' ? (
          <Flex gap={12} wrap>
            <div style={{ flex: 1, minWidth: 200 }}>
              <Typography.Text>Phần tiền mặt</Typography.Text>
              <MoneyInput
                value={cashPart}
                onChange={(v) => setCashPart(v)}
                step={1000}
                aria-label="Phần tiền mặt"
              />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <Typography.Text>Phần còn lại ({formatVnd(nonCash)}) trả bằng</Typography.Text>
              <Segmented
                block
                value={other}
                onChange={(v) => setOther(v as typeof other)}
                options={(['CHUYEN_KHOAN', 'THE', 'VI_DIEN_TU'] as const).map((p) => ({
                  value: p,
                  label: PHUONG_THUC_LABEL[p],
                }))}
              />
            </div>
          </Flex>
        ) : null}

        {cash > 0 ? (
          <div>
            <Typography.Text>Khách đưa (tiền mặt)</Typography.Text>
            <MoneyInput
              autoFocus
              size="large"
              step={1000}
              value={mode === 'TIEN_MAT' ? khachDua : (khachDua ?? cash)}
              onChange={(v) => setKhachDua(v)}
              status={tendered < cash ? 'error' : undefined}
              aria-label="Tiền khách đưa"
            />
            <Flex gap={8} wrap style={{ marginTop: 8 }}>
              {cashSuggestions(cash).map((v) => (
                <Button key={v} size="small" onClick={() => setKhachDua(v)}>
                  {formatVnd(v, { symbol: false })}
                </Button>
              ))}
            </Flex>
            <Typography.Title
              level={4}
              style={{ margin: '12px 0 0', color: change >= 0 ? BRAND.green : BRAND.red }}
            >
              {change >= 0 ? `Tiền thừa trả khách: ${formatVnd(change)}` : `Còn thiếu: ${formatVnd(-change)}`}
            </Typography.Title>
          </div>
        ) : null}

        {nonCashMethod === 'CHUYEN_KHOAN' && nonCash > 0 && tk ? (
          <Flex gap={16} align="center">
            <QRCode
              value={vietQrPayload({
                maNganHang: tk.maNganHang,
                soTaiKhoan: tk.soTaiKhoan,
                soTien: nonCash,
                noiDung,
              })}
              size={168}
              aria-label="Mã VietQR"
              style={{ flex: 'none' }}
            />
            <div>
              <Typography.Text strong style={{ display: 'block', fontSize: 18 }}>
                {formatVnd(nonCash)}
              </Typography.Text>
              <Typography.Text style={{ display: 'block' }}>
                {tenNganHang(tk.maNganHang)} · {tk.soTaiKhoan}
              </Typography.Text>
              <Typography.Text style={{ display: 'block' }}>{tk.tenChuTaiKhoan}</Typography.Text>
              <Typography.Text type="secondary" style={{ display: 'block' }}>
                Nội dung: <b>{noiDung}</b>
              </Typography.Text>
              <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 6 }}>
                {theoDoiSePay
                  ? 'Khách quét bằng app ngân hàng — máy tự báo khi tiền về (SePay).'
                  : 'Khách quét bằng app ngân hàng. Chỉ bấm hoàn tất khi đã thấy tiền về tài khoản (thông báo ngân hàng).'}
              </Typography.Text>
            </div>
          </Flex>
        ) : null}
        {theoDoiSePay ? <TienVe q={tienVe} canTra={nonCash} /> : null}
        {nonCashMethod === 'CHUYEN_KHOAN' && nonCash > 0 && !tk ? (
          <Flex gap={16} align="center">
            <QRCode value={`RSMART-DEMO|${maThamChieu}|${nonCash}`} size={140} />
            <div>
              <Alert
                type="warning"
                showIcon
                title="QR minh họa — KHÔNG phải mã chuyển tiền thật"
                description="Cửa hàng chưa khai tài khoản nhận tiền (Thiết lập › Cửa hàng › Nhận chuyển khoản qua VietQR). Thu ngân xác nhận khi thấy tiền về tài khoản."
              />
              <Typography.Text strong style={{ display: 'block', marginTop: 8 }}>
                Số tiền: {formatVnd(nonCash)}
              </Typography.Text>
            </div>
          </Flex>
        ) : null}

        {nonCashMethod && nonCash > 0 ? (
          <Input
            value={maGiaoDich}
            onChange={(e) => setMaGiaoDich(e.target.value)}
            placeholder={`Mã giao dịch ${PHUONG_THUC_LABEL[nonCashMethod].toLowerCase()} (tùy chọn)`}
            aria-label="Mã giao dịch"
            maxLength={50}
          />
        ) : null}
      </Flex>
      <Flex justify="flex-end" gap={8} style={{ marginTop: 20 }}>
        <Button onClick={onCancel}>Quay lại (Esc)</Button>
        <Button
          ref={nutHoanTat}
          type="primary"
          size="large"
          onClick={confirm}
          disabled={!valid}
          loading={loading}
        >
          Hoàn tất thanh toán (Enter)
        </Button>
      </Flex>
    </div>
  )
}

/**
 * Cửa sổ thanh toán (F9).
 */
export function PaymentModal(props: {
  open: boolean
  total: number
  maThamChieu: string
  loading: boolean
  offline?: boolean
  onCancel: () => void
  onConfirm: (thanhToan: HoaDonBody['thanhToan'], tienKhachDua: number | null) => void
}) {
  return (
    <Modal
      open={props.open}
      title={`Thanh toán — khách cần trả ${formatVnd(props.total)}`}
      onCancel={props.onCancel}
      width={660}
      destroyOnHidden
      footer={null}
    >
      <PaymentBody {...props} />
    </Modal>
  )
}
