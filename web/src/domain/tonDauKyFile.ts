/**
 * File tồn đầu kỳ (Excel / CSV) ↔ dòng gửi máy chủ — chủ dự án chốt 18/11/2026. Cột nhận diện theo tiêu đề (không dấu,
 * không phân biệt hoa thường): Mã hàng (hoặc Mã vạch) · Đơn vị · Số lượng · Hạn sử dụng · Ngày sản xuất · Giá vốn.
 * Dòng số lượng trống / 0 bị bỏ qua (file mẫu liệt kê mọi mặt hàng, chỉ điền hàng có trên kệ).
 */
import type { TonDauKyDong } from '../api/types.ts'
import { normalizeVi } from './text.ts'

export type CotTonDauKy = 'maHang' | 'maDonVi' | 'soLuong' | 'hanSuDung' | 'ngaySanXuat' | 'giaVon'

const HEADERS: Record<CotTonDauKy, string[]> = {
  maHang: ['ma hang', 'ma sku', 'ma', 'ma vach', 'barcode'],
  maDonVi: ['don vi', 'ma don vi', 'dvt', 'don vi (ma)'],
  soLuong: ['so luong', 'sl', 'so luong dem', 'so luong thuc te'],
  hanSuDung: ['han su dung', 'hsd', 'han su dung (dd/mm/yyyy)'],
  ngaySanXuat: ['ngay san xuat', 'nsx', 'ngay san xuat (dd/mm/yyyy)'],
  giaVon: ['gia von', 'gia von (vnd)', 'gia nhap'],
}

export function mapHeader(header: string[]): Partial<Record<CotTonDauKy, number>> {
  const out: Partial<Record<CotTonDauKy, number>> = {}
  header.forEach((h, i) => {
    const n = normalizeVi(h)
    for (const [k, names] of Object.entries(HEADERS) as Array<[CotTonDauKy, string[]]>)
      if (out[k] === undefined && names.includes(n)) out[k] = i
  })
  return out
}

/** Cột ngày (để đổi số ngày kiểu Excel sang yyyy-mm-dd khi đọc .xlsx). */
export const dateColumns = (header: string[]) => {
  const m = mapHeader(header)
  return new Set([m.hanSuDung, m.ngaySanXuat].filter((x): x is number => x !== undefined))
}

/** "45.000", "45,000 ₫", "45000" → 45000; trống → null; không hiểu → NaN. */
export function parseTien(v: string): number | null {
  const s = v.replace(/[₫đ\s]/gi, '')
  if (!s) return null
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''))
  return /^\d+$/.test(s) ? Number(s) : Number.NaN
}

/**
 * Số tiền để GỬI máy chủ: không hiểu → -1 (máy chủ báo "số nguyên ≥ 0" đúng dòng). Không gửi NaN: JSON đổi NaN thành
 * null, tức "để trống" → dòng sai bị thay bằng giá mặc định mà không báo.
 */
export function tienHoacLoi(v: string): number | null {
  const n = parseTien(v)
  return n !== null && Number.isNaN(n) ? -1 : n
}

export interface DocFileKetQua {
  dong: TonDauKyDong[]
  boQua: number
  loi: string | null
}

/** Bảng (hàng đầu là tiêu đề) → dòng tồn đầu kỳ; `unitCodeByName` đổi tên đơn vị ("Gói") sang mã ("GOI"). */
export function rowsFromTable(table: string[][], unitCodeByName: ReadonlyMap<string, string>): DocFileKetQua {
  if (!table.length) return { dong: [], boQua: 0, loi: 'File trống' }
  const m = mapHeader(table[0] as string[])
  if (m.maHang === undefined || m.soLuong === undefined)
    return { dong: [], boQua: 0, loi: 'Thiếu cột "Mã hàng" hoặc "Số lượng" ở hàng tiêu đề — dùng file mẫu' }
  const cell = (r: string[], k: CotTonDauKy) =>
    m[k] === undefined ? '' : String(r[m[k] as number] ?? '').trim()
  const dong: TonDauKyDong[] = []
  let boQua = 0
  for (const r of table.slice(1)) {
    const soLuong = cell(r, 'soLuong').replace(',', '.')
    if (!cell(r, 'maHang') || !soLuong || Number(soLuong) === 0) {
      boQua++
      continue
    }
    const dv = cell(r, 'maDonVi')
    const gv = cell(r, 'giaVon')
    dong.push({
      maHang: cell(r, 'maHang'),
      maDonVi: dv ? (unitCodeByName.get(normalizeVi(dv)) ?? dv.toUpperCase()) : null,
      soLuong,
      hanSuDung: cell(r, 'hanSuDung') || null,
      ngaySanXuat: cell(r, 'ngaySanXuat') || null,
      giaVon: gv ? tienHoacLoi(gv) : null,
    })
  }
  return { dong, boQua, loi: null }
}

export const TEMPLATE_HEADER = [
  'Mã hàng',
  'Tên hàng',
  'Đơn vị',
  'Số lượng',
  'Hạn sử dụng (dd/mm/yyyy)',
  'Ngày sản xuất (dd/mm/yyyy)',
  'Giá vốn (VND)',
  'Theo dõi HSD',
  'Giá vốn mặc định',
  // Cùng file: mã vạch thật + giá bán (đọc ở Hàng hóa › Mã vạch & giá từ file — domain/maVachGiaFile.ts)
  'Mã vạch thật (quét)',
  'Giá bán (VND)',
  'Giá bán hiện tại',
]
