/** Quy tắc phía client cho màn hình duyệt đề xuất AI (máy chủ luôn kiểm lại). */
import type { AiDeXuatGiamGia, AiDeXuatNhap } from '../../api/types.ts'
import { compareDecimal, fractionDigits, isDecimalString, isPositiveDecimal } from '../../domain/decimal.ts'
import { type DiscountRules, safeDiscountedPrice } from '../../domain/pricing.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { isAi04ActionableStatus } from '../../domain/aiProposals.ts'

/** Đề xuất còn duyệt / từ chối được: AI đề xuất nhập, chưa xử lý, còn trong danh mục. */
export const canAct = (r: AiDeXuatNhap) => !r.phanHoi && isAi04ActionableStatus(r.status) && Boolean(r.maSKU)

/** Lỗi số lượng phía client (máy chủ kiểm lại). */
export function qtyError(r: AiDeXuatNhap, qty: string | undefined): string | null {
  if (!qty || !isDecimalString(qty) || !isPositiveDecimal(qty)) return 'Số lượng > 0'
  if (r.donVi && !isQuantityValidForUnit(qty, r.donVi))
    return r.donVi.choPhepSoLe ? `Tối đa ${r.donVi.soChuSoThapPhan} chữ số thập phân` : 'Số nguyên'
  return null
}

/** % giảm (chuỗi, ≤ 2 chữ số thập phân) → bps nguyên. */
export const pctToBps = (p: string) => Math.round(Number(p) * 100)

export function pctError(p: string | undefined, maxSafe: string): string | null {
  if (!p || !isDecimalString(p) || !isPositiveDecimal(p) || fractionDigits(p) > 2)
    return 'Mức giảm > 0, tối đa 2 chữ số thập phân'
  if (compareDecimal(p, maxSafe) > 0) return `Không vượt trần an toàn ${maxSafe.replace('.', ',')}%`
  return null
}

/** Giá sau giảm & biên ước tính theo quy tắc hiện tại (cùng hàm với máy chủ/POS: làm tròn 0,5 lên, chặn trần & sàn biên). */
export function previewPrice(r: AiDeXuatGiamGia, p: string, rules: DiscountRules) {
  const gia = r.giaBanHienTai ?? r.originalPrice
  if (r.unitCost === undefined) {
    const unit = rules.donViLamTronGia
    return {
      giaSauGiam: Math.round((gia * (10_000 - pctToBps(p))) / 10_000 / unit) * unit,
      bienLaiGopBps: null,
    }
  }
  return safeDiscountedPrice(gia, r.unitCost, pctToBps(p), rules)
}
