/**
 * HỢP ĐỒNG DỮ LIỆU API (client ↔ backend). Tên field khớp MongoDB (DATA_MODEL.md §13).
 * Quy ước JSON: tiền = number (VND nguyên) · số lượng/hệ số = chuỗi thập phân · ngày nghiệp vụ = "YYYY-MM-DD" (giờ VN)
 * · thời điểm = chuỗi ISO UTC · _id = chuỗi.
 * Backend thật (Phase 5) PHẢI trả đúng cấu trúc này; API giả lập (src/mocks) là bản hiện thực mẫu.
 */
import type { DecimalString } from '../domain/decimal.ts'
import type { IsoInstant, LocalDate } from '../domain/date.ts'
import type { Vnd } from '../domain/money.ts'

export type { DecimalString, IsoInstant, LocalDate, Vnd }

// ---------- Khung phản hồi ----------
export interface ListMeta {
  total: number
  pageSize: number
  currentItem: number
}
export interface ListResponse<T, M extends ListMeta = ListMeta> {
  data: T[]
  meta: M
}
export interface ItemResponse<T> {
  data: T
}
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown }
}

/** Phân trang kiểu KiotViet: pageSize ≤ 100, currentItem = vị trí bắt đầu (offset). */
export interface ListParams {
  pageSize: number
  currentItem: number
}
export const MAX_PAGE_SIZE = 100
export type OrderDirection = 'asc' | 'desc'

// ---------- Phân quyền ----------
/** Danh sách quyền — khớp database/scripts/schema_def.py (QUYEN). */
export const QUYEN = [
  'HANG_HOA_XEM',
  'HANG_HOA_SUA',
  'GIA_VON_XEM',
  'GIA_BAN_SUA',
  'BAN_HANG',
  'GIAM_GIA_DONG',
  'GIAM_GIA_VUOT_NGUONG',
  'HOA_DON_HUY',
  'TRA_HANG',
  'DAT_HANG_NHAP',
  'NHAP_HANG',
  'TRA_HANG_NHAP',
  'KIEM_KHO',
  'XUAT_HUY',
  'KHACH_HANG_QUAN_LY',
  'NHA_CUNG_CAP_QUAN_LY',
  'KHUYEN_MAI_QUAN_LY',
  'SO_QUY_XEM',
  'SO_QUY_GHI',
  'KET_CA',
  'KET_CA_DUYET',
  'BAO_CAO_XEM',
  'BAO_CAO_LOI_NHUAN',
  'AI_XEM',
  'AI_DUYET',
  'CAU_HINH_SUA',
  'NGUOI_DUNG_QUAN_LY',
] as const
export type Quyen = (typeof QUYEN)[number]

export interface VaiTro {
  maVaiTro: string
  tenVaiTro: string
  moTa: string | null
  quyen: Quyen[]
  laVaiTroHeThong: boolean
}

/** GET /tai-khoan/hien-tai — người dùng đang đăng nhập và quyền của họ (nguồn quyền cho giao diện). */
export interface TaiKhoanHienTai {
  nguoiDung: { maNguoiDung: string; hoTen: string; tenDangNhap: string }
  vaiTro: VaiTro
}

// ---------- Cửa hàng & cấu hình ----------
export interface CuaHang {
  _id: string
  maCuaHang: string
  tenCuaHang: string
  diaChi: string | null
  tinhThanh: string | null
  soDienThoai: string | null
  maSoThue: string | null
  muiGio: 'Asia/Ho_Chi_Minh'
  tienTe: 'VND'
  hoatDong24h: boolean
  gioMoCua: string | null
  gioDongCua: string | null
  trangThai: 'HOAT_DONG' | 'TAM_NGUNG'
  ngayTao: IsoInstant
}

export interface CauHinh {
  _id: string
  maCuaHang: string
  quyTacGiamGia: {
    tranGiamToiDaPhanTram: number
    bienLaiGopToiThieuPhanTram: number
    donViLamTronGia: 100 | 500 | 1000
  }
  tonKho: {
    choPhepBanAm: boolean
    soNgayCanhBaoHetHan: number
    soNgayNgungBanTruocHSD: number
    phuongPhapGiaVon: 'BINH_QUAN_DI_DONG'
  }
  tichDiem: { batTichDiem: boolean; soTienQuyDoi1Diem: Vnd | null; giaTri1DiemKhiDoi: Vnd | null }
  thue: {
    phuongPhapKeKhai: 'HO_KINH_DOANH' | 'KHAU_TRU'
    nhomNganhNghe: 'PHAN_PHOI_CUNG_CAP_HANG_HOA' | null
    tyLeGTGTTrenDoanhThuPhanTram: DecimalString | null
    tyLeTNCNTrenDoanhThuPhanTram: DecimalString | null
    giaBanDaGomThue: boolean
  }
  ai: { soGioCanhBaoDuLieuCu: number }
  ngayKhoiTao: LocalDate
  phienBanDuLieu: string
  ngayCapNhat: IsoInstant
}

