/**
 * FEFO — hết hạn trước, xuất trước (CLAUDE.md INV-08, DATA_MODEL §7).
 * - Lô còn bán được: trangThai = HOAT_DONG, soLuongTon > 0, và (không theo dõi HSD hoặc hanSuDung > hôm nay + N).
 * - Thứ tự xuất: hanSuDung tăng dần (lô không có HSD xếp cuối) → ngayNhap → maLoHang.
 * - Tồn khả dụng = Σ tồn lô còn bán được − giữ chỗ (không trừ trùng hàng hết hạn và hàng giữ chỗ).
 * Logic dùng chung cho giao diện, API giả lập và (Phase 5) backend thật.
 */
import { type IsoInstant, type LocalDate, addDays } from './date.ts'
import {
  type DecimalString,
  compareDecimal,
  isPositiveDecimal,
  maxDecimal,
  minDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from './decimal.ts'

export interface FefoLot {
  maLoHang: string
  hanSuDung: LocalDate | null
  /** Thời điểm nhập (ISO UTC). */
  ngayNhap: IsoInstant
  soLuongTon: DecimalString
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
}

export interface FefoRules {
  /** Ngừng bán trước HSD bao nhiêu ngày (Cau_hinh.tonKho.soNgayNgungBanTruocHSD, mặc định 0). */
  soNgayNgungBanTruocHSD: number
}

/** Lô đã quá hạn bán (dù còn hàng hay không): hanSuDung ≤ hôm nay + N. */
export function isLotExpired(lot: Pick<FefoLot, 'hanSuDung'>, today: LocalDate, rules: FefoRules): boolean {
  return lot.hanSuDung !== null && lot.hanSuDung <= addDays(today, rules.soNgayNgungBanTruocHSD)
}

export function isLotSellable(lot: FefoLot, today: LocalDate, rules: FefoRules): boolean {
  return (
    lot.trangThai === 'HOAT_DONG' && isPositiveDecimal(lot.soLuongTon) && !isLotExpired(lot, today, rules)
  )
}

/** So sánh theo thứ tự FEFO (dùng cho Array.prototype.sort). */
export function compareFefo(a: FefoLot, b: FefoLot): number {
  if (a.hanSuDung !== b.hanSuDung) {
    if (a.hanSuDung === null) return 1
    if (b.hanSuDung === null) return -1
    return a.hanSuDung < b.hanSuDung ? -1 : 1
  }
  if (a.ngayNhap !== b.ngayNhap) return a.ngayNhap < b.ngayNhap ? -1 : 1
  return a.maLoHang < b.maLoHang ? -1 : a.maLoHang > b.maLoHang ? 1 : 0
}

/** Các lô còn bán được, đã xếp theo thứ tự xuất FEFO. Không sửa mảng đầu vào. */
export function sellableLotsFefo<L extends FefoLot>(
  lots: readonly L[],
  today: LocalDate,
  rules: FefoRules,
): L[] {
  return lots.filter((l) => isLotSellable(l, today, rules)).sort(compareFefo)
}

/** Tổng tồn của các lô còn bán được. */
export function sellableQuantity(
  lots: readonly FefoLot[],
  today: LocalDate,
  rules: FefoRules,
): DecimalString {
  return sumDecimal(sellableLotsFefo(lots, today, rules).map((l) => l.soLuongTon))
}

/** Tổng tồn của các lô đã hết hạn nhưng còn hàng (chờ xuất hủy). */
export function expiredQuantity(lots: readonly FefoLot[], today: LocalDate, rules: FefoRules): DecimalString {
  return sumDecimal(
    lots
      .filter((l) => isPositiveDecimal(l.soLuongTon) && isLotExpired(l, today, rules))
      .map((l) => l.soLuongTon),
  )
}

/**
 * Tồn khả dụng = Σ lô còn bán được − giữ chỗ, không âm.
 * Giữ chỗ lớn hơn hàng bán được (ví dụ lô giữ chỗ vừa hết hạn) → 0: không bán thứ đã hứa cho khách khác.
 */
export function availableQuantity(
  lots: readonly FefoLot[],
  soLuongDaGiuCho: DecimalString,
  today: LocalDate,
  rules: FefoRules,
): DecimalString {
  return maxDecimal('0', subDecimal(sellableQuantity(lots, today, rules), soLuongDaGiuCho))
}

export interface FefoAllocation {
  maLoHang: string
  soLuong: DecimalString
}

export interface FefoAllocationResult {
  phanBo: FefoAllocation[]
  /** Phần không đủ hàng để xuất ("0" nếu đủ). Bán hàng phải từ chối khi > 0 (INV-09). */
  soLuongThieu: DecimalString
}

/**
 * Phân bổ một số lượng cần xuất cho các lô theo FEFO. Chỉ dùng lô còn bán được; không bao giờ lấy quá tồn lô.
 * Số lượng tính chính xác bằng chuỗi thập phân (không dùng số thực).
 */
export function allocateFefo(
  lots: readonly FefoLot[],
  soLuongCan: DecimalString,
  today: LocalDate,
  rules: FefoRules,
): FefoAllocationResult {
  if (compareDecimal(soLuongCan, '0') < 0) throw new Error(`Số lượng cần xuất không được âm: ${soLuongCan}`)
  let conLai = normalizeDecimal(soLuongCan)
  const phanBo: FefoAllocation[] = []
  for (const lot of sellableLotsFefo(lots, today, rules)) {
    if (!isPositiveDecimal(conLai)) break
    const lay = minDecimal(lot.soLuongTon, conLai)
    phanBo.push({ maLoHang: lot.maLoHang, soLuong: lay })
    conLai = subDecimal(conLai, lay)
  }
  return { phanBo, soLuongThieu: conLai }
}

/**
 * Dự đoán phân bổ lô cho cả giỏ hàng theo đúng cách máy chủ làm khi thanh toán: xét dòng theo thứ tự, các dòng cùng
 * SKU dùng chung tồn lô; dòng thu ngân chọn lô thì lấy đúng lô đó. Dùng để POS tính trước KM theo lô.
 * Dòng không đủ hàng → phân bổ phần có được (máy chủ sẽ từ chối khi thanh toán).
 */
export function predictCartAllocation(
  lines: ReadonlyArray<{ maSKU: string; soLuongQuyDoi: DecimalString; maLoThuCong: string | null }>,
  lotsBySku: ReadonlyMap<string, readonly FefoLot[]>,
  today: LocalDate,
  rules: FefoRules,
): FefoAllocation[][] {
  const remaining = new Map<string, FefoLot>()
  const current = (maSKU: string) => (lotsBySku.get(maSKU) ?? []).map((l) => remaining.get(l.maLoHang) ?? l)
  return lines.map((l) => {
    if (!isPositiveDecimal(l.soLuongQuyDoi)) return []
    const take = (lot: FefoLot, qty: DecimalString) =>
      remaining.set(lot.maLoHang, { ...lot, soLuongTon: subDecimal(lot.soLuongTon, qty) })
    if (l.maLoThuCong) {
      const lot = current(l.maSKU).find((x) => x.maLoHang === l.maLoThuCong)
      if (lot) take(lot, minDecimal(lot.soLuongTon, l.soLuongQuyDoi))
      return [{ maLoHang: l.maLoThuCong, soLuong: normalizeDecimal(l.soLuongQuyDoi) }]
    }
    const r = allocateFefo(current(l.maSKU), l.soLuongQuyDoi, today, rules)
    for (const a of r.phanBo) {
      const lot = current(l.maSKU).find((x) => x.maLoHang === a.maLoHang)
      if (lot) take(lot, a.soLuong)
    }
    return r.phanBo
  })
}
