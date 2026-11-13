/**
 * Giá sau giảm an toàn (CLAUDE.md INV-04, DATA_MODEL §7) — tương đương `ai/src/pricing/discount_engine.py`
 * (`calculate_max_safe_discount`, `round_discounted_price_safely`), nhưng tính bằng SỐ NGUYÊN chính xác:
 * - Quy tắc lấy từ Cau_hinh.quyTacGiamGia (tỷ lệ = số nguyên %), mức giảm đề xuất tính bằng bps (1% = 100 bps).
 * - Làm tròn về bội `donViLamTronGia` theo kiểu 0,5 lên (half-up) như mọi phép làm tròn tiền khác của hệ thống.
 *   Python dùng round() kiểu ngân hàng (0,5 về số chẵn) → khác ở đúng điểm giữa, xem CLAUDE.md §13 F-16.
 * - Sau làm tròn: không vượt trần giảm (làm tròn LÊN), không phá sàn biên lãi gộp (làm tròn LÊN), không vượt giá gốc.
 */
import { type Vnd, assertVnd } from './money.ts'

export interface DiscountRules {
  /** Trần giảm giá, % nguyên (mặc định 30). */
  tranGiamToiDaPhanTram: number
  /** Sàn biên lãi gộp sau giảm, % nguyên (≥ 5 theo chính sách, DATA_MODEL B-18). */
  bienLaiGopToiThieuPhanTram: number
  /** Đơn vị làm tròn giá (100 | 500 | 1000). */
  donViLamTronGia: number
}

export const BPS_PER_PERCENT = 100
const FULL_BPS = 10_000n

function assertRules(rules: DiscountRules): void {
  const { tranGiamToiDaPhanTram: cap, bienLaiGopToiThieuPhanTram: margin, donViLamTronGia: unit } = rules
  if (!Number.isInteger(cap) || cap < 0 || cap > 100) throw new Error(`Trần giảm không hợp lệ: ${cap}`)
  if (!Number.isInteger(margin) || margin < 0 || margin >= 100)
    throw new Error(`Sàn biên không hợp lệ: ${margin}`)
  if (!Number.isInteger(unit) || unit <= 0) throw new Error(`Đơn vị làm tròn không hợp lệ: ${unit}`)
}

/** ceil(a / b) với a ≥ 0, b > 0. */
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b
/** round(a / b) kiểu 0,5 lên, với a ≥ 0, b > 0. */
const roundHalfUpDiv = (a: bigint, b: bigint) => (2n * a + b) / (2n * b)

/** Giá thấp nhất (VND nguyên) vẫn giữ biên ≥ sàn: P ≥ C / (1 − m) ⇔ P ≥ ⌈C × 100 / (100 − m)⌉. */
export function minSafePrice(giaVon: Vnd, rules: DiscountRules): Vnd {
  assertVnd(giaVon, 'Giá vốn')
  assertRules(rules)
  if (giaVon <= 0) return 0
  return Number(ceilDiv(BigInt(giaVon) * 100n, BigInt(100 - rules.bienLaiGopToiThieuPhanTram)))
}

/** Biên lãi gộp (P − C) / P tính bằng bps, làm tròn xuống (không bao giờ báo biên cao hơn thực tế). */
export function grossMarginBps(giaBan: Vnd, giaVon: Vnd): number {
  assertVnd(giaBan, 'Giá bán')
  assertVnd(giaVon, 'Giá vốn')
  if (giaBan <= 0) throw new Error('Giá bán phải > 0 để tính biên')
  const num = (BigInt(giaBan) - BigInt(giaVon)) * FULL_BPS
  const den = BigInt(giaBan)
  // Chia làm tròn xuống (về −∞) cho cả số âm
  const q = num / den
  return Number(num % den !== 0n && num < 0n ? q - 1n : q)
}

/**
 * Mức giảm tối đa (bps, làm tròn xuống) vẫn giữ biên ≥ sàn và ≤ trần:
 * min(trần, 1 − C / ((1 − m) × P)), không âm. Không có giá vốn → 0 (không đủ dữ liệu để giảm an toàn).
 */
