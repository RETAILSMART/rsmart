/**
 * Mua hàng (DATA_MODEL §6, CLAUDE.md §8.2): đặt hàng nhập (PO) → nhập hàng (tạo lô, giá vốn BQ, công nợ NCC,
 * phiếu chi) → trả hàng nhập; trả nợ NCC. Mỗi thao tác = một giao dịch (lỗi ở đâu cũng không ghi gì).
 * Tiền trả/nhận của NCC luôn đi qua QUỸ CHUNG (So_quy.maCa = null) — chủ dự án chốt 13/11/2026.
 */
import { type LocalDate, isValidLocalDate } from '../../domain/date.ts'
import {
  addDecimal,
  compareDecimal,
  isDecimalString,
  isPositiveDecimal,
  minDecimal,
  mulDecimal,
  normalizeDecimal,
  subDecimal,
} from '../../domain/decimal.ts'
import { lineAmount, isVnd } from '../../domain/money.ts'
import { PurchaseError, computePhieuNhap, movingAverageCost } from '../../domain/purchase.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type {
  CollectionName,
  DatHangNhapRecord,
  LoHangRecord,
  NccSanPhamRecord,
  NhaCungCapRecord,
  PhieuNhapRecord,
  SanPhamRecord,
  TraHangNhapRecord,
} from '../records.ts'
import { BusinessError, type ServiceContext, audit, edit, invalid, nextCounter } from './core.ts'
import { INVENTORY_COLLECTIONS, postMovements } from './inventory.ts'
import { addCashbook } from './soQuy.ts'

export const MUA_HANG_COLLECTIONS: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'San_pham',
  'Don_vi_tinh',
  'Nha_cung_cap',
  'NCC_San_pham',
  'Dat_hang_nhap',
  'Phieu_nhap',
  'Tra_hang_nhap',
  'So_quy',
  'Audit_log',
]

const MAX_DONG = 500
const PHUONG_THUC_TRA = ['TIEN_MAT', 'CHUYEN_KHOAN'] as const
type PhuongThucTra = (typeof PHUONG_THUC_TRA)[number]

// ===================================================================== tiện ích
function supplierOf(tx: Tx, ma: string, field = 'maNhaCungCap'): NhaCungCapRecord {
  const ncc = tx.all('Nha_cung_cap').find((n) => n.maNhaCungCap === ma)
  if (!ncc) throw invalid(`Không có nhà cung cấp ${ma}`, { truongLoi: { [field]: 'Chọn nhà cung cấp' } })
  return ncc
}

function stockRow(tx: Tx, ctx: ServiceContext, maSKU: string) {
  const row = tx.all('Ton_kho').find((t) => t.maSKU === maSKU && t.maCuaHang === ctx.maCuaHang)
  if (!row) throw new Error(`Thiếu Ton_kho của ${maSKU}`)
  return row
}

/** Đơn vị giao dịch của dòng: đơn vị cơ bản hoặc đơn vị quy đổi của SKU. Số lượng hợp lệ theo đơn vị. */
function resolveLine(
  tx: Tx,
  d: { maSKU: string; maDonVi: string; soLuong: string },
  path: string,
  errors: Record<string, string>,
): { sp: SanPhamRecord; heSo: string } | null {
  const sp = tx.all('San_pham').find((s) => s.maSKU === d.maSKU)
  if (!sp) {
    errors[`${path}.maSKU`] = `Không có hàng ${d.maSKU}`
    return null
  }
  if (sp.loaiHang !== 'HANG_HOA') errors[`${path}.maSKU`] = `${sp.tenSanPham} không quản lý tồn kho`
  const conv = d.maDonVi === sp.maDonVi ? null : sp.donViQuyDoi.find((q) => q.maDonVi === d.maDonVi)
  if (d.maDonVi !== sp.maDonVi && !conv) {
    errors[`${path}.maDonVi`] = `${sp.tenSanPham} không có đơn vị ${d.maDonVi}`
    return null
  }
  const unit = tx.all('Don_vi_tinh').find((u) => u.maDonVi === d.maDonVi)
  // Đơn vị quy đổi (thùng, lốc…) luôn là số nguyên; đơn vị cơ bản theo Don_vi_tinh.choPhepSoLe
  const rule = unit ? { ...unit, choPhepSoLe: !conv && unit.choPhepSoLe } : null
  if (!isDecimalString(d.soLuong) || !isPositiveDecimal(d.soLuong))
    errors[`${path}.soLuong`] = 'Số lượng phải > 0'
  else if (rule && !isQuantityValidForUnit(d.soLuong, rule)) {
    errors[`${path}.soLuong`] = rule.choPhepSoLe
      ? `Tối đa ${rule.soChuSoThapPhan} chữ số thập phân`
      : `${unit?.tenDonVi ?? d.maDonVi} không cho số lẻ`
  }
  return { sp, heSo: conv ? conv.heSoQuyDoi : '1' }
}

function remainingOf(l: DatHangNhapRecord['chiTiet'][number]): string {
  const r = subDecimal(l.soLuongQuyDoi, l.soLuongQuyDoiDaNhan)
  return compareDecimal(r, '0') > 0 ? r : '0'
}

