import { clearOfflineCache } from '../app/offlineCache.ts'
import { xoaLichSu } from '../tro-ly/lichSu.ts'
import {
  type QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { apiGet, apiSend } from './client.ts'
import type {
  AiCanhBaoTonKho,
  AiDeXuatGiamGia,
  AiDeXuatNhapNhom,
  AiDuBao,
  AiEnvelopeMeta,
  AiHieuQuaKm,
  AiModuleId,
  AiSanPham,
  AiTongQuan,
  BaoCaoBanHang,
  BaoCaoHanSuDung,
  BaoCaoHangHoaDong,
  BaoCaoHangHoaMeta,
  CaLamViec,
  CapNhatGiaBody,
  CapNhatGiaKetQua,
  CauHinh,
  CauHinhBody,
  CongNoNccDong,
  CuaHang,
  DatHang,
  DatHangBody,
  DoiSoatGhiBody,
  DoiSoatGhiKetQua,
  DoiSoatKiemTra,
  DoiSoatNhacViec,
  DoiSoatTinhTrang,
  DongSaoKeBody,
  DatHangListMeta,
  DatHangListParams,
  DatHangNhacViec,
  DatHangTomTat,
  HuyDatHangBody,
  CuaHangBody,
  CuoiNgay,
  DangNhapBody,
  DanhMuc,
  DatHangNhap,
  DatHangNhapBody,
  DatHangNhapTomTat,
  DoiMatKhauBody,
  DonViHienThi,
  DuyetGiamGiaBody,
  DuyetNhapBody,
  DuyetNhapKetQua,
  HoaDon,
  HoaDonBody,
  HoaDonListMeta,
  HoaDonListParams,
  HoaDonTomTat,
  ItemResponse,
  KetCaBody,
  KhachHang,
  KhachHangBody,
  KhachHangChiTiet,
  KhachHangListMeta,
  KhachHangListParams,
  KhuyenMai,
  KhuyenMaiBody,
  KhuyenMaiListMeta,
  KhuyenMaiListParams,
  KhuyenMaiXemTruoc,
  LichSuGiaDong,
  ListMeta,
  ListParams,
  ListResponse,
  LoHangListItem,
  LoHangListMeta,
  LoHangListParams,
  MatKhauTamBody,
  MaVachGiaDong,
  MaVachGiaDongKetQua,
  MaVachGiaKetQua,
  MauIn,
  MucTieuChayThu,
  MoCaBody,
  MuaHangListParams,
  NccSanPham,
  NccSanPhamBody,
  NguoiDung,
  NguoiDungBody,
  NhaCungCap,
  NhaCungCapBody,
  NhaCungCapListMeta,
  NhaCungCapListParams,
  NhomKhachHang,
  NhomKhachHangBody,
  PhieuKiemKho,
  PhieuKiemKhoBody,
  PhieuKiemKhoTomTat,
  PhieuListParams,
  PhieuNhap,
  PhieuNhapBody,
  PhieuNhapTomTat,
  PhieuThuChi,
  PhieuThuChiBody,
  PhieuXuatHuy,
  PhieuXuatHuyBody,
  PhieuXuatHuyTomTat,
  PhuongPhapDuBaoBody,
  SanPhamChiTiet,
  SanPhamInput,
  SanPhamListItem,
  SanPhamListMeta,
  SanPhamListParams,
  SanPhamUpdateBody,
  SoQuyListMeta,
  SoQuyListParams,
  TaiKhoanHienTai,
  ThanhToanNccBody,
  TheKhoDong,
  ThuongHieu,
  ThuongHieuBody,
  TongQuan,
  TraHang,
  TraHangBody,
  TraHangNhap,
  TraHangNhapBody,
  TuChoiBody,
  VaiTro,
  XuatNhapTonDong,
  XuatNhapTonMeta,
  AiCheDo,
  AiCheDoModule,
  AiModuleDeXuat,
  AiVanHanh,
  AiLichMuaVu,
  SuaMucMuaVuBody,
  PosHangHayBan,
  SaoLuuTrangThai,
  TonDauKyDong,
  TonDauKyDongKetQua,
  TonDauKyTrangThai,
  BaoCaoChayThu,
  BaoCaoKhachHoi,
  NhuCauBiMat,
  NhuCauBiMatBody,
} from './types.ts'

export const queryKeys = {
  taiKhoan: ['tai-khoan', 'hien-tai'] as const,
  vaiTro: ['vai-tro'] as const,
  cuaHangHienTai: ['cua-hang', 'hien-tai'] as const,
  cauHinh: ['cau-hinh'] as const,
  danhMuc: ['danh-muc'] as const,
  thuongHieu: (tatCa: boolean) => ['thuong-hieu', tatCa] as const,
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
  datHangList: (p: DatHangListParams) => ['dat-hang', 'list', p] as const,
  datHang: (ma: string) => ['dat-hang', 'chi-tiet', ma] as const,
  datHangNhacViec: ['dat-hang', 'nhac-viec'] as const,
  doiSoatTinhTrang: (tu: string, den: string) => ['doi-soat-ck', 'tinh-trang', tu, den] as const,
  doiSoatNhacViec: ['doi-soat-ck', 'nhac-viec'] as const,
  traHangList: (p: PhieuListParams) => ['tra-hang', 'list', p] as const,
  traHang: (ma: string) => ['tra-hang', 'chi-tiet', ma] as const,
  nccList: (p: NhaCungCapListParams) => ['nha-cung-cap', 'list', p] as const,
  ncc: (ma: string) => ['nha-cung-cap', 'chi-tiet', ma] as const,
  nccSanPham: (ma: string) => ['nha-cung-cap', 'san-pham', ma] as const,
  nccCongNo: (ma: string) => ['nha-cung-cap', 'cong-no', ma] as const,
  khachList: (p: KhachHangListParams) => ['khach-hang', 'list', p] as const,
  khach: (ma: string) => ['khach-hang', 'chi-tiet', ma] as const,
  nhomKhach: ['nhom-khach-hang'] as const,
  datHangNhapList: (p: MuaHangListParams) => ['dat-hang-nhap', 'list', p] as const,
  datHangNhap: (ma: string) => ['dat-hang-nhap', 'chi-tiet', ma] as const,
  phieuNhapList: (p: MuaHangListParams) => ['phieu-nhap', 'list', p] as const,
  phieuNhap: (ma: string) => ['phieu-nhap', 'chi-tiet', ma] as const,
  traHangNhapList: (p: MuaHangListParams) => ['tra-hang-nhap', 'list', p] as const,
  traHangNhap: (ma: string) => ['tra-hang-nhap', 'chi-tiet', ma] as const,
  khuyenMaiList: (p: KhuyenMaiListParams) => ['khuyen-mai', 'list', p] as const,
  khuyenMai: (ma: string) => ['khuyen-mai', 'chi-tiet', ma] as const,
  khuyenMaiDangApDung: ['khuyen-mai', 'dang-ap-dung'] as const,
  soQuyList: (p: SoQuyListParams) => ['so-quy', 'list', p] as const,
  tongQuan: ['bao-cao', 'tong-quan'] as const,
  cuoiNgay: (ngay: string) => ['bao-cao', 'cuoi-ngay', ngay] as const,
  baoCaoBanHang: (p: BaoCaoKhoangNgay & { nhom: string }) => ['bao-cao', 'ban-hang', p] as const,
  baoCaoHangHoa: (p: BaoCaoHangHoaParams) => ['bao-cao', 'hang-hoa', p] as const,
  xuatNhapTon: (p: XuatNhapTonParams) => ['bao-cao', 'xuat-nhap-ton', p] as const,
  hanSuDung: ['bao-cao', 'han-su-dung'] as const,
  aiTongQuan: ['ai', 'tong-quan'] as const,
  aiDuBao: (maSKU: string | null) => ['ai', 'du-bao', maSKU] as const,
  aiCanhBao: (p: AiCanhBaoParams) => ['ai', 'canh-bao', p] as const,
  aiDeXuatNhap: (cheDo: string) => ['ai', 'de-xuat-nhap', cheDo] as const,
  aiDeXuatGiamGia: ['ai', 'de-xuat-giam-gia'] as const,
  aiHieuQuaKm: ['ai', 'hieu-qua-km'] as const,
  aiSanPham: (maSKU: string) => ['ai', 'san-pham', maSKU] as const,
  nguoiDung: ['nguoi-dung'] as const,
}

export interface BaoCaoKhoangNgay {
  tuNgay: string
  denNgay: string
}
export interface BaoCaoHangHoaParams extends ListParams, BaoCaoKhoangNgay {
  q?: string
  maDanhMuc?: string
  orderBy?: 'doanhThu' | 'soLuong' | 'laiGop'
}
export interface XuatNhapTonParams extends ListParams, BaoCaoKhoangNgay {
  q?: string
  maDanhMuc?: string
  coPhatSinh?: boolean
}
export interface AiCanhBaoParams extends ListParams {
  mucDo?: string
  /** S4: lọc theo cảnh báo phụ (NEAR_EXPIRY / DEAD_STOCK / LEDGER_MISMATCH). */
  canhBaoPhu?: string
  q?: string
}
export type AiEnvelopeResponse<T> = ItemResponse<T> & {
  meta: { envelope: AiEnvelopeMeta; cheDo?: AiCheDoModule }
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
    maNhaCungCap: p.maNhaCungCap,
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

/**
 * Đăng nhập thật (chỉ khi chạy với backend). Xóa sạch dữ liệu đã tải của phiên trước rồi ghi tài khoản mới vào bộ nhớ đệm
 * → giao diện có quyền ngay, không gọi lại /tai-khoan/hien-tai.
 */
export function useDangNhap() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DangNhapBody) =>
      apiSend<ItemResponse<TaiKhoanHienTai>>('POST', '/phien', body).then((r) => r.data),
    onSuccess: (taiKhoan) => {
      queryClient.clear()
      queryClient.setQueryData<ItemResponse<TaiKhoanHienTai>>(queryKeys.taiKhoan, { data: taiKhoan })
    },
  })
}

