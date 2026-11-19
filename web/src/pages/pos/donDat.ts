/** Tải một đơn đặt để mở thành hóa đơn lấy hàng trên POS (DMC-26): chi tiết đơn + hàng hóa hiện tại + khách. */
import { apiGet } from '../../api/client.ts'
import { fetchKhachHang } from '../../api/hooks.ts'
import type { DatHang, ItemResponse, SanPhamChiTiet, SanPhamListItem } from '../../api/types.ts'
import type { PosCustomer } from './posStore.ts'

export interface DonDatDaTai {
  don: DatHang
  products: Map<string, SanPhamListItem>
  khach: PosCustomer | null
}

export async function taiDonDat(maDatHang: string): Promise<DonDatDaTai> {
  const don = (await apiGet<ItemResponse<DatHang>>(`/dat-hang/${encodeURIComponent(maDatHang)}`)).data
  const skus = [...new Set(don.chiTiet.map((c) => c.maSKU))]
  const [sps, k] = await Promise.all([
    Promise.all(skus.map((m) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${encodeURIComponent(m)}`))),
    don.maKhachHang ? fetchKhachHang(don.maKhachHang) : Promise.resolve(null),
  ])
  return {
    don,
    products: new Map(sps.map((r) => [r.data.maSKU, r.data])),
    khach: k
      ? {
          maKhachHang: k.maKhachHang,
          tenKhachHang: k.tenKhachHang,
          soDienThoai: k.soDienThoai,
          maNhom: k.maNhom,
          luotDaDungKhuyenMai: k.luotDaDungKhuyenMai,
        }
      : null,
  }
}
