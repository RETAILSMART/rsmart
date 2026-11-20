import { describe, expect, it } from 'vitest'
import { BRAND, TEXT_PAIRS } from './brand.ts'
import { WCAG_AA_TEXT, contrastRatio } from './contrast.ts'

describe('tương phản màu thương hiệu (WCAG AA)', () => {
  it('công thức đúng với giá trị chuẩn', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5)
    expect(() => contrastRatio('green', '#FFFFFF')).toThrow()
  })

  it.each(TEXT_PAIRS)('$name ≥ 4.5:1', ({ fg, bg }) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(WCAG_AA_TEXT)
  })

  it('màu đã duyệt không bị đổi ngoài ý muốn', () => {
    expect(BRAND.green).toBe('#15803D')
    expect(BRAND.orange).toBe('#C2410C')
    expect(contrastRatio(BRAND.orangeBright, BRAND.surface)).toBeLessThan(WCAG_AA_TEXT) // nhắc: cam sáng không dùng cho chữ
  })
})
