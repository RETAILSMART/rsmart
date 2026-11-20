/**
 * Tính tiền hóa đơn bán lẻ — đúng DATA_MODEL §7, toàn bộ bằng số nguyên VND (BigInt cho phép nhân/chia):
 * - Thành tiền dòng = round(số lượng × đơn giá) (0,5 lên) − giảm giá dòng − Σ khuyến mại dòng.
 * - Giảm giá hóa đơn phân bổ xuống dòng theo tỷ lệ thành tiền; phần dư chia theo phương pháp PHẦN DƯ LỚN NHẤT
 *   để Σ phân bổ = giảm giá hóa đơn tuyệt đối.
 * - Tổng thanh toán = Σ thành tiền − giảm giá hóa đơn − Σ khuyến mại hóa đơn.
 * - Hoàn tiền trả hàng theo giá khách THỰC TRẢ của dòng (đã trừ giảm giá dòng, KM, phần giảm giá hóa đơn phân bổ).
 */
import type { DecimalString } from './decimal.ts'
import { compareDecimal, parseDecimal, subDecimal } from './decimal.ts'
import { type Vnd, assertVnd, lineAmount } from './money.ts'

export interface InvoiceLineInput {
  soLuong: DecimalString
  donGia: Vnd
  giamGiaDong: Vnd
  /** Σ tiền giảm của các khuyến mại trên dòng. */
  khuyenMaiDong?: Vnd
}

export interface InvoiceLineResult {
  thanhTienTruocGiam: Vnd
  thanhTien: Vnd
  giamGiaHoaDonPhanBo: Vnd
  /** Số tiền khách thực trả cho dòng = thành tiền − phần giảm giá hóa đơn phân bổ. */
  thucTra: Vnd
}

export interface InvoiceTotals {
  dong: InvoiceLineResult[]
  tongTienHang: Vnd
  giamGiaHoaDon: Vnd
  khuyenMaiHoaDon: Vnd
  tongThanhToan: Vnd
}

export class InvoiceError extends Error {}

/**
 * Phân bổ `total` theo tỷ trọng `weights` (số nguyên ≥ 0), phần dư lớn nhất; hòa thì ưu tiên dòng đứng trước.
 * Σ kết quả = total tuyệt đối. Tất cả weights = 0 → dồn vào… không phân bổ được (ném lỗi nếu total > 0).
 */
export function allocateLargestRemainder(total: Vnd, weights: readonly Vnd[]): Vnd[] {
  assertVnd(total, 'Số tiền phân bổ')
  if (total < 0) throw new InvoiceError('Số tiền phân bổ không được âm')
  const sum = weights.reduce((s, w) => s + BigInt(w), 0n)
  if (total === 0) return weights.map(() => 0)
  if (sum <= 0n) throw new InvoiceError('Không có giá trị để phân bổ')
  const T = BigInt(total)
  const base = weights.map((w) => (T * BigInt(w)) / sum)
  const rema = weights.map((w, i) => ({ i, r: (T * BigInt(w)) % sum }))
  let left = T - base.reduce((s, b) => s + b, 0n)
  rema.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i))
  for (const { i } of rema) {
    if (left <= 0n) break
    base[i] = (base[i] as bigint) + 1n
    left--
  }
  return base.map(Number)
}

/** Một khuyến mại cấp hóa đơn: số tiền giảm + các dòng thuộc phạm vi (vắng = mọi dòng) để phân bổ. */
export interface InvoicePromotionInput {
  soTienGiam: Vnd
  apDung?: readonly boolean[]
}

/**
 * `khuyenMaiHoaDon`: tổng tiền (phân bổ trên mọi dòng) hoặc danh sách KM hóa đơn kèm phạm vi dòng.
 * Thứ tự phân bổ: từng KM hóa đơn (chỉ trên dòng thuộc phạm vi) → giảm giá thủ công (mọi dòng), mỗi bước theo
 * phần thành tiền CÒN LẠI của dòng ⇒ phần phân bổ không bao giờ vượt thành tiền dòng (giá thực trả ≥ 0).
 */