// ---------- Hàng hóa ----------
export type DieuKienBaoQuan = 'THUONG' | 'MAT' | 'DONG_LANH'
export type LoaiDuLieu = 'MO_PHONG' | 'THAT' | 'NHAP_KIOTVIET'

export interface DonViQuyDoi {
  maDonVi: string
  heSoQuyDoi: DecimalString
  giaBan: Vnd
  maVach: string
}

export interface SanPham {
  _id: string
  maSKU: string
  maSKUCu: string[]
  tenSanPham: string
  maVach: string
  maVachPhu: string[]
  maPLU: string | null
  maDanhMuc: string
  maThuongHieu: string | null
  maDonVi: string
  donViQuyDoi: DonViQuyDoi[]
  loaiHang: 'HANG_HOA' | 'DICH_VU' | 'COMBO'
  giaBan: Vnd
  giaVonThamKhao: Vnd
  quyCach: string | null
  theoDoiHanSuDung: boolean
  deHong: boolean
  dieuKienBaoQuan: DieuKienBaoQuan
  soNgayCanhBaoHSD: number | null
  hanCheDoTuoi: 18 | null
  thueSuatGTGT: 0 | 5 | 8 | 10 | null
  moTa: string | null
  anhSanPham: string[]
  dangKinhDoanh: boolean
  loaiDuLieu: LoaiDuLieu
  giaDaXacMinh: boolean
  nguonGia: string
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

export interface DonViHienThi {
  maDonVi: string
  tenDonVi: string
  choPhepSoLe: boolean
  soChuSoThapPhan: number
}

/**
 * Một dòng trong danh sách hàng hóa (GET /api/v1/san-pham).
 * Tồn kho tính theo FEFO (domain/fefo.ts) tại "hôm nay" của máy chủ, giờ Việt Nam.
 * Giá vốn là dữ liệu nhạy cảm: chỉ có field `giaVonBinhQuan` khi vai trò có quyền GIA_VON_XEM
 * (không có quyền → field KHÔNG xuất hiện; có quyền nhưng chưa có giá vốn → null).
 */
export interface SanPhamListItem extends Omit<SanPham, 'giaVonThamKhao' | 'donViQuyDoi'> {
  tenDanhMuc: string
  tenDanhMucCha: string | null
  tenThuongHieu: string | null
  donVi: DonViHienThi
  donViQuyDoi: Array<DonViQuyDoi & { tenDonVi: string }>
  /** Tồn vật lý (đơn vị cơ bản), gồm cả lô hết hạn chờ xuất hủy. */
  soLuongTon: DecimalString
  /** Có thể bán = Σ lô còn bán được − giữ chỗ, không âm. */
  soLuongCoTheBan: DecimalString
  /** Tồn nằm trong lô đã hết hạn (chờ xuất hủy). */
  soLuongHetHan: DecimalString
  soLoHetHanConTon: number
  /** HSD của lô sẽ bán tiếp theo (lô FEFO đầu tiên còn bán được); null nếu không có. */
  hsdGanNhat: LocalDate | null
  giaVonBinhQuan?: Vnd | null
}

export type LocTonKho = 'CON_HANG' | 'HET_HANG'
export type LocHanDung = 'CO_LO_HET_HAN' | 'SAP_HET_HAN' | 'KHONG_THEO_DOI'
export const SAN_PHAM_ORDER_BY = [
  'maSKU',
  'tenSanPham',
  'giaBan',
  'soLuongTon',
  'soLuongCoTheBan',
  'hsdGanNhat',
] as const
export type SanPhamOrderBy = (typeof SAN_PHAM_ORDER_BY)[number]

export interface SanPhamListParams extends ListParams {
  /** Tìm theo tên (không dấu), mã hàng, mã cũ, mã vạch (cả mã vạch đơn vị quy đổi). */
  q?: string
  /** Nhóm hàng — gồm mọi nhóm con. */
  maDanhMuc?: string
  maThuongHieu?: string
  /** CON_HANG: còn hàng bán được (soLuongCoTheBan > 0) · HET_HANG: không còn hàng bán được. */
  tonKho?: LocTonKho
  /** CO_LO_HET_HAN: còn lô hết hạn chờ hủy · SAP_HET_HAN: lô bán tiếp theo sắp hết hạn · KHONG_THEO_DOI. */
  hanDung?: LocHanDung
  dangKinhDoanh?: boolean
  orderBy?: SanPhamOrderBy
  orderDirection?: OrderDirection
}

export interface SanPhamListMeta extends ListMeta {
  /** Tổng hợp trên TOÀN BỘ kết quả lọc (không chỉ trang hiện tại). */
  tongHop: {
    giaTriTonTheoGiaBan: Vnd
    /** Chỉ có khi có quyền GIA_VON_XEM. */
    giaTriTonTheoGiaVon?: Vnd
    soHetHang: number
    soCoLoHetHan: number
    /** Có bản ghi dữ liệu mô phỏng → giao diện phải gắn nhãn "Dữ liệu mô phỏng" (CLAUDE.md INV-11). */
    coDuLieuMoPhong: boolean
  }
}

export interface LoHangChiTiet {
  maLoHang: string
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  ngayNhap: IsoInstant
  ngaySanXuat: LocalDate | null
  hanSuDung: LocalDate | null
  soLuongNhap: DecimalString
  soLuongTon: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaNhap?: Vnd
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
  /** Lô còn bán được hôm nay. */
  banDuoc: boolean
  /** Thứ tự xuất FEFO trong các lô còn bán được (1 = bán trước); null nếu không bán được. */
  thuTuFefo: number | null
  loaiDuLieu: LoaiDuLieu
}

/** GET /san-pham/:maSKU */
export interface SanPhamChiTiet extends SanPhamListItem {
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonThamKhao?: Vnd
  tonKho: {
    soLuongTon: DecimalString
    soLuongDaGiuCho: DecimalString
    soLuongDatHangChoNhap: DecimalString
    soLuongCoTheBan: DecimalString
    mucTonToiThieu: DecimalString | null
    mucTonToiDa: DecimalString | null
  }
  /** Mọi lô của SKU, theo thứ tự FEFO (lô hết hạn nằm đầu vì HSD sớm nhất). */
  lo: LoHangChiTiet[]
}

export type LoaiGiaoDichKho =
  | 'TON_DAU_KY'
  | 'NHAP_HANG'
  | 'BAN_HANG'
  | 'TRA_HANG'
  | 'TRA_HANG_NHAP'
  | 'KIEM_KHO'
  | 'XUAT_HUY'
  | 'HUY_HOA_DON'
  | 'HUY_TRA_HANG'
  | 'HUY_PHIEU_NHAP'
  | 'DIEU_CHINH'

/** GET /san-pham/:maSKU/the-kho — mới nhất trước. */
export interface TheKhoDong {
  thuTu: number
  maLoHang: string
  loaiGiaoDich: LoaiGiaoDichKho
  maChungTu: string
  soLuongThayDoi: DecimalString
  tonSauGiaoDich: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
  giaTriThayDoi?: Vnd
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  nguoiThucHien: string
}

/** GET /san-pham/:maSKU/lich-su-gia — mới nhất trước. */
export interface LichSuGiaDong {
  maDonVi: string
  tenDonVi: string
  giaBan: Vnd
  hieuLucTu: IsoInstant
  hieuLucDen: IsoInstant | null
  nguon: 'KHOI_TAO' | 'THU_CONG' | 'AI_03_DA_DUYET' | 'IMPORT'
  nguoiThucHien: string
  ghiChu: string | null
}

/** GET /danh-muc — danh sách phẳng; client tự dựng cây theo maDanhMucCha. */
export interface DanhMuc {
  maDanhMuc: string
  tenDanhMuc: string
  maDanhMucCha: string | null
  capDo: number
  laDanhMucLa: boolean
  thuTu: number
  /** Số sản phẩm thuộc nhóm này và mọi nhóm con. */
  soSanPham: number
}

/** GET /thuong-hieu */
export interface ThuongHieu {
  maThuongHieu: string
  tenThuongHieu: string
  laNhanHangRieng: boolean
  soSanPham: number
}
