/** Kiểu document trong dữ liệu demo (bản JSON của MongoDB, xem DATA_MODEL.md §13). Chỉ dùng nội bộ API giả lập. */
import type {
  CauHinh,
  CuaHang,
  DecimalString,
  IsoInstant,
  LichSuGiaDong,
  LoaiDuLieu,
  LocalDate,
  Quyen,
  SanPham,
  TheKhoDong,
} from '../api/types.ts'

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
  mucTonToiThieu: DecimalString | null
  mucTonToiDa: DecimalString | null
}

export interface LoHangRecord {
  _id: string
  maLoHang: string
  maSKU: string
  maCuaHang: string
  maNhaCungCap: string | null
  ngayNhap: IsoInstant
  ngaySanXuat: LocalDate | null
  hanSuDung: LocalDate | null
  soLuongNhap: DecimalString
  soLuongTon: DecimalString
  giaNhap: number
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
  loaiDuLieu: LoaiDuLieu
}

export interface TheKhoRecord extends Required<TheKhoDong> {
  _id: string
  maCuaHang: string
  maSKU: string
  idempotencyKey: string
}

export interface LichSuGiaRecord extends Omit<LichSuGiaDong, 'tenDonVi'> {
  _id: string
  maSKU: string
}

export interface VaiTroRecord {
  _id: string
  maVaiTro: string
  tenVaiTro: string
  moTa: string | null
  quyen: Quyen[]
  laVaiTroHeThong: boolean
}

export interface NguoiDungRecord {
  _id: string
  maNguoiDung: string
  tenDangNhap: string
  hoTen: string
  maVaiTro: string
  trangThai: string
}

export interface NhaCungCapRecord {
  _id: string
  maNhaCungCap: string
  tenNhaCungCap: string
  loaiDuLieu: LoaiDuLieu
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
  The_kho: TheKhoRecord
  Lich_su_gia: LichSuGiaRecord
  Vai_tro: VaiTroRecord
  Nguoi_dung: NguoiDungRecord
  Nha_cung_cap: NhaCungCapRecord
}
export type CollectionName = keyof CollectionMap
