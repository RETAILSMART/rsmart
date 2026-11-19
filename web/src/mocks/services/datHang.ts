/**
 * Đơn đặt hàng của khách (CLAUDE.md §6.1 P1, DMC-26 — chủ dự án chốt 19/11/2026):
 * - Tạo đơn = giữ hàng ngay (Ton_kho.soLuongDaGiuCho theo mặt hàng), không giữ vượt tồn khả dụng; giá CHỐT lúc đặt
 *   (giá bán hiện tại, giảm tay theo quyền như POS; không áp khuyến mại); khách tự đến lấy (không giao hàng).
 * - Tiền cọc (tùy chọn) → phiếu thu "Tiền cọc đặt hàng" trong ca đang mở; trừ vào hóa đơn khi khách lấy hàng.
 * - Khách lấy hàng ở POS (banHang.createHoaDon với maDatHang): trả giữ chỗ, hóa đơn kênh DAT_HANG → đơn HOAN_THANH.
 * - Hủy: trả giữ chỗ; cọc mặc định HOÀN (phiếu chi đúng phương thức nhận cọc); GIỮ cọc cần quyền HOA_DON_HUY + lý do.
 * - Quá giờ hẹn: chỉ nhắc (danh sách, POS, chuông, Tổng quan) — không tự hủy, hàng vẫn giữ.
 */
import type {
  DatHang,
  DatHangBody,
  DatHangNhacViec,
  DatHangTomTat,
  HuyDatHangBody,
  Quyen,
} from '../../api/types.ts'
import { type LocalDate, businessDate } from '../../domain/date.ts'
import {
  compareDecimal,
  isDecimalString,
  isPositiveDecimal,
  mulDecimal,
  normalizeDecimal,
} from '../../domain/decimal.ts'
import { availableQuantity } from '../../domain/fefo.ts'
import { InvoiceError, computeInvoice, discountBps } from '../../domain/invoice.ts'
import { isVnd } from '../../domain/money.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, type TxCollections, chiGhi, newObjectId } from '../db.ts'
import type {
  CollectionName,
  DatHangRecord,
  KhachHangRecord,
  PhuongThucThanhToan,
  SoQuyRecord,
} from '../records.ts'
import { PHUONG_THUC, adjustShiftCash, openShiftOf, requireShift } from './banHang.ts'
import { BusinessError, type ServiceContext, audit, invalid, nextCounter } from './core.ts'
import { doiGiuCho, soLuongTheoMatHang } from './giuCho.ts'
import { INVENTORY_COLLECTIONS } from './inventory.ts'
import { addCashbook } from './soQuy.ts'

export const MAX_DONG_DAT_HANG = 100
export const LY_DO_TOI_THIEU = 2
export const LY_DO_TOI_DA = 200
export const GHI_CHU_TOI_DA = 500

const DANH_MUC: readonly CollectionName[] = [
  ...INVENTORY_COLLECTIONS,
  'San_pham',
  'Don_vi_tinh',
  'Vai_tro',
  'Nguoi_dung',
  'Audit_log',
]
const CA_DANG_MO = { name: 'Ca_lam_viec', where: { trangThai: 'DANG_MO' } } as const

export const phamViTaoDatHang = (
  input: Pick<DatHangBody, 'idempotencyKey' | 'maKhachHang'>,
): TxCollections => [
  ...DANH_MUC,
  { name: 'Khach_hang', where: input.maKhachHang ? { maKhachHang: input.maKhachHang } : [] },
  { name: 'Dat_hang', where: { idempotencyKey: input.idempotencyKey } },
  chiGhi('So_quy'),
  CA_DANG_MO,
]

export const phamViHuyDatHang = (maDatHang: string, maKhachHang: string | null): TxCollections => [
  ...DANH_MUC,
  { name: 'Dat_hang', where: { maDatHang } },
  { name: 'Khach_hang', where: maKhachHang ? { maKhachHang } : [] },
  { name: 'So_quy', where: { maChungTuLienQuan: maDatHang } },
  CA_DANG_MO,
]

const quyenGiam = (bps: number, capBps: number): Quyen | null =>
  bps === 0 ? null : bps > capBps ? 'GIAM_GIA_VUOT_NGUONG' : 'GIAM_GIA_DONG'

