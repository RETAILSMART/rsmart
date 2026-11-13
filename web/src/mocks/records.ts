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
  Ca_lam_viec: CaLamViecRecord
  Hoa_don: HoaDonRecord
  Tra_hang: TraHangRecord
  So_quy: SoQuyRecord
}

/** Collection chưa có dữ liệu seed (bắt đầu rỗng). */
export const COLLECTIONS_KHONG_CO_SEED: ReadonlySet<CollectionName> = new Set([
  'Phieu_kiem_kho',
  'Phieu_xuat_huy',
  'Ca_lam_viec',
  'Hoa_don',
  'Tra_hang',
  'So_quy',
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

export interface CaLamViecRecord {
  _id: string
  maCa: string
  maCuaHang: string
  maNguoiDung: string
  thoiDiemMo: IsoInstant
  thoiDiemDong: IsoInstant | null
  tienDauCa: number
  tienMatThuTrongCa: number
  tienMatChiTrongCa: number
  tienCuoiCaDuKien: number | null
  tienCuoiCaThucTe: number | null
  chenhLech: number | null
  trangThai: 'DANG_MO' | 'DA_DONG'
  nguoiDuyet: string | null
  ghiChu: string | null
}

export type PhuongThucThanhToan = 'TIEN_MAT' | 'CHUYEN_KHOAN' | 'THE' | 'VI_DIEN_TU'

export interface DongLo {
  maLoHang: string
  soLuongQuyDoi: DecimalString
}

export interface HoaDonRecord {
  _id: string
  maHoaDon: string
  maCuaHang: string
  maCa: string | null
  kenhBan: 'TAI_QUAY' | 'DAT_HANG' | 'ONLINE'
  maKhachHang: string | null
  maNguoiBan: string
  thoiDiemBan: IsoInstant
  ngayNghiepVu: LocalDate
  chiTiet: Array<{
    dong: number
    maSKU: string
    maDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    tenSanPham: string
    donGia: number
    giamGiaDong: number
    khuyenMai: Array<{ maKhuyenMai: string; soTienGiam: number }>
    giamGiaHoaDonPhanBo: number
    thanhTien: number
    giaVonDonVi: number
    lo: DongLo[]
  }>
  tongTienHang: number
  giamGiaHoaDon: number
  khuyenMaiHoaDon: Array<{ maKhuyenMai: string; soTienGiam: number }>
  tongThanhToan: number
  thanhToan: Array<{ phuongThuc: PhuongThucThanhToan; soTien: number; maGiaoDich: string | null }>
  ghiNo: number
  tienKhachDua: number | null
  tienThua: number | null
  diemCong: number
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  lyDoHuy: string | null
  banOffline: boolean
  idempotencyKey: string
  ghiChu: string | null
  thoiDiemTao: IsoInstant
}

export interface TraHangRecord {
  _id: string
  maTraHang: string
  maCuaHang: string
  maHoaDonGoc: string | null
  maKhachHang: string | null
  maCa: string | null
  chiTiet: Array<{
    dong: number
    maSKU: string
    maDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    dongHoaDonGoc: number | null
    donGiaHoan: number
    thanhTienHoan: number
    nhapLaiKho: boolean
    lo: DongLo[]
  }>
  tongTienHoan: number
  phiTraHang: number
  phuongThucHoan: PhuongThucThanhToan
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  idempotencyKey: string
  ghiChu: string | null
  nguoiTao: string
}

export interface SoQuyRecord {
  _id: string
  maPhieu: string
  maCuaHang: string
  loaiPhieu: 'THU' | 'CHI'
  nhomThuChi:
    | 'BAN_HANG'
    | 'THU_NO_KHACH'
    | 'THU_KHAC'
    | 'TRA_HANG_KHACH'
    | 'NHAP_HANG'
    | 'TRA_NO_NCC'
    | 'NCC_HOAN_TIEN'
    | 'CHI_PHI_VAN_HANH'
    | 'CHI_KHAC'
  phuongThuc: PhuongThucThanhToan
  soTien: number
  maChungTuLienQuan: string | null
  doiTac: {
    loai: 'KHACH_HANG' | 'NHA_CUNG_CAP' | 'NHAN_VIEN' | 'KHAC'
    ma: string | null
    ten: string | null
  } | null
  maCa: string | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  hachToanKetQuaKinhDoanh: boolean
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  ghiChu: string | null
  nguoiTao: string
}
