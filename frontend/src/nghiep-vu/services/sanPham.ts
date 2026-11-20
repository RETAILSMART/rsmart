/**
 * Dịch vụ hàng hóa: thêm, sửa, đổi giá hàng loạt. Quy tắc hợp lệ dùng chung với form (domain/sanPhamRules.ts).
 * Đổi giá ⇒ đóng bản ghi Lich_su_gia đang hiệu lực + mở bản ghi mới (DATA_MODEL §6, B-08) + Audit_log.
 */
import type { MaVachGiaDong, MaVachGiaDongKetQua, MaVachGiaKetQua } from '../../api/types.ts'
import { internalBarcode, internalUnitBarcode, isValidSecondaryBarcode } from '../../domain/barcode.ts'
import { compareDecimal, isDecimalString, normalizeDecimal } from '../../domain/decimal.ts'
import { isVnd, lineAmount } from '../../domain/money.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import {
  DANH_MUC_HAN_CHE_TUOI,
  type SanPhamInput,
  type SanPhamRuleContext,
  normalizeTen,
  validateSanPham,
} from '../../domain/sanPhamRules.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { CollectionName, SanPhamRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, edit, invalid, nextCounter } from './core.ts'

export const SAN_PHAM_COLLECTIONS: readonly CollectionName[] = [
  'San_pham',
  'Danh_muc',
  'Don_vi_tinh',
  'Thuong_hieu',
  'Cau_hinh',
  'Ton_kho',
  'Lo_hang',
  'Lich_su_gia',
  'Bo_dem',
  'Audit_log',
]

function ruleContext(tx: Tx, ctx: ServiceContext, selfSKU: string | null): SanPhamRuleContext {
  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cfg) throw new Error('Thiếu Cau_hinh')
  const maVachDaDung = new Map<string, string>()
  const tenDaDung = new Map<string, string>()
  const pluDaDung = new Map<string, string>()
  for (const sp of tx.all('San_pham')) {
    if (sp.maSKU === selfSKU) continue
    for (const code of [sp.maVach, ...sp.maVachPhu, ...sp.donViQuyDoi.map((d) => d.maVach)])
      maVachDaDung.set(code, sp.maSKU)
    tenDaDung.set(normalizeTen(sp.tenSanPham), sp.maSKU)
    if (sp.maPLU) pluDaDung.set(sp.maPLU, sp.maSKU)
  }
  const ton = selfSKU
    ? tx.all('Ton_kho').find((t) => t.maSKU === selfSKU && t.maCuaHang === ctx.maCuaHang)
    : undefined
  return {
    danhMuc: new Map(tx.all('Danh_muc').map((d) => [d.maDanhMuc, d])),
    donVi: new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d])),
    thuongHieu: new Set(tx.all('Thuong_hieu').map((t) => t.maThuongHieu)),
    bienLaiGopToiThieuPhanTram: cfg.quyTacGiamGia.bienLaiGopToiThieuPhanTram,
    donViLamTronGia: cfg.quyTacGiamGia.donViLamTronGia,
    giaVonBinhQuan: ton?.giaVonBinhQuan ?? null,
    maVachDaDung,
    tenDaDung,
    pluDaDung,
  }
}

/** Chuẩn hóa đầu vào (cắt khoảng trắng, chuỗi rỗng → null) trước khi kiểm tra. */
function clean(input: SanPhamInput): SanPhamInput {
  const nul = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)
  return {
    ...input,
    tenSanPham: input.tenSanPham.trim().replace(/\s+/g, ' '),
    maVach: nul(input.maVach),
    maVachPhu: input.maVachPhu.map((c) => c.trim()).filter(Boolean),
    maPLU: nul(input.maPLU),
    quyCach: nul(input.quyCach),
    moTa: nul(input.moTa),
    donViQuyDoi: input.donViQuyDoi.map((d) => ({
      ...d,
      maVach: nul(d.maVach),
      heSoQuyDoi: d.heSoQuyDoi.trim(),
    })),
    mucTonToiThieu: nul(input.mucTonToiThieu),
    mucTonToiDa: nul(input.mucTonToiDa),
  }
}

/** Thành phần combo đã kiểm (DMC-27). */
interface ComboChuan {
  thanhPhan: NonNullable<SanPhamRecord['thanhPhanCombo']>
  giaVon: number
  hanCheDoTuoi: 18 | null
}

export const COMBO_TOI_THIEU = 2
export const COMBO_TOI_DA = 20