export function createDatHang(
  tx: Tx,
  ctx: ServiceContext,
  input: DatHangBody,
): { doc: DatHangRecord; trung: boolean } {
  if (input.idempotencyKey.length < 8) throw invalid('idempotencyKey tối thiểu 8 ký tự')
  const existing = tx.all('Dat_hang').find((d) => d.idempotencyKey === input.idempotencyKey)
  if (existing) return { doc: existing, trung: true }

  const khach = tx.all('Khach_hang').find((k) => k.maKhachHang === input.maKhachHang)
  if (!khach || !khach.dangHoatDong)
    throw invalid('Chọn khách hàng đặt (khách phải có trong danh sách và đang hoạt động)', {
      truongLoi: { maKhachHang: 'Chọn khách hàng' },
    })
  if (!input.chiTiet.length) throw invalid('Đơn đặt chưa có hàng')
  if (input.chiTiet.length > MAX_DONG_DAT_HANG) throw invalid(`Tối đa ${MAX_DONG_DAT_HANG} dòng mỗi đơn`)

  const cfg = tx.all('Cau_hinh').find((c) => c.maCuaHang === ctx.maCuaHang)
  if (!cfg) throw new Error('Thiếu Cau_hinh')
  const rules = { soNgayNgungBanTruocHSD: cfg.tonKho.soNgayNgungBanTruocHSD }
  const capBps = cfg.quyTacGiamGia.nguongGiamGiaThuNganPhanTram * 100
  const products = new Map(tx.all('San_pham').map((s) => [s.maSKU, s]))
  const units = new Map(tx.all('Don_vi_tinh').map((d) => [d.maDonVi, d]))
  const errors: Record<string, string> = {}

  const lines = input.chiTiet.map((d, i) => {
    const path = `chiTiet.${i}`
    const sp = products.get(d.maSKU)
    if (!sp) throw invalid(`Không có hàng ${d.maSKU}`)
    if (!sp.dangKinhDoanh || (sp.loaiHang !== 'HANG_HOA' && sp.loaiHang !== 'COMBO'))
      errors[`${path}.maSKU`] = `${sp.tenSanPham} không còn kinh doanh`
    // DMC-27: combo — thành phần phải còn kinh doanh; giữ chỗ theo từng thành phần
    const combo = sp.loaiHang === 'COMBO' ? (sp.thanhPhanCombo ?? []) : null
    if (combo?.some((c) => !products.get(c.maSKU)?.dangKinhDoanh))
      errors[`${path}.maSKU`] = `${sp.tenSanPham}: có thành phần ngừng kinh doanh`
    const conv = d.maDonVi === sp.maDonVi ? null : sp.donViQuyDoi.find((q) => q.maDonVi === d.maDonVi)
    if (d.maDonVi !== sp.maDonVi && !conv) throw invalid(`${sp.maSKU} không bán theo đơn vị ${d.maDonVi}`)
    const heSo = conv ? conv.heSoQuyDoi : '1'
    const unit = units.get(d.maDonVi)
    if (!isDecimalString(d.soLuong) || !isPositiveDecimal(d.soLuong))
      errors[`${path}.soLuong`] = 'Số lượng phải > 0'
    else if (unit && !isQuantityValidForUnit(d.soLuong, unit))
      errors[`${path}.soLuong`] = unit.choPhepSoLe
        ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
        : `${unit.tenDonVi} không cho số lẻ`
    if (!isVnd(d.giamGiaDong) || d.giamGiaDong < 0)
      errors[`${path}.giamGiaDong`] = 'Giảm giá là số nguyên ≥ 0'
    return { d, sp, heSo, donGia: conv ? conv.giaBan : sp.giaBan, path, combo }
  })
  if (Object.keys(errors).length)
    throw invalid(`${Object.keys(errors).length} dòng chưa hợp lệ`, { truongLoi: errors })

  let totals
  try {
    totals = computeInvoice(
      lines.map((l) => ({ soLuong: l.d.soLuong, donGia: l.donGia, giamGiaDong: l.d.giamGiaDong })),
      0,
    )
  } catch (e) {
    if (e instanceof InvoiceError) throw invalid(e.message)
    throw e
  }
  for (const [i, r] of totals.dong.entries()) {
    const q = quyenGiam(discountBps(lines[i]?.d.giamGiaDong ?? 0, r.thanhTienTruocGiam), capBps)
    if (q && !ctx.can(q))
      throw new BusinessError(
        403,
        'KHONG_CO_QUYEN',
        q === 'GIAM_GIA_VUOT_NGUONG'
          ? `Giảm quá ${cfg.quyTacGiamGia.nguongGiamGiaThuNganPhanTram}% cần quản lý (quyền GIAM_GIA_VUOT_NGUONG)`
          : 'Vai trò này không được giảm giá (GIAM_GIA_DONG)',
      )
  }

  const chiTiet: DatHangRecord['chiTiet'] = lines.map((l, i) => ({
    dong: i + 1,
    maSKU: l.sp.maSKU,
    maDonVi: l.d.maDonVi,
    heSoQuyDoi: normalizeDecimal(l.heSo),
    soLuong: normalizeDecimal(l.d.soLuong),
    soLuongQuyDoi: normalizeDecimal(mulDecimal(l.d.soLuong, l.heSo)),
    donGia: l.donGia,
    giamGiaDong: l.d.giamGiaDong,
    thanhTien: (totals.dong[i] as (typeof totals.dong)[number]).thanhTien,
    ...(l.combo
      ? {
          thanhPhan: l.combo.map((c) => ({
            maSKU: c.maSKU,
            soLuongQuyDoi: normalizeDecimal(mulDecimal(mulDecimal(l.d.soLuong, l.heSo), c.soLuong)),
          })),
        }
      : {}),
  }))

  // Không giữ vượt tồn khả dụng (đã trừ hàng đang giữ cho đơn khác, lô hết hạn / sắp ngừng bán)
  const need = soLuongTheoMatHang(chiTiet)
  const thieu: Array<{ maSKU: string; tenSanPham: string; can: string; coThe: string }> = []
  for (const [maSKU, qty] of need) {
    const ton = tx.all('Ton_kho').find((t) => t.maCuaHang === ctx.maCuaHang && t.maSKU === maSKU)
    const coThe = availableQuantity(
      tx.all('Lo_hang').filter((l) => l.maSKU === maSKU),
      ton?.soLuongDaGiuCho ?? '0',
      ctx.today,
      rules,
    )
    if (compareDecimal(qty, coThe) > 0)
      thieu.push({ maSKU, tenSanPham: products.get(maSKU)?.tenSanPham ?? maSKU, can: qty, coThe })
  }
  if (thieu.length)
    throw new BusinessError(
      409,
      'TON_KHO_KHONG_DU',
      thieu.map((t) => `${t.tenSanPham}: cần giữ ${t.can}, chỉ còn ${t.coThe} có thể giữ`).join('; '),
      { thieu },
    )

  const tongTien = totals.tongThanhToan
  if (!isVnd(input.tienCoc) || input.tienCoc < 0)
    throw invalid('Tiền cọc là số nguyên ≥ 0', { truongLoi: { tienCoc: '≥ 0' } })
  if (input.tienCoc > tongTien)
    throw invalid('Tiền cọc không được lớn hơn tổng tiền đơn', {
      truongLoi: { tienCoc: `Tối đa ${tongTien}` },
    })
  let phuongThucCoc: PhuongThucThanhToan | null = null
  if (input.tienCoc > 0) {
    if (!input.phuongThucCoc || !PHUONG_THUC.includes(input.phuongThucCoc))
      throw invalid('Chọn phương thức nhận cọc', { truongLoi: { phuongThucCoc: 'Bắt buộc khi có cọc' } })
    phuongThucCoc = input.phuongThucCoc
  }
  if (input.ngayHenGiao !== null) {
    const t = Date.parse(input.ngayHenGiao)
    if (Number.isNaN(t)) throw invalid('Giờ hẹn không hợp lệ', { truongLoi: { ngayHenGiao: 'Không hợp lệ' } })
    if (businessDate(new Date(t).toISOString()) < ctx.today)
      throw invalid('Ngày hẹn đã qua', { truongLoi: { ngayHenGiao: 'Chọn từ hôm nay trở đi' } })
  }
  const ghiChu = input.ghiChu?.trim() || null
  if (ghiChu && ghiChu.length > GHI_CHU_TOI_DA) throw invalid(`Ghi chú tối đa ${GHI_CHU_TOI_DA} ký tự`)

  const ca = input.tienCoc > 0 ? requireShift(tx, ctx) : null
  const { ma } = nextCounter(tx, 'DH')
  const doc: DatHangRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maDatHang: ma,
    maCuaHang: ctx.maCuaHang,
    maKhachHang: khach.maKhachHang,
    trangThai: 'DA_XAC_NHAN',
    idempotencyKey: input.idempotencyKey,
    chiTiet,
    tongTien,
    tienCoc: input.tienCoc,
    phuongThucCoc,
    ngayHenGiao: input.ngayHenGiao === null ? null : new Date(Date.parse(input.ngayHenGiao)).toISOString(),
    maHoaDon: null,
    thoiDiemHoanThanh: null,
    lyDoHuy: null,
    xuLyCoc: null,
    nguoiHuy: null,
    thoiDiemHuy: null,
    ghiChu,
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
  }
  tx.put('Dat_hang', doc)
  doiGiuCho(tx, ctx.maCuaHang, need, 1)
  if (ca && phuongThucCoc) {
    const maGd = input.maGiaoDichCoc?.trim()
    addCashbook(tx, ctx, {
      loaiPhieu: 'THU',
      nhomThuChi: 'COC_DAT_HANG',
      phuongThuc: phuongThucCoc,
      soTien: input.tienCoc,
      maChungTuLienQuan: ma,
      maCa: ca.maCa,
      doiTac: { loai: 'KHACH_HANG', ma: khach.maKhachHang, ten: khach.tenKhachHang },
      ghiChu: maGd ? `Mã giao dịch ${maGd}` : null,
    })
    if (phuongThucCoc === 'TIEN_MAT') adjustShiftCash(tx, ca.maCa, input.tienCoc, 0)
  }
  audit(tx, ctx, {
    hanhDong: 'TAO_DAT_HANG',
    collection: 'Dat_hang',
    ma,
    sau: { maKhachHang: khach.maKhachHang, tongTien, tienCoc: input.tienCoc, soDong: chiTiet.length },
  })
  return { doc, trung: false }
}

