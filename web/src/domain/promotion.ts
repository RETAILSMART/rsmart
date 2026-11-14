/**
 * Engine khuyến mại (CLAUDE.md §8.6, DATA_MODEL §7) — hàm thuần, dùng chung cho POS (xem trước) và máy chủ (tính thật).
 *
 * Hình thức hỗ trợ (plan.md 2.16): GIAM_GIA_HANG (giảm % hoặc số tiền trên từng dòng), GIAM_GIA_HOA_DON,
 * MUA_HANG_TANG_HANG (mua X tặng Y, NHÂN BỘI: mua 4 của "mua 2 tặng 1" → tặng 2; đếm theo từng SKU, cộng mọi dòng
 * cùng SKU, quy về đơn vị cơ bản). KM theo lô (maLoHangApDung — giảm giá cận hạn AI-03, chỉ hình thức giảm giá hàng):
 * chỉ áp cho PHẦN số lượng của dòng xuất từ các lô đó (theo phân bổ FEFO thật của máy chủ / dự đoán của POS) — chủ dự
 * án chốt 14/11/2026.
 *
 * Thứ tự đánh giá: hiệu lực (trạng thái, ngày, thứ, khung giờ — giờ VN) → nhóm khách → giới hạn lượt → phạm vi hàng
 * → điều kiện (SL tối thiểu, giá trị đơn tối thiểu) → chọn theo ưu tiên & cộng dồn:
 * - Cấp hàng (theo từng SKU): xếp ứng viên theo (ưu tiên giảm dần, lợi ích cho khách giảm dần, mã KM tăng dần).
 *   Ứng viên đứng đầu KHÔNG cho cộng dồn → chỉ áp nó; cho cộng dồn → áp mọi KM cho cộng dồn. Tổng giảm ≤ thành tiền.
 * - Cấp hóa đơn: tính trên tiền hàng SAU KM cấp hàng. KM hóa đơn chỉ đi cùng KM cấp hàng khi cả hai phía đều cho
 *   cộng dồn; nếu xung đột thì chọn phương án có lợi hơn cho khách (hòa → giữ KM cấp hàng). Kết quả luôn
 *   deterministic (cùng đầu vào → cùng kết quả) để POS và máy chủ tính giống hệt nhau.
 * Tiền giảm % làm tròn XUỐNG (có lợi cho cửa hàng); mọi phép tính bằng số nguyên.
 */
import { type IsoInstant, vnTimeOfDay, vnWeekday } from './date.ts'
import {
  type DecimalString,
  addDecimal,
  compareDecimal,
  isPositiveDecimal,
  mulDecimal,
  parseDecimal,
} from './decimal.ts'
import { allocateLargestRemainder } from './invoice.ts'
import { type Vnd, lineAmount } from './money.ts'

export type HinhThucKhuyenMai =
  'GIAM_GIA_HANG' | 'GIAM_GIA_HOA_DON' | 'MUA_HANG_TANG_HANG' | 'GIA_THEO_SO_LUONG' | 'TANG_DIEM'
export type TrangThaiKhuyenMai = 'NHAP' | 'KICH_HOAT' | 'TAM_DUNG' | 'KET_THUC'

/** Các hình thức engine & giao diện hỗ trợ ở giai đoạn này (cửa hàng không tích điểm, không giá theo số lượng). */
export const HINH_THUC_HO_TRO: readonly HinhThucKhuyenMai[] = [
  'GIAM_GIA_HANG',
  'GIAM_GIA_HOA_DON',
  'MUA_HANG_TANG_HANG',
]

