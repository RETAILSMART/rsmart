import { describe, expect, it } from 'vitest'
import { MAT_KHAU_TOI_DA, generateTemporaryPassword, passwordError } from './password.ts'

describe('luật mật khẩu', () => {
  it.each([
    ['ngan', 'Tối thiểu 8 ký tự'],
    ['x'.repeat(MAT_KHAU_TOI_DA + 1), 'Tối đa 128 ký tự'],
    [' co-khoang-trang', 'Không bắt đầu hoặc kết thúc bằng khoảng trắng'],
    ['co-khoang-trang ', 'Không bắt đầu hoặc kết thúc bằng khoảng trắng'],
    ['aaaaaaaaaa', 'Mật khẩu quá dễ đoán'],
    ['12345678xyz', 'Mật khẩu quá dễ đoán'],
    ['ABCDEFGH-2026', 'Mật khẩu quá dễ đoán'],
  ])('%s → %s', (mk, err) => {
    expect(passwordError(mk)).toBe(err)
  })

  it('không được chứa tên đăng nhập (không phân biệt hoa thường)', () => {
    expect(passwordError('Thu_Ngan_1-moi', 'thu_ngan_1')).toBe('Không được chứa tên đăng nhập')
    expect(passwordError('Thu_Ngan_1-moi', 'quan_ly')).toBeNull()
  })

  it('mật khẩu hợp lệ → null', () => {
    expect(passwordError('Moi-that-2026', 'thu_ngan_1')).toBeNull()
  })
})

describe('mật khẩu tạm ngẫu nhiên', () => {
  it('dạng xxxxx-xxxxx, không có ký tự dễ nhầm, luôn hợp lệ theo luật', () => {
    for (let i = 0; i < 200; i++) {
      const mk = generateTemporaryPassword()
      expect(mk).toMatch(/^[a-zA-Z2-9]{5}-[a-zA-Z2-9]{5}$/)
      expect(mk).not.toMatch(/[01lIO]/)
      expect(passwordError(mk, 'thu_kho')).toBeNull()
    }
  })

  it('bỏ byte vượt ngưỡng để mọi ký tự đồng xác suất (byte 255 bị loại)', () => {
    let call = 0
    const fake = (n: number) => {
      call += 1
      // lượt 1: toàn byte 255 (bị loại hết), lượt 2: 0,1,2… → "abcde-fghjk"
      return call === 1 ? new Uint8Array(n).fill(255) : Uint8Array.from({ length: n }, (_, i) => i)
    }
    expect(generateTemporaryPassword(fake)).toBe('abcde-fghjk')
    expect(call).toBe(2)
  })
})