export function huyDatHang(
  tx: Tx,
  ctx: ServiceContext,
  maDatHang: string,
  input: HuyDatHangBody,
): DatHangRecord {
  const doc = tx.all('Dat_hang').find((d) => d.maDatHang === maDatHang)
  if (!doc) throw new BusinessError(404, 'KHONG_TIM_THAY_DAT_HANG', `Không tìm thấy đơn đặt ${maDatHang}`)
  if (doc.trangThai !== 'DA_XAC_NHAN')
    throw new BusinessError(
      409,
      'DAT_HANG_KHONG_HUY_DUOC',
      doc.trangThai === 'HOAN_THANH'
        ? `Đơn ${maDatHang} khách đã lấy hàng (hóa đơn ${doc.maHoaDon}) — dùng trả hàng`
        : `Đơn ${maDatHang} đã hủy`,
    )
  const lyDo = input.lyDo.trim()
  if (lyDo.length < LY_DO_TOI_THIEU || lyDo.length > LY_DO_TOI_DA)
    throw invalid(`Lý do hủy từ ${LY_DO_TOI_THIEU} đến ${LY_DO_TOI_DA} ký tự`, {
      truongLoi: { lyDo: 'Bắt buộc' },
    })
  let xuLyCoc: DatHangRecord['xuLyCoc'] = null
  if (doc.tienCoc > 0) {
    if (input.xuLyCoc !== 'HOAN_COC' && input.xuLyCoc !== 'GIU_COC')
      throw invalid('Chọn hoàn hay giữ tiền cọc')
    xuLyCoc = input.xuLyCoc
    if (xuLyCoc === 'GIU_COC' && !ctx.can('HOA_DON_HUY'))
      throw new BusinessError(
        403,
        'KHONG_CO_QUYEN',
        'Giữ tiền cọc khi hủy đơn cần quản lý (quyền HOA_DON_HUY)',
      )
    if (xuLyCoc === 'HOAN_COC') {
      const pt = doc.phuongThucCoc ?? 'TIEN_MAT'
      const ca = pt === 'TIEN_MAT' ? requireShift(tx, ctx) : openShiftOf(tx, ctx)
      const khach = doc.maKhachHang
        ? tx.all('Khach_hang').find((k) => k.maKhachHang === doc.maKhachHang)
        : undefined
      addCashbook(tx, ctx, {
        loaiPhieu: 'CHI',
        nhomThuChi: 'COC_DAT_HANG',
        phuongThuc: pt,
        soTien: doc.tienCoc,
        maChungTuLienQuan: maDatHang,
        maCa: ca?.maCa ?? null,
        doiTac: { loai: 'KHACH_HANG', ma: doc.maKhachHang, ten: khach?.tenKhachHang ?? null },
        ghiChu: `Hoàn cọc khi hủy đơn: ${lyDo}`,
      })
      if (pt === 'TIEN_MAT' && ca) adjustShiftCash(tx, ca.maCa, 0, doc.tienCoc)
    }
  }
  doiGiuCho(tx, ctx.maCuaHang, soLuongTheoMatHang(doc.chiTiet), -1)
  const huy: DatHangRecord = {
    ...doc,
    trangThai: 'DA_HUY',
    lyDoHuy: lyDo,
    xuLyCoc,
    nguoiHuy: ctx.maNguoiDung,
    thoiDiemHuy: ctx.now,
  }
  tx.put('Dat_hang', huy)
  audit(tx, ctx, {
    hanhDong: 'HUY_DAT_HANG',
    collection: 'Dat_hang',
    ma: maDatHang,
    truoc: { trangThai: doc.trangThai },
    sau: { trangThai: 'DA_HUY', lyDo, xuLyCoc, tienCoc: doc.tienCoc },
  })
  return huy
}