/** Cộng/trừ "hàng chờ nhập" của các SKU (Ton_kho.soLuongDatHangChoNhap, không âm). */
function adjustOnOrder(tx: Tx, ctx: ServiceContext, deltas: ReadonlyMap<string, string>): void {
  for (const [maSKU, delta] of deltas) {
    if (compareDecimal(delta, '0') === 0) continue
    const row = edit(stockRow(tx, ctx, maSKU))
    const next = addDecimal(row.soLuongDatHangChoNhap, delta)
    row.soLuongDatHangChoNhap = compareDecimal(next, '0') < 0 ? '0' : next
    row.ngayCapNhat = ctx.now
    tx.put('Ton_kho', row)
  }
}

const addTo = (m: Map<string, string>, k: string, v: string) => m.set(k, addDecimal(m.get(k) ?? '0', v))

// ===================================================================== Đặt hàng nhập (PO)
export interface DatHangNhapInput {
  maNhaCungCap: string
  ngayDuKienGiao: LocalDate | null
  chiTiet: Array<{ maSKU: string; maDonVi: string; soLuong: string; donGiaDuKien: number }>
  ghiChu: string | null
  /** NHAP = lưu nháp; DA_GUI = gửi NCC (tăng hàng chờ nhập). */
  trangThai: 'NHAP' | 'DA_GUI'
}