/**
 * Hàng COMBO (DMC-27, chủ dự án chốt 19/11/2026): 2–20 thành phần là hàng thường đang kinh doanh, không trùng, số lượng
 * hợp lệ theo đơn vị cơ bản của thành phần; combo không có đơn vị quy đổi, không theo dõi HSD, không dễ hỏng, đơn vị
 * không lẻ. Giá vốn = Σ max(giá vốn tham khảo, bình quân) × số lượng; có bia → hạn chế 18 tuổi.
 */
function chuanCombo(tx: Tx, ctx: ServiceContext, input: SanPhamInput, selfSKU: string | null): ComboChuan {
  const list = input.thanhPhanCombo ?? []
  const errors: Record<string, string> = {}
  if (list.length < COMBO_TOI_THIEU || list.length > COMBO_TOI_DA)
    errors.thanhPhanCombo = `Combo gồm ${COMBO_TOI_THIEU}–${COMBO_TOI_DA} mặt hàng thành phần`
  if (input.donViQuyDoi.length) errors.donViQuyDoi = 'Combo không có đơn vị quy đổi'
  if (input.theoDoiHanSuDung) errors.theoDoiHanSuDung = 'Combo không theo dõi HSD (lô nằm ở thành phần)'
  if (input.deHong) errors.deHong = 'Combo không đánh dấu dễ hỏng'
  if (input.mucTonToiThieu || input.mucTonToiDa) errors.mucTonToiThieu = 'Combo không có định mức tồn'
  const units = new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d]))
  if (units.get(input.maDonVi)?.choPhepSoLe) errors.maDonVi = 'Combo bán theo đơn vị nguyên (bộ, cái, hộp…)'
  const products = new Map(tx.all('San_pham').map((x) => [x.maSKU, x]))
  const ton = new Map(
    tx
      .all('Ton_kho')
      .filter((t) => t.maCuaHang === ctx.maCuaHang)
      .map((t) => [t.maSKU, t]),
  )
  const seen = new Set<string>()
  let giaVon = 0
  let tuoi: 18 | null = null
  const thanhPhan = list.map((c, i) => {
    const path = `thanhPhanCombo.${i}`
    const sp = products.get(c.maSKU)
    if (!sp || c.maSKU === selfSKU) errors[`${path}.maSKU`] = `Không có hàng ${c.maSKU}`
    else if (sp.loaiHang !== 'HANG_HOA') errors[`${path}.maSKU`] = `${sp.tenSanPham} không phải hàng thường`
    else if (!sp.dangKinhDoanh) errors[`${path}.maSKU`] = `${sp.tenSanPham} đã ngừng kinh doanh`
    if (seen.has(c.maSKU)) errors[`${path}.maSKU`] = 'Thành phần bị lặp'
    seen.add(c.maSKU)
    const qty = (c.soLuong ?? '').trim()
    const unit = sp ? units.get(sp.maDonVi) : undefined
    if (!isDecimalString(qty) || compareDecimal(qty, '0') <= 0) errors[`${path}.soLuong`] = 'Số lượng > 0'
    else if (unit && !isQuantityValidForUnit(qty, unit))
      errors[`${path}.soLuong`] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    if (sp && !errors[`${path}.soLuong`] && isDecimalString(qty)) {
      const cost = Math.max(sp.giaVonThamKhao, ton.get(sp.maSKU)?.giaVonBinhQuan ?? 0)
      giaVon += lineAmount(qty, cost)
      if (sp.hanCheDoTuoi) tuoi = sp.hanCheDoTuoi
    }
    return { maSKU: c.maSKU, soLuong: isDecimalString(qty) ? normalizeDecimal(qty) : qty }
  })
  if (Object.keys(errors).length)
    throw invalid(`Combo chưa hợp lệ (${Object.keys(errors).length} lỗi)`, { truongLoi: errors })
  return { thanhPhan, giaVon, hanCheDoTuoi: tuoi }
}

function assertValid(input: SanPhamInput, rc: SanPhamRuleContext): void {
  const errors = validateSanPham(input, rc)
  if (Object.keys(errors).length) {
    throw invalid(`Dữ liệu hàng hóa chưa hợp lệ (${Object.keys(errors).length} lỗi)`, { truongLoi: errors })
  }
}

/** Mọi giá theo đơn vị của một sản phẩm: maDonVi → giá. */
const pricesOf = (sp: Pick<SanPhamRecord, 'maDonVi' | 'giaBan' | 'donViQuyDoi'>) =>
  new Map([[sp.maDonVi, sp.giaBan], ...sp.donViQuyDoi.map((d) => [d.maDonVi, d.giaBan] as const)])

