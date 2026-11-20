/**
 * Quy tắc tạo/sửa khuyến mại — dùng chung cho form (hiện lỗi ngay tại ô nhập) và API (kiểm lại ở máy chủ):
 * - Kiểm tra field theo DATA_MODEL §13 `Khuyen_mai` và hình thức (plan.md 2.16).
 * - Rào chắn tài chính B-11: KM không được làm biên lãi gộp của BẤT KỲ SKU nào trong phạm vi xuống dưới sàn
 *   (`Cau_hinh.quyTacGiamGia.bienLaiGopToiThieuPhanTram`, ≥ 5%), xét ở tình huống xấu nhất:
 *   · Giảm theo dòng: mua đúng số lượng tối thiểu (trần giảm/dòng làm % giảm thực tế nhỏ dần khi mua nhiều hơn).
 *   · Giảm hóa đơn: tỷ lệ giảm lớn nhất có thể = min(% giảm, trần/giá trị đơn tối thiểu) hoặc số tiền/giá trị đơn tối thiểu.
 *   · Mua X tặng Y: doanh thu X so với giá vốn X + giá vốn hàng tặng.
 *   Xét mọi đơn vị bán (lẻ, lốc, thùng…) vì giá thùng thường thấp hơn giá lẻ × hệ số. Giá vốn = max(giá vốn tham
 *   khảo, giá vốn bình quân) như khi đặt giá bán.
 */
import { type LocalDate, isValidLocalDate } from './date.ts'
import {
  type DecimalString,
  fractionDigits,
  isDecimalString,
  isPositiveDecimal,
  parseDecimal,
} from './decimal.ts'
import { type Vnd, isVnd } from './money.ts'
import {
  HINH_THUC_HO_TRO,
  type HinhThucKhuyenMai,
  type KhuyenMaiQuyTac,
  floorDivDecimal,
  inPromotionScope,
  invoiceDiscount,
  lineDiscount,
} from './promotion.ts'
import type { FieldErrors } from './sanPhamRules.ts'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

/** Dữ liệu form khuyến mại (ngày hiệu lực là ngày giờ VN; máy chủ quy đổi ra 00:00 → 23:59:59.999 giờ VN). */
export interface KhuyenMaiInput {
  tenKhuyenMai: string
  moTa: string | null
  hinhThuc: HinhThucKhuyenMai
  apDungCho: KhuyenMaiQuyTac['apDungCho']
  dieuKien: KhuyenMaiQuyTac['dieuKien']
  uuDai: KhuyenMaiQuyTac['uuDai']
  tuNgay: LocalDate
  denNgay: LocalDate
  lichApDung: KhuyenMaiQuyTac['lichApDung']
  nhomKhachHangApDung: string[] | null
  choPhepCongDon: boolean
  uuTien: number
  gioiHanLuotMoiKhach: number | null
  tongLuotToiDa: number | null
}

export interface KhuyenMaiRuleContext {
  today: LocalDate
  tranGiamToiDaPhanTram: number
  danhMuc: ReadonlySet<string>
  /** maSKU → đơn vị cơ bản có cho số lẻ không, đang kinh doanh không. */
  sanPham: ReadonlyMap<string, { dangKinhDoanh: boolean; choPhepSoLe: boolean; soChuSoThapPhan: number }>
  nhomKhachHang: ReadonlySet<string>
  /** Sửa KM đã có: bỏ qua kiểm "ngày kết thúc ≥ hôm nay" nếu không đổi ngày. */
  denNgayCu?: LocalDate | null
}

const isPct = (v: string) => isDecimalString(v) && isPositiveDecimal(v) && fractionDigits(v) <= 2

