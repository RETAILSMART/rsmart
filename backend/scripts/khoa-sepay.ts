/**
 * Bật / tắt SePay (tự xác nhận tiền chuyển khoản) trên máy này: lưu API token SePay vào backend/.env.local (quyền 600).
 *
 *   npm run sepay:khoa                  # dán API token (ẩn ký tự) → bật hỏi định kỳ; khởi động lại máy chủ để áp dụng
 *   npm run sepay:khoa -- --webhook     # thêm khóa webhook ngẫu nhiên (chỉ dùng khi máy chủ có HTTPS — thường là VPS)
 *   npm run sepay:khoa -- --tat         # xóa khóa → tắt
 *
 * Máy chủ VPS (Docker): ./deploy/rsmart.sh sepay. Không in token (CLAUDE.md INV-14).
 */
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { BACKEND_DIR, readEnvFile } from '../src/config.ts'
import { ghiBienMoiTruong, nhapAn } from '../src/envFile.ts'

const FILE = path.join(BACKEND_DIR, '.env.local')
const CHU_THICH = 'Khóa SePay (tự xác nhận tiền chuyển khoản) — KHÔNG commit, KHÔNG chia sẻ'

const tokenSePayHopLe = (t: string): boolean => /^[A-Za-z0-9._\-]{20,300}$/.test(t)

async function main() {
  if (process.argv.includes('--tat')) {
    ghiBienMoiTruong(FILE, { SEPAY_API_TOKEN: null, SEPAY_WEBHOOK_KEY: null }, CHU_THICH)
    console.log('Đã xóa khóa SePay — POS quay lại để thu ngân tự xác nhận. Khởi động lại máy chủ để áp dụng.')
    return
  }
  if (!process.stdin.isTTY) throw new Error('Cần chạy trong cửa sổ dòng lệnh để dán token (ẩn ký tự).')
  const token = (await nhapAn('Dán API token SePay (my.sepay.vn → Cấu hình Công ty → API Access): ')).trim()
  if (!tokenSePayHopLe(token))
    throw new Error('Token không đúng dạng — dán lại nguyên token (một dòng, không khoảng trắng).')
  const webhook = process.argv.includes('--webhook')
  const khoaWebhook = webhook
    ? (readEnvFile(FILE).SEPAY_WEBHOOK_KEY ?? randomBytes(24).toString('hex'))
    : (readEnvFile(FILE).SEPAY_WEBHOOK_KEY ?? null)
  ghiBienMoiTruong(FILE, { SEPAY_API_TOKEN: token, SEPAY_WEBHOOK_KEY: khoaWebhook }, CHU_THICH)
  console.log('Đã lưu token SePay vào backend/.env.local (quyền 600). Khởi động lại máy chủ để bật.')
  console.log(
    'Kiểm tra: Thiết lập › Cửa hàng → "Tự xác nhận tiền về (SePay): đang bật"; tài khoản nhận tiền phải trùng tài khoản đã liên kết trên SePay.',
  )
  if (webhook && khoaWebhook)
    console.log(
      `\nWebhook (chỉ khi máy chủ có HTTPS): my.sepay.vn → Tích hợp WebHooks → Thêm\n  URL: https://<tên-miền>/api/v1/sepay/webhook · Chứng thực: API Key · Kiểu nội dung: JSON\n  API Key (chỉ hiện lần này, dán vào SePay): ${khoaWebhook}`,
    )
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'Lỗi.')
  process.exitCode = 1
})