/** Ghi lịch sử giá cho các đơn vị có giá thay đổi / thêm mới / bị bỏ. */
function recordPriceChanges(
  tx: Tx,
  ctx: ServiceContext,
  maSKU: string,
  before: Map<string, number>,
  after: Map<string, number>,
  nguon: 'THU_CONG',
  ghiChu: string | null,
): number {
  let changed = 0
  const current = tx.all('Lich_su_gia').filter((r) => r.maSKU === maSKU && r.hieuLucDen === null)
  for (const unit of new Set([...before.keys(), ...after.keys()])) {
    const oldPrice = before.get(unit)
    const newPrice = after.get(unit)
    if (oldPrice === newPrice) continue
    const open = current.find((r) => r.maDonVi === unit)
    if (open) tx.put('Lich_su_gia', { ...open, hieuLucDen: ctx.now })
    if (newPrice !== undefined) {
      tx.put('Lich_su_gia', {
        _id: newObjectId(new Date(ctx.now)),
        maSKU,
        maDonVi: unit,
        giaBan: newPrice,
        hieuLucTu: ctx.now,
        hieuLucDen: null,
        nguon,
        nguoiThucHien: ctx.maNguoiDung,
        ghiChu,
      })
    }
    changed++
  }
  return changed
}

function buildRecord(
  input: SanPhamInput,
  base: Partial<SanPhamRecord> & Pick<SanPhamRecord, 'maSKU'>,
  ctx: ServiceContext,
  combo: ComboChuan | null = null,
): SanPhamRecord {
  return {
    ...(combo ? { thanhPhanCombo: combo.thanhPhan } : {}),
    _id: base._id ?? newObjectId(new Date(ctx.now)),
    maSKU: base.maSKU,
    maSKUCu: base.maSKUCu ?? [],
    tenSanPham: input.tenSanPham,
    maVach: input.maVach ?? internalBarcode(base.maSKU),
    maVachPhu: input.maVachPhu,
    maPLU: input.maDonVi === 'KG' ? (input.maPLU ?? base.maSKU.slice(-5)) : null,
    maDanhMuc: input.maDanhMuc,
    maThuongHieu: input.maThuongHieu,
    maDonVi: input.maDonVi,
    donViQuyDoi: input.donViQuyDoi.map((d) => ({
      maDonVi: d.maDonVi,
      heSoQuyDoi: normalizeDecimal(d.heSoQuyDoi),
      giaBan: d.giaBan,
      maVach: d.maVach ?? internalUnitBarcode(base.maSKU, Number(d.heSoQuyDoi)),
    })),
    loaiHang: combo ? 'COMBO' : (base.loaiHang ?? 'HANG_HOA'),
    giaBan: input.giaBan,
    giaVonThamKhao: input.giaVonThamKhao,
    quyCach: input.quyCach,
    theoDoiHanSuDung: input.theoDoiHanSuDung,
    deHong: input.deHong,
    dieuKienBaoQuan: input.dieuKienBaoQuan,
    soNgayCanhBaoHSD: input.soNgayCanhBaoHSD,
    hanCheDoTuoi: combo
      ? (combo.hanCheDoTuoi ?? DANH_MUC_HAN_CHE_TUOI[input.maDanhMuc] ?? null)
      : (DANH_MUC_HAN_CHE_TUOI[input.maDanhMuc] ?? null),
    thueSuatGTGT: input.thueSuatGTGT,
    moTa: input.moTa,
    anhSanPham: base.anhSanPham ?? [],
    dangKinhDoanh: input.dangKinhDoanh,
    loaiDuLieu: base.loaiDuLieu ?? 'THAT',
    giaDaXacMinh: base.giaDaXacMinh ?? true,
    nguonGia: base.nguonGia ?? 'Nhập tay khi tạo hàng hóa',
    ngayTao: base.ngayTao ?? ctx.now,
    ngayCapNhat: ctx.now,
  }
}

/** Mã sinh tự động có thể trùng mã người khác đã nhập tay (cực hiếm) → kiểm tra lại sau khi sinh. */
function assertGeneratedCodesFree(record: SanPhamRecord, rc: SanPhamRuleContext): void {
  for (const code of [record.maVach, ...record.donViQuyDoi.map((d) => d.maVach)]) {
    if (rc.maVachDaDung.has(code)) {
      throw new BusinessError(
        409,
        'TRUNG_MA_VACH',
        `Mã vạch ${code} đã dùng cho ${rc.maVachDaDung.get(code)} — nhập mã vạch khác`,
      )
    }
  }
  if (record.maPLU && rc.pluDaDung.has(record.maPLU)) {
    throw new BusinessError(
      409,
      'TRUNG_MA_PLU',
      `Mã PLU ${record.maPLU} đã dùng cho ${rc.pluDaDung.get(record.maPLU)}`,
    )
  }
}