// ===================================================================== Đọc

export const quaHen = (d: Pick<DatHangRecord, 'trangThai' | 'ngayHenGiao'>, now: string): boolean =>
  d.trangThai === 'DA_XAC_NHAN' && d.ngayHenGiao !== null && d.ngayHenGiao < now

export function nhacViec(dangGiu: readonly DatHangRecord[], now: string, today: LocalDate): DatHangNhacViec {
  const active = dangGiu.filter((d) => d.trangThai === 'DA_XAC_NHAN')
  return {
    dangGiu: active.length,
    quaHen: active.filter((d) => quaHen(d, now)).length,
    denHanHomNay: active.filter(
      (d) => d.ngayHenGiao !== null && !quaHen(d, now) && businessDate(d.ngayHenGiao) === today,
    ).length,
  }
}

export interface DatHangLookup {
  khach: ReadonlyMap<string, Pick<KhachHangRecord, 'tenKhachHang' | 'soDienThoai'>>
  nguoiDung: ReadonlyMap<string, string>
  now: string
}

export function toDatHangTomTat(d: DatHangRecord, l: DatHangLookup): DatHangTomTat {
  const k = d.maKhachHang ? l.khach.get(d.maKhachHang) : undefined
  return {
    maDatHang: d.maDatHang,
    maKhachHang: d.maKhachHang,
    tenKhachHang: k?.tenKhachHang ?? d.maKhachHang ?? 'Khách lẻ',
    soDienThoai: k?.soDienThoai ?? null,
    trangThai: d.trangThai === 'HOAN_THANH' || d.trangThai === 'DA_HUY' ? d.trangThai : 'DA_XAC_NHAN',
    soDong: d.chiTiet.length,
    tongTien: d.tongTien,
    tienCoc: d.tienCoc,
    conLai: d.tongTien - d.tienCoc,
    ngayHenGiao: d.ngayHenGiao,
    quaHen: quaHen(d, l.now),
    maHoaDon: d.maHoaDon,
    thoiDiemTao: d.thoiDiemTao,
    tenNguoiTao: l.nguoiDung.get(d.nguoiTao) ?? d.nguoiTao,
  }
}

