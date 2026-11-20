import { BRAND } from '../app/brand.ts'

/** Logo tạm (logo chữ). Thay bằng logo thiết kế chính thức sau. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span role="img" aria-label="RSMart" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="8" fill={BRAND.green} />
        <text x="16" y="21.5" textAnchor="middle" fontSize="14" fontWeight="700" fill={BRAND.surface}>
          RS
        </text>
        <circle cx="26" cy="6" r="3" fill={BRAND.orangeBright} />
      </svg>
      <span style={{ fontWeight: 700, fontSize: 20, letterSpacing: -0.3, lineHeight: 1 }} aria-hidden="true">
        <span style={{ color: BRAND.green }}>RS</span>
        <span style={{ color: BRAND.orange }}>Mart</span>
      </span>
    </span>
  )
}