function buildPoLines(tx: Tx, ctx: ServiceContext, input: DatHangNhapInput) {
  const ncc = supplierOf(tx, input.maNhaCungCap)
  if (!ncc.dangHopTac)
    throw invalid(`${ncc.tenNhaCungCap} đã ngừng hợp tác`, {
      truongLoi: { maNhaCungCap: 'NCC ngừng hợp tác' },
    })
  if (!input.chiTiet.length) throw invalid('Đơn đặt hàng cần ít nhất 1 dòng')
  if (input.chiTiet.length > MAX_DONG) throw invalid(`Tối đa ${MAX_DONG} dòng mỗi đơn`)
  const errors: Record<string, string> = {}
  if (input.ngayDuKienGiao !== null) {
    if (!isValidLocalDate(input.ngayDuKienGiao)) errors.ngayDuKienGiao = 'Ngày không hợp lệ'
    else if (input.ngayDuKienGiao < ctx.today) errors.ngayDuKienGiao = 'Ngày giao dự kiến đã qua'
  }
  const seen = new Set<string>()
  const lines = input.chiTiet.map((d, i) => {
    const path = `chiTiet.${i}`
    const r = resolveLine(tx, d, path, errors)
    const key = `${d.maSKU}|${d.maDonVi}`
    if (seen.has(key)) errors[`${path}.maSKU`] = 'Hàng & đơn vị bị lặp — gộp vào một dòng'
    seen.add(key)
    if (!isVnd(d.donGiaDuKien) || d.donGiaDuKien < 0)
      errors[`${path}.donGiaDuKien`] = 'Đơn giá là số nguyên ≥ 0'
    if (!r || errors[`${path}.soLuong`]) return null
    return {
      dong: i + 1,
      maSKU: r.sp.maSKU,
      maDonVi: d.maDonVi,
      heSoQuyDoi: normalizeDecimal(r.heSo),
      soLuong: normalizeDecimal(d.soLuong),
      soLuongQuyDoi: mulDecimal(d.soLuong, r.heSo),
      donGiaDuKien: d.donGiaDuKien,
      soLuongQuyDoiDaNhan: '0',
    }
  })
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} lỗi trên đơn đặt hàng`, { truongLoi: errors })
  const chiTiet = lines as DatHangNhapRecord['chiTiet']
  return {
    ncc,
    chiTiet,
    tongTienDuKien: chiTiet.reduce((s, l) => s + lineAmount(l.soLuong, l.donGiaDuKien), 0),
  }
}

function onOrderOf(doc: DatHangNhapRecord, sign: 1 | -1): Map<string, string> {
  const m = new Map<string, string>()
  for (const l of doc.chiTiet) {
    const r = remainingOf(l)
    if (isPositiveDecimal(r)) addTo(m, l.maSKU, sign === 1 ? r : `-${r}`)
  }
  return m
}

export function createDatHangNhap(tx: Tx, ctx: ServiceContext, input: DatHangNhapInput): DatHangNhapRecord {
  const { chiTiet, tongTienDuKien } = buildPoLines(tx, ctx, input)
  const { ma } = nextCounter(tx, 'DHN')
  const doc: DatHangNhapRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maDatHangNhap: ma,
    maCuaHang: ctx.maCuaHang,
    maNhaCungCap: input.maNhaCungCap,
    trangThai: input.trangThai,
    nguonDeXuat: 'THU_CONG',
    maDeXuatAI: null,
    ngayDatHang: ctx.now,
    ngayDuKienGiao: input.ngayDuKienGiao,
    chiTiet,
    tongTienDuKien,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
  }
  tx.put('Dat_hang_nhap', doc)
  if (doc.trangThai === 'DA_GUI') adjustOnOrder(tx, ctx, onOrderOf(doc, 1))
  audit(tx, ctx, {
    hanhDong: doc.trangThai === 'DA_GUI' ? 'GUI_DAT_HANG_NHAP' : 'TAO_DAT_HANG_NHAP',
    collection: 'Dat_hang_nhap',
    ma,
    sau: { maNhaCungCap: doc.maNhaCungCap, soDong: chiTiet.length, tongTienDuKien },
  })
  return doc
}

function poOf(tx: Tx, ma: string): DatHangNhapRecord {
  const doc = tx.all('Dat_hang_nhap').find((d) => d.maDatHangNhap === ma)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_DON', `Không tìm thấy đơn ${ma}`)
  return doc
}

/** Sửa đơn: chỉ đơn NHAP. Gửi đi (DA_GUI) thì không sửa nữa — muốn đổi thì hủy và lập đơn mới. */
export function updateDatHangNhap(
  tx: Tx,
  ctx: ServiceContext,
  ma: string,
  input: DatHangNhapInput,
): DatHangNhapRecord {
  const current = poOf(tx, ma)
  if (current.trangThai !== 'NHAP')
    throw new BusinessError(409, 'DON_DA_GUI', `Đơn ${ma} đã gửi nhà cung cấp, không sửa được`)
  const { chiTiet, tongTienDuKien } = buildPoLines(tx, ctx, input)
  const doc: DatHangNhapRecord = {
    ...current,
    maNhaCungCap: input.maNhaCungCap,
    trangThai: input.trangThai,
    ngayDatHang: input.trangThai === 'DA_GUI' ? ctx.now : current.ngayDatHang,
    ngayDuKienGiao: input.ngayDuKienGiao,
    chiTiet,
    tongTienDuKien,
    ghiChu: input.ghiChu?.trim() || null,
  }
  tx.put('Dat_hang_nhap', doc)
  if (doc.trangThai === 'DA_GUI') adjustOnOrder(tx, ctx, onOrderOf(doc, 1))
  audit(tx, ctx, {
    hanhDong: doc.trangThai === 'DA_GUI' ? 'GUI_DAT_HANG_NHAP' : 'SUA_DAT_HANG_NHAP',
    collection: 'Dat_hang_nhap',
    ma,
    sau: { soDong: chiTiet.length, tongTienDuKien },
  })
  return doc
}

/** Hủy đơn (NHAP / DA_GUI chưa nhận gì): trả lại "hàng chờ nhập". Đơn đã nhận một phần → dùng "Kết thúc đơn". */
export function cancelDatHangNhap(tx: Tx, ctx: ServiceContext, ma: string, lyDo: string): DatHangNhapRecord {
  const current = poOf(tx, ma)
  if (!['NHAP', 'DA_GUI'].includes(current.trangThai)) {
    throw new BusinessError(
      409,
      'KHONG_HUY_DUOC',
      current.trangThai === 'NHAN_MOT_PHAN'
        ? `Đơn ${ma} đã nhận một phần — dùng "Kết thúc đơn"`
        : `Đơn ${ma} đã ${current.trangThai === 'HOAN_THANH' ? 'hoàn thành' : 'hủy'}`,
    )
  }
  if (!lyDo.trim()) throw invalid('Nhập lý do hủy', { truongLoi: { lyDo: 'Bắt buộc' } })
  if (current.trangThai === 'DA_GUI') adjustOnOrder(tx, ctx, onOrderOf(current, -1))
  const doc: DatHangNhapRecord = {
    ...current,
    trangThai: 'DA_HUY',
    ghiChu: `${current.ghiChu ?? ''}${current.ghiChu ? ' · ' : ''}Hủy: ${lyDo.trim()}`,
  }
  tx.put('Dat_hang_nhap', doc)
  audit(tx, ctx, { hanhDong: 'HUY_DAT_HANG_NHAP', collection: 'Dat_hang_nhap', ma, sau: { lyDo } })
  return doc
}

/** Kết thúc đơn đã nhận một phần: phần còn thiếu không về nữa → bỏ khỏi "hàng chờ nhập". */
export function finishDatHangNhap(tx: Tx, ctx: ServiceContext, ma: string): DatHangNhapRecord {
  const current = poOf(tx, ma)
  if (current.trangThai !== 'NHAN_MOT_PHAN')
    throw new BusinessError(409, 'KHONG_KET_THUC_DUOC', `Chỉ kết thúc được đơn đang nhận một phần`)
  adjustOnOrder(tx, ctx, onOrderOf(current, -1))
  const doc: DatHangNhapRecord = { ...current, trangThai: 'HOAN_THANH' }
  tx.put('Dat_hang_nhap', doc)
  audit(tx, ctx, { hanhDong: 'KET_THUC_DAT_HANG_NHAP', collection: 'Dat_hang_nhap', ma })
  return doc
}

// ===================================================================== Nhập hàng
export interface PhieuNhapInput {
  maNhaCungCap: string
  maDatHangNhap: string | null
  chiTiet: Array<{
    maSKU: string
    maDonVi: string
    soLuong: string
    donGia: number
    giamGia: number
    ngaySanXuat: LocalDate | null
    hanSuDung: LocalDate | null
    soLoNhaSanXuat: string | null
  }>
  giamGiaPhieu: number
  chiPhiNhap: number
  /** Trả NCC ngay (từ quỹ chung); phần còn lại ghi công nợ. */
  daTra: number
  phuongThucTra: PhuongThucTra
  ghiChu: string | null
  /** true = hoàn thành (tạo lô, tăng tồn); false = lưu phiếu tạm. */
  hoanThanh: boolean
}

function buildReceipt(tx: Tx, ctx: ServiceContext, input: PhieuNhapInput) {
  const ncc = supplierOf(tx, input.maNhaCungCap)
  if (!ncc.dangHopTac)
    throw invalid(`${ncc.tenNhaCungCap} đã ngừng hợp tác`, {
      truongLoi: { maNhaCungCap: 'NCC ngừng hợp tác' },
    })
  if (!input.chiTiet.length) throw invalid('Phiếu nhập cần ít nhất 1 dòng')
  if (input.chiTiet.length > MAX_DONG) throw invalid(`Tối đa ${MAX_DONG} dòng mỗi phiếu`)
  const errors: Record<string, string> = {}
  let po: DatHangNhapRecord | null = null
  if (input.maDatHangNhap) {
    po = tx.all('Dat_hang_nhap').find((d) => d.maDatHangNhap === input.maDatHangNhap) ?? null
    if (!po) errors.maDatHangNhap = `Không có đơn ${input.maDatHangNhap}`
    else if (po.maNhaCungCap !== input.maNhaCungCap)
      errors.maDatHangNhap = 'Đơn đặt hàng của nhà cung cấp khác'
    else if (!['DA_GUI', 'NHAN_MOT_PHAN'].includes(po.trangThai))
      errors.maDatHangNhap = 'Đơn chưa gửi hoặc đã kết thúc — không nhập theo đơn này được'
  }
  const resolved = input.chiTiet.map((d, i) => {
    const path = `chiTiet.${i}`
    const r = resolveLine(tx, d, path, errors)
    if (!isVnd(d.donGia) || d.donGia < 0) errors[`${path}.donGia`] = 'Đơn giá là số nguyên ≥ 0'
    if (!isVnd(d.giamGia) || d.giamGia < 0) errors[`${path}.giamGia`] = 'Giảm giá là số nguyên ≥ 0'
    if (r) {
      // B-04, B-05: SKU theo dõi HSD ⇔ lô có HSD; NSX ≤ ngày nhập < HSD
      for (const k of ['ngaySanXuat', 'hanSuDung'] as const) {
        const v = d[k]
        if (v !== null && !isValidLocalDate(v)) errors[`${path}.${k}`] = 'Ngày không hợp lệ'
      }
      if (r.sp.theoDoiHanSuDung) {
        if (!d.hanSuDung) errors[`${path}.hanSuDung`] = 'Hàng theo dõi HSD — nhập hạn sử dụng'
        else if (isValidLocalDate(d.hanSuDung) && d.hanSuDung <= ctx.today)
          errors[`${path}.hanSuDung`] = 'Hàng đã hết hạn — không nhập kho'
      } else if (d.hanSuDung) errors[`${path}.hanSuDung`] = 'Hàng không theo dõi HSD — để trống'
      if (d.ngaySanXuat && isValidLocalDate(d.ngaySanXuat)) {
        if (d.ngaySanXuat > ctx.today) errors[`${path}.ngaySanXuat`] = 'Ngày sản xuất sau ngày nhập'
        else if (d.hanSuDung && d.ngaySanXuat >= d.hanSuDung)
          errors[`${path}.ngaySanXuat`] = 'Ngày sản xuất phải trước hạn sử dụng'
      }
    }
    return r
  })
  if (!isVnd(input.giamGiaPhieu) || input.giamGiaPhieu < 0) errors.giamGiaPhieu = 'Số tiền ≥ 0'
  if (!isVnd(input.chiPhiNhap) || input.chiPhiNhap < 0) errors.chiPhiNhap = 'Số tiền ≥ 0'
  if (!isVnd(input.daTra) || input.daTra < 0) errors.daTra = 'Số tiền ≥ 0'
  if (!PHUONG_THUC_TRA.includes(input.phuongThucTra)) errors.phuongThucTra = 'Tiền mặt hoặc chuyển khoản'
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} lỗi trên phiếu nhập`, { truongLoi: errors })
  let totals
  try {
    totals = computePhieuNhap(
      input.chiTiet.map((d, i) => ({
        soLuong: d.soLuong,
        heSoQuyDoi: resolved[i]?.heSo ?? '1',
        donGia: d.donGia,
        giamGia: d.giamGia,
      })),
      input.giamGiaPhieu,
      input.chiPhiNhap,
    )
  } catch (e) {
    if (e instanceof PurchaseError) throw invalid(e.message)
    throw e
  }
  if (input.daTra > totals.tongCong)
    throw invalid('Số tiền trả lớn hơn tổng phải trả', { truongLoi: { daTra: 'Không vượt tổng cộng' } })
  const chiTiet: PhieuNhapRecord['chiTiet'] = input.chiTiet.map((d, i) => {
    const r = resolved[i] as { sp: SanPhamRecord; heSo: string }
    const t = totals.dong[i] as (typeof totals.dong)[number]
    return {
      dong: i + 1,
      maSKU: r.sp.maSKU,
      maDonVi: d.maDonVi,
      heSoQuyDoi: normalizeDecimal(r.heSo),
      soLuong: normalizeDecimal(d.soLuong),
      soLuongQuyDoi: t.soLuongQuyDoi,
      donGia: d.donGia,
      giamGia: d.giamGia,
      thanhTien: t.thanhTien,
      maLoHang: null,
      ngaySanXuat: d.ngaySanXuat,
      hanSuDung: r.sp.theoDoiHanSuDung ? d.hanSuDung : null,
      soLoNhaSanXuat: d.soLoNhaSanXuat?.trim() || null,
    }
  })
  return { ncc, po, chiTiet, totals }
}

