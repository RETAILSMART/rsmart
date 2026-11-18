/** In tem mã vạch — khổ tem, giới hạn, nội dung tem theo đơn vị (dùng chung cho InTemModal và test). */
import type { SanPhamListItem } from '../../api/types.ts'

export const KHO_TEM = {
  '40x30': { w: 40, h: 30, ten: 8, gia: 12, ma: 11 },
  '50x30': { w: 50, h: 30, ten: 8.5, gia: 13, ma: 11 },
  '35x22': { w: 35, h: 22, ten: 6.5, gia: 10, ma: 8 },
} as const
export type KhoTem = keyof typeof KHO_TEM
export const MAX_TEM = 1000

export interface TemDong {
  sp: SanPhamListItem
  maDonVi: string
  soTem: number
}

/** Tem của một dòng: mã vạch + giá + tên đơn vị theo đơn vị chọn (đơn vị cơ bản hoặc quy đổi). */
export function temCua(d: TemDong): { ten: string; gia: number; maVach: string; donVi: string } {
  const u = d.sp.donViQuyDoi.find((x) => x.maDonVi === d.maDonVi)
  return u
    ? { ten: d.sp.tenSanPham, gia: u.giaBan, maVach: u.maVach, donVi: u.tenDonVi }
    : { ten: d.sp.tenSanPham, gia: d.sp.giaBan, maVach: d.sp.maVach, donVi: d.sp.donVi.tenDonVi }
}
