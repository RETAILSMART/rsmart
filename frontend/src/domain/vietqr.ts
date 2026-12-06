/**
 * VietQR động (chuẩn EMVCo Merchant-Presented QR, hồ sơ NAPAS "QRIBFTTA" — chuyển nhanh đến tài khoản): mã QR mang sẵn
 * ngân hàng, số tài khoản, SỐ TIỀN và NỘI DUNG; khách quét bằng ứng dụng ngân hàng bất kỳ. Sinh hoàn toàn trên máy (không
 * gọi mạng) → dùng được cả khi POS mất mạng. Xác nhận tiền về: SePay (máy chủ, nếu bật — api/sepay.ts) hoặc thu ngân.
 */
import { normalizeVi } from './text.ts'

/** Ngân hàng phổ biến (mã BIN NAPAS 6 số). Ngân hàng khác: nhập mã BIN — chuyển thử 1.000đ trước khi dùng. */
export const NGAN_HANG: ReadonlyArray<{ bin: string; ten: string }> = [
  { bin: '970436', ten: 'Vietcombank' },
  { bin: '970415', ten: 'VietinBank' },
  { bin: '970418', ten: 'BIDV' },
  { bin: '970405', ten: 'Agribank' },
  { bin: '970407', ten: 'Techcombank' },
  { bin: '970422', ten: 'MB Bank' },
  { bin: '970416', ten: 'ACB' },
  { bin: '970432', ten: 'VPBank' },
  { bin: '970403', ten: 'Sacombank' },
  { bin: '970423', ten: 'TPBank' },
  { bin: '970441', ten: 'VIB' },
  { bin: '970443', ten: 'SHB' },
  { bin: '970437', ten: 'HDBank' },
  { bin: '970448', ten: 'OCB' },
  { bin: '970426', ten: 'MSB' },
  { bin: '970440', ten: 'SeABank' },
  { bin: '970431', ten: 'Eximbank' },
  { bin: '970449', ten: 'LPBank' },
]

export const tenNganHang = (bin: string) => NGAN_HANG.find((n) => n.bin === bin)?.ten ?? `Mã ${bin}`

/** CRC-16/CCITT-FALSE (đa thức 0x1021, khởi tạo 0xFFFF) — EMVCo QR trường 63. */
export function crc16(s: string): string {
  let crc = 0xffff
  for (const b of new TextEncoder().encode(s)) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

const tlv = (id: string, value: string) => {
  if (value.length > 99) throw new Error(`Trường ${id} dài quá 99 ký tự`)
  return `${id}${String(value.length).padStart(2, '0')}${value}`
}

/** Nội dung chuyển khoản: chữ không dấu, số, khoảng trắng; tối đa 25 ký tự (ngân hàng cắt / từ chối ký tự khác). */
export function noiDungChuyenKhoan(s: string): string {
  return normalizeVi(s)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 25)
}

/** Tên chủ tài khoản như trên ứng dụng ngân hàng: in hoa không dấu ("Nguyễn Văn A" → "NGUYEN VAN A"). */
export const tenChuTaiKhoanChuan = (s: string) =>
  normalizeVi(s.replace(/đ/g, 'd').replace(/Đ/g, 'D'))
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

export interface VietQrInput {
  maNganHang: string
  soTaiKhoan: string
  /** VND nguyên > 0. */
  soTien: number
  noiDung: string
}

export function vietQrPayload(o: VietQrInput): string {
  if (!/^\d{6}$/.test(o.maNganHang)) throw new Error('Mã ngân hàng (BIN) gồm 6 số')
  if (!/^\d{6,19}$/.test(o.soTaiKhoan)) throw new Error('Số tài khoản 6–19 chữ số')
  if (!Number.isInteger(o.soTien) || o.soTien <= 0) throw new Error('Số tiền là số nguyên > 0')
  const noiDung = noiDungChuyenKhoan(o.noiDung)
  const nguoiNhan = tlv('00', o.maNganHang) + tlv('01', o.soTaiKhoan)
  const body =
    tlv('00', '01') + // phiên bản định dạng
    tlv('01', '12') + // QR động (dùng một lần, có số tiền)
    tlv('38', tlv('00', 'A000000727') + tlv('01', nguoiNhan) + tlv('02', 'QRIBFTTA')) +
    tlv('53', '704') + // VND
    tlv('54', String(o.soTien)) +
    tlv('58', 'VN') +
    (noiDung ? tlv('62', tlv('08', noiDung)) : '') +
    '6304'
  return body + crc16(body)
}

/** Đọc ngược chuỗi TLV một cấp (kiểm tra / hiển thị). */
export function docTlv(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  let i = 0
  while (i < s.length) {
    const id = s.slice(i, i + 2)
    const len = Number(s.slice(i + 2, i + 4))
    out[id] = s.slice(i + 4, i + 4 + len)
    i += 4 + len
  }
  return out
}
