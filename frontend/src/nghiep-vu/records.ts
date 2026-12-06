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
import type { KhuyenMaiQuyTac } from '../domain/promotion.ts'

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
  dangKinhDoanh: boolean
  ngayTao: IsoInstant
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
  matKhauHash: string | null
  batBuocDoiMatKhau: boolean
  soDienThoai: string | null
  trangThai: 'CHO_KICH_HOAT' | 'HOAT_DONG' | 'KHOA'
  lanDangNhapCuoi: IsoInstant | null
  ngayTao: IsoInstant
}

export interface AiPhanHoiRecord {
  _id: string
  moduleId: 'AI-01' | 'AI-02' | 'AI-03' | 'AI-04' | 'AI-05'
  maBanGhi: string
  generatedAt: IsoInstant
  modelVersion: string
  hanhDong: 'DUYET' | 'SUA' | 'TU_CHOI'
  giaTriDeXuat: Record<string, unknown>
  giaTriCuoi: Record<string, unknown> | null
  lyDo: string | null
  maChungTuTao: string | null
  maNguoiDung: string
  thoiDiem: IsoInstant
}

export interface NhaCungCapRecord {
  _id: string
  maNhaCungCap: string
  tenNhaCungCap: string
  soDienThoai: string | null
  email: string | null
  diaChi: string | null
  maSoThue: string | null
  /** Số tiền cửa hàng đang nợ NCC (projection; âm = NCC đang nợ lại cửa hàng). */
  congNo: number
  dangHopTac: boolean
  ghiChu: string | null
  loaiDuLieu: LoaiDuLieu
  ngayTao: IsoInstant
}

export interface NccSanPhamRecord {
  _id: string
  maNhaCungCap: string
  maSKU: string
  giaNhapGanNhat: number | null
  maDonViNhap: string
  heSoQuyDoi: DecimalString
  moq: DecimalString | null
  quyCachDongGoi: DecimalString | null
  leadTimeNgay: number | null
  nguonLeadTime: 'CONTRACTED' | 'MEASURED' | 'ESTIMATED' | 'UNKNOWN'
  lichGiao: number[] | null
  laNhaCungCapChinh: boolean
  ngayCapNhat: IsoInstant
}

export interface NhomKhachHangRecord {
  _id: string
  maNhom: string
  tenNhom: string
  moTa: string | null
  ngayTao: IsoInstant
}

