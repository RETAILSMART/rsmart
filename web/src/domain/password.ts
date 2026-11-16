/** Luật mật khẩu — dùng chung cho form giao diện và máy chủ (đặt mật khẩu tạm, đổi mật khẩu). */
export const MAT_KHAU_TOI_THIEU = 8
export const MAT_KHAU_TOI_DA = 128

/** Lỗi của một mật khẩu mới (null = hợp lệ). Không ghi log, không trả lại mật khẩu trong thông báo. */
export function passwordError(matKhau: string, tenDangNhap?: string): string | null {
  if (matKhau.length < MAT_KHAU_TOI_THIEU) return `Tối thiểu ${MAT_KHAU_TOI_THIEU} ký tự`
  if (matKhau.length > MAT_KHAU_TOI_DA) return `Tối đa ${MAT_KHAU_TOI_DA} ký tự`
  if (matKhau.trim() !== matKhau) return 'Không bắt đầu hoặc kết thúc bằng khoảng trắng'
  if (tenDangNhap && matKhau.toLowerCase().includes(tenDangNhap.toLowerCase()))
    return 'Không được chứa tên đăng nhập'
  if (/^(.)\1+$/.test(matKhau) || /^(0123456789|12345678|123456789|abcdefgh)/i.test(matKhau))
    return 'Mật khẩu quá dễ đoán'
  return null
}

/** Bảng ký tự mật khẩu tạm: bỏ ký tự dễ đọc nhầm khi đọc cho nhân viên (0/O, 1/l/I). */
const TAM_KY_TU = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/**
 * Mật khẩu tạm ngẫu nhiên 10 ký tự, dạng "xxxxx-xxxxx" cho dễ đọc. `randomInts` mặc định là crypto.getRandomValues
 * (tham số để test). Lấy mẫu loại bỏ (rejection sampling) để mọi ký tự đồng xác suất.
 */
export function generateTemporaryPassword(
  randomInts: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const limit = 256 - (256 % TAM_KY_TU.length)
  const out: string[] = []
  while (out.length < 10) {
    for (const b of randomInts(16)) {
      if (b < limit && out.length < 10) out.push(TAM_KY_TU[b % TAM_KY_TU.length] as string)
    }
  }
  return `${out.slice(0, 5).join('')}-${out.slice(5).join('')}`
}