/** Phần quy tắc của Khuyen_mai mà engine cần (khớp DATA_MODEL §13). */
export interface KhuyenMaiQuyTac {
  maKhuyenMai: string
  hinhThuc: HinhThucKhuyenMai
  apDungCho: {
    loai: 'TAT_CA' | 'DANH_MUC' | 'SAN_PHAM'
    maDanhMuc: string[]
    baoGomDanhMucCon: boolean
    maDanhMucLoaiTru: string[]
    maSKU: string[]
  }
  dieuKien: { soLuongToiThieuMoiDong: DecimalString | null; giaTriDonToiThieu: Vnd | null }
  uuDai: {
    phanTramGiam: DecimalString | null
    soTienGiam: Vnd | null
    giamToiDaMoiDong: Vnd | null
    giamToiDaHoaDon: Vnd | null
    hangTang: Array<{ maSKU: string; soLuong: DecimalString }> | null
  }
  hieuLucTu: IsoInstant
  hieuLucDen: IsoInstant
  lichApDung: { thuTrongTuan: number[] | null; khungGio: Array<{ tu: string; den: string }> | null }
  nhomKhachHangApDung: string[] | null
  choPhepCongDon: boolean
  uuTien: number
  gioiHanLuotMoiKhach: number | null
  tongLuotToiDa: number | null
  soLuotDaDung: number
  maLoHangApDung: string[]
  trangThai: TrangThaiKhuyenMai
}

export interface PromotionLine {
  maSKU: string
  maDanhMuc: string
  soLuong: DecimalString
  heSoQuyDoi: DecimalString
  donGia: Vnd
  giamGiaDong: Vnd
  /** Phân bổ lô của dòng (đơn vị cơ bản) — cần cho KM theo lô; vắng thì KM theo lô không áp cho dòng này. */
  lo?: ReadonlyArray<{ maLoHang: string; soLuongQuyDoi: DecimalString }>
}

export interface PromotionContext {
  now: IsoInstant
  /** Nhóm cha của một nhóm hàng (null = nhóm gốc) — để xét "gồm nhóm con" và nhóm loại trừ. */
  danhMucCha: (maDanhMuc: string) => string | null
  khachHang: { maNhom: string | null } | null
  /** Số hóa đơn khách đã dùng từng KM (giới hạn lượt / khách). */
  luotDaDungCuaKhach?: Readonly<Record<string, number>>
  /** Giá bán / đơn vị cơ bản của hàng tặng; undefined = không tặng được (hàng ngừng kinh doanh, không có). */
  giaHangTang: (maSKU: string) => Vnd | undefined
}

export interface AppliedPromotion {
  maKhuyenMai: string
  soTienGiam: Vnd
}
export interface GiftEntitlement {
  maKhuyenMai: string
  maSKU: string
  /** Số lượng tặng (đơn vị cơ bản của hàng tặng). */
  soLuong: DecimalString
}
export interface PromotionResult {
  /** KM trên từng dòng đầu vào (cùng thứ tự). */
  dong: AppliedPromotion[][]
  /** KM cấp hóa đơn kèm dòng thuộc phạm vi (để phân bổ). */
  hoaDon: Array<AppliedPromotion & { apDung: boolean[] }>
  hangTang: GiftEntitlement[]
}

// ---------------------------------------------------------------- hiệu lực & phạm vi
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number]
  return h * 60 + m
}

/** Đang trong một khung giờ (giờ VN). Khung "22:00–02:00" vắt qua nửa đêm. Giờ kết thúc không tính (17:00–19:00 → tới 18:59). */
export function inTimeWindow(now: IsoInstant, khung: { tu: string; den: string }): boolean {
  const t = minutes(vnTimeOfDay(now))
  const tu = minutes(khung.tu)
  const den = minutes(khung.den)
  return tu <= den ? t >= tu && t < den : t >= tu || t < den
}

export type ThoiGianKhuyenMai = 'CHUA_BAT_DAU' | 'DANG_HIEU_LUC' | 'DA_HET_HAN'

export function promotionPeriod(km: Pick<KhuyenMaiQuyTac, 'hieuLucTu' | 'hieuLucDen'>, now: IsoInstant) {
  const t = Date.parse(now)
  if (t < Date.parse(km.hieuLucTu)) return 'CHUA_BAT_DAU' as const
  if (t > Date.parse(km.hieuLucDen)) return 'DA_HET_HAN' as const
  return 'DANG_HIEU_LUC' as const
}

