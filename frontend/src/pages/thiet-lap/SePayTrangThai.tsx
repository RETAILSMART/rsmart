/**
 * Thiết lập › Cửa hàng — trạng thái "Tự xác nhận tiền về (SePay)" dưới tài khoản nhận tiền VietQR. Chỉ hiển thị trạng
 * thái; khóa SePay chỉ nhập trên máy chủ bằng lệnh nhập ẩn (không bao giờ qua giao diện / tin nhắn).
 */
import { Alert, Typography } from 'antd'
import { useTrangThaiSePay } from '../../api/sepay.ts'
import { formatInstant } from '../../domain/date.ts'

export function SePayTrangThai({ soTaiKhoanDangNhap }: { soTaiKhoanDangNhap: string | null }) {
  const s = useTrangThaiSePay({ refetchMs: 30_000 }).data
  if (!s) return null
  if (!s.bat)
    return (
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="Tự xác nhận tiền về (SePay): chưa bật"
        description={
          <>
            Liên kết tài khoản này trên my.sepay.vn → tạo API token (Cấu hình Công ty › API Access) → trên máy
            chủ chạy <Typography.Text code>npm run sepay:khoa</Typography.Text> (máy tại quầy) hoặc{' '}
            <Typography.Text code>./deploy/rsmart.sh sepay</Typography.Text> (VPS). Không dán khóa vào màn
            hình hay tin nhắn.
          </>
        }
      />
    )
  const cheDo = [s.hoiDinhKy ? 'hỏi định kỳ' : null, s.webhook ? 'webhook' : null].filter(Boolean).join(' + ')
  const lechTaiKhoan = !!soTaiKhoanDangNhap && !!s.soTaiKhoan && soTaiKhoanDangNhap !== s.soTaiKhoan
  const dong = [
    `Tài khoản theo dõi: ${s.soTaiKhoan ?? 'chưa khai'}`,
    s.lanDongBoCuoi ? `Đồng bộ lần cuối: ${formatInstant(s.lanDongBoCuoi)}` : null,
    s.lanWebhookCuoi ? `Webhook lần cuối: ${formatInstant(s.lanWebhookCuoi)}` : null,
    s.giaoDichMoiNhat ? `Tiền vào gần nhất: ${formatInstant(s.giaoDichMoiNhat)}` : null,
    `Giao dịch tiền vào đang giữ (3 ngày): ${s.soGiaoDich}`,
  ].filter(Boolean)
  return (
    <Alert
      type={s.loiCuoi || lechTaiKhoan ? 'warning' : 'success'}
      showIcon
      style={{ marginBottom: 16 }}
      aria-label="Trạng thái SePay"
      title={`Tự xác nhận tiền về (SePay): đang bật — ${cheDo}`}
      description={
        <>
          {s.loiCuoi ? <div style={{ fontWeight: 600 }}>{s.loiCuoi}</div> : null}
          {lechTaiKhoan ? (
            <div style={{ fontWeight: 600 }}>
              Số tài khoản đang nhập khác tài khoản đã lưu — bấm Lưu để SePay theo dõi tài khoản mới.
            </div>
          ) : null}
          {dong.map((d) => (
            <div key={d}>{d}</div>
          ))}
          <div>
            POS tự báo khi tiền mang mã RSM về; máy chủ tự đối soát phiếu thu chuyển khoản. Tài khoản phải
            trùng tài khoản đã liên kết trên SePay.
          </div>
        </>
      }
    />
  )
}
