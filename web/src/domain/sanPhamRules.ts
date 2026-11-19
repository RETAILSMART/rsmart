/**
 * Quy tắc hợp lệ của hàng hóa khi thêm/sửa — dùng chung cho form (báo lỗi tại chỗ) và API (chặn ghi).
 * Bám đúng bất biến của database: check_seed I-03 (mã vạch), I-04 (biên giá), I-16 (bia ⇔ 18 tuổi),
 * I-17 (tên duy nhất), I-22 (dễ hỏng ⇒ theo dõi HSD), I-23 (bảo quản mát ⇒ dễ hỏng); schema San_pham.
 */
import { isValidEan13, isValidSecondaryBarcode } from './barcode.ts'
import { type DecimalString, compareDecimal, isDecimalString } from './decimal.ts'
import { type Vnd, formatVnd, isVnd } from './money.ts'
import { meetsMarginFloor, minListPrice } from './pricing.ts'
import { type UnitRule, isQuantityValidForUnit } from './uom.ts'

export type DieuKienBaoQuan = 'THUONG' | 'MAT' | 'DONG_LANH'

/** Nhóm hàng có hạn chế tuổi người mua theo luật (Luật 44/2019/QH14 — bia). */
export const DANH_MUC_HAN_CHE_TUOI: Readonly<Record<string, 18>> = { DM_BIA: 18 }

export interface DonViQuyDoiInput {
  maDonVi: string
  heSoQuyDoi: DecimalString
  giaBan: Vnd
  /** null/'' → hệ thống sinh mã nội bộ 201… (cần hệ số nguyên 2–999). */
  maVach: string | null
}

/** Dữ liệu người dùng nhập khi thêm/sửa hàng hóa (body của POST/PUT /san-pham). */
export interface SanPhamInput {
  tenSanPham: string
  /** null/'' → hệ thống sinh mã nội bộ 200…. */
  maVach: string | null
  maVachPhu: string[]
  /** Chỉ cho hàng bán theo KG; null với hàng KG → hệ thống sinh từ số SKU. */
  maPLU: string | null
  maDanhMuc: string
  maThuongHieu: string | null
  maDonVi: string
  donViQuyDoi: DonViQuyDoiInput[]
  giaBan: Vnd
  giaVonThamKhao: Vnd
  quyCach: string | null
  theoDoiHanSuDung: boolean
  deHong: boolean
  dieuKienBaoQuan: DieuKienBaoQuan
  soNgayCanhBaoHSD: number | null
  thueSuatGTGT: 0 | 5 | 8 | 10 | null
  moTa: string | null
  dangKinhDoanh: boolean
  mucTonToiThieu: DecimalString | null
  mucTonToiDa: DecimalString | null
  /**
   * Hàng COMBO (DMC-27): 2–20 thành phần (hàng thường), số lượng theo đơn vị cơ bản của thành phần. Chỉ khai khi TẠO
   * (loại hàng không đổi sau khi tạo); sửa combo thì gửi lại danh sách thành phần. Vắng / null = hàng thường.
   */
  thanhPhanCombo?: Array<{ maSKU: string; soLuong: DecimalString }> | null
}

export interface SanPhamRuleContext {
  danhMuc: ReadonlyMap<string, { laDanhMucLa: boolean }>
  donVi: ReadonlyMap<string, UnitRule>
  thuongHieu: ReadonlySet<string>
  bienLaiGopToiThieuPhanTram: number
  donViLamTronGia: number
  /** Giá vốn bình quân thực tế (khi sửa hàng đã có tồn) — biên phải đạt so với max(giá vốn tham khảo, giá này). */
  giaVonBinhQuan: Vnd | null
  /** Mã vạch / tên / PLU đang dùng ở SẢN PHẨM KHÁC → mã hàng sở hữu. */
  maVachDaDung: ReadonlyMap<string, string>
  tenDaDung: ReadonlyMap<string, string>
  pluDaDung: ReadonlyMap<string, string>
}

/** Lỗi theo đường dẫn field (VD "donViQuyDoi.0.giaBan") → thông báo tiếng Việt. */
export type FieldErrors = Record<string, string>

export const normalizeTen = (ten: string) => ten.trim().replace(/\s+/g, ' ').toLowerCase()

const priceProblem = (gia: unknown, label: string): string | null => {
  if (!isVnd(gia) || gia < 100) return `${label} phải là số nguyên ≥ 100 ₫`
  if (gia % 100 !== 0) return `${label} phải là bội số của 100 ₫`
  return null
}

