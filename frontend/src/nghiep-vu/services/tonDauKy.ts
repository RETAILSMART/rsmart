/**
 * Tồn đầu kỳ khi bắt đầu bán thật — chủ dự án chốt 18/11/2026:
 * - Nhập bằng file Excel / CSV + sửa trên màn hình; mỗi lần ghi = một phiếu nhập TON_DAU_KY (nhiều lần theo khu vực kệ).
 * - Giá vốn: dòng có thì dùng; trống = giá nhập gần nhất của NCC chính → giá vốn tham khảo; ghi rõ nguồn từng dòng.
 * - Chỉ nhập được khi CHƯA có hóa đơn nào (bộ đếm HD = 0); sau đó dùng Nhập hàng / Kiểm kho.
 * Mỗi dòng tạo một lô THẬT (loaiDuLieu THAT), bút toán sổ kho TON_DAU_KY, cập nhật tồn + giá vốn bình quân — không công nợ,
 * không sổ quỹ (DATA_MODEL: phiếu TON_DAU_KY ghiNhanCongNo = false).
 */
import { isValidLocalDate } from '../../domain/date.ts'
import {
  addDecimal,
  isDecimalString,
  isPositiveDecimal,
  mulDecimal,
  normalizeDecimal,
} from '../../domain/decimal.ts'
import { isVnd, lineAmount } from '../../domain/money.ts'
import { movingAverageCost } from '../../domain/purchase.ts'
import { isQuantityValidForUnit } from '../../domain/uom.ts'
import { type Tx, newObjectId } from '../db.ts'
import type { LoHangRecord, PhieuNhapRecord, SanPhamRecord } from '../records.ts'
import { BusinessError, type ServiceContext, audit, edit, invalid, nextCounter } from './core.ts'
import { nextLotCode, postMovements } from './inventory.ts'

export const MAX_DONG_TON_DAU_KY = 3000

/** Một dòng như trong file: mã hàng hoặc mã vạch, đơn vị (trống = đơn vị cơ bản), ngày dd/mm/yyyy hoặc yyyy-mm-dd. */
export interface TonDauKyDongInput {
  maHang: string
  maDonVi: string | null
  soLuong: string
  hanSuDung: string | null
  ngaySanXuat: string | null
  /** Giá vốn / đơn vị của dòng (VND); null = mặc định. */
  giaVon: number | null
}

export type NguonGiaVon = 'NHAP_TAY' | 'GIA_NHAP_NCC_CHINH' | 'GIA_VON_THAM_KHAO'

export interface TonDauKyDongKetQua {
  dong: number
  maSKU: string | null
  tenSanPham: string | null
  maDonVi: string | null
  heSoQuyDoi: string
  soLuong: string
  soLuongQuyDoi: string | null
  hanSuDung: string | null
  ngaySanXuat: string | null
  giaVon: number | null
  nguonGiaVon: NguonGiaVon | null
  thanhTien: number
  loi: Record<string, string>
}

/** dd/mm/yyyy | d/m/yyyy | yyyy-mm-dd → yyyy-mm-dd (null nếu trống, chuỗi gốc nếu không hiểu). */
export function parseNgay(v: string | null): string | null {
  const s = (v ?? '').trim()
  if (!s) return null
  const vn = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s)
  if (vn) return `${vn[3]}-${vn[2]!.padStart(2, '0')}-${vn[1]!.padStart(2, '0')}`
  return s
}

function findProduct(tx: Tx, ma: string): SanPhamRecord | undefined {
  const m = ma.trim()
  return tx.all('San_pham').find((s) => s.maSKU === m || s.maVach === m || s.maVachPhu.includes(m))
}

