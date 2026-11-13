import { Tag } from 'antd'
import type { ReactNode } from 'react'
import { BRAND } from '../app/brand.ts'

export type BrandTone = 'green' | 'orange' | 'red' | 'neutral'

const TONES: Record<BrandTone, { color: string; background: string; borderColor: string }> = {
  green: { color: BRAND.green, background: BRAND.greenBg, borderColor: BRAND.greenBorder },
  orange: { color: BRAND.orange, background: BRAND.orangeBg, borderColor: BRAND.orangeBorder },
  red: { color: BRAND.red, background: BRAND.redBg, borderColor: BRAND.redBorder },
  neutral: { color: BRAND.neutralText, background: BRAND.neutralBg, borderColor: BRAND.borderSecondary },
}

/** Nhãn theo màu thương hiệu (cặp chữ/nền đạt WCAG AA). */
export function BrandTag({
  tone,
  children,
  icon,
}: {
  tone: BrandTone
  children: ReactNode
  icon?: ReactNode
}) {
  return (
    <Tag icon={icon} style={{ ...TONES[tone], marginInlineEnd: 0, fontWeight: 500 }}>
      {children}
    </Tag>
  )
}
