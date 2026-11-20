/**
 * File mã vạch thật & giá bán (Excel / CSV) ↔ dòng gửi máy chủ — chủ dự án chốt 18/11/2026: hai cột thêm vào file đếm tồn
 * đầu kỳ. Cột nhận theo tiêu đề (không dấu, không phân biệt hoa thường): Mã hàng · Đơn vị · Mã vạch thật · Giá bán.
 * Chỉ lấy dòng có mã vạch thật hoặc giá bán; cột "Mã vạch (tham khảo)", "Giá bán hiện tại" bị bỏ qua.
 */
import type { MaVachGiaDong } from '../api/types.ts'
import { normalizeVi } from './text.ts'
import { tienHoacLoi } from './tonDauKyFile.ts'

type Cot = 'maHang' | 'maDonVi' | 'maVach' | 'giaBan'

const HEADERS: Record<Cot, string[]> = {
  maHang: ['ma hang', 'ma sku', 'ma'],
  maDonVi: ['don vi', 'ma don vi', 'dvt'],
  maVach: ['ma vach that', 'ma vach that (quet)', 'ma vach moi', 'ma vach bao bi'],
  giaBan: ['gia ban', 'gia ban (vnd)', 'gia ban moi'],
}

export const COT_MA_VACH_THAT = 'Mã vạch thật (quét)'
export const COT_GIA_BAN = 'Giá bán (VND)'
export const COT_GIA_BAN_HIEN_TAI = 'Giá bán hiện tại'

export function mapHeaderMaVachGia(header: string[]): Partial<Record<Cot, number>> {
  const out: Partial<Record<Cot, number>> = {}
  header.forEach((h, i) => {
    const n = normalizeVi(h)
    for (const [k, names] of Object.entries(HEADERS) as Array<[Cot, string[]]>)
      if (out[k] === undefined && names.includes(n)) out[k] = i
  })
  return out
}

export interface DocMaVachGiaKetQua {
  dong: MaVachGiaDong[]
  /** Số thứ tự hàng trong file (2 = hàng đầu sau tiêu đề) của từng dòng — để báo lỗi đúng hàng Excel. */
  hangExcel: number[]
  loi: string | null
}

/** Bảng (hàng đầu là tiêu đề) → dòng có mã vạch thật và/hoặc giá bán. Giá không hiểu → -1 (máy chủ báo lỗi đúng dòng). */
export function maVachGiaFromTable(table: string[][]): DocMaVachGiaKetQua {
  if (!table.length) return { dong: [], hangExcel: [], loi: 'File trống' }
  const m = mapHeaderMaVachGia(table[0] as string[])
  if (m.maHang === undefined || (m.maVach === undefined && m.giaBan === undefined))
    return {
      dong: [],
      hangExcel: [],
      loi: `Thiếu cột "Mã hàng" và cột "${COT_MA_VACH_THAT}" hoặc "${COT_GIA_BAN}" ở hàng tiêu đề — dùng file mẫu`,
    }
  const cell = (r: string[], k: Cot) => (m[k] === undefined ? '' : String(r[m[k] as number] ?? '').trim())
  const dong: MaVachGiaDong[] = []
  const hangExcel: number[] = []
  table.slice(1).forEach((r, i) => {
    const maVach = cell(r, 'maVach')
    const gia = cell(r, 'giaBan')
    if (!cell(r, 'maHang') || (!maVach && !gia)) return
    dong.push({
      maHang: cell(r, 'maHang'),
      maDonVi: cell(r, 'maDonVi') || null,
      maVach: maVach || null,
      giaBan: gia ? tienHoacLoi(gia) : null,
    })
    hangExcel.push(i + 2)
  })
  return { dong, hangExcel, loi: null }
}
