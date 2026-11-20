/**
 * Tính tiền phiếu nhập & giá vốn bình quân di động (DATA_MODEL §7, CLAUDE.md §8.2) — toàn bộ bằng số nguyên VND
 * (BigInt cho phép nhân/chia với số lượng thập phân):
 * - Thành tiền dòng = round(số lượng × đơn giá) (0,5 lên) − giảm giá dòng.
 * - Giảm giá phiếu và chi phí nhập phân bổ xuống dòng theo tỷ lệ thành tiền (phần dư lớn nhất → Σ đúng tuyệt đối).
 * - Giá trị nhập kho của dòng = thành tiền − giảm giá phiếu phân bổ + chi phí nhập phân bổ.
 * - Giá vốn BQ mới = round((tồn cũ × BQ cũ + giá trị nhập) / (tồn cũ + SL nhập)); tồn cũ ≤ 0 hoặc chưa có BQ
 *   → BQ mới = giá nhập thực. Tính từ GIÁ TRỊ dòng (số nguyên) nên không cộng dồn sai số làm tròn đơn giá.
 */
import { type DecimalString, compareDecimal, isPositiveDecimal, mulDecimal, parseDecimal } from './decimal.ts'
import { allocateLargestRemainder } from './invoice.ts'
import { type Vnd, assertVnd, lineAmount } from './money.ts'

export class PurchaseError extends Error {}

export interface PurchaseLineInput {
  /** Số lượng theo đơn vị giao dịch của dòng. */
  soLuong: DecimalString
  heSoQuyDoi: DecimalString
  /** Đơn giá / đơn vị giao dịch. */
  donGia: Vnd
  giamGia: Vnd
}

export interface PurchaseLineResult {
  soLuongQuyDoi: DecimalString
  thanhTien: Vnd
  giamGiaPhieuPhanBo: Vnd
  chiPhiNhapPhanBo: Vnd
  /** Giá trị vào kho của dòng (đã trừ giảm giá phiếu, cộng chi phí nhập). */
  giaTriNhap: Vnd
  /** Giá nhập thực / đơn vị cơ bản, làm tròn 0,5 lên (lưu vào Lo_hang.giaNhap). */
  giaNhapDonViCoBan: Vnd
}

export interface PurchaseTotals {
  dong: PurchaseLineResult[]
  tongTienHang: Vnd
  giamGiaPhieu: Vnd
  chiPhiNhap: Vnd
  tongCong: Vnd
}

/** round(amount / qty), 0,5 lên; qty > 0. */
export function divideByQuantity(amount: Vnd, qty: DecimalString): Vnd {
  assertVnd(amount, 'Số tiền')
  if (!isPositiveDecimal(qty)) throw new PurchaseError('Số lượng phải > 0')
  const { units, scale } = parseDecimal(qty)
  const num = BigInt(amount) * 10n ** BigInt(scale)
  const sign = num < 0n ? -1n : 1n
  const abs = num < 0n ? -num : num
  return Number(sign * ((2n * abs + units) / (2n * units)))
}

export function computePhieuNhap(
  lines: readonly PurchaseLineInput[],
  giamGiaPhieu: Vnd,
  chiPhiNhap: Vnd,
): PurchaseTotals {
  assertVnd(giamGiaPhieu, 'Giảm giá phiếu')
  assertVnd(chiPhiNhap, 'Chi phí nhập')
  if (giamGiaPhieu < 0 || chiPhiNhap < 0) throw new PurchaseError('Giảm giá / chi phí không được âm')
  if (!lines.length) throw new PurchaseError('Phiếu nhập cần ít nhất 1 dòng')
  const partial = lines.map((l) => {
    assertVnd(l.donGia, 'Đơn giá')
    assertVnd(l.giamGia, 'Giảm giá dòng')
    if (!isPositiveDecimal(l.soLuong)) throw new PurchaseError('Số lượng phải > 0')
    if (!isPositiveDecimal(l.heSoQuyDoi)) throw new PurchaseError('Hệ số quy đổi phải > 0')
    if (l.donGia < 0 || l.giamGia < 0) throw new PurchaseError('Đơn giá / giảm giá không được âm')
    const truoc = lineAmount(l.soLuong, l.donGia)
    if (l.giamGia > truoc) throw new PurchaseError('Giảm giá dòng lớn hơn thành tiền')
    return { soLuongQuyDoi: mulDecimal(l.soLuong, l.heSoQuyDoi), thanhTien: truoc - l.giamGia }
  })
  const tongTienHang = partial.reduce((s, l) => s + l.thanhTien, 0)
  if (giamGiaPhieu > tongTienHang) throw new PurchaseError('Giảm giá phiếu lớn hơn tổng tiền hàng')
  // Hàng 0 ₫ (hàng tặng của NCC) vẫn nhận chi phí nhập: khi mọi dòng 0 ₫ thì chia đều theo dòng
  const weights = tongTienHang > 0 ? partial.map((l) => l.thanhTien) : partial.map(() => 1)
  const giam = giamGiaPhieu ? allocateLargestRemainder(giamGiaPhieu, weights) : partial.map(() => 0)
  const chiPhi = chiPhiNhap ? allocateLargestRemainder(chiPhiNhap, weights) : partial.map(() => 0)
  const dong = partial.map((l, i) => {
    const giaTriNhap = l.thanhTien - (giam[i] ?? 0) + (chiPhi[i] ?? 0)
    return {
      ...l,
      giamGiaPhieuPhanBo: giam[i] ?? 0,
      chiPhiNhapPhanBo: chiPhi[i] ?? 0,
      giaTriNhap,
      giaNhapDonViCoBan: divideByQuantity(giaTriNhap, l.soLuongQuyDoi),
    }
  })
  return {
    dong,
    tongTienHang,
    giamGiaPhieu,
    chiPhiNhap,
    tongCong: tongTienHang - giamGiaPhieu + chiPhiNhap,
  }
}

/**
 * Giá vốn bình quân di động sau khi nhập `soLuongNhap` (đơn vị cơ bản) có tổng giá trị `giaTriNhap`.
 * `tonCu` là tồn vật lý trước khi nhập (gồm cả lô hết hạn chờ hủy — vẫn là hàng đang nằm trong kho).
 */
export function movingAverageCost(
  tonCu: DecimalString,
  giaVonCu: Vnd | null,
  soLuongNhap: DecimalString,
  giaTriNhap: Vnd,
): Vnd {
  assertVnd(giaTriNhap, 'Giá trị nhập')
  if (giaTriNhap < 0) throw new PurchaseError('Giá trị nhập không được âm')
  if (!isPositiveDecimal(soLuongNhap)) throw new PurchaseError('Số lượng nhập phải > 0')
  if (giaVonCu === null || compareDecimal(tonCu, '0') <= 0) return divideByQuantity(giaTriNhap, soLuongNhap)
  assertVnd(giaVonCu, 'Giá vốn cũ')
  const a = parseDecimal(tonCu)
  const b = parseDecimal(soLuongNhap)
  const scale = Math.max(a.scale, b.scale)
  const ton = a.units * 10n ** BigInt(scale - a.scale)
  const nhap = b.units * 10n ** BigInt(scale - b.scale)
  const num = ton * BigInt(giaVonCu) + BigInt(giaTriNhap) * 10n ** BigInt(scale)
  const den = ton + nhap
  return Number((2n * num + den) / (2n * den))
}