export function createSanPham(tx: Tx, ctx: ServiceContext, raw: SanPhamInput): SanPhamRecord {
  const input = clean(raw)
  const combo = input.thanhPhanCombo?.length ? chuanCombo(tx, ctx, input, null) : null
  if (combo) input.giaVonThamKhao = combo.giaVon // giá vốn combo tự tính từ thành phần
  const rc = ruleContext(tx, ctx, null)
  assertValid(input, rc)
  const { ma: maSKU } = nextCounter(tx, 'SP')
  const record = buildRecord(input, { maSKU }, ctx, combo)
  assertGeneratedCodesFree(record, rc)
  tx.put('San_pham', record)
  tx.put('Ton_kho', {
    _id: newObjectId(new Date(ctx.now)),
    maCuaHang: ctx.maCuaHang,
    maSKU,
    soLuongTon: '0',
    soLuongDaGiuCho: '0',
    soLuongDatHangChoNhap: '0',
    giaVonBinhQuan: null,
    mucTonToiThieu: input.mucTonToiThieu,
    mucTonToiDa: input.mucTonToiDa,
    viTriKe: null,
    ngayCapNhat: ctx.now,
  })
  recordPriceChanges(tx, ctx, maSKU, new Map(), pricesOf(record), 'THU_CONG', 'Giá khi tạo hàng hóa')
  audit(tx, ctx, {
    hanhDong: 'TAO_SAN_PHAM',
    collection: 'San_pham',
    ma: maSKU,
    sau: { tenSanPham: record.tenSanPham, giaBan: record.giaBan, maDanhMuc: record.maDanhMuc },
  })
  return record
}