export function computeInvoice(
  lines: readonly InvoiceLineInput[],
  giamGiaHoaDon: Vnd,
  khuyenMaiHoaDon: Vnd | readonly InvoicePromotionInput[] = 0,
): InvoiceTotals {
  const promos: readonly InvoicePromotionInput[] =
    typeof khuyenMaiHoaDon === 'number'
      ? khuyenMaiHoaDon
        ? [{ soTienGiam: khuyenMaiHoaDon }]
        : []
      : khuyenMaiHoaDon
  assertVnd(giamGiaHoaDon, 'Giảm giá hóa đơn')
  for (const p of promos) assertVnd(p.soTienGiam, 'Khuyến mại hóa đơn')
  if (giamGiaHoaDon < 0 || promos.some((p) => p.soTienGiam < 0))
    throw new InvoiceError('Giảm giá không được âm')
  const tongKmHd = promos.reduce((s, p) => s + p.soTienGiam, 0)
  const partial = lines.map((l) => {
    assertVnd(l.giamGiaDong, 'Giảm giá dòng')
    const km = l.khuyenMaiDong ?? 0
    if (compareDecimal(l.soLuong, '0') <= 0) throw new InvoiceError('Số lượng phải > 0')
    if (l.giamGiaDong < 0 || km < 0) throw new InvoiceError('Giảm giá dòng không được âm')
    const truoc = lineAmount(l.soLuong, l.donGia)
    const thanhTien = truoc - l.giamGiaDong - km
    if (thanhTien < 0) throw new InvoiceError('Giảm giá dòng lớn hơn thành tiền')
    return { thanhTienTruocGiam: truoc, thanhTien }
  })
  const tongTienHang = partial.reduce((s, l) => s + l.thanhTien, 0)
  const giamHd = giamGiaHoaDon + tongKmHd
  if (giamHd > tongTienHang) throw new InvoiceError('Giảm giá hóa đơn lớn hơn tổng tiền hàng')
  // Phân bổ cả KM hóa đơn lẫn giảm giá thủ công xuống dòng (để tính giá thực trả khi khách trả hàng)
  const phanBo = partial.map(() => 0)
  const allocate = (amount: Vnd, mask?: readonly boolean[]) => {
    if (amount === 0) return
    const room = partial.map((l, i) => (mask && !mask[i] ? 0 : l.thanhTien - (phanBo[i] ?? 0)))
    if (amount > room.reduce((s, r) => s + r, 0))
      throw new InvoiceError('Giảm giá hóa đơn lớn hơn tiền hàng thuộc phạm vi áp dụng')
    allocateLargestRemainder(amount, room).forEach((v, i) => (phanBo[i] = (phanBo[i] ?? 0) + v))
  }
  for (const p of promos) allocate(p.soTienGiam, p.apDung)
  allocate(giamGiaHoaDon)
  return {
    dong: partial.map((l, i) => ({
      ...l,
      giamGiaHoaDonPhanBo: phanBo[i] ?? 0,
      thucTra: l.thanhTien - (phanBo[i] ?? 0),
    })),
    tongTienHang,
    giamGiaHoaDon,
    khuyenMaiHoaDon: tongKmHd,
    tongThanhToan: tongTienHang - giamHd,
  }
}

/** Tỷ lệ giảm (bps, làm tròn lên — để kiểm "vượt ngưỡng" không bị lọt) của `giam` trên `goc`. */
export function discountBps(giam: Vnd, goc: Vnd): number {
  if (goc <= 0) return giam > 0 ? 10_000 : 0
  const num = BigInt(giam) * 10_000n
  const den = BigInt(goc)
  return Number((num + den - 1n) / den)
}

/**
 * Số tiền hoàn cho `soLuongTra` trên một dòng hóa đơn:
 * - Trả nốt toàn bộ phần còn lại → hoàn đúng phần dư (thực trả − đã hoàn) ⇒ Σ các lần hoàn = thực trả tuyệt đối.
 * - Trả một phần → round(thực trả × SL trả / SL mua), 0,5 lên.
 */
export function refundAmount(input: {
  thucTra: Vnd
  soLuongMua: DecimalString
  soLuongDaTra: DecimalString
  daHoan: Vnd
  soLuongTra: DecimalString
}): Vnd {
  const conLai = subDecimal(input.soLuongMua, input.soLuongDaTra)
  if (compareDecimal(input.soLuongTra, '0') <= 0) throw new InvoiceError('Số lượng trả phải > 0')
  const cmp = compareDecimal(input.soLuongTra, conLai)
  if (cmp > 0) throw new InvoiceError(`Chỉ còn ${conLai} có thể trả`)
  if (cmp === 0) return input.thucTra - input.daHoan
  const a = parseDecimal(input.soLuongTra)
  const b = parseDecimal(input.soLuongMua)
  // thucTra × (a.units/10^a.scale) / (b.units/10^b.scale)
  const num = BigInt(input.thucTra) * a.units * 10n ** BigInt(b.scale)
  const den = b.units * 10n ** BigInt(a.scale)
  return Number((2n * num + den) / (2n * den))
}

const DENOMINATIONS = [1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000]

/** Gợi ý tiền khách đưa (tiền mặt Việt Nam): số tiền đúng + các mức làm tròn lên theo mệnh giá thông dụng. */
export function cashSuggestions(amount: Vnd, max = 6): Vnd[] {
  assertVnd(amount, 'Số tiền')
  if (amount <= 0) return []
  const out = new Set<number>([amount])
  for (const d of DENOMINATIONS) {
    const up = Math.ceil(amount / d) * d
    if (up > amount) out.add(up)
  }
  return [...out].sort((a, b) => a - b).slice(0, max)
}