/** Kiểm từng dòng (không ghi) — dùng cho cả xem trước và ghi; lỗi theo field của từng dòng. */
export function kiemTraTonDauKy(
  tx: Tx,
  ctx: ServiceContext,
  rows: readonly TonDauKyDongInput[],
): TonDauKyDongKetQua[] {
  const mainCost = new Map(
    tx
      .all('NCC_San_pham')
      .filter((r) => r.laNhaCungCapChinh && r.giaNhapGanNhat)
      .map((r) => [r.maSKU, r.giaNhapGanNhat as number]),
  )
  return rows.map((d, i) => {
    const loi: Record<string, string> = {}
    const sp = d.maHang?.trim() ? findProduct(tx, d.maHang) : undefined
    if (!d.maHang?.trim()) loi.maHang = 'Thiếu mã hàng'
    else if (!sp) loi.maHang = `Không có hàng "${d.maHang.trim()}"`
    else if (sp.loaiHang !== 'HANG_HOA') loi.maHang = `${sp.tenSanPham} không quản lý tồn kho`
    const maDonVi = d.maDonVi?.trim() || sp?.maDonVi || null
    const conv = sp && maDonVi !== sp.maDonVi ? sp.donViQuyDoi.find((q) => q.maDonVi === maDonVi) : null
    if (sp && maDonVi !== sp.maDonVi && !conv) loi.maDonVi = `${sp.tenSanPham} không có đơn vị ${maDonVi}`
    const heSo = conv ? conv.heSoQuyDoi : '1'
    const soLuong = (d.soLuong ?? '').trim().replace(',', '.')
    const unit = maDonVi ? tx.all('Don_vi_tinh').find((u) => u.maDonVi === maDonVi) : undefined
    if (!isDecimalString(soLuong) || !isPositiveDecimal(soLuong)) loi.soLuong = 'Số lượng phải > 0'
    else if (unit && !isQuantityValidForUnit(soLuong, { ...unit, choPhepSoLe: !conv && unit.choPhepSoLe }))
      loi.soLuong =
        !conv && unit.choPhepSoLe
          ? `Tối đa ${unit.soChuSoThapPhan} chữ số thập phân`
          : `${unit.tenDonVi} không cho số lẻ`
    const hsd = parseNgay(d.hanSuDung)
    const nsx = parseNgay(d.ngaySanXuat)
    if (hsd && !isValidLocalDate(hsd)) loi.hanSuDung = 'Ngày không hợp lệ (dd/mm/yyyy)'
    if (nsx && !isValidLocalDate(nsx)) loi.ngaySanXuat = 'Ngày không hợp lệ (dd/mm/yyyy)'
    if (sp?.theoDoiHanSuDung) {
      if (!hsd) loi.hanSuDung = 'Hàng theo dõi hạn sử dụng — nhập HSD'
      else if (isValidLocalDate(hsd) && hsd <= ctx.today)
        loi.hanSuDung = 'Đã hết hạn — không nhập kho (xuất hủy)'
    } else if (sp && hsd) loi.hanSuDung = 'Hàng không theo dõi HSD — để trống'
    if (nsx && isValidLocalDate(nsx)) {
      if (nsx > ctx.today) loi.ngaySanXuat = 'Ngày sản xuất sau hôm nay'
      else if (hsd && isValidLocalDate(hsd) && nsx >= hsd)
        loi.ngaySanXuat = 'Ngày sản xuất phải trước hạn sử dụng'
    }
    let giaVon: number | null = null
    let nguon: NguonGiaVon | null = null
    if (d.giaVon !== null && d.giaVon !== undefined) {
      if (!isVnd(d.giaVon) || d.giaVon < 0) loi.giaVon = 'Giá vốn là số nguyên ≥ 0 (VND)'
      else [giaVon, nguon] = [d.giaVon, 'NHAP_TAY']
    } else if (sp) {
      const base = mainCost.get(sp.maSKU)
      const perBase = base ?? sp.giaVonThamKhao
      if (perBase) {
        giaVon = Math.round(Number(mulDecimal(String(perBase), heSo)))
        nguon = base ? 'GIA_NHAP_NCC_CHINH' : 'GIA_VON_THAM_KHAO'
      } else loi.giaVon = 'Chưa có giá vốn — nhập giá vốn'
    }
    const ok = !loi.soLuong && !loi.maDonVi && sp
    return {
      dong: i + 1,
      maSKU: sp?.maSKU ?? null,
      tenSanPham: sp?.tenSanPham ?? null,
      maDonVi,
      heSoQuyDoi: heSo,
      soLuong: ok ? normalizeDecimal(soLuong) : soLuong,
      soLuongQuyDoi: ok ? normalizeDecimal(mulDecimal(soLuong, heSo)) : null,
      hanSuDung: sp?.theoDoiHanSuDung ? hsd : null,
      ngaySanXuat: nsx,
      giaVon,
      nguonGiaVon: nguon,
      thanhTien: ok && giaVon !== null ? lineAmount(normalizeDecimal(soLuong), giaVon) : 0,
      loi,
    }
  })
}

export function duocNhapTonDauKy(tx: Tx): boolean {
  return (tx.all('Bo_dem').find((c) => c._id === 'HD')?.giaTri ?? 0) === 0
}

