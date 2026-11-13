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
  viTriKe: string | null
  ngayCapNhat: IsoInstant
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
  soLoNhaSanXuat: string | null
  soLuongNhapGoc: DecimalString | null
  maChungTuNhap: string
  ghiChu: string | null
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
  Bo_dem: BoDemRecord
  Audit_log: AuditLogRecord
  Su_kien_het_hang: SuKienHetHangRecord
  Phieu_kiem_kho: PhieuKiemKhoRecord
  Phieu_xuat_huy: PhieuXuatHuyRecord
}

/** Collection chưa có dữ liệu seed (bắt đầu rỗng). */
export const COLLECTIONS_KHONG_CO_SEED: ReadonlySet<CollectionName> = new Set([
  'Phieu_kiem_kho',
  'Phieu_xuat_huy',
])
export type CollectionName = keyof CollectionMap

export interface BoDemRecord {
  _id: string
  giaTri: number
  doDai: number
  moTa: string
}

export interface AuditLogRecord {
  _id: string
  thoiDiem: IsoInstant
  maNguoiDung: string | null
  hanhDong: string
  doiTuong: { collection: string; ma: string | null }
  truoc: Record<string, unknown> | null
  sau: Record<string, unknown> | null
  diaChiIP: string | null
  ghiChu: string | null
}

export interface SuKienHetHangRecord {
  _id: string
  maCuaHang: string
  maSKU: string
  batDau: IsoInstant
  ketThuc: IsoInstant | null
  nguyenNhan: 'HET_HANG' | 'CHI_CON_HANG_HET_HAN' | 'CHI_CON_HANG_TAM_KHOA'
  ghiChu: string | null
}

export interface PhieuKiemKhoRecord {
  _id: string
  maPhieuKiemKho: string
  maCuaHang: string
  trangThai: 'PHIEU_TAM' | 'DA_CAN_BANG' | 'DA_HUY'
  chiTiet: Array<{
    maSKU: string
    maLoHang: string
    tonHeThong: DecimalString
    tonThucTe: DecimalString
    chenhLech: DecimalString
    giaVonDonVi: number
    giaTriChenhLech: number
  }>
  tongChenhLechTang: DecimalString
  tongChenhLechGiam: DecimalString
  tongGiaTriChenhLech: number
  ngayNghiepVu: LocalDate
  thoiDiemCanBang: IsoInstant | null
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface PhieuXuatHuyRecord {
  _id: string
  maPhieuXuatHuy: string
  maCuaHang: string
  lyDo: 'HET_HAN' | 'HONG' | 'MAT' | 'KHAC'
  trangThai: 'PHIEU_TAM' | 'HOAN_THANH' | 'DA_HUY'
  chiTiet: Array<{
    maSKU: string
    maLoHang: string
    soLuongQuyDoi: DecimalString
    giaVonDonVi: number
    giaTri: number
  }>
  tongGiaTri: number
  ngayNghiepVu: LocalDate
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}
