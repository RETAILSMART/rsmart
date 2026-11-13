import { describe, expect, it } from 'vitest'
import { BRAND } from './brand.ts'
import { WCAG_AA_TEXT, contrastRatio } from './contrast.ts'
import { appTheme, ctaTheme } from './theme.ts'

const TEXT_TOKENS = [
  'colorText',
  'colorTextSecondary',
  'colorTextTertiary',
  'colorTextDescription',
  'colorTextPlaceholder',
  'colorLink',
] as const

describe('theme Ant Design', () => {
  it.each(TEXT_TOKENS)('%s đạt ≥ 4.5:1 trên nền trắng và nền trang', (token) => {
    const color = appTheme.token?.[token]
    expect(typeof color, `${token} phải được đặt tường minh`).toBe('string')
    expect(contrastRatio(color as string, BRAND.surface)).toBeGreaterThanOrEqual(WCAG_AA_TEXT)
    expect(contrastRatio(color as string, BRAND.bgLayout)).toBeGreaterThanOrEqual(WCAG_AA_TEXT)
  })

  it('màu chính/nhấn đúng bộ màu đã duyệt', () => {
    expect(appTheme.token?.colorPrimary).toBe(BRAND.green)
    expect(ctaTheme.token?.colorPrimary).toBe(BRAND.orange)
  })
})