export interface KhachHangRecord {
  _id: string
  maKhachHang: string
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  gioiTinh: 'NAM' | 'NU' | 'KHAC' | null
  ngaySinh: LocalDate | null
  diaChi: string | null
  email: string | null
  diemTichLuy: number
  congNo: number
  tongChiTieu: number
  dangHoatDong: boolean
  ghiChu: string | null
  /** Nguồn dữ liệu (DMC-09, schema v2): khách mô phỏng có nhãn, xóa sạch trước khi bán thật. */
  loaiDuLieu: LoaiDuLieu
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

/** Dòng chứng từ mua hàng có đơn vị giao dịch (cơ bản hoặc quy đổi). */
interface DongDonVi {
  dong: number
  maSKU: string
  maDonVi: string
  heSoQuyDoi: DecimalString
  soLuong: DecimalString
  soLuongQuyDoi: DecimalString
}

export interface DatHangNhapRecord {
  _id: string
  maDatHangNhap: string
  maCuaHang: string
  maNhaCungCap: string
  trangThai: 'NHAP' | 'DA_GUI' | 'NHAN_MOT_PHAN' | 'HOAN_THANH' | 'DA_HUY'
  nguonDeXuat: 'THU_CONG' | 'AI-04'
  maDeXuatAI: string | null
  ngayDatHang: IsoInstant
  ngayDuKienGiao: LocalDate | null
  chiTiet: Array<DongDonVi & { donGiaDuKien: number; soLuongQuyDoiDaNhan: DecimalString }>
  tongTienDuKien: number
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface PhieuNhapRecord {
  _id: string
  maPhieuNhap: string
  maCuaHang: string
  /** KIEM_KE_THUA: sinh khi cân bằng kho cho phần đếm vượt số đã nhập của lô (DMC-02). */
  loaiPhieu: 'NHAP_MUA' | 'TON_DAU_KY' | 'KIEM_KE_THUA'
  maNhaCungCap: string | null
  /** Chỉ KIEM_KE_THUA: phiếu kiểm kho sinh ra phiếu này. */
  maPhieuKiemKho: string | null
  maDatHangNhap: string | null
  trangThai: 'PHIEU_TAM' | 'HOAN_THANH' | 'DA_HUY'
  thoiDiemNhap: IsoInstant
  ngayNghiepVu: LocalDate
  chiTiet: Array<
    DongDonVi & {
      donGia: number
      giamGia: number
      thanhTien: number
      /** null khi PHIEU_TAM / DA_HUY — lô chỉ được tạo lúc hoàn thành (DMC-10). */
      maLoHang: string | null
      ngaySanXuat: LocalDate | null
      hanSuDung: LocalDate | null
      soLoNhaSanXuat: string | null
    }
  >
  tongTienHang: number
  giamGiaPhieu: number
  chiPhiNhap: number
  tongCong: number
  daTra: number
  conNo: number
  ghiNhanCongNo: boolean
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
  thoiDiemHuy: IsoInstant | null
  lyDoHuy: string | null
}

export interface TraHangNhapRecord {
  _id: string
  maTraHangNhap: string
  maCuaHang: string
  maNhaCungCap: string
  maPhieuNhapGoc: string | null
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  chiTiet: Array<DongDonVi & { maLoHang: string; donGiaTra: number; thanhTien: number }>
  tongTien: number
  nccDaHoanTien: number
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  ghiChu: string | null
  nguoiTao: string
}

export interface KhuyenMaiRecord extends KhuyenMaiQuyTac {
  _id: string
  tenKhuyenMai: string
  moTa: string | null
  uuDai: KhuyenMaiQuyTac['uuDai'] & {
    giaTheoSoLuong: Array<{ tuSoLuong: DecimalString; donGia: number }> | null
    soDiemTang: number | null
  }
  nguonDeXuat: 'THU_CONG' | 'AI-03'
  maDeXuatAI: string | null
  loaiDuLieu: LoaiDuLieu
  nguoiTao: string
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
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
  NCC_San_pham: NccSanPhamRecord
  Nhom_khach_hang: NhomKhachHangRecord
  Khach_hang: KhachHangRecord
  Dat_hang_nhap: DatHangNhapRecord
  Phieu_nhap: PhieuNhapRecord
  Tra_hang_nhap: TraHangNhapRecord
  Khuyen_mai: KhuyenMaiRecord
  AI_phan_hoi: AiPhanHoiRecord
  Bo_dem: BoDemRecord
  Audit_log: AuditLogRecord
  Su_kien_het_hang: SuKienHetHangRecord
  Phieu_kiem_kho: PhieuKiemKhoRecord
  Phieu_xuat_huy: PhieuXuatHuyRecord
  Ca_lam_viec: CaLamViecRecord
  Hoa_don: HoaDonRecord
  Tra_hang: TraHangRecord
  So_quy: SoQuyRecord
  Nhu_cau_bi_mat: NhuCauBiMatRecord
  Dat_hang: DatHangRecord
  Doi_soat_chuyen_khoan: DoiSoatChuyenKhoanRecord
}

/** Collection chưa có dữ liệu seed (bắt đầu rỗng). */
export const COLLECTIONS_KHONG_CO_SEED: ReadonlySet<CollectionName> = new Set([
  'Phieu_kiem_kho',
  'Phieu_xuat_huy',
  'Ca_lam_viec',
  'Hoa_don',
  'Tra_hang',
  'So_quy',
  'Dat_hang_nhap',
  'Tra_hang_nhap',
  'AI_phan_hoi',
  'Nhu_cau_bi_mat',
  'Dat_hang',
  'Doi_soat_chuyen_khoan',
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

/** Khách hỏi mua mà không có (đủ) hàng — lost sales (DATA_MODEL; DMC-24). */
export interface NhuCauBiMatRecord {
  _id: string
  maCuaHang: string
  maSKU: string | null
  moTaHangHoa: string | null
  soLuongUocTinh: DecimalString | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  maNguoiDung: string
  maCa: string | null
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
    /** null = chưa đếm (chỉ khi PHIEU_TAM / DA_HUY — DMC-01). */
    tonThucTe: DecimalString | null
    chenhLech: DecimalString | null
    giaVonDonVi: number
    giaTriChenhLech: number | null
    /** Lô mới nhận phần đếm vượt số đã nhập của lô (DMC-02). */
    maLoHangThua: string | null
  }>
  tongChenhLechTang: DecimalString
  tongChenhLechGiam: DecimalString
  tongGiaTriChenhLech: number
  /** Phiếu nhập KIEM_KE_THUA sinh khi cân bằng (DMC-02). */
  maPhieuNhapThua: string | null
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
    /** Dòng quà tặng của KM tặng hàng (DMC-11). */
    laHangTang: boolean
    giamGiaHoaDonPhanBo: number
    thanhTien: number
    giaVonDonVi: number
    lo: DongLo[]
    /** DMC-27: dòng combo — thành phần đã xuất theo lô (lo của dòng rỗng). */
    thanhPhan?: Array<{
      maSKU: string
      soLuongQuyDoi: DecimalString
      /** Số lượng thành phần trong 1 combo lúc bán. */
      dinhMuc: DecimalString
      giaVonDonVi: number
      doanhThuPhanBo: number
      lo: DongLo[]
    }>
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
  /** DMC-25: giây từ món đầu tiên tới thanh toán (đo chạy thử); vắng / null = không đo. */
  thoiGianBanGiay?: number | null
  /** DMC-26: hóa đơn lấy hàng của đơn đặt (kenhBan DAT_HANG); vắng / null = bán thường. */
  maDatHang?: string | null
  /** DMC-26: tiền cọc đã thu khi đặt, trừ vào hóa đơn (Σ thanhToan = tongThanhToan − ghiNo − tienCocTru); vắng = 0. */
  tienCocTru?: number
  idempotencyKey: string
  ghiChu: string | null
  thoiDiemTao: IsoInstant
}

/** Dòng tiền vào trên sao kê đã đối soát (DMC-28): khớp phiếu thu chuyển khoản hoặc "không thuộc chứng từ". */
export interface DoiSoatChuyenKhoanRecord {
  _id: string
  maCuaHang: string
  khoaGiaoDich: string
  ngayGiaoDich: LocalDate
  thoiDiemGiaoDich: IsoInstant | null
  soTien: number
  noiDung: string
  maThamChieuNganHang: string | null
  ketQua: 'KHOP' | 'KHOP_TAY' | 'KHONG_KHOP'
  maPhieu: string | null
  maChungTu: string | null
  tenFile: string | null
  /** DMC-30: thiếu = SAO_KE. */
  nguon?: 'SAO_KE' | 'SEPAY'
  ghiChu: string | null
  /** null = hệ thống tự đối soát (SePay — DMC-30). */
  nguoiTao: string | null
  thoiDiemTao: IsoInstant
}

/** Đơn đặt hàng của khách — giữ hàng (Ton_kho.soLuongDaGiuCho), giá chốt lúc đặt (DMC-26, 19/11/2026). */
export interface DatHangRecord {
  _id: string
  maDatHang: string
  maCuaHang: string
  maKhachHang: string | null
  trangThai: 'PHIEU_TAM' | 'DA_XAC_NHAN' | 'DANG_GIAO' | 'HOAN_THANH' | 'DA_HUY'
  idempotencyKey: string
  chiTiet: Array<{
    dong: number
    maSKU: string
    maDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    donGia: number
    giamGiaDong: number
    thanhTien: number
    /** DMC-27: đặt combo — thành phần đang giữ chỗ (chụp lúc đặt). */
    thanhPhan?: Array<{ maSKU: string; soLuongQuyDoi: DecimalString }>
  }>
  tongTien: number
  tienCoc: number
  phuongThucCoc: PhuongThucThanhToan | null
  ngayHenGiao: IsoInstant | null
  maHoaDon: string | null
  thoiDiemHoanThanh: IsoInstant | null
  lyDoHuy: string | null
  xuLyCoc: 'HOAN_COC' | 'GIU_COC' | null
  nguoiHuy: string | null
  thoiDiemHuy: IsoInstant | null
  ghiChu: string | null
  nguoiTao: string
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
    /** DMC-27: trả dòng combo — thành phần trả về đúng lô đã bán. */
    thanhPhan?: Array<{ maSKU: string; soLuongQuyDoi: DecimalString; lo: DongLo[] }>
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
    /** Tiền mặt thừa (THU) / thiếu (CHI) khi kết ca — DMC-12. */
    | 'CHENH_LECH_KET_CA'
    /** Nhận cọc (THU) / hoàn cọc (CHI) đơn đặt hàng — DMC-26. */
    | 'COC_DAT_HANG'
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