export function validateKhuyenMai(input: KhuyenMaiInput, ctx: KhuyenMaiRuleContext): FieldErrors {
  const e: FieldErrors = {}
  const ten = input.tenKhuyenMai.trim()
  if (ten.length < 3 || ten.length > 150) e.tenKhuyenMai = 'Tên dài 3–150 ký tự'
  if (!HINH_THUC_HO_TRO.includes(input.hinhThuc)) e.hinhThuc = 'Hình thức chưa hỗ trợ'

  // ---- Phạm vi hàng
  const s = input.apDungCho
  if (s.loai === 'DANH_MUC' && !s.maDanhMuc.length) e['apDungCho.maDanhMuc'] = 'Chọn ít nhất 1 nhóm hàng'
  if (s.maDanhMuc.some((m) => !ctx.danhMuc.has(m))) e['apDungCho.maDanhMuc'] = 'Có nhóm hàng không tồn tại'
  if (s.loai === 'SAN_PHAM' && !s.maSKU.length) e['apDungCho.maSKU'] = 'Chọn ít nhất 1 hàng hóa'
  if (s.maSKU.some((m) => !ctx.sanPham.has(m))) e['apDungCho.maSKU'] = 'Có hàng hóa không tồn tại'
  if (s.maDanhMucLoaiTru.some((m) => !ctx.danhMuc.has(m)))
    e['apDungCho.maDanhMucLoaiTru'] = 'Có nhóm loại trừ không tồn tại'

  // ---- Điều kiện & ưu đãi theo hình thức
  const u = input.uuDai
  const d = input.dieuKien
  if (d.giaTriDonToiThieu !== null && (!isVnd(d.giaTriDonToiThieu) || d.giaTriDonToiThieu < 0))
    e['dieuKien.giaTriDonToiThieu'] = 'Số tiền ≥ 0'
  if (
    d.soLuongToiThieuMoiDong !== null &&
    !(isDecimalString(d.soLuongToiThieuMoiDong) && isPositiveDecimal(d.soLuongToiThieuMoiDong))
  )
    e['dieuKien.soLuongToiThieuMoiDong'] = 'Số lượng > 0'
  const pctOrAmount = (capKey: 'giamToiDaMoiDong' | 'giamToiDaHoaDon') => {
    const hasPct = u.phanTramGiam !== null
    const hasAmount = u.soTienGiam !== null
    if (hasPct === hasAmount) e['uuDai.phanTramGiam'] = 'Nhập % giảm HOẶC số tiền giảm'
    if (hasPct) {
      const pct = u.phanTramGiam as string
      if (!isPct(pct)) e['uuDai.phanTramGiam'] = '% giảm > 0, tối đa 2 chữ số thập phân'
      else if (
        parseDecimal(pct).units >
        BigInt(ctx.tranGiamToiDaPhanTram) * 10n ** BigInt(parseDecimal(pct).scale)
      )
        e['uuDai.phanTramGiam'] =
          `Không vượt trần giảm ${ctx.tranGiamToiDaPhanTram}% (Thiết lập → Quy tắc kinh doanh)`
      const cap = u[capKey]
      if (cap !== null && (!isVnd(cap) || cap < 1)) e[`uuDai.${capKey}`] = 'Số tiền ≥ 1'
    }
    if (hasAmount && (!isVnd(u.soTienGiam) || (u.soTienGiam as number) < 1))
      e['uuDai.soTienGiam'] = 'Số tiền ≥ 1'
  }
  if (input.hinhThuc === 'GIAM_GIA_HANG') {
    pctOrAmount('giamToiDaMoiDong')
  } else if (input.hinhThuc === 'GIAM_GIA_HOA_DON') {
    pctOrAmount('giamToiDaHoaDon')
    if (u.soTienGiam !== null && !d.giaTriDonToiThieu)
      e['dieuKien.giaTriDonToiThieu'] = 'Giảm số tiền cố định cần giá trị đơn tối thiểu'
  } else if (input.hinhThuc === 'MUA_HANG_TANG_HANG') {
    if (d.soLuongToiThieuMoiDong === null) e['dieuKien.soLuongToiThieuMoiDong'] = 'Nhập số lượng mua (X)'
    const gifts = u.hangTang ?? []
    if (!gifts.length) e['uuDai.hangTang'] = 'Chọn ít nhất 1 hàng tặng'
    if (gifts.length > 5) e['uuDai.hangTang'] = 'Tối đa 5 hàng tặng'
    gifts.forEach((g, i) => {
      const sp = ctx.sanPham.get(g.maSKU)
      if (!sp) e[`uuDai.hangTang.${i}.maSKU`] = 'Hàng tặng không tồn tại'
      else if (!sp.dangKinhDoanh) e[`uuDai.hangTang.${i}.maSKU`] = 'Hàng tặng đã ngừng kinh doanh'
      if (!isDecimalString(g.soLuong) || !isPositiveDecimal(g.soLuong))
        e[`uuDai.hangTang.${i}.soLuong`] = 'Số lượng tặng > 0'
      else if (
        sp &&
        (sp.choPhepSoLe ? fractionDigits(g.soLuong) > sp.soChuSoThapPhan : fractionDigits(g.soLuong) > 0)
      )
        e[`uuDai.hangTang.${i}.soLuong`] = sp.choPhepSoLe
          ? `Tối đa ${sp.soChuSoThapPhan} chữ số thập phân`
          : 'Số nguyên'
    })
  }

  // ---- Thời gian
  if (!isValidLocalDate(input.tuNgay)) e.tuNgay = 'Chọn ngày bắt đầu'
  if (!isValidLocalDate(input.denNgay)) e.denNgay = 'Chọn ngày kết thúc'
  else if (isValidLocalDate(input.tuNgay) && input.denNgay < input.tuNgay)
    e.denNgay = 'Ngày kết thúc trước ngày bắt đầu'
  else if (input.denNgay < ctx.today && input.denNgay !== ctx.denNgayCu) e.denNgay = 'Ngày kết thúc đã qua'
  const thu = input.lichApDung.thuTrongTuan
  if (
    thu !== null &&
    (!thu.length ||
      thu.some((t) => !Number.isInteger(t) || t < 1 || t > 7) ||
      new Set(thu).size !== thu.length)
  )
    e['lichApDung.thuTrongTuan'] = 'Chọn ít nhất 1 ngày trong tuần'
  const khung = input.lichApDung.khungGio
  if (khung !== null) {
    if (!khung.length || khung.length > 3) e['lichApDung.khungGio'] = 'Từ 1 đến 3 khung giờ'
    khung.forEach((k, i) => {
      if (!HHMM.test(k.tu) || !HHMM.test(k.den)) e[`lichApDung.khungGio.${i}`] = 'Giờ dạng HH:mm'
      else if (k.tu === k.den) e[`lichApDung.khungGio.${i}`] = 'Giờ bắt đầu khác giờ kết thúc'
    })
  }

  // ---- Đối tượng & giới hạn
  const nhom = input.nhomKhachHangApDung
  if (nhom !== null && (!nhom.length || nhom.some((n) => !ctx.nhomKhachHang.has(n))))
    e.nhomKhachHangApDung = 'Chọn nhóm khách hàng hợp lệ'
  if (!Number.isInteger(input.uuTien) || input.uuTien < 0 || input.uuTien > 1000) e.uuTien = 'Ưu tiên 0–1000'
  for (const k of ['gioiHanLuotMoiKhach', 'tongLuotToiDa'] as const) {
    const v = input[k]
    if (v !== null && (!Number.isInteger(v) || v < 1)) e[k] = 'Số nguyên ≥ 1'
  }
  return e
}