export function updateSanPham(
  tx: Tx,
  ctx: ServiceContext,
  maSKU: string,
  raw: SanPhamInput,
  phienBan: string,
): SanPhamRecord {
  const current = tx.all('San_pham').find((s) => s.maSKU === maSKU)
  if (!current) throw new BusinessError(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không tìm thấy hàng hóa ${maSKU}`)
  if (current.ngayCapNhat !== phienBan) {
    throw new BusinessError(
      409,
      'XUNG_DOT_PHIEN_BAN',
      'Hàng hóa vừa được người khác sửa — tải lại để xem bản mới nhất',
    )
  }
  const input = clean(raw)
  // DMC-27: loại hàng không đổi sau khi tạo; combo sửa thì gửi lại thành phần
  if (current.loaiHang !== 'COMBO' && input.thanhPhanCombo?.length)
    throw new BusinessError(409, 'KHONG_DOI_LOAI_HANG', 'Hàng thường không đổi thành combo — tạo combo mới')
  const hasLots = tx.all('Lo_hang').some((l) => l.maSKU === maSKU)
  if (hasLots && input.maDonVi !== current.maDonVi) {
    throw new BusinessError(
      409,
      'KHONG_DOI_DON_VI_CO_BAN',
      'Hàng đã có lô/tồn kho — không đổi được đơn vị cơ bản',
    )
  }
  if (hasLots && input.theoDoiHanSuDung !== current.theoDoiHanSuDung) {
    throw new BusinessError(
      409,
      'KHONG_DOI_THEO_DOI_HSD',
      'Hàng đã có lô — không bật/tắt được theo dõi hạn sử dụng',
    )
  }
  const combo = current.loaiHang === 'COMBO' ? chuanCombo(tx, ctx, input, maSKU) : null
  if (combo) input.giaVonThamKhao = combo.giaVon
  const rc = ruleContext(tx, ctx, maSKU)
  if (combo) rc.giaVonBinhQuan = null // combo không có tồn riêng
  assertValid(input, rc)
  const record = buildRecord(input, current, ctx, combo)
  assertGeneratedCodesFree(record, rc)
  const before = pricesOf(current)
  const after = pricesOf(record)
  const priceChanged = [...new Set([...before.keys(), ...after.keys()])].some(
    (u) => before.get(u) !== after.get(u),
  )
  if (priceChanged && !ctx.can('GIA_BAN_SUA')) {
    throw new BusinessError(403, 'KHONG_CO_QUYEN', 'Vai trò này không có quyền sửa giá bán (GIA_BAN_SUA)')
  }
  // Người có quyền sửa giá vừa đặt giá → giá đã đối chiếu thực tế (chủ dự án chốt 18/11/2026)
  if (priceChanged) Object.assign(record, { giaDaXacMinh: true, nguonGia: NGUON_GIA_SUA_TAY })
  tx.put('San_pham', record)
  const ton = tx.all('Ton_kho').find((t) => t.maSKU === maSKU && t.maCuaHang === ctx.maCuaHang)
  if (ton && (ton.mucTonToiThieu !== input.mucTonToiThieu || ton.mucTonToiDa !== input.mucTonToiDa)) {
    tx.put('Ton_kho', {
      ...edit(ton),
      mucTonToiThieu: input.mucTonToiThieu,
      mucTonToiDa: input.mucTonToiDa,
      ngayCapNhat: ctx.now,
    })
  }
  recordPriceChanges(tx, ctx, maSKU, before, after, 'THU_CONG', null)
  const diff = (r: SanPhamRecord) => ({
    tenSanPham: r.tenSanPham,
    giaBan: r.giaBan,
    maDanhMuc: r.maDanhMuc,
    dangKinhDoanh: r.dangKinhDoanh,
    donViQuyDoi: r.donViQuyDoi.map((d) => `${d.maDonVi}×${d.heSoQuyDoi}=${d.giaBan}`).join(', '),
  })
  audit(tx, ctx, {
    hanhDong: 'SUA_SAN_PHAM',
    collection: 'San_pham',
    ma: maSKU,
    truoc: diff(current),
    sau: diff(record),
  })
  return record
}

/** Nguồn giá khi người có quyền GIA_BAN_SUA tự đặt giá → giaDaXacMinh = true. */
const NGUON_GIA_SUA_TAY = 'Sửa tay — form hàng hóa'
const NGUON_GIA_THIET_LAP = 'Sửa tay — Thiết lập giá'

export interface PriceChange {
  maSKU: string
  maDonVi: string
  giaBan: number
}

/** Đổi giá hàng loạt (Thiết lập giá): tất cả hợp lệ mới ghi (all-or-nothing). */
export function updatePrices(
  tx: Tx,
  ctx: ServiceContext,
  changes: readonly PriceChange[],
  ghiChu: string | null,
): number {
  if (!changes.length) throw invalid('Chưa có thay đổi giá nào')
  if (changes.length > 1000) throw invalid('Tối đa 1.000 thay đổi giá mỗi lần lưu')
  const bySku = new Map<string, PriceChange[]>()
  for (const c of changes) bySku.set(c.maSKU, [...(bySku.get(c.maSKU) ?? []), c])
  const errors: Record<string, string> = {}
  const updates: Array<{ before: SanPhamRecord; after: SanPhamRecord }> = []
  for (const [maSKU, list] of bySku) {
    const sp = tx.all('San_pham').find((s) => s.maSKU === maSKU)
    if (!sp) throw new BusinessError(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không tìm thấy hàng hóa ${maSKU}`)
    const next = edit(sp)
    for (const c of list) {
      if (c.maDonVi === sp.maDonVi) next.giaBan = c.giaBan
      else {
        const unit = next.donViQuyDoi.find((d) => d.maDonVi === c.maDonVi)
        if (!unit) throw invalid(`${maSKU} không có đơn vị ${c.maDonVi}`)
        unit.giaBan = c.giaBan
      }
    }
    // Kiểm tra lại TOÀN BỘ quy tắc giá của sản phẩm sau khi áp mọi thay đổi (giá thùng phụ thuộc giá lẻ…)
    const rc = ruleContext(tx, ctx, maSKU)
    const fieldErrors = validateSanPham(
      {
        tenSanPham: next.tenSanPham,
        maVach: next.maVach,
        maVachPhu: next.maVachPhu,
        maPLU: next.maPLU,
        maDanhMuc: next.maDanhMuc,
        maThuongHieu: next.maThuongHieu,
        maDonVi: next.maDonVi,
        donViQuyDoi: next.donViQuyDoi,
        giaBan: next.giaBan,
        giaVonThamKhao: next.giaVonThamKhao,
        quyCach: next.quyCach,
        theoDoiHanSuDung: next.theoDoiHanSuDung,
        deHong: next.deHong,
        dieuKienBaoQuan: next.dieuKienBaoQuan,
        soNgayCanhBaoHSD: next.soNgayCanhBaoHSD,
        thueSuatGTGT: next.thueSuatGTGT,
        moTa: next.moTa,
        dangKinhDoanh: next.dangKinhDoanh,
        mucTonToiThieu: null,
        mucTonToiDa: null,
      },
      rc,
    )
    for (const [path, msg] of Object.entries(fieldErrors)) {
      if (path === 'giaBan') errors[`${maSKU}|${sp.maDonVi}`] = msg
      const m = /^donViQuyDoi\.(\d+)\.giaBan$/.exec(path)
      if (m) errors[`${maSKU}|${next.donViQuyDoi[Number(m[1])]?.maDonVi}`] = msg
    }
    next.ngayCapNhat = ctx.now
    updates.push({ before: sp, after: next })
  }
  if (Object.keys(errors).length) {
    throw invalid(`${Object.keys(errors).length} giá chưa hợp lệ — chưa lưu thay đổi nào`, {
      truongLoi: errors,
    })
  }
  let count = 0
  for (const { before, after } of updates) {
    tx.put('San_pham', { ...after, giaDaXacMinh: true, nguonGia: NGUON_GIA_THIET_LAP })
    count += recordPriceChanges(tx, ctx, after.maSKU, pricesOf(before), pricesOf(after), 'THU_CONG', ghiChu)
  }
  audit(tx, ctx, {
    hanhDong: 'DOI_GIA_BAN',
    collection: 'San_pham',
    ma: null,
    sau: { soThayDoi: count, sanPham: updates.map((u) => u.after.maSKU).slice(0, 50) },
    ghiChu,
  })
  return count
}