/** Mã lô tháng nghiệp vụ: LH{YYYYMM}_{4 số}; bộ đếm tháng mới tự tạo (backend: upsert trong transaction). */
function nextLotCode(tx: Tx, ctx: ServiceContext): string {
  const id = `LH${ctx.today.slice(0, 4)}${ctx.today.slice(5, 7)}`
  if (!tx.all('Bo_dem').some((c) => c._id === id)) {
    tx.put('Bo_dem', {
      _id: id,
      giaTri: 0,
      doDai: 4,
      moTa: `Lô hàng tháng ${ctx.today.slice(5, 7)}/${ctx.today.slice(0, 4)}`,
    })
  }
  return nextCounter(tx, id).ma.replace(id, `${id}_`)
}

function completeReceipt(
  tx: Tx,
  ctx: ServiceContext,
  doc: PhieuNhapRecord,
  ncc: NhaCungCapRecord,
  po: DatHangNhapRecord | null,
  totals: ReturnType<typeof computePhieuNhap>,
  phuongThucTra: PhuongThucTra,
): PhieuNhapRecord {
  // 1. Tạo lô (tồn 0) — postMovements cộng tồn sau, kiểm B-03/B-04
  const lots: LoHangRecord[] = doc.chiTiet.map((l, i) => {
    const t = totals.dong[i] as (typeof totals.dong)[number]
    const lot: LoHangRecord = {
      _id: newObjectId(new Date(ctx.now)),
      maLoHang: nextLotCode(tx, ctx),
      maSKU: l.maSKU,
      maCuaHang: ctx.maCuaHang,
      maNhaCungCap: ncc.maNhaCungCap,
      ngayNhap: ctx.now,
      ngaySanXuat: l.ngaySanXuat,
      hanSuDung: l.hanSuDung,
      soLuongNhap: l.soLuongQuyDoi,
      soLuongTon: '0',
      giaNhap: t.giaNhapDonViCoBan,
      trangThai: 'HOAT_DONG',
      loaiDuLieu: 'THAT',
      soLoNhaSanXuat: l.soLoNhaSanXuat,
      soLuongNhapGoc: null,
      maChungTuNhap: doc.maPhieuNhap,
      ghiChu: null,
    }
    tx.put('Lo_hang', lot)
    return lot
  })
  const completed: PhieuNhapRecord = {
    ...doc,
    trangThai: 'HOAN_THANH',
    thoiDiemNhap: ctx.now,
    ngayNghiepVu: ctx.today,
    chiTiet: doc.chiTiet.map((l, i) => ({ ...l, maLoHang: lots[i]?.maLoHang ?? null })),
  }
  // 2. Giá vốn BQ di động theo SKU (tồn cũ = tồn vật lý trước khi nhập) — cập nhật TRƯỚC khi ghi sổ kho
  const bySku = new Map<string, { qty: string; value: number }>()
  completed.chiTiet.forEach((l, i) => {
    const cur = bySku.get(l.maSKU) ?? { qty: '0', value: 0 }
    bySku.set(l.maSKU, {
      qty: addDecimal(cur.qty, l.soLuongQuyDoi),
      value: cur.value + (totals.dong[i]?.giaTriNhap ?? 0),
    })
  })
  for (const [maSKU, { qty, value }] of bySku) {
    const row = edit(stockRow(tx, ctx, maSKU))
    row.giaVonBinhQuan = movingAverageCost(row.soLuongTon, row.giaVonBinhQuan, qty, value)
    tx.put('Ton_kho', row)
  }
  // 3. Sổ kho: mỗi lô 1 bút toán NHAP_HANG, giá vốn = giá nhập thực của lô
  postMovements(
    tx,
    ctx,
    lots.map((lot) => ({
      maSKU: lot.maSKU,
      maLoHang: lot.maLoHang,
      soLuongThayDoi: lot.soLuongNhap,
      loaiGiaoDich: 'NHAP_HANG' as const,
      maChungTu: doc.maPhieuNhap,
      giaVonDonVi: lot.giaNhap,
    })),
  )
  // 4. Điều kiện mua NCC × SKU: giá nhập gần nhất (đầu vào AI-04)
  const ncsp = tx.all('NCC_San_pham')
  for (const lot of lots) {
    const line = completed.chiTiet.find((l) => l.maLoHang === lot.maLoHang)
    const row = ncsp.find((r) => r.maNhaCungCap === ncc.maNhaCungCap && r.maSKU === lot.maSKU)
    if (row) tx.put('NCC_San_pham', { ...row, giaNhapGanNhat: lot.giaNhap, ngayCapNhat: ctx.now })
    else {
      const hasMain = tx.all('NCC_San_pham').some((r) => r.maSKU === lot.maSKU && r.laNhaCungCapChinh)
      const fresh: NccSanPhamRecord = {
        _id: newObjectId(new Date(ctx.now)),
        maNhaCungCap: ncc.maNhaCungCap,
        maSKU: lot.maSKU,
        giaNhapGanNhat: lot.giaNhap,
        maDonViNhap: line?.maDonVi ?? '',
        heSoQuyDoi: line?.heSoQuyDoi ?? '1',
        moq: null,
        quyCachDongGoi: null,
        leadTimeNgay: null,
        nguonLeadTime: 'UNKNOWN',
        lichGiao: null,
        laNhaCungCapChinh: !hasMain,
        ngayCapNhat: ctx.now,
      }
      tx.put('NCC_San_pham', fresh)
    }
  }
  // 5. Công nợ & sổ quỹ (quỹ chung)
  if (completed.conNo) tx.put('Nha_cung_cap', { ...ncc, congNo: ncc.congNo + completed.conNo })
  if (completed.daTra) {
    addCashbook(tx, ctx, {
      loaiPhieu: 'CHI',
      nhomThuChi: 'NHAP_HANG',
      phuongThuc: phuongThucTra,
      soTien: completed.daTra,
      maChungTuLienQuan: completed.maPhieuNhap,
      maCa: null,
      doiTac: { loai: 'NHA_CUNG_CAP', ma: ncc.maNhaCungCap, ten: ncc.tenNhaCungCap },
      ghiChu: `Trả tiền phiếu nhập ${completed.maPhieuNhap}`,
    })
  }
  // 6. Đơn đặt hàng: cộng số đã nhận theo SKU (dòng trước nhận trước), giảm hàng chờ nhập
  if (po) {
    const received = new Map<string, string>()
    for (const l of completed.chiTiet) addTo(received, l.maSKU, l.soLuongQuyDoi)
    const onOrder = new Map<string, string>()
    const chiTiet = po.chiTiet.map((l) => {
      const left = received.get(l.maSKU)
      if (!left || !isPositiveDecimal(left)) return l
      const remaining = remainingOf(l)
      // dòng cuối cùng của SKU nhận cả phần nhập dư
      const isLast = !po.chiTiet.some((x) => x.dong > l.dong && x.maSKU === l.maSKU)
      const take = isLast ? left : minDecimal(left, remaining)
      received.set(l.maSKU, subDecimal(left, take))
      addTo(onOrder, l.maSKU, `-${minDecimal(take, remaining)}`)
      return { ...l, soLuongQuyDoiDaNhan: addDecimal(l.soLuongQuyDoiDaNhan, take) }
    })
    const done = chiTiet.every((l) => !isPositiveDecimal(remainingOf(l)))
    tx.put('Dat_hang_nhap', { ...po, chiTiet, trangThai: done ? 'HOAN_THANH' : 'NHAN_MOT_PHAN' })
    adjustOnOrder(tx, ctx, onOrder)
  }
  return completed
}

