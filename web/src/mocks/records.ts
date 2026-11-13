/** Kiểu document trong dữ liệu demo (bản JSON của MongoDB, xem DATA_MODEL.md §13). Chỉ dùng nội bộ API giả lập. */
import type { CauHinh, CuaHang, DecimalString, LocalDate, SanPham } from '../api/types.ts'

export type SanPhamRecord = SanPham
export type CuaHangRecord = CuaHang
export type CauHinhRecord = CauHinh

export interface DanhMucRecord {
  _id: string
  maDanhMuc: string
  tenDanhMuc: string
  maDanhMucCha: string | null
  capDo: number
  laDanhMucLa: boolean
  thuTu: number
}

export interface ThuongHieuRecord {
  _id: string
  maThuongHieu: string
  tenThuongHieu: string
  laNhanHangRieng: boolean
}

export interface DonViTinhRecord {
  _id: string
  maDonVi: string
  tenDonVi: string
  choPhepSoLe: boolean
  soChuSoThapPhan: number
}

export interface TonKhoRecord {
  _id: string
  maCuaHang: string
  maSKU: string
  soLuongTon: DecimalString
  soLuongDaGiuCho: DecimalString
  soLuongDatHangChoNhap: DecimalString
  giaVonBinhQuan: number | null
}

export interface LoHangRecord {
  _id: string
  maLoHang: string
  maSKU: string
  maCuaHang: string
  maNhaCungCap: string | null
  ngaySanXuat: LocalDate | null
  hanSuDung: LocalDate | null
  soLuongNhap: DecimalString
  soLuongTon: DecimalString
  giaNhap: number
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
}

export interface CollectionMap {
  Cua_hang: CuaHangRecord
  Cau_hinh: CauHinhRecord
  San_pham: SanPhamRecord
  Danh_muc: DanhMucRecord
  Thuong_hieu: ThuongHieuRecord
  Don_vi_tinh: DonViTinhRecord
  Ton_kho: TonKhoRecord
  Lo_hang: LoHangRecord
}
export type CollectionName = keyof CollectionMap