/** Đăng xuất: xóa cookie phiên ở máy chủ, rồi xóa sạch dữ liệu đã tải (kể cả giá vốn) khỏi bộ nhớ trình duyệt. */
export function useDangXuat() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => apiSend<ItemResponse<null>>('DELETE', '/phien'),
    onSettled: () => {
      clearOfflineCache() // không để phiên / dữ liệu cửa hàng lại trên máy sau khi đăng xuất
      xoaLichSu() // lịch sử Trợ lý RSMart (chỉ trên trình duyệt)
      queryClient.clear()
    },
  })
}

export function useDoiMatKhau() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DoiMatKhauBody) =>
      apiSend<ItemResponse<TaiKhoanHienTai>>('POST', '/tai-khoan/doi-mat-khau', body).then((r) => r.data),
    onSuccess: (taiKhoan) =>
      queryClient.setQueryData<ItemResponse<TaiKhoanHienTai>>(queryKeys.taiKhoan, { data: taiKhoan }),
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

/** Mặc định: thương hiệu đang có hàng (bộ lọc). `tatCa`: mọi thương hiệu (thiết lập, form hàng hóa). */
export function useThuongHieuList(tatCa = false) {
  return useQuery({
    queryKey: queryKeys.thuongHieu(tatCa),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<ThuongHieu[]>>('/thuong-hieu', tatCa ? { tatCa: true } : undefined, signal),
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
  maNhaCungCap: p.maNhaCungCap,
  maChungTuNhap: p.maChungTuNhap,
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
const SALE_KEYS = [
  'san-pham',
  'lo-hang',
  'hoa-don',
  'tra-hang',
  'ca-lam-viec',
  'khach-hang',
  'khuyen-mai',
  'so-quy',
  'dat-hang',
] as const

/** Làm mới mọi dữ liệu bán hàng (sau khi gửi được hóa đơn bán offline — pages/pos/useOffline.ts). */
export const invalidateSaleQueries = (qc: QueryClient) =>
  Promise.all(SALE_KEYS.map((p) => qc.invalidateQueries({ queryKey: [p] })))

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
  maKhachHang: p.maKhachHang,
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

// ---------- Đối soát chuyển khoản từ sao kê (DMC-28) ----------
export function useKiemTraSaoKe() {
  return useMutation({
    mutationFn: (dong: DongSaoKeBody[]) =>
      apiSend<ItemResponse<DoiSoatKiemTra>>('POST', '/doi-soat-chuyen-khoan/kiem-tra', { dong }).then(
        (r) => r.data,
      ),
  })
}

export function useGhiDoiSoat() {
  const invalidate = useInvalidate(['doi-soat-ck', 'so-quy'])
  return useMutation({
    mutationFn: (body: DoiSoatGhiBody) =>
      apiSend<ItemResponse<DoiSoatGhiKetQua>>('POST', '/doi-soat-chuyen-khoan', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDoiSoatTinhTrang(tuNgay: string, denNgay: string) {
  return useQuery({
    queryKey: queryKeys.doiSoatTinhTrang(tuNgay, denNgay),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<DoiSoatTinhTrang>>('/doi-soat-chuyen-khoan', { tuNgay, denNgay }, signal),
    select: (r) => r.data,
    placeholderData: keepPreviousData,
  })
}

/** Phiếu thu chuyển khoản 30 ngày qua (trước hôm nay) chưa đối soát — chuông + Sổ quỹ. */
export function useDoiSoatNhacViec(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.doiSoatNhacViec,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<DoiSoatNhacViec>>('/doi-soat-chuyen-khoan/nhac-viec', undefined, signal),
    select: (r) => r.data,
    enabled,
    refetchInterval: 5 * 60_000,
  })
}

// ---------- Đặt hàng của khách (DMC-26) ----------
export function useDatHangList(params: DatHangListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.datHangList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<DatHangTomTat, DatHangListMeta>>(
        '/dat-hang',
        {
          pageSize: params.pageSize,
          currentItem: params.currentItem,
          trangThai: params.trangThai,
          q: params.q,
          quaHen: params.quaHen ? true : undefined,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useDatHang(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.datHang(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<DatHang>>(`/dat-hang/${encodeURIComponent(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: !!ma,
  })
}

/** Đơn đang giữ / đến hẹn hôm nay / quá hẹn — chuông, POS, Tổng quan (làm mới mỗi phút). */
export function useDatHangNhacViec(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.datHangNhacViec,
    queryFn: ({ signal }) => apiGet<ItemResponse<DatHangNhacViec>>('/dat-hang/nhac-viec', undefined, signal),
    select: (r) => r.data,
    enabled,
    refetchInterval: 60_000,
  })
}

export function useCreateDatHang() {
  const invalidate = useInvalidate(SALE_KEYS)
  return useMutation({
    mutationFn: (body: DatHangBody) =>
      apiSend<ItemResponse<DatHang>>('POST', '/dat-hang', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useHuyDatHang() {
  const invalidate = useInvalidate(SALE_KEYS)
  return useMutation({
    mutationFn: ({ ma, ...body }: HuyDatHangBody & { ma: string }) =>
      apiSend<ItemResponse<DatHang>>('POST', `/dat-hang/${encodeURIComponent(ma)}/huy`, body).then(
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

// ---------- Sprint UI-3: đối tác, mua hàng, khuyến mại, sổ quỹ ----------
const enc = encodeURIComponent
const PURCHASE_KEYS = [
  'san-pham',
  'lo-hang',
  'phieu-nhap',
  'dat-hang-nhap',
  'tra-hang-nhap',
  'nha-cung-cap',
  'so-quy',
] as const

export function useNhaCungCapList(params: NhaCungCapListParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.nccList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<NhaCungCap, NhaCungCapListMeta>>(
        '/nha-cung-cap',
        {
          pageSize: params.pageSize,
          currentItem: params.currentItem,
          q: params.q,
          dangHopTac: params.dangHopTac,
          conNo: params.conNo,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function useNhaCungCap(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.ncc(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<NhaCungCap>>(`/nha-cung-cap/${enc(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function useNccSanPham(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.nccSanPham(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<NccSanPham[]>>(`/nha-cung-cap/${enc(ma ?? '')}/san-pham`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function useNccCongNo(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.nccCongNo(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<CongNoNccDong[]>>(`/nha-cung-cap/${enc(ma ?? '')}/cong-no`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function useSaveNhaCungCap() {
  const invalidate = useInvalidate(['nha-cung-cap'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: NhaCungCapBody }) =>
      (ma
        ? apiSend<ItemResponse<NhaCungCap>>('PUT', `/nha-cung-cap/${enc(ma)}`, body)
        : apiSend<ItemResponse<NhaCungCap>>('POST', '/nha-cung-cap', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useSaveNccSanPham() {
  const invalidate = useInvalidate(['nha-cung-cap', 'san-pham'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma: string; body: NccSanPhamBody }) =>
      apiSend<ItemResponse<NccSanPham>>('PUT', `/nha-cung-cap/${enc(ma)}/san-pham`, body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useThanhToanNcc() {
  const invalidate = useInvalidate(['nha-cung-cap', 'so-quy'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma: string; body: ThanhToanNccBody }) =>
      apiSend<ItemResponse<{ nhaCungCap: NhaCungCap; maPhieu: string }>>(
        'POST',
        `/nha-cung-cap/${enc(ma)}/thanh-toan`,
        body,
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function fetchKhachHangList(p: KhachHangListParams, signal?: AbortSignal) {
  return apiGet<ListResponse<KhachHang, KhachHangListMeta>>(
    '/khach-hang',
    {
      pageSize: p.pageSize,
      currentItem: p.currentItem,
      q: p.q,
      maNhom: p.maNhom,
      dangHoatDong: p.dangHoatDong,
      orderBy: p.orderBy,
      orderDirection: p.orderDirection,
    },
    signal,
  )
}

export function useKhachHangList(params: KhachHangListParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.khachList(params),
    queryFn: ({ signal }) => fetchKhachHangList(params, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function fetchKhachHang(ma: string, signal?: AbortSignal) {
  return apiGet<ItemResponse<KhachHangChiTiet>>(`/khach-hang/${enc(ma)}`, undefined, signal).then(
    (r) => r.data,
  )
}

export function useKhachHang(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.khach(ma ?? ''),
    queryFn: ({ signal }) => fetchKhachHang(ma ?? '', signal),
    enabled: Boolean(ma),
  })
}

export function useSaveKhachHang() {
  const invalidate = useInvalidate(['khach-hang', 'nhom-khach-hang'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: KhachHangBody }) =>
      (ma
        ? apiSend<ItemResponse<KhachHangChiTiet>>('PUT', `/khach-hang/${enc(ma)}`, body)
        : apiSend<ItemResponse<KhachHangChiTiet>>('POST', '/khach-hang', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useNhomKhachHang() {
  return useQuery({
    queryKey: queryKeys.nhomKhach,
    queryFn: ({ signal }) => apiGet<ItemResponse<NhomKhachHang[]>>('/nhom-khach-hang', undefined, signal),
    select: (r) => r.data,
    staleTime: 60_000,
  })
}

export function useSaveNhomKhachHang() {
  const invalidate = useInvalidate(['nhom-khach-hang', 'khach-hang'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: NhomKhachHangBody }) =>
      (ma
        ? apiSend<ItemResponse<NhomKhachHang>>('PUT', `/nhom-khach-hang/${enc(ma)}`, body)
        : apiSend<ItemResponse<NhomKhachHang>>('POST', '/nhom-khach-hang', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

const muaHangQuery = (p: MuaHangListParams) => ({
  pageSize: p.pageSize,
  currentItem: p.currentItem,
  trangThai: p.trangThai,
  maNhaCungCap: p.maNhaCungCap,
  q: p.q,
})

export function useDatHangNhapList(params: MuaHangListParams) {
  return useQuery({
    queryKey: queryKeys.datHangNhapList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<DatHangNhapTomTat>>('/dat-hang-nhap', muaHangQuery(params), signal),
    placeholderData: keepPreviousData,
  })
}

export function useDatHangNhap(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.datHangNhap(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<DatHangNhap>>(`/dat-hang-nhap/${enc(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function useSaveDatHangNhap() {
  const invalidate = useInvalidate(PURCHASE_KEYS)
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: DatHangNhapBody }) =>
      (ma
        ? apiSend<ItemResponse<DatHangNhap>>('PUT', `/dat-hang-nhap/${enc(ma)}`, body)
        : apiSend<ItemResponse<DatHangNhap>>('POST', '/dat-hang-nhap', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDatHangNhapAction() {
  const invalidate = useInvalidate(PURCHASE_KEYS)
  return useMutation({
    mutationFn: ({ ma, action, lyDo }: { ma: string; action: 'huy' | 'ket-thuc'; lyDo?: string }) =>
      apiSend<ItemResponse<DatHangNhap>>(
        'POST',
        `/dat-hang-nhap/${enc(ma)}/${action}`,
        action === 'huy' ? { lyDo } : undefined,
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function usePhieuNhapList(params: MuaHangListParams) {
  return useQuery({
    queryKey: queryKeys.phieuNhapList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<PhieuNhapTomTat>>('/phieu-nhap', muaHangQuery(params), signal),
    placeholderData: keepPreviousData,
  })
}

export function usePhieuNhap(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.phieuNhap(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<PhieuNhap>>(`/phieu-nhap/${enc(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function useSavePhieuNhap() {
  const invalidate = useInvalidate(PURCHASE_KEYS)
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: PhieuNhapBody }) =>
      (ma
        ? apiSend<ItemResponse<PhieuNhap>>('PUT', `/phieu-nhap/${enc(ma)}`, body)
        : apiSend<ItemResponse<PhieuNhap>>('POST', '/phieu-nhap', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useHuyPhieuNhap() {
  const invalidate = useInvalidate(PURCHASE_KEYS)
  return useMutation({
    mutationFn: ({ ma, lyDo }: { ma: string; lyDo: string }) =>
      apiSend<ItemResponse<PhieuNhap>>('POST', `/phieu-nhap/${enc(ma)}/huy`, { lyDo }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useTraHangNhapList(params: MuaHangListParams) {
  return useQuery({
    queryKey: queryKeys.traHangNhapList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<TraHangNhap>>('/tra-hang-nhap', muaHangQuery(params), signal),
    placeholderData: keepPreviousData,
  })
}

export function useTraHangNhap(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.traHangNhap(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<TraHangNhap>>(`/tra-hang-nhap/${enc(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

export function useCreateTraHangNhap() {
  const invalidate = useInvalidate(PURCHASE_KEYS)
  return useMutation({
    mutationFn: (body: TraHangNhapBody) =>
      apiSend<ItemResponse<TraHangNhap>>('POST', '/tra-hang-nhap', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useKhuyenMaiList(params: KhuyenMaiListParams) {
  return useQuery({
    queryKey: queryKeys.khuyenMaiList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<KhuyenMai, KhuyenMaiListMeta>>(
        '/khuyen-mai',
        {
          pageSize: params.pageSize,
          currentItem: params.currentItem,
          q: params.q,
          tinhTrang: params.tinhTrang,
          hinhThuc: params.hinhThuc,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useKhuyenMai(ma: string | undefined) {
  return useQuery({
    queryKey: queryKeys.khuyenMai(ma ?? ''),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<KhuyenMai>>(`/khuyen-mai/${enc(ma ?? '')}`, undefined, signal),
    select: (r) => r.data,
    enabled: Boolean(ma),
  })
}

/** KM đang kích hoạt cho POS — làm mới mỗi phút (khung giờ vàng, KM mới bật). */
export function useKhuyenMaiDangApDung(enabled = true) {
  return useQuery({
    queryKey: queryKeys.khuyenMaiDangApDung,
    queryFn: ({ signal }) => apiGet<ItemResponse<KhuyenMai[]>>('/khuyen-mai/dang-ap-dung', undefined, signal),
    select: (r) => r.data,
    refetchInterval: 60_000,
    enabled,
  })
}

export function useSaveKhuyenMai() {
  const invalidate = useInvalidate(['khuyen-mai'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: KhuyenMaiBody }) =>
      (ma
        ? apiSend<ItemResponse<KhuyenMai>>('PUT', `/khuyen-mai/${enc(ma)}`, body)
        : apiSend<ItemResponse<KhuyenMai>>('POST', '/khuyen-mai', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDoiTrangThaiKhuyenMai() {
  const invalidate = useInvalidate(['khuyen-mai'])
  return useMutation({
    mutationFn: ({ ma, hanhDong }: { ma: string; hanhDong: 'KICH_HOAT' | 'TAM_DUNG' | 'KET_THUC' }) =>
      apiSend<ItemResponse<KhuyenMai>>('POST', `/khuyen-mai/${enc(ma)}/trang-thai`, { hanhDong }).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

export function previewKhuyenMai(body: Omit<KhuyenMaiBody, 'kichHoat'>) {
  return apiSend<ItemResponse<KhuyenMaiXemTruoc>>('POST', '/khuyen-mai/xem-truoc', body).then((r) => r.data)
}

export function useSoQuyList(params: SoQuyListParams) {
  return useQuery({
    queryKey: queryKeys.soQuyList(params),
    queryFn: ({ signal }) =>
      apiGet<ListResponse<PhieuThuChi, SoQuyListMeta>>(
        '/so-quy',
        {
          pageSize: params.pageSize,
          currentItem: params.currentItem,
          tuNgay: params.tuNgay,
          denNgay: params.denNgay,
          loaiQuy: params.loaiQuy,
          loaiPhieu: params.loaiPhieu,
          nhomThuChi: params.nhomThuChi,
          trangThai: params.trangThai,
          q: params.q,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useCreatePhieuThuChi() {
  const invalidate = useInvalidate(['so-quy'])
  return useMutation({
    mutationFn: (body: PhieuThuChiBody) =>
      apiSend<ItemResponse<PhieuThuChi>>('POST', '/so-quy', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useHuyPhieuThuChi() {
  const invalidate = useInvalidate(['so-quy'])
  return useMutation({
    mutationFn: ({ ma, lyDo }: { ma: string; lyDo: string }) =>
      apiSend<ItemResponse<PhieuThuChi>>('POST', `/so-quy/${enc(ma)}/huy`, { lyDo }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- Báo cáo & Tổng quan (UI-4)
/** Báo cáo đọc từ chứng từ — làm mới khi quay lại trang (staleTime ngắn). */
const REPORT_STALE = 30_000

export function useTongQuan() {
  return useQuery({
    queryKey: queryKeys.tongQuan,
    queryFn: ({ signal }) => apiGet<ItemResponse<TongQuan>>('/bao-cao/tong-quan', undefined, signal),
    select: (r) => r.data,
    staleTime: REPORT_STALE,
  })
}

export function useCuoiNgay(ngay: string) {
  return useQuery({
    queryKey: queryKeys.cuoiNgay(ngay),
    queryFn: ({ signal }) => apiGet<ItemResponse<CuoiNgay>>('/bao-cao/cuoi-ngay', { ngay }, signal),
    select: (r) => r.data,
    staleTime: REPORT_STALE,
  })
}

export function useBaoCaoBanHang(p: BaoCaoKhoangNgay & { nhom: 'ngay' | 'tuan' | 'thang' }) {
  return useQuery({
    queryKey: queryKeys.baoCaoBanHang(p),
    queryFn: ({ signal }) => apiGet<ItemResponse<BaoCaoBanHang>>('/bao-cao/ban-hang', { ...p }, signal),
    select: (r) => r.data,
    staleTime: REPORT_STALE,
    placeholderData: keepPreviousData,
  })
}

export function fetchBaoCaoHangHoa(p: BaoCaoHangHoaParams, signal?: AbortSignal) {
  return apiGet<ListResponse<BaoCaoHangHoaDong, BaoCaoHangHoaMeta>>('/bao-cao/hang-hoa', { ...p }, signal)
}
export function useBaoCaoHangHoa(p: BaoCaoHangHoaParams) {
  return useQuery({
    queryKey: queryKeys.baoCaoHangHoa(p),
    queryFn: ({ signal }) => fetchBaoCaoHangHoa(p, signal),
    staleTime: REPORT_STALE,
    placeholderData: keepPreviousData,
  })
}

export function fetchXuatNhapTon(p: XuatNhapTonParams, signal?: AbortSignal) {
  return apiGet<ListResponse<XuatNhapTonDong, XuatNhapTonMeta>>(
    '/bao-cao/xuat-nhap-ton',
    { ...p, coPhatSinh: p.coPhatSinh ? true : undefined },
    signal,
  )
}
export function useXuatNhapTon(p: XuatNhapTonParams) {
  return useQuery({
    queryKey: queryKeys.xuatNhapTon(p),
    queryFn: ({ signal }) => fetchXuatNhapTon(p, signal),
    staleTime: REPORT_STALE,
    placeholderData: keepPreviousData,
  })
}

export function useBaoCaoHanSuDung() {
  return useQuery({
    queryKey: queryKeys.hanSuDung,
    queryFn: ({ signal }) => apiGet<ItemResponse<BaoCaoHanSuDung>>('/bao-cao/han-su-dung', undefined, signal),
    select: (r) => r.data,
    staleTime: REPORT_STALE,
  })
}

// ---------------------------------------------------------------- AI Center (UI-4) — envelope chỉ đọc
const AI_STALE = 5 * 60_000

export function useAiTongQuan(enabled = true) {
  return useQuery({
    queryKey: queryKeys.aiTongQuan,
    queryFn: ({ signal }) => apiGet<ItemResponse<AiTongQuan>>('/ai/tong-quan', undefined, signal),
    select: (r) => r.data,
    staleTime: AI_STALE,
    enabled,
  })
}

export function useAiDuBao(maSKU: string | null) {
  return useQuery({
    queryKey: queryKeys.aiDuBao(maSKU),
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<AiDuBao>>('/ai/du-bao', { maSKU: maSKU ?? undefined }, signal),
    select: (r) => r.data,
    staleTime: AI_STALE,
    placeholderData: keepPreviousData,
  })
}

export function useAiCanhBao(p: AiCanhBaoParams) {
  return useQuery({
    queryKey: queryKeys.aiCanhBao(p),
    queryFn: ({ signal }) =>
      apiGet<
        ListResponse<
          AiCanhBaoTonKho,
          ListMeta & {
            envelope: AiEnvelopeMeta
            tongHop: Record<string, number>
            tongHopPhu: Record<string, number>
            cheDo?: AiCheDoModule
          }
        >
      >('/ai/canh-bao-ton-kho', { ...p }, signal),
    staleTime: AI_STALE,
    placeholderData: keepPreviousData,
  })
}

export function useAiDeXuatNhap(cheDo: 'can-nhap' | 'da-xu-ly' | 'tat-ca') {
  return useQuery({
    queryKey: queryKeys.aiDeXuatNhap(cheDo),
    queryFn: ({ signal }) =>
      apiGet<AiEnvelopeResponse<AiDeXuatNhapNhom[]>>('/ai/de-xuat-nhap-hang', { cheDo }, signal),
    staleTime: AI_STALE,
    placeholderData: keepPreviousData,
  })
}

export function useAiDeXuatGiamGia() {
  return useQuery({
    queryKey: queryKeys.aiDeXuatGiamGia,
    queryFn: ({ signal }) =>
      apiGet<AiEnvelopeResponse<AiDeXuatGiamGia[]>>('/ai/de-xuat-giam-gia', undefined, signal),
    staleTime: AI_STALE,
  })
}

export function useAiHieuQuaKm() {
  return useQuery({
    queryKey: queryKeys.aiHieuQuaKm,
    queryFn: ({ signal }) =>
      apiGet<AiEnvelopeResponse<AiHieuQuaKm[]>>('/ai/hieu-qua-khuyen-mai', undefined, signal),
    staleTime: AI_STALE,
  })
}

export function useAiSanPham(maSKU: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.aiSanPham(maSKU),
    queryFn: ({ signal }) => apiGet<ItemResponse<AiSanPham>>(`/ai/san-pham/${enc(maSKU)}`, undefined, signal),
    select: (r) => r.data,
    staleTime: AI_STALE,
    enabled,
  })
}

/** Duyệt AI-04 → đơn đặt hàng nhập NHÁP (backend thực thi, AI không ghi — INV-03). */
export function useDuyetDeXuatNhap() {
  const invalidate = useInvalidate(['ai', 'dat-hang-nhap', 'bao-cao'])
  return useMutation({
    mutationFn: (body: DuyetNhapBody) =>
      apiSend<ItemResponse<DuyetNhapKetQua>>('POST', '/ai/de-xuat/AI-04/duyet', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Duyệt AI-03 → khuyến mại NHÁP theo lô. */
export function useDuyetDeXuatGiamGia() {
  const invalidate = useInvalidate(['ai', 'khuyen-mai', 'bao-cao'])
  return useMutation({
    mutationFn: (body: DuyetGiamGiaBody) =>
      apiSend<ItemResponse<{ maKhuyenMai: string }>>('POST', '/ai/de-xuat/AI-03/duyet', body).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

export function useTuChoiDeXuat() {
  const invalidate = useInvalidate(['ai', 'bao-cao'])
  return useMutation({
    mutationFn: ({
      moduleId,
      body,
    }: {
      moduleId: Extract<AiModuleId, 'AI-03' | 'AI-04'>
      body: TuChoiBody
    }) =>
      apiSend<ItemResponse<{ soDeXuat: number }>>('POST', `/ai/de-xuat/${moduleId}/tu-choi`, body).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- Thiết lập (UI-4)
export function useUpdateCuaHang() {
  const invalidate = useInvalidate(['cua-hang', 'tai-khoan'])
  return useMutation({
    mutationFn: (body: CuaHangBody) =>
      apiSend<ItemResponse<CuaHang>>('PUT', '/cua-hang/hien-tai', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useUpdateCauHinh() {
  const invalidate = useInvalidate(['cau-hinh', 'ai', 'san-pham', 'lo-hang', 'bao-cao'])
  return useMutation({
    mutationFn: (body: CauHinhBody) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Phương pháp dự báo chính AI-01 (DMC-22) — quản lý bật khi bảng điểm báo đạt điều kiện. */
export function useDoiPhuongPhapDuBao() {
  const invalidate = useInvalidate(['cau-hinh', 'ai'])
  return useMutation({
    mutationFn: (body: PhuongPhapDuBaoBody) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/phuong-phap-du-bao', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- Tồn đầu kỳ (bắt đầu bán thật)
export function useTonDauKy() {
  return useQuery({
    queryKey: ['ton-dau-ky'] as const,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<TonDauKyTrangThai>>('/ton-dau-ky', undefined, signal).then((r) => r.data),
  })
}

export async function taiMauTonDauKy() {
  return (
    await apiGet<
      ItemResponse<
        Array<{
          maSKU: string
          tenSanPham: string
          maDonVi: string
          theoDoiHanSuDung: boolean
          giaVonMacDinh: number | null
          giaBan: number
        }>
      >
    >('/ton-dau-ky/mau')
  ).data
}

export function useKiemTraTonDauKy() {
  return useMutation({
    mutationFn: (dong: TonDauKyDong[]) =>
      apiSend<ItemResponse<TonDauKyDongKetQua[]>>('POST', '/ton-dau-ky/kiem-tra', { dong }).then(
        (r) => r.data,
      ),
  })
}

export function useGhiTonDauKy() {
  const invalidate = useInvalidate(['ton-dau-ky', 'san-pham', 'ton-kho', 'phieu-nhap', 'bao-cao', 'ai'])
  return useMutation({
    mutationFn: (body: { dong: TonDauKyDong[]; ghiChu: string | null }) =>
      apiSend<ItemResponse<{ maPhieuNhap: string; soLo: number; tongCong: number }>>(
        'POST',
        '/ton-dau-ky',
        body,
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- Khách hỏi mà hết hàng (Nhu_cau_bi_mat)
export function useGhiKhachHoi() {
  const invalidate = useInvalidate(['bao-cao'])
  return useMutation({
    mutationFn: (body: NhuCauBiMatBody) =>
      apiSend<ItemResponse<NhuCauBiMat>>('POST', '/nhu-cau-bi-mat', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useBaoCaoKhachHoi(p: BaoCaoKhoangNgay) {
  return useQuery({
    queryKey: ['bao-cao', 'khach-hoi-het-hang', p] as const,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<BaoCaoKhachHoi>>('/bao-cao/khach-hoi-het-hang', { ...p }, signal),
    select: (r) => r.data,
    placeholderData: keepPreviousData,
  })
}

// ---------------------------------------------------------------- Mã vạch thật & giá bán từ file (Phase 7)
export function useKiemTraMaVachGia() {
  return useMutation({
    mutationFn: (dong: MaVachGiaDong[]) =>
      apiSend<ItemResponse<MaVachGiaDongKetQua[]>>('POST', '/san-pham/ma-vach-gia/kiem-tra', { dong }).then(
        (r) => r.data,
      ),
  })
}

export function useGhiMaVachGia() {
  const invalidate = useInvalidate(['san-pham', 'bang-gia', 'bao-cao'])
  return useMutation({
    mutationFn: (dong: MaVachGiaDong[]) =>
      apiSend<ItemResponse<MaVachGiaKetQua>>('POST', '/san-pham/ma-vach-gia', { dong }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- Theo dõi chạy thử (Phase 7, DMC-25)
export function useBaoCaoChayThu() {
  return useQuery({
    queryKey: ['bao-cao', 'chay-thu'] as const,
    queryFn: ({ signal }) => apiGet<ItemResponse<BaoCaoChayThu>>('/bao-cao/chay-thu', undefined, signal),
    select: (r) => r.data,
  })
}

export function useDoiMucTieuChayThu() {
  const invalidate = useInvalidate(['cau-hinh', 'bao-cao'])
  return useMutation({
    mutationFn: (body: MucTieuChayThu) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/muc-tieu-chay-thu', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- Sao lưu dữ liệu (§17)
export function useSaoLuu() {
  return useQuery({
    queryKey: ['sao-luu'] as const,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<SaoLuuTrangThai | null>>('/sao-luu', undefined, signal).then((r) => r.data),
    refetchInterval: (q) => (q.state.data?.dangChay ? 3000 : false),
  })
}

export function useSaoLuuNgay() {
  const invalidate = useInvalidate(['sao-luu', 'ai'])
  return useMutation({
    mutationFn: () => apiSend<ItemResponse<{ batDau: boolean }>>('POST', '/sao-luu', {}).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- S6: vận hành AI
export function useAiVanHanh(enabled = true) {
  return useQuery({
    queryKey: ['ai', 'van-hanh'] as const,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<AiVanHanh>>('/ai/van-hanh', undefined, signal).then((r) => r.data),
    enabled,
    // đang chạy → hỏi lại mỗi 5 giây để thấy khi xong
    refetchInterval: (q) => (q.state.data?.luotChay?.dangChay ? 5000 : false),
  })
}

export function useChayAi() {
  const invalidate = useInvalidate(['ai'])
  return useMutation({
    mutationFn: (loai: 'HANG_NGAY' | 'HUAN_LUYEN') =>
      apiSend<ItemResponse<{ batDau: boolean }>>('POST', '/ai/chay', { loai }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDoiCheDoAi() {
  const invalidate = useInvalidate(['cau-hinh', 'ai'])
  return useMutation({
    mutationFn: (body: { module: AiModuleDeXuat; cheDo: AiCheDo }) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/che-do-ai', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

// ---------------------------------------------------------------- POS: lưới chọn hàng nhanh
export function usePosHangHayBan(enabled = true) {
  return useQuery({
    queryKey: ['pos', 'hang-hay-ban'] as const,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<PosHangHayBan>>('/pos/hang-hay-ban', undefined, signal).then((r) => r.data),
    enabled,
    staleTime: 10 * 60_000,
  })
}

// ---------------------------------------------------------------- S9: lịch mùa vụ
export function useAiLichMuaVu() {
  return useQuery({
    queryKey: ['ai', 'lich-mua-vu'] as const,
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<AiLichMuaVu>>('/ai/lich-mua-vu', undefined, signal).then((r) => r.data),
  })
}

export function useSuaMucMuaVu() {
  const invalidate = useInvalidate(['cau-hinh', 'ai'])
  return useMutation({
    mutationFn: (body: SuaMucMuaVuBody) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/mua-vu', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDoiMoHinhDuBao() {
  const invalidate = useInvalidate(['cau-hinh', 'ai'])
  return useMutation({
    mutationFn: (moHinhDuBao: string | null) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/mo-hinh-du-bao', { moHinhDuBao }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Mẫu in hóa đơn dùng chung cả cửa hàng (Cau_hinh.mauIn — DMC-18). */
export function useUpdateMauIn() {
  const invalidate = useInvalidate(['cau-hinh'])
  return useMutation({
    mutationFn: (body: MauIn) =>
      apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/mau-in', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useNguoiDungList() {
  return useQuery({
    queryKey: queryKeys.nguoiDung,
    queryFn: ({ signal }) => apiGet<ItemResponse<NguoiDung[]>>('/nguoi-dung', undefined, signal),
    select: (r) => r.data,
  })
}

export function useSaveNguoiDung() {
  const invalidate = useInvalidate(['nguoi-dung', 'tai-khoan', 'nguoi-duyet-ket-ca'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: NguoiDungBody }) =>
      (ma
        ? apiSend<ItemResponse<NguoiDung>>('PUT', `/nguoi-dung/${enc(ma)}`, body)
        : apiSend<ItemResponse<NguoiDung>>('POST', '/nguoi-dung', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDatMatKhauTam() {
  const invalidate = useInvalidate(['nguoi-dung'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma: string; body: MatKhauTamBody }) =>
      apiSend<ItemResponse<NguoiDung>>('POST', `/nguoi-dung/${enc(ma)}/mat-khau-tam`, body).then(
        (r) => r.data,
      ),
    onSuccess: invalidate,
  })
}

export function useSaveThuongHieu() {
  const invalidate = useInvalidate(['thuong-hieu', 'san-pham'])
  return useMutation({
    mutationFn: ({ ma, body }: { ma?: string; body: ThuongHieuBody }) =>
      (ma
        ? apiSend<ItemResponse<ThuongHieu>>('PUT', `/thuong-hieu/${enc(ma)}`, body)
        : apiSend<ItemResponse<ThuongHieu>>('POST', '/thuong-hieu', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  })
}