export function maxSafeDiscountBps(giaBan: Vnd, giaVon: Vnd, rules: DiscountRules): number {
  assertVnd(giaBan, 'Giá bán')
  assertVnd(giaVon, 'Giá vốn')
  assertRules(rules)
  if (giaBan <= 0 || giaVon <= 0) return 0
  const keep = BigInt(100 - rules.bienLaiGopToiThieuPhanTram) * BigInt(giaBan)
  const num = (keep - BigInt(giaVon) * 100n) * FULL_BPS
  if (num <= 0n) return 0
  const raw = Number(num / keep)
  return Math.min(raw, rules.tranGiamToiDaPhanTram * BPS_PER_PERCENT)
}

export type LyDoGiaSauGiam =
  /** Làm tròn bình thường từ mức giảm đề xuất. */
  | 'THEO_MUC_GIAM'
  /** Mức giảm vượt trần → giá được nâng lên mức trần (làm tròn lên). */
  | 'GIOI_HAN_TRAN'
  /** Giá sau giảm phá sàn biên → giá được nâng lên giá an toàn thấp nhất (làm tròn lên). */
  | 'GIOI_HAN_BIEN'
  /** Ngay giá gốc đã dưới sàn biên → không giảm. */
  | 'GIA_GOC_DUOI_SAN_BIEN'
  /** Không có giá vốn → không giảm. */
  | 'KHONG_CO_GIA_VON'

export interface SafeDiscountResult {
  giaSauGiam: Vnd
  tienGiam: Vnd
  /** Mức giảm thực tế sau làm tròn (bps, làm tròn xuống). */
  giamThucTeBps: number
  /** Biên lãi gộp ở giá sau giảm (bps, làm tròn xuống); null khi không có giá vốn. */
  bienLaiGopBps: number | null
  lyDo: LyDoGiaSauGiam
}

/**
 * Giá sau giảm an toàn cho mức giảm đề xuất `mucGiamBps` (0–10.000).
 * Thứ tự giống Python AI-03: làm tròn → chặn trần (lên) → chặn sàn biên (lên) → không vượt giá gốc.
 */
export function safeDiscountedPrice(
  giaBan: Vnd,
  giaVon: Vnd,
  mucGiamBps: number,
  rules: DiscountRules,
): SafeDiscountResult {
  assertVnd(giaBan, 'Giá bán')
  assertVnd(giaVon, 'Giá vốn')
  assertRules(rules)
  if (!Number.isInteger(mucGiamBps) || mucGiamBps < 0 || mucGiamBps > 10_000) {
    throw new Error(`Mức giảm phải là số nguyên bps từ 0 đến 10000, nhận ${mucGiamBps}`)
  }
  if (giaBan <= 0) throw new Error('Giá bán phải > 0')

  const result = (gia: Vnd, lyDo: LyDoGiaSauGiam): SafeDiscountResult => ({
    giaSauGiam: gia,
    tienGiam: giaBan - gia,
    giamThucTeBps: Number(((BigInt(giaBan) - BigInt(gia)) * FULL_BPS) / BigInt(giaBan)),
    bienLaiGopBps: giaVon > 0 ? grossMarginBps(gia, giaVon) : null,
    lyDo,
  })

  if (giaVon <= 0) return result(giaBan, 'KHONG_CO_GIA_VON')
  const sanGia = minSafePrice(giaVon, rules)
  if (giaBan < sanGia) return result(giaBan, 'GIA_GOC_DUOI_SAN_BIEN')

  const P = BigInt(giaBan)
  const unit = BigInt(rules.donViLamTronGia)
  let gia = roundHalfUpDiv(P * (FULL_BPS - BigInt(mucGiamBps)), unit * FULL_BPS) * unit
  let lyDo: LyDoGiaSauGiam = 'THEO_MUC_GIAM'

  // Trần: gia ≥ P × (100 − trần) / 100
  const keepCap = P * BigInt(100 - rules.tranGiamToiDaPhanTram)
  if (gia * 100n < keepCap) {
    gia = ceilDiv(keepCap, 100n * unit) * unit
    lyDo = 'GIOI_HAN_TRAN'
  }
  // Sàn biên: gia ≥ C / (1 − m)
  if (gia < BigInt(sanGia)) {
    gia = ceilDiv(BigInt(giaVon) * 100n, BigInt(100 - rules.bienLaiGopToiThieuPhanTram) * unit) * unit
    lyDo = 'GIOI_HAN_BIEN'
  }
  if (gia > P) gia = P

  return result(Number(gia), lyDo)
}