/** KM có được xét cho hóa đơn này không (chưa xét phạm vi hàng & điều kiện tiền/số lượng). */
export function isPromotionApplicable(
  km: KhuyenMaiQuyTac,
  ctx: Omit<PromotionContext, 'giaHangTang'>,
): boolean {
  if (km.trangThai !== 'KICH_HOAT' || !HINH_THUC_HO_TRO.includes(km.hinhThuc)) return false
  if (km.maLoHangApDung.length && km.hinhThuc !== 'GIAM_GIA_HANG') return false
  if (promotionPeriod(km, ctx.now) !== 'DANG_HIEU_LUC') return false
  const thu = km.lichApDung.thuTrongTuan
  if (thu && !thu.includes(vnWeekday(ctx.now))) return false
  const khung = km.lichApDung.khungGio
  if (khung?.length && !khung.some((k) => inTimeWindow(ctx.now, k))) return false
  if (km.nhomKhachHangApDung) {
    const nhom = ctx.khachHang?.maNhom
    if (!nhom || !km.nhomKhachHangApDung.includes(nhom)) return false
  }
  if (km.tongLuotToiDa !== null && km.soLuotDaDung >= km.tongLuotToiDa) return false
  if (km.gioiHanLuotMoiKhach !== null) {
    // Giới hạn theo khách cần biết khách là ai
    if (!ctx.khachHang) return false
    if ((ctx.luotDaDungCuaKhach?.[km.maKhuyenMai] ?? 0) >= km.gioiHanLuotMoiKhach) return false
  }
  return true
}

/** Hàng (SKU thuộc nhóm `maDanhMuc`) có nằm trong phạm vi KM không. */
export function inPromotionScope(
  km: Pick<KhuyenMaiQuyTac, 'apDungCho'>,
  maSKU: string,
  maDanhMuc: string,
  danhMucCha: (ma: string) => string | null,
): boolean {
  const lineage: string[] = []
  for (let m: string | null = maDanhMuc; m && lineage.length < 10; m = danhMucCha(m)) lineage.push(m)
  const s = km.apDungCho
  if (lineage.some((m) => s.maDanhMucLoaiTru.includes(m))) return false
  if (s.loai === 'TAT_CA') return true
  if (s.loai === 'SAN_PHAM') return s.maSKU.includes(maSKU)
  return s.baoGomDanhMucCon ? lineage.some((m) => s.maDanhMuc.includes(m)) : s.maDanhMuc.includes(maDanhMuc)
}

// ---------------------------------------------------------------- số học
/** floor(amount × pct / 100), pct là chuỗi thập phân ("12", "12.5"). */
export function percentOf(amount: Vnd, pct: DecimalString): Vnd {
  const { units, scale } = parseDecimal(pct)
  return Number((BigInt(amount) * units) / (100n * 10n ** BigInt(scale)))
}

/** floor(a / b) cho số thập phân dương. */
export function floorDivDecimal(a: DecimalString, b: DecimalString): number {
  const x = parseDecimal(a)
  const y = parseDecimal(b)
  if (y.units <= 0n) throw new Error('Chia cho số không dương')
  return Number((x.units * 10n ** BigInt(y.scale)) / (y.units * 10n ** BigInt(x.scale)))
}

/** round(amount × part / whole), 0,5 lên — phần thành tiền ứng với `part` trên tổng `whole` (số thập phân dương). */
export function portionOf(amount: Vnd, part: DecimalString, whole: DecimalString): Vnd {
  if (compareDecimal(part, whole) >= 0) return amount
  const p = parseDecimal(part)
  const w = parseDecimal(whole)
  const num = BigInt(amount) * p.units * 10n ** BigInt(w.scale)
  const den = w.units * 10n ** BigInt(p.scale)
  return Number((2n * num + den) / (2n * den))
}

/** Tiền giảm của KM GIAM_GIA_HANG trên một dòng có thành tiền trước giảm `gross`. */
export function lineDiscount(km: Pick<KhuyenMaiQuyTac, 'uuDai'>, gross: Vnd): Vnd {
  const u = km.uuDai
  if (u.phanTramGiam !== null) {
    const v = percentOf(gross, u.phanTramGiam)
    return u.giamToiDaMoiDong !== null ? Math.min(v, u.giamToiDaMoiDong) : v
  }
  return u.soTienGiam !== null ? Math.min(u.soTienGiam, gross) : 0
}

/** Tiền giảm của KM GIAM_GIA_HOA_DON trên tiền hàng thuộc phạm vi `base`. */
export function invoiceDiscount(km: Pick<KhuyenMaiQuyTac, 'uuDai'>, base: Vnd): Vnd {
  const u = km.uuDai
  if (u.phanTramGiam !== null) {
    const v = percentOf(base, u.phanTramGiam)
    return u.giamToiDaHoaDon !== null ? Math.min(v, u.giamToiDaHoaDon) : v
  }
  return u.soTienGiam !== null ? Math.min(u.soTienGiam, base) : 0
}

