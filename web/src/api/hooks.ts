import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiSend } from './client.ts'
import type {
  CaLamViec,
  HoaDon,
  HoaDonBody,
  HoaDonListMeta,
  HoaDonListParams,
  HoaDonTomTat,
  KetCaBody,
  MoCaBody,
  TraHang,
  TraHangBody,
  CapNhatGiaBody,
  CapNhatGiaKetQua,
  CauHinh,
  CuaHang,
  DanhMuc,
  DonViHienThi,
  LoHangListItem,
  LoHangListMeta,
  LoHangListParams,
  PhieuKiemKho,
  PhieuKiemKhoBody,
  PhieuKiemKhoTomTat,
  PhieuListParams,
  PhieuXuatHuy,
  PhieuXuatHuyBody,
  PhieuXuatHuyTomTat,
  SanPhamInput,
  SanPhamUpdateBody,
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
  donViTinh: ['don-vi-tinh'] as const,
  loHang: (p: LoHangListParams) => ['lo-hang', p] as const,
  phieuKiemKhoList: (p: PhieuListParams) => ['phieu-kiem-kho', 'list', p] as const,
  phieuKiemKho: (ma: string) => ['phieu-kiem-kho', 'chi-tiet', ma] as const,
  phieuXuatHuyList: (p: PhieuListParams) => ['phieu-xuat-huy', 'list', p] as const,
  phieuXuatHuy: (ma: string) => ['phieu-xuat-huy', 'chi-tiet', ma] as const,
  caHienTai: ['ca-lam-viec', 'hien-tai'] as const,
  nguoiDuyetKetCa: ['nguoi-duyet-ket-ca'] as const,
  hoaDonList: (p: HoaDonListParams) => ['hoa-don', 'list', p] as const,
  hoaDon: (ma: string) => ['hoa-don', 'chi-tiet', ma] as const,
  traHangList: (p: PhieuListParams) => ['tra-hang', 'list', p] as const,
  traHang: (ma: string) => ['tra-hang', 'chi-tiet', ma] as const,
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

export function useDonViTinhList() {
  return useQuery({
    queryKey: queryKeys.donViTinh,
    queryFn: ({ signal }) => apiGet<ItemResponse<DonViHienThi[]>>('/don-vi-tinh', undefined, signal),
    select: (r) => r.data,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

// ---------- Lô hàng ----------
const loHangQuery = (p: LoHangListParams) => ({
  pageSize: p.pageSize,
  currentItem: p.currentItem,
  maSKU: p.maSKU,
  maDanhMuc: p.maDanhMuc,
  hanDung: p.hanDung,
  conTon: p.conTon,
  q: p.q,
})

export function fetchLoHangList(p: LoHangListParams, signal?: AbortSignal) {
  return apiGet<ListResponse<LoHangListItem, LoHangListMeta>>('/lo-hang', loHangQuery(p), signal)
}

/** Tải toàn bộ lô khớp bộ lọc (theo từng trang 100), tối đa `max` lô. */
export async function fetchAllLoHang(
  p: Omit<LoHangListParams, 'pageSize' | 'currentItem'>,
  max = 2000,
): Promise<LoHangListItem[]> {
  const rows: LoHangListItem[] = []
  for (let currentItem = 0; ; currentItem += 100) {
    const page = await fetchLoHangList({ ...p, pageSize: 100, currentItem })
    rows.push(...page.data)
    if (rows.length >= page.meta.total || !page.data.length) return rows
    if (rows.length >= max) throw new Error(`Quá ${max} lô — hãy lọc hẹp hơn`)
  }
}

export function useLoHangList(params: LoHangListParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.loHang(params),
    queryFn: ({ signal }) => fetchLoHangList(params, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

// ---------- Phiếu kiểm kho / xuất hủy ----------
const phieuQuery = (p: PhieuListParams) => ({
  pageSize: p.pageSize,
  currentItem: p.currentItem,
  trangThai: p.trangThai,
  q: p.q,
})

export function usePhieuKiemKhoList(params: PhieuListParams) {
  return useQuery({
    queryKey: queryKeys.phieuKiemKhoList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<PhieuKiemKhoTomTat>>('/phieu-kiem-kho', phieuQuery(params), signal),
    placeholderData: keepPreviousData,
  })
}

export function usePhieuKiemKho(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.phieuKiemKho(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<PhieuKiemKho>>(
        `/phieu-kiem-kho/${encodeURIComponent(ma ?? '')}`,
        undefined,
        signal,
      ),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function usePhieuXuatHuyList(params: PhieuListParams) {
  return useQuery({
    queryKey: queryKeys.phieuXuatHuyList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<PhieuXuatHuyTomTat>>('/phieu-xuat-huy', phieuQuery(params), signal),
    placeholderData: keepPreviousData,
  })
}

export function usePhieuXuatHuy(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.phieuXuatHuy(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<PhieuXuatHuy>>(
        `/phieu-xuat-huy/${encodeURIComponent(ma ?? '')}`,
        undefined,
        signal,
      ),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

// ---------- Ghi dữ liệu ----------
/**
 * Sau khi ghi: làm mới mọi dữ liệu liên quan để các màn hình liên thông (tồn kho, thẻ kho, lô, danh sách phiếu)
 * hiển thị ngay số mới — plan.md Phase 2 "Liên thông là bắt buộc".
 */
function useInvalidate(prefixes: readonly string[]) {
  const qc = useQueryClient()
  return () => Promise.all(prefixes.map((p) => qc.invalidateQueries({ queryKey: [p] })))
}

const PRODUCT_KEYS = ['san-pham', 'lo-hang', 'danh-muc', 'thuong-hieu'] as const
const STOCK_KEYS = ['san-pham', 'lo-hang', 'phieu-kiem-kho', 'phieu-xuat-huy'] as const

export function useCreateSanPham() {
  const invalidate = useInvalidate(PRODUCT_KEYS)
  return useMutation({
    mutationFn: (input: SanPhamInput) =>
      apiSend<ItemResponse<SanPhamChiTiet>>('POST', '/san-pham', input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useUpdateSanPham() {
  const invalidate = useInvalidate(PRODUCT_KEYS)
  return useMutation({
    mutationFn: ({ maSKU, body }: { maSKU: string; body: SanPhamUpdateBody }) =>
      apiSend<ItemResponse<SanPhamChiTiet>>('PUT', `/san-pham/${encodeURIComponent(maSKU)}`, body).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

export function useCapNhatGia() {
  const invalidate = useInvalidate(['san-pham'])
  return useMutation({
    mutationFn: (body: CapNhatGiaBody) =>
      apiSend<ItemResponse<CapNhatGiaKetQua>>('PATCH', '/bang-gia', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useSavePhieuKiemKho() {
  const invalidate = useInvalidate(STOCK_KEYS)
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: PhieuKiemKhoBody }) =>
      (ma
        ? apiSend<ItemResponse<PhieuKiemKho>>('PUT', `/phieu-kiem-kho/${encodeURIComponent(ma)}`, body)
        : apiSend<ItemResponse<PhieuKiemKho>>('POST', '/phieu-kiem-kho', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useHuyPhieuKiemKho() {
  const invalidate = useInvalidate(STOCK_KEYS)
  return useMutation({
    mutationFn: (ma: string) =>
      apiSend<ItemResponse<PhieuKiemKhoTomTat>>('POST', `/phieu-kiem-kho/${encodeURIComponent(ma)}/huy`),
    onSuccess: invalidate,
  })
}

export function useSavePhieuXuatHuy() {
  const invalidate = useInvalidate(STOCK_KEYS)
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: PhieuXuatHuyBody }) =>
      (ma
        ? apiSend<ItemResponse<PhieuXuatHuy>>('PUT', `/phieu-xuat-huy/${encodeURIComponent(ma)}`, body)
        : apiSend<ItemResponse<PhieuXuatHuy>>('POST', '/phieu-xuat-huy', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useHuyPhieuXuatHuy() {
  const invalidate = useInvalidate(STOCK_KEYS)
  return useMutation({
    mutationFn: (ma: string) =>
      apiSend<ItemResponse<PhieuXuatHuyTomTat>>('POST', `/phieu-xuat-huy/${encodeURIComponent(ma)}/huy`),
    onSuccess: invalidate,
  })
}

// ---------- Bán hàng ----------
const SALE_KEYS = ['san-pham', 'lo-hang', 'hoa-don', 'tra-hang', 'ca-lam-viec'] as const

export function useCaHienTai(enabled = true) {
  return useQuery({
    queryKey: queryKeys.caHienTai,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<CaLamViec | null>>('/ca-lam-viec/hien-tai', undefined, signal),
    select: (r) => r.data,
    enabled,
  })
}

export function useNguoiDuyetKetCa() {
  return useQuery({
    queryKey: queryKeys.nguoiDuyetKetCa,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<Array<{ maNguoiDung: string; hoTen: string }>>>(
        '/nguoi-duyet-ket-ca',
        undefined,
        signal,
      ),
    select: (r) => r.data,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useMoCa() {
  const invalidate = useInvalidate(['ca-lam-viec'])
  return useMutation({
    mutationFn: (body: MoCaBody) =>
      apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useKetCa() {
  const invalidate = useInvalidate(['ca-lam-viec'])
  return useMutation({
    mutationFn: ({ maCa, body }: { maCa: string; body: KetCaBody }) =>
      apiSend<ItemResponse<CaLamViec>>('POST', `/ca-lam-viec/${encodeURIComponent(maCa)}/ket-ca`, body).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

export function useCreateHoaDon() {
  const invalidate = useInvalidate(SALE_KEYS)
  return useMutation({
    mutationFn: (body: HoaDonBody) =>
      apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

const hoaDonQuery = (p: HoaDonListParams) => ({
  pageSize: p.pageSize,
  currentItem: p.currentItem,
  tuNgay: p.tuNgay,
  denNgay: p.denNgay,
  trangThai: p.trangThai,
  phuongThuc: p.phuongThuc,
  maNguoiBan: p.maNguoiBan,
  q: p.q,
})

export function useHoaDonList(params: HoaDonListParams) {
  return useQuery({
    queryKey: queryKeys.hoaDonList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<HoaDonTomTat, HoaDonListMeta>>('/hoa-don', hoaDonQuery(params), signal),
    placeholderData: keepPreviousData,
  })
}

export function useHoaDon(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.hoaDon(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<HoaDon>>(`/hoa-don/${encodeURIComponent(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
    retry: false,
  })
}

export function useHuyHoaDon() {
  const invalidate = useInvalidate(SALE_KEYS)
  return useMutation({
    mutationFn: ({ ma, lyDo }: { ma: string; lyDo: string }) =>
      apiSend<ItemResponse<HoaDon>>('POST', `/hoa-don/${encodeURIComponent(ma)}/huy`, { lyDo }).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

export function useCreateTraHang() {
  const invalidate = useInvalidate(SALE_KEYS)
  return useMutation({
    mutationFn: (body: TraHangBody) =>
      apiSend<ItemResponse<TraHang>>('POST', '/tra-hang', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useTraHangList(params: PhieuListParams) {
  return useQuery({
    queryKey: queryKeys.traHangList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<TraHang>>(
        '/tra-hang',
        { pageSize: params.pageSize, currentItem: params.currentItem, q: params.q },
        signal,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useTraHang(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.traHang(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<TraHang>>(`/tra-hang/${encodeURIComponent(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}
