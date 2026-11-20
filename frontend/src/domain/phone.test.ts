import { describe, expect, it } from 'vitest'
import { normalizePhone, phoneError } from './phone.ts'

describe('số điện thoại (DMC-20)', () => {
  it('chuẩn hóa: bỏ khoảng trắng và dấu chấm; rỗng → null', () => {
    expect(normalizePhone(' 0236 3888.999 ')).toBe('02363888999')
    expect(normalizePhone('   ')).toBeNull()
    expect(normalizePhone(null)).toBeNull()
  })

  it.each([
    ['0905111222', 'DI_DONG', null],
    ['0905111222', 'LIEN_HE', null],
    ['02363888999', 'LIEN_HE', null], // máy bàn Đà Nẵng 11 số
    ['02363888999', 'DI_DONG', 'SĐT gồm 10 chữ số, bắt đầu bằng 0'], // khách hàng giữ 10 số
    ['09051112223', 'LIEN_HE', 'SĐT di động 10 số, hoặc máy bàn 11 số bắt đầu 02'], // 11 số không phải máy bàn
    ['905111222', 'LIEN_HE', 'SĐT di động 10 số, hoặc máy bàn 11 số bắt đầu 02'],
    ['0905-111-222', 'DI_DONG', 'SĐT gồm 10 chữ số, bắt đầu bằng 0'],
  ] as const)('%s (%s) → %s', (sdt, loai, err) => {
    expect(phoneError(sdt, loai)).toBe(err)
  })
})
