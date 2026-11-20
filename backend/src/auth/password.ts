/**
 * Băm mật khẩu argon2id (khớp mô tả field Nguoi_dung.matKhauHash trong DATA_MODEL). Tham số mặc định của @node-rs/argon2
 * (m = 19 MiB, t = 2, p = 1) đạt mức tối thiểu OWASP. Đăng ký vào tầng nghiệp vụ dùng chung bằng setPasswordHasher.
 */
import { hash, verify } from '@node-rs/argon2'
import type { PasswordHasher } from '../../../frontend/src/nghiep-vu/services/password.ts'

export const argon2Hasher: PasswordHasher = {
  hash: (matKhau) => hash(matKhau), // mặc định của @node-rs/argon2 là argon2id
  async verify(matKhauHash, matKhau) {
    if (!matKhauHash.startsWith('$argon2')) return false // hash demo/khác loại không bao giờ được chấp nhận ở backend
    try {
      return await verify(matKhauHash, matKhau)
    } catch {
      return false
    }
  },
}