/** Ghi một phiếu TON_DAU_KY từ các dòng hợp lệ (mọi dòng phải hợp lệ). */
export function ghiTonDauKy(
  tx: Tx,
  ctx: ServiceContext,
  rows: readonly TonDauKyDongInput[],
  ghiChu: string | null,
): PhieuNhapRecord {
  if (!duocNhapTonDauKy(tx))
    throw new BusinessError(
      409,
      'DA_CO_HOA_DON',
      'Cửa hàng đã bán (đã có hóa đơn) — không nhập tồn đầu kỳ nữa; dùng Nhập hàng hoặc Kiểm kho',
    )
  if (!rows.length) throw invalid('Chưa có dòng nào')
  if (rows.length > MAX_DONG_TON_DAU_KY) throw invalid(`Tối đa ${MAX_DONG_TON_DAU_KY} dòng mỗi lần ghi`)
  const lines = kiemTraTonDauKy(tx, ctx, rows)
  const errors: Record<string, string> = {}
  for (const l of lines) for (const [k, v] of Object.entries(l.loi)) errors[`dong.${l.dong - 1}.${k}`] = v
  if (Object.keys(errors).length)
    throw invalid(`${lines.filter((l) => Object.keys(l.loi).length).length} dòng còn lỗi`, {
      truongLoi: errors,
    })

  const maPhieuNhap = nextCounter(tx, 'PN').ma
  const mainNcc = new Map(
    tx
      .all('NCC_San_pham')
      .filter((r) => r.laNhaCungCapChinh)
      .map((r) => [r.maSKU, r.maNhaCungCap]),
  )
  const lots: LoHangRecord[] = lines.map((l) => {
    const qty = l.soLuongQuyDoi as string
    const giaNhap = Math.round((l.giaVon as number) / Number(l.heSoQuyDoi)) // giá / đơn vị cơ bản
    const lot: LoHangRecord = {
      _id: newObjectId(new Date(ctx.now)),
      maLoHang: nextLotCode(tx, ctx),
      maSKU: l.maSKU as string,
      maCuaHang: ctx.maCuaHang,
      maNhaCungCap: mainNcc.get(l.maSKU as string) ?? null,
      ngayNhap: ctx.now,
      ngaySanXuat: l.ngaySanXuat,
      hanSuDung: l.hanSuDung,
      soLuongNhap: qty,
      soLuongTon: '0',
      giaNhap,
      trangThai: 'HOAT_DONG',
      loaiDuLieu: 'THAT',
      soLoNhaSanXuat: null,
      soLuongNhapGoc: null,
      maChungTuNhap: maPhieuNhap,
      ghiChu: null,
    }
    tx.put('Lo_hang', lot)
    return lot
  })
  const chiTiet: PhieuNhapRecord['chiTiet'] = lines.map((l, i) => ({
    dong: i + 1,
    maSKU: l.maSKU as string,
    maDonVi: l.maDonVi as string,
    heSoQuyDoi: normalizeDecimal(l.heSoQuyDoi),
    soLuong: l.soLuong,
    soLuongQuyDoi: l.soLuongQuyDoi as string,
    donGia: l.giaVon as number,
    giamGia: 0,
    thanhTien: l.thanhTien,
    maLoHang: lots[i]?.maLoHang ?? null,
    ngaySanXuat: l.ngaySanXuat,
    hanSuDung: l.hanSuDung,
    soLoNhaSanXuat: null,
  }))
  const tong = chiTiet.reduce((s, l) => s + l.thanhTien, 0)
  const nccs = new Set(lots.map((l) => l.maNhaCungCap))
  const pn: PhieuNhapRecord = {
    _id: newObjectId(new Date(ctx.now)),
    maPhieuNhap,
    maCuaHang: ctx.maCuaHang,
    loaiPhieu: 'TON_DAU_KY',
    maNhaCungCap: nccs.size === 1 ? ([...nccs][0] ?? null) : null,
    maPhieuKiemKho: null,
    maDatHangNhap: null,
    trangThai: 'HOAN_THANH',
    thoiDiemNhap: ctx.now,
    ngayNghiepVu: ctx.today,
    chiTiet,
    tongTienHang: tong,
    giamGiaPhieu: 0,
    chiPhiNhap: 0,
    tongCong: tong,
    daTra: 0,
    conNo: 0,
    ghiNhanCongNo: false,
    ghiChu: (ghiChu?.trim() || 'Tồn đầu kỳ khi bắt đầu bán thật (số đếm thực tế).').slice(0, 500),
    nguoiTao: ctx.maNguoiDung,
    thoiDiemTao: ctx.now,
    thoiDiemHuy: null,
    lyDoHuy: null,
  }
  tx.put('Phieu_nhap', pn)
  // Giá vốn bình quân theo SKU (cập nhật trước khi ghi sổ kho, như phiếu nhập)
  const bySku = new Map<string, { qty: string[]; value: number }>()
  for (const lot of lots) {
    const cur = bySku.get(lot.maSKU) ?? { qty: [], value: 0 }
    cur.qty.push(lot.soLuongNhap)
    cur.value += lines[lots.indexOf(lot)]?.thanhTien ?? 0
    bySku.set(lot.maSKU, cur)
  }
  for (const [maSKU, { qty, value }] of bySku) {
    const row = tx.all('Ton_kho').find((t) => t.maSKU === maSKU && t.maCuaHang === ctx.maCuaHang)
    if (!row) throw new Error(`Thiếu Ton_kho của ${maSKU}`)
    const total = qty.reduce((a, b) => addDecimal(a, b), '0')
    tx.put('Ton_kho', {
      ...edit(row),
      giaVonBinhQuan: movingAverageCost(row.soLuongTon, row.giaVonBinhQuan, total, value),
    })
  }
  postMovements(
    tx,
    ctx,
    lots.map((lot) => ({
      maSKU: lot.maSKU,
      maLoHang: lot.maLoHang,
      soLuongThayDoi: lot.soLuongNhap,
      loaiGiaoDich: 'TON_DAU_KY' as const,
      maChungTu: maPhieuNhap,
      giaVonDonVi: lot.giaNhap,
    })),
  )
  audit(tx, ctx, {
    hanhDong: 'NHAP_TON_DAU_KY',
    collection: 'Phieu_nhap',
    ma: maPhieuNhap,
    sau: { soDong: lines.length, tongCong: tong },
  })
  return pn
}