// ---------------------------------------------------------------- engine
interface Candidate {
  km: KhuyenMaiQuyTac
  benefit: Vnd
  amounts: Map<number, Vnd>
  gifts: GiftEntitlement[]
}

const byRank = (a: { km: KhuyenMaiQuyTac; benefit: Vnd }, b: { km: KhuyenMaiQuyTac; benefit: Vnd }) =>
  b.km.uuTien - a.km.uuTien || b.benefit - a.benefit || a.km.maKhuyenMai.localeCompare(b.km.maKhuyenMai)

/** Chọn theo cộng dồn: đứng đầu không cộng dồn → chỉ nó; ngược lại → mọi ứng viên cho cộng dồn. */
function pick<T extends { km: KhuyenMaiQuyTac; benefit: Vnd }>(cands: T[]): T[] {
  const sorted = [...cands].sort(byRank)
  const top = sorted[0]
  if (!top) return []
  return top.km.choPhepCongDon ? sorted.filter((c) => c.km.choPhepCongDon) : [top]
}

export function evaluatePromotions(
  promotions: readonly KhuyenMaiQuyTac[],
  lines: readonly PromotionLine[],
  ctx: PromotionContext,
): PromotionResult {
  const empty: PromotionResult = { dong: lines.map(() => []), hoaDon: [], hangTang: [] }
  const eligible = promotions.filter((km) => isPromotionApplicable(km, ctx))
  if (!eligible.length || !lines.length) return empty
  const inScope = (km: KhuyenMaiQuyTac, i: number) => {
    const l = lines[i] as PromotionLine
    return inPromotionScope(km, l.maSKU, l.maDanhMuc, ctx.danhMucCha)
  }
  const gross = lines.map((l) => lineAmount(l.soLuong, l.donGia))
  const net = lines.map((l, i) => Math.max(0, (gross[i] ?? 0) - l.giamGiaDong))
  const baseQty = lines.map((l) => mulDecimal(l.soLuong, l.heSoQuyDoi))
  const tongTruocKm = net.reduce((s, v) => s + v, 0)
  const meetsOrder = (km: KhuyenMaiQuyTac, base: Vnd) =>
    km.dieuKien.giaTriDonToiThieu === null || base >= km.dieuKien.giaTriDonToiThieu

  // ---- Cấp hàng: theo từng SKU (thứ tự xuất hiện đầu tiên)
  const groups = new Map<string, number[]>()
  lines.forEach((l, i) => groups.set(l.maSKU, [...(groups.get(l.maSKU) ?? []), i]))
  const dong: AppliedPromotion[][] = lines.map(() => [])
  const hangTang: GiftEntitlement[] = []
  let lineBenefit = 0
  let anyLine = false
  let allLineStackable = true
  for (const idxs of groups.values()) {
    const cands: Candidate[] = []
    for (const km of eligible) {
      if (!meetsOrder(km, tongTruocKm)) continue
      const mine = idxs.filter((i) => inScope(km, i))
      if (!mine.length) continue
      const min = km.dieuKien.soLuongToiThieuMoiDong
      if (km.hinhThuc === 'GIAM_GIA_HANG') {
        const amounts = new Map<number, Vnd>()
        for (const i of mine) {
          if (min !== null && compareDecimal(baseQty[i] as string, min) < 0) continue
          let base = gross[i] ?? 0
          if (km.maLoHangApDung.length) {
            // KM theo lô: chỉ phần số lượng xuất từ các lô áp dụng
            const lots = lines[i]?.lo
            if (!lots?.length) continue
            const part = lots
              .filter((x) => km.maLoHangApDung.includes(x.maLoHang))
              .reduce((acc, x) => addDecimal(acc, x.soLuongQuyDoi), '0')
            if (!isPositiveDecimal(part)) continue
            base = portionOf(base, part, baseQty[i] as string)
          }
          const a = Math.min(lineDiscount(km, base), net[i] ?? 0)
          if (a > 0) amounts.set(i, a)
        }
        const benefit = [...amounts.values()].reduce((s, v) => s + v, 0)
        if (benefit > 0) cands.push({ km, benefit, amounts, gifts: [] })
      } else if (km.hinhThuc === 'MUA_HANG_TANG_HANG') {
        if (min === null || !isPositiveDecimal(min) || !km.uuDai.hangTang?.length) continue
        const bought = mine.reduce((s, i) => addDecimal(s, baseQty[i] as string), '0')
        const times = floorDivDecimal(bought, min)
        if (times < 1) continue
        const gifts: GiftEntitlement[] = []
        let benefit = 0
        for (const g of km.uuDai.hangTang) {
          const price = ctx.giaHangTang(g.maSKU)
          if (price === undefined || !isPositiveDecimal(g.soLuong)) continue
          const soLuong = mulDecimal(String(times), g.soLuong)
          gifts.push({ maKhuyenMai: km.maKhuyenMai, maSKU: g.maSKU, soLuong })
          benefit += lineAmount(soLuong, price)
        }
        if (gifts.length) cands.push({ km, benefit, amounts: new Map(), gifts })
      }
    }
    for (const c of pick(cands)) {
      for (const [i, amount] of c.amounts) {
        const room = (net[i] ?? 0) - (dong[i] as AppliedPromotion[]).reduce((s, x) => s + x.soTienGiam, 0)
        const a = Math.min(amount, room)
        if (a > 0) {
          ;(dong[i] as AppliedPromotion[]).push({ maKhuyenMai: c.km.maKhuyenMai, soTienGiam: a })
          lineBenefit += a
        }
      }
      for (const g of c.gifts) hangTang.push(g)
      lineBenefit += c.gifts.length ? c.benefit : 0
      anyLine = true
      if (!c.km.choPhepCongDon) allLineStackable = false
    }
  }

  // ---- Cấp hóa đơn
  const invoiceCands = (base: readonly Vnd[]) =>
    eligible.flatMap((km) => {
      if (km.hinhThuc !== 'GIAM_GIA_HOA_DON') return []
      const apDung = lines.map((_, i) => inScope(km, i))
      const sum = base.reduce((s, v, i) => (apDung[i] ? s + v : s), 0)
      if (sum <= 0 || !meetsOrder(km, sum)) return []
      const benefit = invoiceDiscount(km, sum)
      return benefit > 0 ? [{ km, benefit, apDung }] : []
    })
  const applyInvoice = (base: readonly Vnd[], chosen: ReturnType<typeof invoiceCands>) => {
    const rem = [...base]
    const out: PromotionResult['hoaDon'] = []
    for (const c of chosen) {
      const room = rem.map((v, i) => (c.apDung[i] ? v : 0))
      const a = Math.min(
        c.benefit,
        room.reduce((s, v) => s + v, 0),
      )
      if (a <= 0) continue
      allocateLargestRemainder(a, room).forEach((v, i) => (rem[i] = (rem[i] ?? 0) - v))
      out.push({ maKhuyenMai: c.km.maKhuyenMai, soTienGiam: a, apDung: c.apDung })
    }
    return out
  }
  const afterLine = net.map(
    (v, i) => v - (dong[i] as AppliedPromotion[]).reduce((s, x) => s + x.soTienGiam, 0),
  )
  const candA = invoiceCands(afterLine)
  const chosenA = !anyLine
    ? pick(candA)
    : allLineStackable
      ? pick(candA.filter((c) => c.km.choPhepCongDon))
      : []
  const hoaDonA = applyInvoice(afterLine, chosenA)
  const benefitA = lineBenefit + hoaDonA.reduce((s, x) => s + x.soTienGiam, 0)
  if (anyLine) {
    // Phương án B: 1 KM hóa đơn xung đột với KM cấp hàng, áp trên tiền hàng chưa có KM cấp hàng
    const conflicting = invoiceCands(net).filter((c) => !c.km.choPhepCongDon || !allLineStackable)
    const best = [...conflicting].sort(byRank)[0]
    if (best && best.benefit > benefitA) {
      return { dong: lines.map(() => []), hoaDon: applyInvoice(net, [best]), hangTang: [] }
    }
  }
  return { dong, hoaDon: hoaDonA, hangTang }
}