// ---------------------------------------------------------------- Mã vạch thật & giá bán từ file (Phase 7, 18/11/2026)
// Chủ dự án chốt: thêm cột "Mã vạch thật" + "Giá bán" vào file Excel đếm tồn. Mã vạch thật thêm vào mã vạch PHỤ (giữ mã
// nội bộ để in tem / tra cứu cũ); giá theo đơn vị của dòng, qua đúng quy tắc giá (biên, giá thùng ≤ giá lẻ × hệ số) và
// ghi Lich_su_gia; mặt hàng được nhập giá → giaDaXacMinh = true (kể cả khi giá không đổi — chủ cửa hàng đã đối chiếu).

export const MAX_DONG_MA_VACH_GIA = 3000
const NGUON_GIA_FILE = 'Chủ cửa hàng xác nhận — nhập từ file mã vạch & giá'

/** "8934563138165; 8936036020052" → 2 mã — tách theo dấu phẩy, chấm phẩy, xuống dòng, tab, khoảng trắng. */
export function tachMaVach(v: string | null): string[] {
  return [
    ...new Set(
      (v ?? '')
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
}

interface KeHoachMatHang {
  sp: SanPhamRecord
  next: SanPhamRecord
  rows: number[]
  coGia: boolean
}

function lapKeHoachMaVachGia(
  tx: Tx,
  ctx: ServiceContext,
  rows: readonly MaVachGiaDong[],
): { ketQua: MaVachGiaDongKetQua[]; keHoach: Map<string, KeHoachMatHang> } {
  if (!rows.length) throw invalid('File không có dòng nào có mã vạch thật hoặc giá bán')
  if (rows.length > MAX_DONG_MA_VACH_GIA)
    throw invalid(
      `Tối đa ${MAX_DONG_MA_VACH_GIA.toLocaleString('vi-VN')} dòng mỗi lần — chia file theo khu vực`,
    )
  const sanPham = tx.all('San_pham')
  const donViTheoTen = new Map(tx.all('Don_vi_tinh').map((d) => [normalizeTen(d.tenDonVi), d.maDonVi]))
  const findSp = (ma: string) => {
    const m = ma.trim()
    return sanPham.find((s) => s.maSKU === m || s.maVach === m || s.maVachPhu.includes(m))
  }
  // Mã vạch đang dùng trong database → mặt hàng
  const maVachDb = new Map<string, string>()
  for (const s of sanPham)
    for (const c of [s.maVach, ...s.maVachPhu, ...s.donViQuyDoi.map((d) => d.maVach)])
      maVachDb.set(c, s.maSKU)
  const maVachFile = new Map<string, { maSKU: string; dong: number }>()
  const giaFile = new Map<string, { gia: number; dong: number }>() // maSKU|maDonVi
  const keHoach = new Map<string, KeHoachMatHang>()

  const ketQua = rows.map((d, i): MaVachGiaDongKetQua => {
    const loi: Record<string, string> = {}
    const out: MaVachGiaDongKetQua = {
      dong: i,
      maSKU: null,
      tenSanPham: null,
      maDonVi: null,
      maVachThem: [],
      giaCu: null,
      giaMoi: d.giaBan,
      loi,
    }
    const sp = d.maHang.trim() ? findSp(d.maHang) : undefined
    if (!d.maHang.trim()) loi.maHang = 'Thiếu mã hàng'
    else if (!sp) loi.maHang = `Không có hàng "${d.maHang.trim()}"`
    if (!sp) return out
    out.maSKU = sp.maSKU
    out.tenSanPham = sp.tenSanPham
    const plan =
      keHoach.get(sp.maSKU) ??
      keHoach.set(sp.maSKU, { sp, next: edit(sp), rows: [], coGia: false }).get(sp.maSKU)!
    plan.rows.push(i)

    // Đơn vị của giá: mã hoặc tên ("Thùng"), trống = đơn vị cơ bản
    const dvRaw = (d.maDonVi ?? '').trim()
    const maDonVi = !dvRaw
      ? sp.maDonVi
      : sp.maDonVi === dvRaw.toUpperCase() || sp.donViQuyDoi.some((u) => u.maDonVi === dvRaw.toUpperCase())
        ? dvRaw.toUpperCase()
        : (donViTheoTen.get(normalizeTen(dvRaw)) ?? dvRaw.toUpperCase())
    out.maDonVi = maDonVi
    const unit = maDonVi === sp.maDonVi ? null : sp.donViQuyDoi.find((u) => u.maDonVi === maDonVi)
    if (maDonVi !== sp.maDonVi && !unit) loi.maDonVi = `${sp.tenSanPham} không có đơn vị ${dvRaw}`
    out.giaCu = unit ? unit.giaBan : maDonVi === sp.maDonVi ? sp.giaBan : null

    // Mã vạch thật → mã vạch phụ
    for (const code of tachMaVach(d.maVach)) {
      if (!isValidSecondaryBarcode(code)) {
        loi.maVach = `"${code}" không phải mã vạch hợp lệ (8–14 chữ số, đúng số kiểm tra)`
        continue
      }
      const db = maVachDb.get(code)
      if (db === sp.maSKU) continue // đã có trên chính mặt hàng này
      if (db) {
        loi.maVach = `Mã ${code} đang dùng cho ${db}`
        continue
      }
      const f = maVachFile.get(code)
      if (f && f.maSKU !== sp.maSKU) {
        loi.maVach = `Mã ${code} trùng dòng ${f.dong + 1} (${f.maSKU})`
        continue
      }
      if (f) continue // cùng mặt hàng, dòng khác (nhiều lô) đã thêm
      maVachFile.set(code, { maSKU: sp.maSKU, dong: i })
      plan.next.maVachPhu = [...plan.next.maVachPhu, code]
      out.maVachThem.push(code)
    }

    // Giá bán theo đơn vị
    if (d.giaBan !== null && !loi.maDonVi) {
      if (!isVnd(d.giaBan) || d.giaBan <= 0) loi.giaBan = 'Giá bán là số nguyên > 0 (VND)'
      else {
        const key = `${sp.maSKU}|${maDonVi}`
        const truoc = giaFile.get(key)
        if (truoc && truoc.gia !== d.giaBan)
          loi.giaBan = `Khác giá ở dòng ${truoc.dong + 1} (${truoc.gia.toLocaleString('vi-VN')})`
        else {
          giaFile.set(key, { gia: d.giaBan, dong: truoc?.dong ?? i })
          plan.coGia = true
          if (unit) {
            const u = plan.next.donViQuyDoi.find((x) => x.maDonVi === maDonVi)
            if (u) u.giaBan = d.giaBan
          } else plan.next.giaBan = d.giaBan
        }
      }
    }
    return out
  })

  // Kiểm lại toàn bộ quy tắc của từng mặt hàng sau khi áp mọi dòng (biên lãi, giá thùng, mã vạch)
  for (const [maSKU, plan] of keHoach) {
    const n = plan.next
    const errors = validateSanPham(
      {
        tenSanPham: n.tenSanPham,
        maVach: n.maVach,
        maVachPhu: n.maVachPhu,
        maPLU: n.maPLU,
        maDanhMuc: n.maDanhMuc,
        maThuongHieu: n.maThuongHieu,
        maDonVi: n.maDonVi,
        donViQuyDoi: n.donViQuyDoi,
        giaBan: n.giaBan,
        giaVonThamKhao: n.giaVonThamKhao,
        quyCach: n.quyCach,
        theoDoiHanSuDung: n.theoDoiHanSuDung,
        deHong: n.deHong,
        dieuKienBaoQuan: n.dieuKienBaoQuan,
        soNgayCanhBaoHSD: n.soNgayCanhBaoHSD,
        thueSuatGTGT: n.thueSuatGTGT,
        moTa: n.moTa,
        dangKinhDoanh: n.dangKinhDoanh,
        mucTonToiThieu: null,
        mucTonToiDa: null,
      },
      ruleContext(tx, ctx, maSKU),
    )
    for (const [path, msg] of Object.entries(errors)) {
      const m = /^donViQuyDoi\.(\d+)\.giaBan$/.exec(path)
      const unitCode = path === 'giaBan' ? n.maDonVi : m ? n.donViQuyDoi[Number(m[1])]?.maDonVi : null
      const phu = /^maVachPhu\.(\d+)$/.exec(path)
      const code = phu ? n.maVachPhu[Number(phu[1])] : null
      // Gắn lỗi vào dòng gây ra (dòng đặt giá đơn vị đó / dòng thêm mã đó); không có → dòng đầu của mặt hàng
      const dongGia = unitCode ? giaFile.get(`${maSKU}|${unitCode}`)?.dong : undefined
      const dongMa = code ? maVachFile.get(code)?.dong : undefined
      const target: number = dongGia ?? dongMa ?? (plan.rows[0] as number)
      const field = unitCode ? 'giaBan' : code ? 'maVach' : 'maHang'
      const r = ketQua[target]!
      r.loi[field] ??=
        unitCode && !giaFile.has(`${maSKU}|${unitCode}`)
          ? `Giá ${unitCode} hiện tại không hợp lệ: ${msg} — nhập giá mới cho đơn vị này`
          : msg
    }
  }
  return { ketQua, keHoach }
}

/** Xem trước (không ghi): kết quả từng dòng. */
export function kiemTraMaVachGia(
  tx: Tx,
  ctx: ServiceContext,
  rows: readonly MaVachGiaDong[],
): MaVachGiaDongKetQua[] {
  return lapKeHoachMaVachGia(tx, ctx, rows).ketQua
}

/** Ghi tất cả hoặc không: một dòng lỗi → không ghi gì. Đổi giá cần thêm quyền GIA_BAN_SUA. */
export function ghiMaVachGia(tx: Tx, ctx: ServiceContext, rows: readonly MaVachGiaDong[]): MaVachGiaKetQua {
  const { ketQua, keHoach } = lapKeHoachMaVachGia(tx, ctx, rows)
  const loi = ketQua.filter((r) => Object.keys(r.loi).length)
  if (loi.length)
    throw invalid(`${loi.length} dòng chưa hợp lệ — chưa ghi dòng nào`, {
      dongLoi: loi.map((r) => r.dong),
    })
  if ([...keHoach.values()].some((p) => p.coGia) && !ctx.can('GIA_BAN_SUA'))
    throw new BusinessError(403, 'KHONG_CO_QUYEN', 'Vai trò này không có quyền sửa giá bán (GIA_BAN_SUA)')
  let soMaVachThem = 0
  let soGiaDoi = 0
  let soGiaXacMinh = 0
  let soMatHang = 0
  for (const { sp, next, coGia } of keHoach.values()) {
    const them = next.maVachPhu.length - sp.maVachPhu.length
    const doiGia = [...pricesOf(next)].some(([u, g]) => pricesOf(sp).get(u) !== g)
    if (!them && !coGia) continue
    const doc: SanPhamRecord = {
      ...next,
      ...(coGia ? { giaDaXacMinh: true, nguonGia: NGUON_GIA_FILE } : {}),
      ngayCapNhat: ctx.now,
    }
    tx.put('San_pham', doc)
    if (doiGia)
      soGiaDoi += recordPriceChanges(
        tx,
        ctx,
        sp.maSKU,
        pricesOf(sp),
        pricesOf(next),
        'THU_CONG',
        NGUON_GIA_FILE,
      )
    soMaVachThem += them
    if (coGia) soGiaXacMinh++
    soMatHang++
  }
  const kq = { soMatHang, soMaVachThem, soGiaDoi, soGiaXacMinh }
  audit(tx, ctx, { hanhDong: 'NHAP_MA_VACH_GIA', collection: 'San_pham', ma: null, sau: { ...kq } })
  return kq
}
