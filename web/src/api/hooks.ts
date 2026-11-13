import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiGet } from './client.ts'
import type {
  CauHinh,
  CuaHang,
  ItemResponse,
  ListResponse,
  SanPhamListItem,
  SanPhamListParams,
} from './types.ts'

export const queryKeys = {
  cuaHangHienTai: ['cua-hang', 'hien-tai'] as const,
  cauHinh: ['cau-hinh'] as const,
  sanPhamList: (p: SanPhamListParams) => ['san-pham', 'list', p] as const,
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

export function useSanPhamList(params: SanPhamListParams) {
  return useQuery({
    queryKey: queryKeys.sanPhamList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<SanPhamListItem>>(
        '/san-pham',
        { pageSize: params.pageSize, currentItem: params.currentItem, q: params.q },
        signal,
      ),
    placeholderData: keepPreviousData,
  })
}