// ================================================================ Rào chắn biên (B-11)
export interface MarginProduct {
  maSKU: string
  tenSanPham: string
  maDanhMuc: string
  dangKinhDoanh: boolean
  /** Giá vốn kiểm sàn / đơn vị cơ bản (VND). */
  giaVon: Vnd
  donVi: Array<{ maDonVi: string; tenDonVi: string; heSoQuyDoi: DecimalString; giaBan: Vnd }>
}

export interface MarginRow {
  maSKU: string
  tenSanPham: string
  maDanhMuc: string
  maDonVi: string
  tenDonVi: string
  giaBan: Vnd
  /** Giá bình quân / đơn vị sau KM ở tình huống xấu nhất (để hiển thị). */
  giaSauKm: Vnd
  /** Biên lãi gộp sau KM (bps, làm tròn xuống). */
  bienSauKmBps: number
  datSan: boolean
}

const S = 1_000_000n // mọi lượng tiền × 10^6 (số lượng/hệ số ≤ 3 chữ số thập phân ⇒ phép nhân chính xác)
const scaled = (v: DecimalString) => {
  const { units, scale } = parseDecimal(v)
  return (units * S) / 10n ** BigInt(scale)
}
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b

/** Tỷ lệ giảm lớn nhất của KM hóa đơn: phân số rn/rd (≤ 1). */
function invoiceWorstRate(km: Pick<KhuyenMaiQuyTac, 'uuDai' | 'dieuKien'>): [bigint, bigint] {
  const v = km.dieuKien.giaTriDonToiThieu
  const u = km.uuDai
  if (u.phanTramGiam !== null) {
    const { units, scale } = parseDecimal(u.phanTramGiam)
    let rn = units
    let rd = 100n * 10n ** BigInt(scale)
    if (u.giamToiDaHoaDon !== null && v) {
      // min(%, trần / V)
      if (BigInt(u.giamToiDaHoaDon) * rd < rn * BigInt(v)) [rn, rd] = [BigInt(u.giamToiDaHoaDon), BigInt(v)]
    }
    return rn > rd ? [1n, 1n] : [rn, rd]
  }
  if (u.soTienGiam !== null && v)
    return BigInt(u.soTienGiam) >= BigInt(v) ? [1n, 1n] : [BigInt(u.soTienGiam), BigInt(v)]
  return [1n, 1n]
}

