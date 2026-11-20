/**
 * Hàng COMBO (DMC-27, chủ dự án chốt 19/11/2026): combo không có tồn riêng — số bộ bán được = số bộ tối đa ghép được
 * từ phần CÓ THỂ BÁN của từng thành phần; bán combo trừ kho từng thành phần (FEFO). Doanh thu dòng combo chia cho thành
 * phần theo tỷ lệ giá bán lẻ (báo cáo theo mặt hàng, AI) — phần dư làm tròn dồn vào thành phần giá trị lớn nhất.
 */
import { type DecimalString, compareDecimal, isPositiveDecimal, mulDecimal } from './decimal.ts'

export interface DinhMucCombo {
  maSKU: string
  /** Số lượng thành phần trong 1 combo (đơn vị cơ bản của thành phần). */
  soLuong: DecimalString
}

/** Số bộ ghép được (số nguyên, chuỗi): min⌊có thể bán / định mức⌋; thiếu dữ liệu thành phần → 0. */
export function soBoGhepDuoc(
  parts: readonly DinhMucCombo[],
  coTheBan: (maSKU: string) => DecimalString | undefined,
): DecimalString {
  if (!parts.length) return '0'
  let best = Number.POSITIVE_INFINITY
  for (const p of parts) {
    const avail = coTheBan(p.maSKU)
    if (!avail || !isPositiveDecimal(avail) || !isPositiveDecimal(p.soLuong)) return '0'
    // floor(avail / qty) — kiểm lại bằng phép nhân thập phân để không sai do số thực
    let n = Math.floor(Number(avail) / Number(p.soLuong))
    while (n > 0 && compareDecimal(mulDecimal(String(n), p.soLuong), avail) > 0) n--
    while (compareDecimal(mulDecimal(String(n + 1), p.soLuong), avail) <= 0) n++
    best = Math.min(best, n)
  }
  return String(Number.isFinite(best) ? Math.max(0, best) : 0)
}

/** Chia `tong` (VND nguyên ≥ 0) theo trọng số (giá bán lẻ × số lượng) — phần dư vào phần tử trọng số lớn nhất. */
export function chiaTheoTyLe(tong: number, trongSo: readonly number[]): number[] {
  const sum = trongSo.reduce((s, w) => s + Math.max(0, w), 0)
  if (!trongSo.length) return []
  if (sum <= 0) {
    const out = trongSo.map(() => 0)
    out[0] = tong
    return out
  }
  const out = trongSo.map((w) => Math.floor((tong * Math.max(0, w)) / sum))
  const du = tong - out.reduce((s, x) => s + x, 0)
  let iMax = 0
  trongSo.forEach((w, i) => {
    if (w > (trongSo[iMax] ?? 0)) iMax = i
  })
  out[iMax] = (out[iMax] ?? 0) + du
  return out
}
