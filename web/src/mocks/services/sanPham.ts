/**
 * Dịch vụ hàng hóa: thêm, sửa, đổi giá hàng loạt. Quy tắc hợp lệ dùng chung với form (domain/sanPhamRules.ts).
 * Đổi giá ⇒ đóng bản ghi Lich_su_gia đang hiệu lực + mở bản ghi mới (DATA_MODEL §6, B-08) + Audit_log.
 */
import { internalBarcode, internalUnitBarcode } from '../../domain/barcode.ts'
import { normalizeDecimal } from '../../domain/decimal.ts'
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
): SanPhamRecord {
  return {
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
    loaiHang: base.loaiHang ?? 'HANG_HOA',
    giaBan: input.giaBan,
    giaVonThamKhao: input.giaVonThamKhao,
    quyCach: input.quyCach,
    theoDoiHanSuDung: input.theoDoiHanSuDung,
    deHong: input.deHong,
    dieuKienBaoQuan: input.dieuKienBaoQuan,
    soNgayCanhBaoHSD: input.soNgayCanhBaoHSD,
    hanCheDoTuoi: DANH_MUC_HAN_CHE_TUOI[input.maDanhMuc] ?? null,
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
  const rc = ruleContext(tx, ctx, null)
  assertValid(input, rc)
  const { ma: maSKU } = nextCounter(tx, 'SP')
  const record = buildRecord(input, { maSKU }, ctx)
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
  const rc = ruleContext(tx, ctx, maSKU)
  assertValid(input, rc)
  const record = buildRecord(input, current, ctx)
  assertGeneratedCodesFree(record, rc)
  const before = pricesOf(current)
  const after = pricesOf(record)
  const priceChanged = [...new Set([...before.keys(), ...after.keys()])].some(
    (u) => before.get(u) !== after.get(u),
  )
  if (priceChanged && !ctx.can('GIA_BAN_SUA')) {
    throw new BusinessError(403, 'KHONG_CO_QUYEN', 'Vai trò này không có quyền sửa giá bán (GIA_BAN_SUA)')
  }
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
    tx.put('San_pham', after)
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