export function validateSanPham(input: SanPhamInput, ctx: SanPhamRuleContext): FieldErrors {
  const e: FieldErrors = {}
  const ten = input.tenSanPham.trim()
  if (ten.length < 3 || ten.length > 200) e.tenSanPham = 'Tên hàng dài từ 3 đến 200 ký tự'
  else if (ctx.tenDaDung.has(normalizeTen(ten)))
    e.tenSanPham = `Tên đã dùng cho ${ctx.tenDaDung.get(normalizeTen(ten))}`

  const dm = ctx.danhMuc.get(input.maDanhMuc)
  if (!dm) e.maDanhMuc = 'Chọn nhóm hàng'
  else if (!dm.laDanhMucLa) e.maDanhMuc = 'Chỉ chọn nhóm hàng cấp cuối (nhóm lá)'
  if (input.maThuongHieu !== null && !ctx.thuongHieu.has(input.maThuongHieu))
    e.maThuongHieu = 'Thương hiệu không tồn tại'

  const baseUnit = ctx.donVi.get(input.maDonVi)
  if (!baseUnit) e.maDonVi = 'Chọn đơn vị cơ bản'

  const giaErr = priceProblem(input.giaBan, 'Giá bán')
  if (giaErr) e.giaBan = giaErr
  if (!isVnd(input.giaVonThamKhao) || input.giaVonThamKhao < 0)
    e.giaVonThamKhao = 'Giá vốn là số nguyên ≥ 0 ₫'
  const cost = Math.max(isVnd(input.giaVonThamKhao) ? input.giaVonThamKhao : 0, ctx.giaVonBinhQuan ?? 0)
  const floor = ctx.bienLaiGopToiThieuPhanTram
  if (!giaErr && !e.giaVonThamKhao && !meetsMarginFloor(input.giaBan, cost, floor)) {
    e.giaBan = `Biên lãi gộp dưới ${floor}% — giá tối thiểu ${formatVnd(minListPrice(cost, floor, ctx.donViLamTronGia))}`
  }

  // ---- Mã vạch: hợp lệ và duy nhất trong cả hệ thống (kể cả giữa các mã của chính sản phẩm này)
  const seen = new Map<string, string>()
  const checkCode = (code: string, path: string, kind: 'EAN13' | 'PHU') => {
    if (kind === 'EAN13' ? !isValidEan13(code) : !isValidSecondaryBarcode(code)) {
      e[path] =
        kind === 'EAN13'
          ? 'Mã vạch phải là EAN-13 (13 số) đúng số kiểm tra'
          : 'Mã vạch 8–14 số, đúng số kiểm tra'
    } else if (ctx.maVachDaDung.has(code)) {
      e[path] = `Mã vạch đã dùng cho ${ctx.maVachDaDung.get(code)}`
    } else if (seen.has(code)) {
      e[path] = `Trùng với ${seen.get(code)}`
    }
    seen.set(
      code,
      path === 'maVach'
        ? 'mã vạch chính'
        : path.startsWith('maVachPhu')
          ? 'mã vạch phụ'
          : 'mã vạch đơn vị khác',
    )
  }
  if (input.maVach) checkCode(input.maVach, 'maVach', 'EAN13')
  input.maVachPhu.forEach((code, i) => checkCode(code, `maVachPhu.${i}`, 'PHU'))

  // ---- PLU ⇔ hàng KG (cân điện tử)
  if (input.maPLU !== null && input.maPLU !== '') {
    if (input.maDonVi !== 'KG') e.maPLU = 'Mã PLU chỉ dành cho hàng bán theo KG'
    else if (!/^\d{5}$/.test(input.maPLU)) e.maPLU = 'Mã PLU gồm đúng 5 chữ số'
    else if (ctx.pluDaDung.has(input.maPLU)) e.maPLU = `Mã PLU đã dùng cho ${ctx.pluDaDung.get(input.maPLU)}`
  }

  // ---- Đơn vị quy đổi
  const units = new Set<string>()
  input.donViQuyDoi.forEach((q, i) => {
    const p = `donViQuyDoi.${i}`
    if (!ctx.donVi.has(q.maDonVi)) e[`${p}.maDonVi`] = 'Chọn đơn vị'
    else if (q.maDonVi === input.maDonVi) e[`${p}.maDonVi`] = 'Trùng đơn vị cơ bản'
    else if (units.has(q.maDonVi)) e[`${p}.maDonVi`] = 'Đơn vị bị lặp'
    units.add(q.maDonVi)

    const heSoOk = isDecimalString(q.heSoQuyDoi) && compareDecimal(q.heSoQuyDoi, '1') > 0
    if (!heSoOk) e[`${p}.heSoQuyDoi`] = 'Hệ số quy đổi phải > 1'
    else if (baseUnit && !isQuantityValidForUnit(q.heSoQuyDoi, baseUnit)) {
      e[`${p}.heSoQuyDoi`] = baseUnit.choPhepSoLe
        ? `Tối đa ${baseUnit.soChuSoThapPhan} chữ số thập phân`
        : 'Đơn vị cơ bản không cho số lẻ — hệ số phải là số nguyên'
    }

    const unitPriceErr = priceProblem(q.giaBan, 'Giá bán')
    if (unitPriceErr) e[`${p}.giaBan`] = unitPriceErr
    else if (heSoOk && !giaErr) {
      if (!priceNotAboveRetail(q.giaBan, input.giaBan, q.heSoQuyDoi)) {
        e[`${p}.giaBan`] = 'Không được cao hơn giá lẻ × hệ số'
      } else if (!meetsMarginFloor(q.giaBan, cost, floor, q.heSoQuyDoi)) {
        e[`${p}.giaBan`] =
          `Biên dưới ${floor}% — tối thiểu ${formatVnd(minListPrice(cost, floor, ctx.donViLamTronGia, q.heSoQuyDoi))}`
      }
    }

    if (q.maVach) checkCode(q.maVach, `${p}.maVach`, 'EAN13')
    else if (heSoOk && !/^\d+$/.test(q.heSoQuyDoi.replace(/\.0+$/, ''))) {
      e[`${p}.maVach`] = 'Hệ số không nguyên — nhập mã vạch của đơn vị này'
    } else if (heSoOk && Number(q.heSoQuyDoi) > 999) {
      e[`${p}.maVach`] = 'Hệ số > 999 — nhập mã vạch của đơn vị này'
    }
  })

  // ---- Hạn dùng & bảo quản
  if (input.deHong && !input.theoDoiHanSuDung)
    e.theoDoiHanSuDung = 'Hàng dễ hỏng bắt buộc theo dõi hạn sử dụng'
  if (input.dieuKienBaoQuan === 'MAT' && !input.deHong) e.deHong = 'Hàng bảo quản mát phải đánh dấu dễ hỏng'
  if (input.soNgayCanhBaoHSD !== null) {
    if (!input.theoDoiHanSuDung) e.soNgayCanhBaoHSD = 'Chỉ đặt khi theo dõi hạn sử dụng'
    else if (
      !Number.isInteger(input.soNgayCanhBaoHSD) ||
      input.soNgayCanhBaoHSD < 1 ||
      input.soNgayCanhBaoHSD > 365
    ) {
      e.soNgayCanhBaoHSD = 'Từ 1 đến 365 ngày'
    }
  }
  if (input.thueSuatGTGT !== null && ![0, 5, 8, 10].includes(input.thueSuatGTGT))
    e.thueSuatGTGT = 'Thuế suất 0, 5, 8 hoặc 10%'

  // ---- Định mức tồn (đơn vị cơ bản)
  for (const key of ['mucTonToiThieu', 'mucTonToiDa'] as const) {
    const v = input[key]
    if (v === null || v === '') continue
    if (!isDecimalString(v) || compareDecimal(v, '0') < 0) e[key] = 'Số lượng ≥ 0'
    else if (baseUnit && !isQuantityValidForUnit(v, baseUnit)) e[key] = 'Sai quy tắc số lẻ của đơn vị cơ bản'
  }
  if (
    !e.mucTonToiThieu &&
    !e.mucTonToiDa &&
    input.mucTonToiThieu &&
    input.mucTonToiDa &&
    compareDecimal(input.mucTonToiThieu, input.mucTonToiDa) > 0
  ) {
    e.mucTonToiDa = 'Định mức tối đa phải ≥ tối thiểu'
  }
  if ((input.quyCach ?? '').length > 100) e.quyCach = 'Tối đa 100 ký tự'
  if ((input.moTa ?? '').length > 2000) e.moTa = 'Tối đa 2.000 ký tự'
  return e
}

/** Giá đơn vị quy đổi không cao hơn giá lẻ × hệ số (mua theo thùng không đắt hơn mua lẻ) — I-04. */
export function priceNotAboveRetail(giaDonVi: Vnd, giaLe: Vnd, heSoQuyDoi: DecimalString): boolean {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(heSoQuyDoi)
  if (!m) return false
  const frac = m[2] ?? ''
  return BigInt(giaDonVi) * 10n ** BigInt(frac.length) <= BigInt(giaLe) * BigInt((m[1] ?? '0') + frac)
}
