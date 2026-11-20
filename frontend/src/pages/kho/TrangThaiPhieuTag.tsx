import { BrandTag } from '../../components/BrandTag.tsx'
import { TRANG_THAI_PHIEU } from './docRules.ts'

export function TrangThaiPhieuTag({ trangThai }: { trangThai: string }) {
  const t = TRANG_THAI_PHIEU[trangThai] ?? { label: trangThai, tone: 'neutral' as const }
  return <BrandTag tone={t.tone}>{t.label}</BrandTag>
}
