/**
 * Lớp đọc dữ liệu của Trợ lý RSMart: CHỈ gọi các API GET đã có, bằng phiên đăng nhập của người hỏi → máy chủ tự kiểm
 * quyền và tự lọc dữ liệu nhạy cảm (giá vốn chỉ trả khi có GIA_VON_XEM). Trợ lý không có hàm ghi nào.
 */
import { apiGet } from '../api/client.ts'
import { fetchLoHangList, fetchSanPhamList } from '../api/hooks.ts'
import type {
  DanhMuc,
  ItemResponse,
  KhuyenMai,
  ListResponse,
  LoHangListItem,
  LoHangListMeta,
  LoHangListParams,
  SanPhamChiTiet,
  SanPhamListItem,
  SanPhamListMeta,
  SanPhamListParams,
} from '../api/types.ts'

export interface TroLyApi {
  sanPhamList(
    p: Omit<SanPhamListParams, 'currentItem'>,
  ): Promise<ListResponse<SanPhamListItem, SanPhamListMeta>>
  sanPham(maSKU: string): Promise<SanPhamChiTiet>
  loHangList(p: Omit<LoHangListParams, 'currentItem'>): Promise<ListResponse<LoHangListItem, LoHangListMeta>>
  khuyenMaiDangApDung(): Promise<KhuyenMai[]>
  danhMuc(): Promise<DanhMuc[]>
}

export const troLyApi: TroLyApi = {
  sanPhamList: (p) => fetchSanPhamList({ ...p, currentItem: 0 }),
  sanPham: async (maSKU) =>
    (await apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${encodeURIComponent(maSKU)}`)).data,
  loHangList: (p) => fetchLoHangList({ ...p, currentItem: 0 }),
  khuyenMaiDangApDung: async () => (await apiGet<ItemResponse<KhuyenMai[]>>('/khuyen-mai/dang-ap-dung')).data,
  danhMuc: async () => (await apiGet<ItemResponse<DanhMuc[]>>('/danh-muc')).data,
}