export function toDatHang(
  d: DatHangRecord,
  l: DatHangLookup & {
    tenSanPham: (maSKU: string) => string
    tenDonVi: (maDonVi: string) => string
    soQuy: readonly SoQuyRecord[]
  },
): DatHang {
  return {
    ...toDatHangTomTat(d, l),
    chiTiet: d.chiTiet.map((c) => ({
      ...c,
      tenSanPham: l.tenSanPham(c.maSKU),
      tenDonVi: l.tenDonVi(c.maDonVi),
    })),
    phuongThucCoc: d.phuongThucCoc,
    ghiChu: d.ghiChu,
    thoiDiemHoanThanh: d.thoiDiemHoanThanh,
    lyDoHuy: d.lyDoHuy,
    xuLyCoc: d.xuLyCoc,
    tenNguoiHuy: d.nguoiHuy ? (l.nguoiDung.get(d.nguoiHuy) ?? d.nguoiHuy) : null,
    thoiDiemHuy: d.thoiDiemHuy,
    phieuCoc: l.soQuy
      .filter((p) => p.maChungTuLienQuan === d.maDatHang && p.nhomThuChi === 'COC_DAT_HANG')
      .sort((a, b) => a.thoiDiem.localeCompare(b.thoiDiem))
      .map((p) => ({
        maPhieu: p.maPhieu,
        loaiPhieu: p.loaiPhieu,
        soTien: p.soTien,
        phuongThuc: p.phuongThuc,
        trangThai: p.trangThai,
      })),
  }
}