export function savePhieuNhap(
  tx: Tx,
  ctx: ServiceContext,
  ma: string | null,
  input: PhieuNhapInput,
): PhieuNhapRecord {
  let current: PhieuNhapRecord | undefined
  if (ma) {
    current = tx.all('Phieu_nhap').find((p) => p.maPhieuNhap === ma)
    if (!current) throw new BusinessError(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${ma}`)
    if (current.trangThai !== 'PHIEU_TAM') {
      throw new BusinessError(
        409,
        'PHIEU_DA_CHOT',
        `Phiếu ${ma} đã ${current.trangThai === 'HOAN_THANH' ? 'hoàn thành' : 'hủy'}, không sửa được`,
      )
    }
  }
  const { ncc, po, chiTiet, totals } = buildReceipt(tx, ctx, input)
  const maPhieu = current?.maPhieuNhap ?? nextCounter(tx, 'PN').ma
  let doc: PhieuNhapRecord = {
    _id: current?._id ?? newObjectId(new Date(ctx.now)),
    maPhieuNhap: maPhieu,
    maCuaHang: ctx.maCuaHang,
    loaiPhieu: 'NHAP_MUA',
    maNhaCungCap: ncc.maNhaCungCap,
    maDatHangNhap: input.maDatHangNhap,
    trangThai: 'PHIEU_TAM',
    thoiDiemNhap: ctx.now,
    ngayNghiepVu: ctx.today,
    chiTiet,
    tongTienHang: totals.tongTienHang,
    giamGiaPhieu: totals.giamGiaPhieu,
    chiPhiNhap: totals.chiPhiNhap,
    tongCong: totals.tongCong,
    daTra: input.daTra,
    conNo: totals.tongCong - input.daTra,
    ghiNhanCongNo: true,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: current?.nguoiTao ?? ctx.maNguoiDung,
    thoiDiemTao: current?.thoiDiemTao ?? ctx.now,
    thoiDiemHuy: null,
    lyDoHuy: null,
  }
  if (input.hoanThanh) doc = completeReceipt(tx, ctx, doc, ncc, po, totals, input.phuongThucTra)
  tx.put('Phieu_nhap', doc)
  audit(tx, ctx, {
    hanhDong: input.hoanThanh ? 'NHAP_HANG' : current ? 'SUA_PHIEU_NHAP' : 'TAO_PHIEU_NHAP',
    collection: 'Phieu_nhap',
    ma: maPhieu,
    sau: { maNhaCungCap: doc.maNhaCungCap, soDong: chiTiet.length, tongCong: doc.tongCong, daTra: doc.daTra },
  })
  return doc
}

/** Hủy phiếu tạm. Phiếu đã hoàn thành không hủy — điều chỉnh bằng trả hàng nhập (lô đã có thể bán ra). */
export function cancelPhieuNhap(tx: Tx, ctx: ServiceContext, ma: string, lyDo: string): PhieuNhapRecord {
  const current = tx.all('Phieu_nhap').find((p) => p.maPhieuNhap === ma)
  if (!current) throw new BusinessError(404, 'KHONG_TIM_THAY_PHIEU', `Không tìm thấy phiếu ${ma}`)
  if (current.trangThai !== 'PHIEU_TAM') {
    throw new BusinessError(
      409,
      'PHIEU_DA_CHOT',
      current.trangThai === 'HOAN_THANH'
        ? `Phiếu ${ma} đã nhập kho — dùng "Trả hàng nhập" để điều chỉnh`
        : `Phiếu ${ma} đã hủy`,
    )
  }
  const doc: PhieuNhapRecord = {
    ...current,
    trangThai: 'DA_HUY',
    thoiDiemHuy: ctx.now,
    lyDoHuy: lyDo.trim() || null,
  }
  tx.put('Phieu_nhap', doc)
  audit(tx, ctx, { hanhDong: 'HUY_PHIEU_NHAP', collection: 'Phieu_nhap', ma, sau: { lyDo } })
  return doc
}

// ===================================================================== Trả hàng nhập
export interface TraHangNhapInput {
  maNhaCungCap: string
  maPhieuNhapGoc: string | null
  /** Theo lô, số lượng & đơn giá trả tính theo đơn vị cơ bản. */
  chiTiet: Array<{ maLoHang: string; soLuongQuyDoi: string; donGiaTra: number }>
  /** NCC hoàn tiền ngay (vào quỹ chung); phần còn lại trừ vào công nợ. */
  nccDaHoanTien: number
  phuongThucHoan: PhuongThucTra
  ghiChu: string | null
}

export function createTraHangNhap(tx: Tx, ctx: ServiceContext, input: TraHangNhapInput): TraHangNhapRecord {
  const ncc = supplierOf(tx, input.maNhaCungCap)
  if (!input.chiTiet.length) throw invalid('Phiếu trả cần ít nhất 1 lô')
  if (input.chiTiet.length > MAX_DONG) throw invalid(`Tối đa ${MAX_DONG} dòng mỗi phiếu`)
  const errors: Record<string, string> = {}
  if (input.maPhieuNhapGoc) {
    const goc = tx.all('Phieu_nhap').find((p) => p.maPhieuNhap === input.maPhieuNhapGoc)
    if (!goc || goc.trangThai !== 'HOAN_THANH')
      errors.maPhieuNhapGoc = 'Không có phiếu nhập đã hoàn thành này'
    else if (goc.maNhaCungCap !== ncc.maNhaCungCap) errors.maPhieuNhapGoc = 'Phiếu nhập của nhà cung cấp khác'
  }
  const lots = new Map(tx.all('Lo_hang').map((l) => [l.maLoHang, l]))
  const products = new Map(tx.all('San_pham').map((s) => [s.maSKU, s]))
  const units = new Map(tx.all('Don_vi_tinh').map((u) => [u.maDonVi, u]))
  const seen = new Set<string>()
  const lines = input.chiTiet.map((d, i) => {
    const path = `chiTiet.${i}`
    const lot = lots.get(d.maLoHang)
    if (!lot) {
      errors[`${path}.maLoHang`] = `Không có lô ${d.maLoHang}`
      return null
    }
    if (seen.has(d.maLoHang)) errors[`${path}.maLoHang`] = 'Lô bị lặp'
    seen.add(d.maLoHang)
    if (lot.maNhaCungCap !== ncc.maNhaCungCap)
      errors[`${path}.maLoHang`] = 'Lô không nhập từ nhà cung cấp này'
    if (input.maPhieuNhapGoc && lot.maChungTuNhap !== input.maPhieuNhapGoc)
      errors[`${path}.maLoHang`] = `Lô không thuộc phiếu ${input.maPhieuNhapGoc}`
    const sp = products.get(lot.maSKU)
    const unit = sp ? units.get(sp.maDonVi) : undefined
    if (!isDecimalString(d.soLuongQuyDoi) || !isPositiveDecimal(d.soLuongQuyDoi))
      errors[`${path}.soLuongQuyDoi`] = 'Số lượng trả phải > 0'
    else if (unit && !isQuantityValidForUnit(d.soLuongQuyDoi, unit))
      errors[`${path}.soLuongQuyDoi`] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    else if (compareDecimal(d.soLuongQuyDoi, lot.soLuongTon) > 0)
      errors[`${path}.soLuongQuyDoi`] = `Lô chỉ còn ${lot.soLuongTon}`
    if (!isVnd(d.donGiaTra) || d.donGiaTra < 0) errors[`${path}.donGiaTra`] = 'Đơn giá là số nguyên ≥ 0'
    if (errors[`${path}.soLuongQuyDoi`] || errors[`${path}.donGiaTra`] || !sp) return null
    const soLuong = normalizeDecimal(d.soLuongQuyDoi)
    return {
      dong: i + 1,
      maSKU: lot.maSKU,
      maDonVi: sp.maDonVi,
      heSoQuyDoi: '1',
      soLuong,
      soLuongQuyDoi: soLuong,
      maLoHang: lot.maLoHang,
      donGiaTra: d.donGiaTra,
      thanhTien: lineAmount(soLuong, d.donGiaTra),
    }
  })
  if (!isVnd(input.nccDaHoanTien) || input.nccDaHoanTien < 0) errors.nccDaHoanTien = 'Số tiền ≥ 0'
  if (!PHUONG_THUC_TRA.includes(input.phuongThucHoan)) errors.phuongThucHoan = 'Tiền mặt hoặc chuyển khoản'
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} lỗi trên phiếu trả hàng nhập`, { truongLoi: errors })
  const chiTiet = lines as TraHangNhapRecord['chiTiet']
  const tongTien = chiTiet.reduce((s, l) => s + l.thanhTien, 0)
  if (input.nccDaHoanTien > tongTien)
    throw invalid('NCC hoàn nhiều hơn giá trị trả', {
      truongLoi: { nccDaHoanTien: 'Không vượt tổng tiền trả' },
    })
  const { ma } = nextCounter(tx, 'THN')
  const doc: TraHangNhapRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maTraHangNhap: ma,
    maCuaHang: ctx.maCuaHang,
    maNhaCungCap: ncc.maNhaCungCap,
    maPhieuNhapGoc: input.maPhieuNhapGoc,
    trangThai: 'HOAN_THANH',
    chiTiet,
    tongTien,
    nccDaHoanTien: input.nccDaHoanTien,
    thoiDiem: ctx.now,
    ngayNghiepVu: ctx.today,
    ghiChu: input.ghiChu?.trim() || null,
    nguoiTao: ctx.maNguoiDung,
  }
  tx.put('Tra_hang_nhap', doc)
  // Giá vốn BQ giữ nguyên (DATA_MODEL §6); hàng rời kho theo giá vốn BQ
  postMovements(
    tx,
    ctx,
    chiTiet.map((l) => ({
      maSKU: l.maSKU,
      maLoHang: l.maLoHang,
      soLuongThayDoi: `-${l.soLuongQuyDoi}`,
      loaiGiaoDich: 'TRA_HANG_NHAP' as const,
      maChungTu: ma,
    })),
  )
  const truCongNo = tongTien - input.nccDaHoanTien
  if (truCongNo) tx.put('Nha_cung_cap', { ...ncc, congNo: ncc.congNo - truCongNo })
  if (input.nccDaHoanTien) {
    addCashbook(tx, ctx, {
      loaiPhieu: 'THU',
      nhomThuChi: 'NCC_HOAN_TIEN',
      phuongThuc: input.phuongThucHoan,
      soTien: input.nccDaHoanTien,
      maChungTuLienQuan: ma,
      maCa: null,
      doiTac: { loai: 'NHA_CUNG_CAP', ma: ncc.maNhaCungCap, ten: ncc.tenNhaCungCap },
      ghiChu: `NCC hoàn tiền phiếu trả ${ma}`,
    })
  }
  audit(tx, ctx, {
    hanhDong: 'TRA_HANG_NHAP',
    collection: 'Tra_hang_nhap',
    ma,
    sau: { maNhaCungCap: ncc.maNhaCungCap, tongTien, nccDaHoanTien: input.nccDaHoanTien },
  })
  return doc
}

