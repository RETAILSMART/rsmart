import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiGet } from './client.ts'
import type {
  CauHinh,
  CuaHang,
  DanhMuc,
  ItemResponse,
  LichSuGiaDong,
  ListParams,
  ListResponse,
  SanPhamChiTiet,
  SanPhamListItem,
  SanPhamListMeta,
  SanPhamListParams,
  TaiKhoanHienTai,
  TheKhoDong,
  ThuongHieu,
  VaiTro,
} from './types.ts'

export const queryKeys = {
  taiKhoan: ['tai-khoan', 'hien-tai'] as const,
  vaiTro: ['vai-tro'] as const,
  cuaHangHienTai: ['cua-hang', 'hien-tai'] as const,
  cauHinh: ['cau-hinh'] as const,
  danhMuc: ['danh-muc'] as const,
  thuongHieu: ['thuong-hieu'] as const,
  sanPhamList: (p: SanPhamListParams) => ['san-pham', 'list', p] as const,
  sanPham: (maSKU: string) => ['san-pham', 'chi-tiet', maSKU] as const,
  theKho: (maSKU: string, p: ListParams) => ['san-pham', 'the-kho', maSKU, p] as const,
  lichSuGia: (maSKU: string) => ['san-pham', 'lich-su-gia', maSKU] as const,
}

/** Tham số danh sách hàng hóa → query string (bỏ giá trị rỗng). */
export function sanPhamListQuery(p: SanPhamListParams) {
  return {
    pageSize: p.pageSize,
    currentItem: p.currentItem,
    q: p.q,
    maDanhMuc: p.maDanhMuc,
    maThuongHieu: p.maThuongHieu,
    tonKho: p.tonKho,
    hanDung: p.hanDung,
    dangKinhDoanh: p.dangKinhDoanh,
    orderBy: p.orderBy,
    orderDirection: p.orderDirection,
  }
}

export function fetchSanPhamList(p: SanPhamListParams, signal?: AbortSignal) {
  return apiGet<ListResponse<SanPhamListItem, SanPhamListMeta>>('/san-pham', sanPhamListQuery(p), signal)
}

/** Người dùng đang đăng nhập & quyền — nguồn duy nhất cho menu, RoleGate, ẩn/hiện cột. */
export function useTaiKhoan() {
  return useQuery({
    queryKey: queryKeys.taiKhoan,
    queryFn: ({ signal }) => apiGet<ItemResponse<TaiKhoanHienTai>>('/tai-khoan/hien-tai', undefined, signal),
    select: (r) => r.data,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useVaiTroList(enabled = true) {
  return useQuery({
    queryKey: queryKeys.vaiTro,
    queryFn: ({ signal }) => apiGet<ItemResponse<VaiTro[]>>('/vai-tro', undefined, signal),
    select: (r) => r.data,
    staleTime: Number.POSITIVE_INFINITY,
    enabled,
  })
}

export function useCuaHangHienTai() {
  return useQuery({
    queryKey: queryKeys.cuaHangHienTai,
    queryFn: ({ signal }) => apiGet<ItemResponse<CuaHang>>('/cua-hang/hien-tai', undefined, signal),
    select: (r) => r.data,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useCauHinh() {
  return useQuery({
    queryKey: queryKeys.cauHinh,
    queryFn: ({ signal }) => apiGet<ItemResponse<CauHinh>>('/cau-hinh', undefined, signal),
    select: (r) => r.data,
    staleTime: 5 * 60_000,
  })
}

export function useDanhMucList() {
  return useQuery({
    queryKey: queryKeys.danhMuc,
    queryFn: ({ signal }) => apiGet<ItemResponse<DanhMuc[]>>('/danh-muc', undefined, signal),
    select: (r) => r.data,
    staleTime: 5 * 60_000,
  })
}

export function useThuongHieuList() {
  return useQuery({
    queryKey: queryKeys.thuongHieu,
    queryFn: ({ signal }) => apiGet<ItemResponse<ThuongHieu[]>>('/thuong-hieu', undefined, signal),
    select: (r) => r.data,
    staleTime: 5 * 60_000,
  })
}

export function useSanPhamList(params: SanPhamListParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.sanPhamList(params),
    queryFn: ({ signal }) => fetchSanPhamList(params, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function useSanPham(maSKU: string) {
  return useQuery({
    queryKey: queryKeys.sanPham(maSKU),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${encodeURIComponent(maSKU)}`, undefined, signal),
    select: (r) => r.data,
  })
}

export function useTheKho(maSKU: string, params: ListParams) {
  return useQuery({
    queryKey: queryKeys.theKho(maSKU, params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<TheKhoDong>>(
        `/san-pham/${encodeURIComponent(maSKU)}/the-kho`,
        { pageSize: params.pageSize, currentItem: params.currentItem },
        signal,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useLichSuGia(maSKU: string) {
  return useQuery({
    queryKey: queryKeys.lichSuGia(maSKU),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<LichSuGiaDong>>(
        `/san-pham/${encodeURIComponent(maSKU)}/lich-su-gia`,
        { pageSize: 100, currentItem: 0 },
        signal,
      ),
  })
}