/**
 * Biên lãi gộp sau KM của mọi SKU × đơn vị trong phạm vi (SKU đang kinh doanh), xấu nhất trước.
 * `giaVonHangTang` cần cho MUA_HANG_TANG_HANG (giá vốn / đơn vị cơ bản của hàng tặng).
 */
export function promotionMarginRows(
  km: Pick<KhuyenMaiQuyTac, 'hinhThuc' | 'apDungCho' | 'dieuKien' | 'uuDai'>,
  products: readonly MarginProduct[],
  opts: {
    bienToiThieuPhanTram: number
    danhMucCha: (ma: string) => string | null
    giaVonHangTang?: (maSKU: string) => Vnd | undefined
  },
): MarginRow[] {
  const m = BigInt(opts.bienToiThieuPhanTram)
  const rows: MarginRow[] = []
  const giftCost =
    km.hinhThuc === 'MUA_HANG_TANG_HANG'
      ? (km.uuDai.hangTang ?? []).reduce(
          (sum, g) => sum + scaled(g.soLuong) * BigInt(opts.giaVonHangTang?.(g.maSKU) ?? 0),
          0n,
        )
      : 0n
  for (const p of products) {
    if (!p.dangKinhDoanh || !inPromotionScope(km, p.maSKU, p.maDanhMuc, opts.danhMucCha)) continue
    for (const u of p.donVi) {
      if (u.giaBan <= 0) continue
      const heSo = scaled(u.heSoQuyDoi)
      let rev: bigint // doanh thu × S
      let cost: bigint // giá vốn × S
      let qty: bigint // số đơn vị bán (để tính giá bình quân)
      if (km.hinhThuc === 'GIAM_GIA_HOA_DON') {
        const [rn, rd] = invoiceWorstRate(km)
        // Nhân cả doanh thu & giá vốn với rd để giữ số nguyên
        rev = BigInt(u.giaBan) * (rd - rn) * S
        cost = BigInt(p.giaVon) * heSo * rd
        qty = rd
      } else {
        const min = km.dieuKien.soLuongToiThieuMoiDong
        const n = min ? ceilDiv(scaled(min), heSo) || 1n : 1n
        const gross = BigInt(u.giaBan) * n
        cost = BigInt(p.giaVon) * heSo * n
        if (km.hinhThuc === 'GIAM_GIA_HANG') {
          rev = (gross - BigInt(lineDiscount(km, Number(gross)))) * S
        } else {
          rev = gross * S
          const times = min ? BigInt(floorDivDecimal(formatScaled(heSo * n), min)) : 0n
          cost += times * giftCost
        }
        qty = n
      }
      const datSan = rev > 0n && (rev - cost) * 100n >= rev * m
      const bps = rev > 0n ? Number(floorDiv((rev - cost) * 10_000n, rev)) : -10_000
      rows.push({
        maSKU: p.maSKU,
        tenSanPham: p.tenSanPham,
        maDanhMuc: p.maDanhMuc,
        maDonVi: u.maDonVi,
        tenDonVi: u.tenDonVi,
        giaBan: u.giaBan,
        giaSauKm: Number((2n * rev + qty * S) / (2n * qty * S)),
        bienSauKmBps: bps,
        datSan,
      })
    }
  }
  return rows.sort((a, b) => a.bienSauKmBps - b.bienSauKmBps || a.maSKU.localeCompare(b.maSKU))
}

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q
}

function formatScaled(v: bigint): DecimalString {
  const s = v.toString().padStart(7, '0')
  return `${s.slice(0, -6)}.${s.slice(-6)}`.replace(/\.?0+$/, '')
}

/** Tiền giảm dự kiến của KM cho một dòng/hóa đơn mẫu (để hiển thị ví dụ trên form). */
export function sampleDiscount(km: Pick<KhuyenMaiQuyTac, 'hinhThuc' | 'uuDai'>, amount: Vnd): Vnd {
  return km.hinhThuc === 'GIAM_GIA_HOA_DON' ? invoiceDiscount(km, amount) : lineDiscount(km, amount)
}