// ===================================================================== Trả nợ NCC
export function payNhaCungCap(
  tx: Tx,
  ctx: ServiceContext,
  maNhaCungCap: string,
  input: { soTien: number; phuongThuc: PhuongThucTra; ghiChu: string | null },
) {
  const ncc = supplierOf(tx, maNhaCungCap)
  if (ncc.congNo <= 0)
    throw new BusinessError(409, 'KHONG_CON_NO', `Cửa hàng không còn nợ ${ncc.tenNhaCungCap}`)
  const errors: Record<string, string> = {}
  if (!isVnd(input.soTien) || input.soTien < 1) errors.soTien = 'Số tiền ≥ 1'
  else if (input.soTien > ncc.congNo) errors.soTien = `Không vượt số còn nợ (${ncc.congNo})`
  if (!PHUONG_THUC_TRA.includes(input.phuongThuc)) errors.phuongThuc = 'Tiền mặt hoặc chuyển khoản'
  if (Object.keys(errors).length) throw invalid('Thanh toán chưa hợp lệ', { truongLoi: errors })
  const updated: NhaCungCapRecord = { ...ncc, congNo: ncc.congNo - input.soTien }
  tx.put('Nha_cung_cap', updated)
  const phieu = addCashbook(tx, ctx, {
    loaiPhieu: 'CHI',
    nhomThuChi: 'TRA_NO_NCC',
    phuongThuc: input.phuongThuc,
    soTien: input.soTien,
    maChungTuLienQuan: null,
    maCa: null,
    doiTac: { loai: 'NHA_CUNG_CAP', ma: ncc.maNhaCungCap, ten: ncc.tenNhaCungCap },
    ghiChu: input.ghiChu?.trim() || `Trả nợ ${ncc.tenNhaCungCap}`,
  })
  audit(tx, ctx, {
    hanhDong: 'TRA_NO_NCC',
    collection: 'Nha_cung_cap',
    ma: maNhaCungCap,
    truoc: { congNo: ncc.congNo },
    sau: { congNo: updated.congNo, maPhieu: phieu.maPhieu },
  })
  return { ncc: updated, phieu }
}

/** Còn lại chưa nhận của đơn (đơn vị cơ bản) theo SKU — để gợi ý dòng phiếu nhập từ đơn. */
export function poRemainingBySku(po: DatHangNhapRecord): Map<string, string> {
  const m = new Map<string, string>()
  for (const l of po.chiTiet) addTo(m, l.maSKU, remainingOf(l))
  return m
}
