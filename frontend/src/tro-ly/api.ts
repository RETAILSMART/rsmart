/**
 * Lớp đọc dữ liệu của Trợ lý RSMart: CHỈ gọi các API GET đã có, bằng phiên đăng nhập của người hỏi → máy chủ tự kiểm
 * quyền và tự lọc dữ liệu nhạy cảm (giá vốn chỉ trả khi có GIA_VON_XEM). Trợ lý không có hàm ghi nào.
 */
import { apiGet } from '../api/client.ts'
import {
  type AiCanhBaoParams,
  type AiEnvelopeResponse,
  type BaoCaoHangHoaParams,
  type BaoCaoKhoangNgay,
  fetchBaoCaoHangHoa,
  fetchLoHangList,
  fetchSanPhamList,
} from '../api/hooks.ts'
import type {
  AiCanhBaoTonKho,
  AiCheDoModule,
  AiDeXuatGiamGia,
  AiDeXuatNhapNhom,
  AiDuBao,
  AiEnvelopeMeta,
  AiHieuQuaKm,
  AiTongQuan,
  AiVanHanh,
  BaoCaoBanHang,
  BaoCaoHangHoaDong,
  BaoCaoHangHoaMeta,
  BaoCaoKhachHoi,
  CaLamViec,
  CuoiNgay,
  DatHangListParams,
  DatHangNhacViec,
  DatHangTomTat,
  ListMeta,
  NhaCungCap,
  NhaCungCapListMeta,
  NhaCungCapListParams,
  PhieuThuChi,
  SoQuyListMeta,
  SoQuyListParams,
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
  // ---- số liệu kinh doanh (C2) — máy chủ tự ẩn lãi gộp / giá vốn khi thiếu quyền
  cuoiNgay(ngay: string): Promise<CuoiNgay>
  baoCaoBanHang(p: BaoCaoKhoangNgay): Promise<BaoCaoBanHang>
  baoCaoHangHoa(
    p: Omit<BaoCaoHangHoaParams, 'currentItem'> & { currentItem?: number },
  ): Promise<ListResponse<BaoCaoHangHoaDong, BaoCaoHangHoaMeta>>
  nhaCungCapList(
    p: Omit<NhaCungCapListParams, 'currentItem'>,
  ): Promise<ListResponse<NhaCungCap, NhaCungCapListMeta>>
  soQuy(p: Omit<SoQuyListParams, 'currentItem'>): Promise<ListResponse<PhieuThuChi, SoQuyListMeta>>
  caHienTai(): Promise<CaLamViec | null>
  datHangNhacViec(): Promise<DatHangNhacViec>
  datHangList(p: Omit<DatHangListParams, 'currentItem'>): Promise<ListResponse<DatHangTomTat, ListMeta>>
  khachHoi(p: BaoCaoKhoangNgay): Promise<BaoCaoKhachHoi>
  // ---- AI (chỉ đọc envelope)
  aiTongQuan(): Promise<AiTongQuan>
  aiVanHanh(): Promise<AiVanHanh>
  aiDuBao(maSKU?: string): Promise<AiDuBao>
  aiCanhBao(
    p: Omit<AiCanhBaoParams, 'currentItem'>,
  ): Promise<
    ListResponse<
      AiCanhBaoTonKho,
      ListMeta & { envelope: AiEnvelopeMeta; tongHop: Record<string, number>; cheDo?: AiCheDoModule }
    >
  >
  aiDeXuatNhap(): Promise<AiEnvelopeResponse<AiDeXuatNhapNhom[]>>
  aiDeXuatGiamGia(): Promise<AiEnvelopeResponse<AiDeXuatGiamGia[]>>
  aiHieuQuaKm(): Promise<AiEnvelopeResponse<AiHieuQuaKm[]>>
}

export const troLyApi: TroLyApi = {
  sanPhamList: (p) => fetchSanPhamList({ ...p, currentItem: 0 }),
  sanPham: async (maSKU) =>
    (await apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${encodeURIComponent(maSKU)}`)).data,
  loHangList: (p) => fetchLoHangList({ ...p, currentItem: 0 }),
  khuyenMaiDangApDung: async () => (await apiGet<ItemResponse<KhuyenMai[]>>('/khuyen-mai/dang-ap-dung')).data,
  danhMuc: async () => (await apiGet<ItemResponse<DanhMuc[]>>('/danh-muc')).data,
  cuoiNgay: async (ngay) => (await apiGet<ItemResponse<CuoiNgay>>('/bao-cao/cuoi-ngay', { ngay })).data,
  baoCaoBanHang: async (p) =>
    (await apiGet<ItemResponse<BaoCaoBanHang>>('/bao-cao/ban-hang', { ...p, nhom: 'ngay' })).data,
  baoCaoHangHoa: (p) => fetchBaoCaoHangHoa({ currentItem: 0, ...p }),
  nhaCungCapList: (p) =>
    apiGet<ListResponse<NhaCungCap, NhaCungCapListMeta>>('/nha-cung-cap', { ...p, currentItem: 0 }),
  soQuy: (p) => apiGet<ListResponse<PhieuThuChi, SoQuyListMeta>>('/so-quy', { ...p, currentItem: 0 }),
  caHienTai: async () => (await apiGet<ItemResponse<CaLamViec | null>>('/ca-lam-viec/hien-tai')).data,
  datHangNhacViec: async () => (await apiGet<ItemResponse<DatHangNhacViec>>('/dat-hang/nhac-viec')).data,
  datHangList: (p) => apiGet<ListResponse<DatHangTomTat, ListMeta>>('/dat-hang', { ...p, currentItem: 0 }),
  khachHoi: async (p) =>
    (await apiGet<ItemResponse<BaoCaoKhachHoi>>('/bao-cao/khach-hoi-het-hang', { ...p })).data,
  aiTongQuan: async () => (await apiGet<ItemResponse<AiTongQuan>>('/ai/tong-quan')).data,
  aiVanHanh: async () => (await apiGet<ItemResponse<AiVanHanh>>('/ai/van-hanh')).data,
  aiDuBao: async (maSKU) => (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao', { maSKU })).data,
  aiCanhBao: (p) => apiGet('/ai/canh-bao-ton-kho', { ...p, currentItem: 0 }),
  aiDeXuatNhap: () => apiGet('/ai/de-xuat-nhap-hang', { cheDo: 'can-nhap' }),
  aiDeXuatGiamGia: () => apiGet('/ai/de-xuat-giam-gia'),
  aiHieuQuaKm: () => apiGet('/ai/hieu-qua-khuyen-mai'),
}
