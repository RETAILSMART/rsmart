/**
 * Trạng thái hạn sử dụng — đúng quy tắc DATA_MODEL §7:
 * - Hết hạn       : hanSuDung ≤ hôm nay + soNgayNgungBanTruocHSD (mặc định 0 → ngừng bán ngay trong ngày HSD).
 * - Sắp hết hạn   : còn bán được và hanSuDung ≤ hôm nay + soNgayCanhBaoHetHan.
 * - Còn hạn       : còn lại.
 * - Không theo dõi: SKU không theo dõi HSD (hanSuDung = null).
 */
import { type LocalDate, addDays, diffDays } from './date.ts'

export type ExpiryStatus = 'HET_HAN' | 'SAP_HET_HAN' | 'CON_HAN' | 'KHONG_THEO_DOI'

export interface ExpiryRules {
  soNgayCanhBaoHetHan: number
  soNgayNgungBanTruocHSD: number
}

export function expiryStatus(
  hanSuDung: LocalDate | null,
  today: LocalDate,
  rules: ExpiryRules,
): ExpiryStatus {
  if (hanSuDung === null) return 'KHONG_THEO_DOI'
  if (hanSuDung <= addDays(today, rules.soNgayNgungBanTruocHSD)) return 'HET_HAN'
  if (hanSuDung <= addDays(today, rules.soNgayCanhBaoHetHan)) return 'SAP_HET_HAN'
  return 'CON_HAN'
}

/** Số ngày còn lại đến HSD (âm nếu đã qua). */
export function daysUntilExpiry(hanSuDung: LocalDate, today: LocalDate): number {
  return diffDays(hanSuDung, today)
}

/** Quy tắc HSD áp cho một SKU: số ngày cảnh báo riêng của SKU (nếu có) thay cho cấu hình chung (DATA_MODEL §7). */
export function expiryRulesForSku(rules: ExpiryRules, soNgayCanhBaoHSD: number | null): ExpiryRules {
  return soNgayCanhBaoHSD === null ? rules : { ...rules, soNgayCanhBaoHetHan: soNgayCanhBaoHSD }
}
