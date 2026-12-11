/**
 * HỢP ĐỒNG DỮ LIỆU API (client ↔ backend). Tên field khớp MongoDB (DATA_MODEL.md §13).
 * Quy ước JSON: tiền = number (VND nguyên) · số lượng/hệ số = chuỗi thập phân · ngày nghiệp vụ = "YYYY-MM-DD" (giờ VN)
 * · thời điểm = chuỗi ISO UTC · _id = chuỗi.
 * Backend thật (Phase 5) PHẢI trả đúng cấu trúc này; API giả lập (src/nghiep-vu) là bản hiện thực mẫu.
 */
import type { DecimalString } from '../domain/decimal.ts'
import type { IsoInstant, LocalDate } from '../domain/date.ts'
import type { Vnd } from '../domain/money.ts'
import type { SanPhamInput } from '../domain/sanPhamRules.ts'
import type { KhuyenMaiQuyTac } from '../domain/promotion.ts'
import type { KhuyenMaiInput, MarginRow } from '../domain/promotionRules.ts'

export type { DecimalString, IsoInstant, LocalDate, Vnd }
export type { DonViQuyDoiInput, FieldErrors, SanPhamInput } from '../domain/sanPhamRules.ts'
export type { KhuyenMaiQuyTac, HinhThucKhuyenMai, TrangThaiKhuyenMai } from '../domain/promotion.ts'
export type { KhuyenMaiInput, MarginRow } from '../domain/promotionRules.ts'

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
  /** Đăng nhập thật bằng mật khẩu tạm → giao diện chuyển sang trang đổi mật khẩu (mọi API khác trả 403). */
  batBuocDoiMatKhau: boolean
}

/** POST /phien (chỉ backend) — đăng nhập; thành công → cookie phiên HttpOnly + TaiKhoanHienTai. */
export interface DangNhapBody {
  tenDangNhap: string
  matKhau: string
}

/** POST /tai-khoan/doi-mat-khau (chỉ backend) — đổi mật khẩu của chính mình; bắt buộc khi đang dùng mật khẩu tạm. */
export interface DoiMatKhauBody {
  matKhauCu: string
  matKhauMoi: string
}

/** POST /nguoi-dung/:ma/mat-khau-tam — chủ cửa hàng đặt mật khẩu tạm; nhân viên phải đổi ở lần đăng nhập đầu. */
export interface MatKhauTamBody {
  matKhauTam: string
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
  /**
   * Tài khoản nhận chuyển khoản để sinh VietQR động (DMC-08). null = chưa khai báo → POS chỉ hiện QR minh họa.
   * Màn hình khai báo + QR động + đối soát làm khi có backend (Phase 5+).
   */
  taiKhoanNhanTien: { maNganHang: string; soTaiKhoan: string; tenChuTaiKhoan: string } | null
  ngayTao: IsoInstant
}

/** Mẫu in hóa đơn (Cau_hinh.mauIn — DMC-18). */
export interface MauIn {
  khoGiay: '58' | '80'
  hienDiaChi: boolean
  hienSoDienThoai: boolean
  hienMaSoThue: boolean
  /** ≤ 120 ký tự. */
  loiCamOn: string
  /** ≤ 200 ký tự. */
  ghiChuCuoi: string
}

export interface CauHinh {
  _id: string
  maCuaHang: string
  quyTacGiamGia: {
    /** Trần giảm của khuyến mại và đề xuất AI (%). */
    tranGiamToiDaPhanTram: number
    bienLaiGopToiThieuPhanTram: number
    donViLamTronGia: 100 | 500 | 1000
    /** Giảm tay ở POS tới ngưỡng này (%) cần GIAM_GIA_DONG; vượt ngưỡng cần GIAM_GIA_VUOT_NGUONG (DMC-07). */
    nguongGiamGiaThuNganPhanTram: number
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
  ai: {
    soGioCanhBaoDuLieuCu: number
    /** Phương pháp dự báo chính của AI-01 trên hóa đơn thật (DMC-22); thiếu = BASELINE_MA14. */
    phuongPhapDuBao?: PhuongPhapDuBao
    ngayDoiPhuongPhap?: IsoInstant | null
    nguoiDoiPhuongPhap?: string | null
    /** DMC-23 (S6): chế độ đề xuất theo module; thiếu = NGAM khi AI chạy trên hóa đơn thật, HIEN khi còn mô phỏng. */
    cheDoHienThi?: Partial<Record<'ai02' | 'ai03' | 'ai04', AiCheDo>>
    /** DMC-23 (S6): mô hình AI-01 huấn luyện lại quản lý đã bật; thiếu / null = mô hình mặc định. */
    moHinhDuBao?: string | null
    /** DMC-29 (S9): mục hệ số mùa vụ / lễ tết / thời tiết chủ cửa hàng đã sửa (thay hẳn mục mặc định cùng mã). */
    muaVu?: MucMuaVuDaSua[]
  }
  /** DMC-25: mục tiêu chạy thử (Phase 7); thiếu = mặc định MUC_TIEU_CHAY_THU_MAC_DINH. */
  chayThu?: Partial<MucTieuChayThu>
  /** Mẫu in hóa đơn dùng chung cả cửa hàng (DMC-18). */
  mauIn: MauIn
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
  /** Hàng COMBO (DMC-27): thành phần + số lượng (đơn vị cơ bản của thành phần) trong 1 combo. Vắng với hàng thường. */
  thanhPhanCombo?: ThanhPhanCombo[]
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

export interface ThanhPhanCombo {
  maSKU: string
  soLuong: DecimalString
}

/** Thành phần combo khi hiển thị (danh sách / chi tiết hàng hóa). */
export interface ThanhPhanComboHienThi extends ThanhPhanCombo {
  tenSanPham: string
  tenDonVi: string
  soLuongCoTheBan: DecimalString
  dangKinhDoanh: boolean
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
  /** Giá vốn dùng để kiểm sàn biên khi đặt giá = max(giá vốn tham khảo, giá vốn bình quân). Chỉ có khi có GIA_VON_XEM. */
  giaVonKiemSanBien?: Vnd
  /** Combo (DMC-27): thành phần kèm tên + có thể bán; "có thể bán" của combo = số bộ ghép được. */
  thanhPhanComboChiTiet?: ThanhPhanComboHienThi[]
  /** Combo không bán được vì thành phần ngừng kinh doanh (tên thành phần) — null khi bán được. */
  canhBaoCombo?: string | null
}

export type LocTonKho = 'CON_HANG' | 'HET_HANG' | 'DUOI_DINH_MUC' | 'VUOT_DINH_MUC'
export const LOC_TON_KHO: readonly LocTonKho[] = ['CON_HANG', 'HET_HANG', 'DUOI_DINH_MUC', 'VUOT_DINH_MUC']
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
  /**
   * CON_HANG: còn hàng bán được (soLuongCoTheBan > 0) · HET_HANG: không còn hàng bán được ·
   * DUOI_DINH_MUC: có thể bán < định mức tối thiểu · VUOT_DINH_MUC: tồn kho > định mức tối đa (chỉ SKU đã đặt định mức).
   */
  tonKho?: LocTonKho
  /** CO_LO_HET_HAN: còn lô hết hạn chờ hủy · SAP_HET_HAN: lô bán tiếp theo sắp hết hạn · KHONG_THEO_DOI. */
  hanDung?: LocHanDung
  dangKinhDoanh?: boolean
  /** Hàng có trong danh sách cung cấp của NCC này (NCC_San_pham). */
  maNhaCungCap?: string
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
  dangKinhDoanh: boolean
  soSanPham: number
}

// ---------- Ghi dữ liệu (Phase 2 · Sprint UI-1) ----------

/** Lỗi 400 DU_LIEU_KHONG_HOP_LE kèm lỗi theo field (đường dẫn như "donViQuyDoi.0.giaBan"). */
export interface ValidationDetails {
  truongLoi?: Record<string, string>
}

/** PUT /san-pham/:maSKU — `phienBan` = ngayCapNhat client đang xem (chống ghi đè thay đổi của người khác → 409). */
export interface SanPhamUpdateBody extends SanPhamInput {
  phienBan: IsoInstant
}

/** PATCH /bang-gia — đổi giá hàng loạt; tất cả hợp lệ mới lưu. */
export interface CapNhatGiaBody {
  thayDoi: Array<{ maSKU: string; maDonVi: string; giaBan: Vnd }>
  ghiChu: string | null
}
export interface CapNhatGiaKetQua {
  soThayDoi: number
}

// ---------- Lô hàng (GET /lo-hang) ----------
export type LocHanLo = 'HET_HAN' | 'SAP_HET_HAN' | 'CON_HAN'

export interface LoHangListItem {
  maLoHang: string
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  theoDoiHanSuDung: boolean
  soNgayCanhBaoHSD: number | null
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  ngayNhap: IsoInstant
  ngaySanXuat: LocalDate | null
  hanSuDung: LocalDate | null
  soLuongNhap: DecimalString
  soLuongTon: DecimalString
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
  banDuoc: boolean
  hetHan: boolean
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonBinhQuan?: Vnd | null
  /** Giá nhập thực / đơn vị cơ bản của lô — chỉ có khi có quyền GIA_VON_XEM. */
  giaNhap?: Vnd
  maChungTuNhap: string
  loaiDuLieu: LoaiDuLieu
}

export interface LoHangListParams extends ListParams {
  maNhaCungCap?: string
  maChungTuNhap?: string
  /** Nhiều mã cách nhau bằng dấu phẩy (tối đa 100). */
  maSKU?: string
  maDanhMuc?: string
  hanDung?: LocHanLo
  conTon?: boolean
  q?: string
}

export interface LoHangListMeta extends ListMeta {
  tongHop: { soLo: number; giaTriTheoGiaVon?: Vnd }
}

// ---------- Kiểm kho ----------
export type TrangThaiKiemKho = 'PHIEU_TAM' | 'DA_CAN_BANG' | 'DA_HUY'

export interface PhieuKiemKhoDong {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  maLoHang: string
  hanSuDung: LocalDate | null
  tonHeThong: DecimalString
  /** null = chưa đếm (chỉ ở phiếu tạm / đã hủy — DMC-01). */
  tonThucTe: DecimalString | null
  chenhLech: DecimalString | null
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
  giaTriChenhLech?: Vnd | null
  /** Lô mới nhận phần đếm vượt số đã nhập của lô, tạo bằng phiếu nhập kiểm kê thừa khi cân bằng (DMC-02). */
  maLoHangThua: string | null
}

export interface PhieuKiemKhoTomTat {
  maPhieuKiemKho: string
  trangThai: TrangThaiKiemKho
  soDong: number
  soDongLech: number
  tongChenhLechTang: DecimalString
  tongChenhLechGiam: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongGiaTriChenhLech?: Vnd
  /** Phiếu nhập KIEM_KE_THUA sinh khi cân bằng (null nếu không có dòng vượt số đã nhập của lô) — DMC-02. */
  maPhieuNhapThua: string | null
  ngayNghiepVu: LocalDate
  thoiDiemCanBang: IsoInstant | null
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface PhieuKiemKho extends PhieuKiemKhoTomTat {
  chiTiet: PhieuKiemKhoDong[]
}

export interface PhieuKiemKhoBody {
  /** tonThucTe = null: chưa đếm — chỉ được khi lưu phiếu tạm (canBang = false). */
  chiTiet: Array<{ maSKU: string; maLoHang: string; tonThucTe: DecimalString | null }>
  ghiChu: string | null
  canBang: boolean
}

// ---------- Xuất hủy ----------
export type LyDoXuatHuy = 'HET_HAN' | 'HONG' | 'MAT' | 'KHAC'
export type TrangThaiXuatHuy = 'PHIEU_TAM' | 'HOAN_THANH' | 'DA_HUY'

export interface PhieuXuatHuyDong {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  maLoHang: string
  hanSuDung: LocalDate | null
  soLuongQuyDoi: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
  giaTri?: Vnd
}

export interface PhieuXuatHuyTomTat {
  maPhieuXuatHuy: string
  lyDo: LyDoXuatHuy
  trangThai: TrangThaiXuatHuy
  soDong: number
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongGiaTri?: Vnd
  ngayNghiepVu: LocalDate
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface PhieuXuatHuy extends PhieuXuatHuyTomTat {
  chiTiet: PhieuXuatHuyDong[]
}

export interface PhieuXuatHuyBody {
  lyDo: LyDoXuatHuy
  chiTiet: Array<{ maSKU: string; maLoHang: string; soLuongQuyDoi: DecimalString }>
  ghiChu: string | null
  hoanThanh: boolean
}

export interface PhieuListParams extends ListParams {
  trangThai?: string
  q?: string
}

// ---------- Bán hàng (Phase 2 · Sprint UI-2) ----------
export type PhuongThucThanhToan = 'TIEN_MAT' | 'CHUYEN_KHOAN' | 'THE' | 'VI_DIEN_TU'
export const PHUONG_THUC_THANH_TOAN: readonly PhuongThucThanhToan[] = [
  'TIEN_MAT',
  'CHUYEN_KHOAN',
  'THE',
  'VI_DIEN_TU',
]

export interface CaLamViec {
  maCa: string
  maNguoiDung: string
  tenNguoiDung: string
  thoiDiemMo: IsoInstant
  thoiDiemDong: IsoInstant | null
  tienDauCa: Vnd
  tienMatThuTrongCa: Vnd
  tienMatChiTrongCa: Vnd
  /** Ca đang mở: tính tại lúc đọc = đầu ca + thu − chi. */
  tienCuoiCaDuKien: Vnd
  tienCuoiCaThucTe: Vnd | null
  chenhLech: Vnd | null
  trangThai: 'DANG_MO' | 'DA_DONG'
  nguoiDuyet: string | null
  ghiChu: string | null
  soHoaDon: number
  /** Σ khách trả của hóa đơn hoàn thành trong ca. */
  doanhThu: Vnd
  theoPhuongThuc: Record<PhuongThucThanhToan, Vnd>
  soPhieuTra: number
  tienHoan: Vnd
}

export interface MoCaBody {
  tienDauCa: Vnd
  ghiChu: string | null
}

export interface KetCaBody {
  tienCuoiCaThucTe: Vnd
  ghiChu: string | null
  /** Người duyệt chênh lệch (có quyền KET_CA_DUYET). */
  maNguoiDuyet: string | null
  /**
   * Mật khẩu đăng nhập của người duyệt, nhập tại quầy (Phase 5 · B4). Backend bắt buộc khi người kết ca nhờ người khác
   * duyệt; bản demo không có mật khẩu → bỏ qua. Không lưu, không log.
   */
  matKhauNguoiDuyet: string | null
}

export interface DongLoBody {
  maLoHang: string
  soLuongQuyDoi: DecimalString
}

/** POST /hoa-don — POS gửi; máy chủ tự tính lại toàn bộ tiền (không tin số tiền client tính). */
export interface HoaDonBody {
  idempotencyKey: string
  chiTiet: Array<{
    maSKU: string
    maDonVi: string
    soLuong: DecimalString
    donGia: Vnd
    giamGiaDong: Vnd
    lo: DongLoBody[] | null
  }>
  giamGiaHoaDon: Vnd
  thanhToan: Array<{ phuongThuc: PhuongThucThanhToan; soTien: Vnd; maGiaoDich: string | null }>
  tienKhachDua: Vnd | null
  xacNhanDoTuoi: boolean
  ghiChu: string | null
  /** Khách hàng (null = khách lẻ). Chưa hỗ trợ ghi nợ. */
  maKhachHang: string | null
  /**
   * Hóa đơn bán lúc MẤT MẠNG, gửi lên khi có mạng lại (Phase 5 · B6). Máy chủ kiểm giá theo lịch sử giá và khuyến mại
   * tại `thoiDiemBan`; thiếu tồn → tự lập phiếu kiểm kho (kiểm kê thừa) rồi ghi hóa đơn. Vắng = bán bình thường.
   */
  banOffline?: boolean
  /** Thời điểm bán thật trên máy POS (chỉ khi banOffline) — trong ca đang mở, không quá 24 giờ. */
  thoiDiemBan?: IsoInstant | null
  /** Số giây từ món đầu tiên tới lúc thanh toán (đo chạy thử — DMC-25). Vắng / sai = không đo, không chặn bán. */
  thoiGianBanGiay?: number | null
  /**
   * Lấy hàng của đơn đặt (DMC-26): dòng phải đúng các dòng của đơn (giá chốt lúc đặt, không áp khuyến mại); Σ thanhToan =
   * tổng − tiền cọc; không bán offline.
   */
  maDatHang?: string | null
}

export interface KhuyenMaiApDung {
  maKhuyenMai: string
  tenKhuyenMai: string
  soTienGiam: Vnd
}

export interface HoaDonDong {
  dong: number
  maSKU: string
  tenSanPham: string
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: DecimalString
  soLuong: DecimalString
  soLuongQuyDoi: DecimalString
  donGia: Vnd
  giamGiaDong: Vnd
  khuyenMai: KhuyenMaiApDung[]
  /** Dòng hàng tặng (KM mua X tặng Y) — thành tiền 0. */
  laHangTang: boolean
  giamGiaHoaDonPhanBo: Vnd
  thanhTien: Vnd
  lo: Array<DongLoBody & { hanSuDung: LocalDate | null }>
  /** Đã trả (đơn vị giao dịch) và đã hoàn (VND) — để giới hạn trả hàng. */
  soLuongDaTra: DecimalString
  daHoan: Vnd
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
}

export interface HoaDonTomTat {
  maHoaDon: string
  thoiDiemBan: IsoInstant
  ngayNghiepVu: LocalDate
  maCa: string | null
  maNguoiBan: string
  tenNguoiBan: string
  maKhachHang: string | null
  tenKhachHang: string
  soDong: number
  tongTienHang: Vnd
  giamGiaHoaDon: Vnd
  tongThanhToan: Vnd
  phuongThuc: PhuongThucThanhToan[]
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  coTraHang: boolean
  /** Bán lúc mất mạng, gửi lên sau (thoiDiemBan = lúc bán thật trên máy POS). */
  banOffline: boolean
  /** Hóa đơn lấy hàng của đơn đặt (DMC-26). */
  maDatHang: string | null
  /** Tiền cọc của đơn đặt đã thu trước, trừ vào hóa đơn. */
  tienCocTru: Vnd
}

export interface HoaDon extends HoaDonTomTat {
  chiTiet: HoaDonDong[]
  khuyenMaiHoaDon: KhuyenMaiApDung[]
  /** Chỉ có trong phản hồi tạo hóa đơn: cảnh báo cho thu ngân (VD quà tặng không đủ hàng). */
  canhBao?: string[]
  thanhToan: Array<{ phuongThuc: PhuongThucThanhToan; soTien: Vnd; maGiaoDich: string | null }>
  tienKhachDua: Vnd | null
  tienThua: Vnd | null
  lyDoHuy: string | null
  ghiChu: string | null
  traHang: Array<{ maTraHang: string; thoiDiem: IsoInstant; tongTienHoan: Vnd }>
}

// ---------- Đối soát chuyển khoản từ sao kê (DMC-28, chủ dự án chốt 19/11/2026) ----------
/** Một dòng tiền vào đọc từ file sao kê (trình duyệt đọc file — domain/saoKe.ts). */
export interface DongSaoKeBody {
  hang: number
  ngay: LocalDate
  thoiDiem: IsoInstant | null
  soTien: Vnd
  noiDung: string
  maThamChieu: string | null
}

export type KetQuaGhepSaoKe = 'KHOP' | 'LECH_SO_TIEN' | 'GOI_Y' | 'KHONG_RO' | 'DA_DOI_SOAT'

/** Phiếu thu chuyển khoản (sổ quỹ) khi đối soát. */
export interface PhieuChuyenKhoanView {
  maPhieu: string
  soTien: Vnd
  ngay: LocalDate
  thoiDiem: IsoInstant
  maChungTu: string | null
  nhomThuChi: NhomThuChi
  tenDoiTac: string | null
}

export interface DoiSoatDongKetQua extends DongSaoKeBody {
  khoa: string
  ketQua: KetQuaGhepSaoKe
  maRsm: string | null
  phieu: PhieuChuyenKhoanView | null
}

/** POST /doi-soat-chuyen-khoan/kiem-tra — xem trước, không ghi. */
export interface DoiSoatKiemTra {
  tuNgay: LocalDate
  denNgay: LocalDate
  dong: DoiSoatDongKetQua[]
  /** Phiếu thu chuyển khoản trong khoảng ngày của sao kê chưa thấy tiền. */
  phieuChuaKhop: PhieuChuyenKhoanView[]
}

export type QuyetDinhDoiSoat = 'KHOP' | 'KHOP_TAY' | 'KHONG_KHOP' | 'BO_QUA'

/** POST /doi-soat-chuyen-khoan — ghi quyết định cho từng dòng (KHOP_TAY: ghép phiếu đúng số tiền; KHONG_KHOP: ghi chú). */
export interface DoiSoatGhiBody {
  tenFile: string | null
  /** SEPAY = các dòng lấy từ SePay (nút "Lấy từ SePay"); thiếu = file sao kê. */
  nguon?: 'SAO_KE' | 'SEPAY'
  dong: Array<DongSaoKeBody & { quyetDinh: QuyetDinhDoiSoat; maPhieu: string | null; ghiChu: string | null }>
}

export interface DoiSoatGhiKetQua {
  soKhop: number
  soKhopTay: number
  soKhongKhop: number
  soBoQua: number
}

/** GET /doi-soat-chuyen-khoan — tình trạng phiếu thu chuyển khoản theo khoảng ngày. */
export interface DoiSoatTinhTrang {
  tuNgay: LocalDate
  denNgay: LocalDate
  phieu: Array<
    PhieuChuyenKhoanView & {
      ketQua: 'KHOP' | 'KHOP_TAY' | null
      ngayGiaoDichNganHang: LocalDate | null
      maThamChieuNganHang: string | null
      /** SEPAY = máy chủ tự đối soát qua SePay (DMC-30). */
      nguonDoiSoat: 'SAO_KE' | 'SEPAY' | null
    }
  >
  dongKhongKhop: Array<{
    ngayGiaoDich: LocalDate
    soTien: Vnd
    noiDung: string
    maThamChieuNganHang: string | null
    ghiChu: string | null
  }>
  tongHop: { soPhieu: number; daKhop: number; chuaKhop: number; tienChuaKhop: Vnd }
}

/** GET /doi-soat-chuyen-khoan/nhac-viec — phiếu chuyển khoản trước hôm nay (30 ngày) chưa đối soát. */
export interface DoiSoatNhacViec {
  chuaKhop: number
  tienChuaKhop: Vnd
}

// ---------- SePay — tự xác nhận tiền chuyển khoản (chỉ backend, 06/12/2026) ----------
/** GET /sepay/trang-thai — không bao giờ chứa khóa. */
export interface TrangThaiSePay {
  /** Máy chủ có khóa SePay (API và / hoặc webhook) và không tắt. */
  bat: boolean
  hoiDinhKy: boolean
  webhook: boolean
  /** Số tài khoản nhận tiền (Thiết lập › Cửa hàng) mà máy chủ đang theo dõi; null = chưa khai. */
  soTaiKhoan: string | null
  lanDongBoCuoi: IsoInstant | null
  lanWebhookCuoi: IsoInstant | null
  giaoDichMoiNhat: IsoInstant | null
  /** Lỗi gần nhất khi gọi SePay (đã bỏ thông tin nhạy cảm); null = ổn. */
  loiCuoi: string | null
  /** Số giao dịch tiền vào máy chủ đang giữ (3 ngày gần nhất). */
  soGiaoDich: number
}

/** GET /sepay/tien-ve?ma=XXXXXXXX&soTien=N — POS hỏi tiền chuyển khoản mã "RSM xxxxxxxx" đã về chưa. */
export interface TienVeSePay {
  /** DU = đủ đúng số; THUA / THIEU = có tiền mang mã nhưng lệch; CHUA_THAY; TAT = máy chủ chưa bật SePay. */
  trangThai: 'DU' | 'THUA' | 'THIEU' | 'CHUA_THAY' | 'TAT'
  /** Tổng tiền vào mang mã này (VND). */
  soTienDaNhan: Vnd
  thoiDiem: IsoInstant | null
  nganHang: string | null
  kiemLuc: IsoInstant
}

/** POST /sepay/dong-bo — đồng bộ ngay + tự đối soát. */
export interface DongBoSePayKetQua {
  giaoDichMoi: number
  daDoiSoat: number
}

// ---------- Đặt hàng của khách (DMC-26, chủ dự án chốt 19/11/2026) ----------
/** Đơn đang giữ hàng (DA_XAC_NHAN) → khách lấy ở POS (HOAN_THANH) hoặc hủy (DA_HUY). */
export type TrangThaiDatHang = 'DA_XAC_NHAN' | 'HOAN_THANH' | 'DA_HUY'
export type XuLyCoc = 'HOAN_COC' | 'GIU_COC'

/** POST /dat-hang — giá lấy theo giá bán hiện tại (chốt lúc đặt); giữ hàng theo mặt hàng ngay khi tạo. */
export interface DatHangBody {
  idempotencyKey: string
  maKhachHang: string
  chiTiet: Array<{ maSKU: string; maDonVi: string; soLuong: DecimalString; giamGiaDong: Vnd }>
  /** 0 = không cọc. > 0 cần ca đang mở + phương thức (phiếu thu "Tiền cọc đặt hàng"). */
  tienCoc: Vnd
  phuongThucCoc: PhuongThucThanhToan | null
  maGiaoDichCoc?: string | null
  ngayHenGiao: IsoInstant | null
  ghiChu: string | null
}

/** POST /dat-hang/:ma/huy — HOAN_COC: phiếu chi trả khách (đúng phương thức nhận cọc); GIU_COC: cần HOA_DON_HUY. */
export interface HuyDatHangBody {
  lyDo: string
  xuLyCoc: XuLyCoc
}

export interface DatHangDong {
  dong: number
  maSKU: string
  tenSanPham: string
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: DecimalString
  soLuong: DecimalString
  soLuongQuyDoi: DecimalString
  donGia: Vnd
  giamGiaDong: Vnd
  thanhTien: Vnd
}

export interface DatHangTomTat {
  maDatHang: string
  maKhachHang: string | null
  tenKhachHang: string
  soDienThoai: string | null
  trangThai: TrangThaiDatHang
  soDong: number
  tongTien: Vnd
  tienCoc: Vnd
  /** Khách còn phải trả khi lấy hàng = tổng − cọc. */
  conLai: Vnd
  ngayHenGiao: IsoInstant | null
  /** Đang giữ hàng và đã qua giờ hẹn. */
  quaHen: boolean
  maHoaDon: string | null
  thoiDiemTao: IsoInstant
  tenNguoiTao: string
}

export interface DatHang extends DatHangTomTat {
  chiTiet: DatHangDong[]
  phuongThucCoc: PhuongThucThanhToan | null
  ghiChu: string | null
  thoiDiemHoanThanh: IsoInstant | null
  lyDoHuy: string | null
  xuLyCoc: XuLyCoc | null
  tenNguoiHuy: string | null
  thoiDiemHuy: IsoInstant | null
  /** Phiếu thu / chi tiền cọc của đơn (sổ quỹ). */
  phieuCoc: Array<{
    maPhieu: string
    loaiPhieu: 'THU' | 'CHI'
    soTien: Vnd
    phuongThuc: PhuongThucThanhToan
    trangThai: string
  }>
}

export interface DatHangListParams extends ListParams {
  trangThai?: TrangThaiDatHang
  /** Mã đơn, tên hoặc số điện thoại khách. */
  q?: string
  /** Chỉ đơn đang giữ đã quá giờ hẹn. */
  quaHen?: boolean
}

export interface DatHangListMeta extends ListMeta {
  tongHop: { dangGiu: number; quaHen: number; denHanHomNay: number }
}

/** GET /dat-hang/nhac-viec — chuông + Tổng quan + nút "Lấy đơn đặt" trên POS. */
export interface DatHangNhacViec {
  dangGiu: number
  denHanHomNay: number
  quaHen: number
}

export interface HoaDonListParams extends ListParams {
  tuNgay?: LocalDate
  denNgay?: LocalDate
  trangThai?: 'HOAN_THANH' | 'DA_HUY'
  phuongThuc?: PhuongThucThanhToan
  maNguoiBan?: string
  maKhachHang?: string
  q?: string
}

export interface HoaDonListMeta extends ListMeta {
  tongHop: { soHoaDon: number; doanhThu: Vnd; giamGia: Vnd }
}

export interface TraHangBody {
  idempotencyKey: string
  maHoaDonGoc: string
  chiTiet: Array<{ dong: number; soLuong: DecimalString; nhapLaiKho: boolean }>
  phuongThucHoan: PhuongThucThanhToan
  ghiChu: string | null
}

export interface TraHang {
  maTraHang: string
  maHoaDonGoc: string | null
  maCa: string | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  nguoiTao: string
  tenNguoiTao: string
  tongTienHoan: Vnd
  phuongThucHoan: PhuongThucThanhToan
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  ghiChu: string | null
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    tenDonVi: string
    soLuong: DecimalString
    dongHoaDonGoc: number | null
    donGiaHoan: Vnd
    thanhTienHoan: Vnd
    nhapLaiKho: boolean
    lo: DongLoBody[]
  }>
}

// ---------- Đối tác (Phase 2 · Sprint UI-3) ----------
export interface NhomKhachHang {
  maNhom: string
  tenNhom: string
  moTa: string | null
  soKhachHang: number
}

export interface KhachHang {
  maKhachHang: string
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  tenNhom: string | null
  gioiTinh: 'NAM' | 'NU' | 'KHAC' | null
  ngaySinh: LocalDate | null
  diaChi: string | null
  email: string | null
  tongChiTieu: Vnd
  soHoaDon: number
  lanMuaCuoi: IsoInstant | null
  dangHoatDong: boolean
  ghiChu: string | null
  /** MO_PHONG = khách mô phỏng (tên/SĐT ngẫu nhiên) — giao diện phải gắn nhãn (INV-11). */
  loaiDuLieu: LoaiDuLieu
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

export interface KhachHangChiTiet extends KhachHang {
  /** Số hóa đơn đã dùng từng KM (giới hạn lượt / khách). */
  luotDaDungKhuyenMai: Record<string, number>
}

export const KHACH_HANG_ORDER_BY = ['maKhachHang', 'tenKhachHang', 'tongChiTieu', 'lanMuaCuoi'] as const
export type KhachHangOrderBy = (typeof KHACH_HANG_ORDER_BY)[number]

export interface KhachHangListParams extends ListParams {
  /** Tên (không dấu), SĐT, mã. */
  q?: string
  maNhom?: string
  dangHoatDong?: boolean
  orderBy?: KhachHangOrderBy
  orderDirection?: OrderDirection
}

export interface KhachHangListMeta extends ListMeta {
  tongHop: { tongChiTieu: Vnd; coDuLieuMoPhong: boolean }
}

export interface KhachHangBody {
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  gioiTinh: 'NAM' | 'NU' | 'KHAC' | null
  ngaySinh: LocalDate | null
  diaChi: string | null
  email: string | null
  ghiChu: string | null
  dangHoatDong: boolean
}

export interface NhomKhachHangBody {
  tenNhom: string
  moTa: string | null
}

export interface NhaCungCap {
  maNhaCungCap: string
  tenNhaCungCap: string
  soDienThoai: string | null
  email: string | null
  diaChi: string | null
  maSoThue: string | null
  /** Cửa hàng đang nợ NCC (âm = NCC đang nợ lại cửa hàng). */
  congNo: Vnd
  dangHopTac: boolean
  ghiChu: string | null
  loaiDuLieu: LoaiDuLieu
  soSanPham: number
  /** Σ tổng cộng phiếu nhập đã hoàn thành (trừ tồn đầu kỳ) — chỉ có khi có quyền GIA_VON_XEM. */
  tongNhap?: Vnd
  lanNhapCuoi: IsoInstant | null
}

export interface NhaCungCapListParams extends ListParams {
  q?: string
  dangHopTac?: boolean
  conNo?: boolean
}

export interface NhaCungCapListMeta extends ListMeta {
  tongHop: { tongCongNo: Vnd; soConNo: number; coDuLieuMoPhong: boolean }
}

export interface NhaCungCapBody {
  tenNhaCungCap: string
  soDienThoai: string | null
  email: string | null
  diaChi: string | null
  maSoThue: string | null
  dangHopTac: boolean
  ghiChu: string | null
}

export type NguonLeadTime = 'CONTRACTED' | 'MEASURED' | 'ESTIMATED' | 'UNKNOWN'

/** GET /nha-cung-cap/:ma/san-pham — điều kiện mua theo SKU (đầu vào AI-04). */
export interface NccSanPham {
  maSKU: string
  tenSanPham: string
  donViCoBan: DonViHienThi
  maDonViNhap: string
  tenDonViNhap: string
  heSoQuyDoi: DecimalString
  /** Giá nhập gần nhất / đơn vị cơ bản — chỉ có khi có quyền GIA_VON_XEM. */
  giaNhapGanNhat?: Vnd | null
  moq: DecimalString | null
  quyCachDongGoi: DecimalString | null
  leadTimeNgay: number | null
  nguonLeadTime: NguonLeadTime
  lichGiao: number[] | null
  laNhaCungCapChinh: boolean
  soLuongCoTheBan: DecimalString
  ngayCapNhat: IsoInstant
}

export interface NccSanPhamBody {
  maSKU: string
  maDonViNhap: string
  giaNhapGanNhat: Vnd | null
  moq: DecimalString | null
  quyCachDongGoi: DecimalString | null
  leadTimeNgay: number | null
  nguonLeadTime: 'CONTRACTED' | 'ESTIMATED' | 'UNKNOWN'
  lichGiao: number[] | null
  laNhaCungCapChinh: boolean
}

/** GET /nha-cung-cap/:ma/cong-no — sổ công nợ (cũ → mới), dư nợ lũy kế. */
export interface CongNoNccDong {
  thoiDiem: IsoInstant
  loai: 'NHAP_HANG' | 'TRA_NO' | 'TRA_HANG_NHAP'
  maChungTu: string
  /** Tăng nợ (nhập chưa trả). */
  tang: Vnd
  /** Giảm nợ (trả nợ, trả hàng chưa hoàn tiền). */
  giam: Vnd
  duNo: Vnd
  ghiChu: string | null
}

export interface ThanhToanNccBody {
  soTien: Vnd
  phuongThuc: 'TIEN_MAT' | 'CHUYEN_KHOAN'
  ghiChu: string | null
}

// ---------- Mua hàng ----------
export type TrangThaiDatHangNhap = 'NHAP' | 'DA_GUI' | 'NHAN_MOT_PHAN' | 'HOAN_THANH' | 'DA_HUY'

export interface DatHangNhapTomTat {
  maDatHangNhap: string
  maNhaCungCap: string
  tenNhaCungCap: string
  trangThai: TrangThaiDatHangNhap
  nguonDeXuat: 'THU_CONG' | 'AI-04'
  ngayDatHang: IsoInstant
  ngayDuKienGiao: LocalDate | null
  soDong: number
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongTienDuKien?: Vnd
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface DatHangNhap extends DatHangNhapTomTat {
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    donViCoBan: DonViHienThi
    maDonVi: string
    tenDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    soLuongQuyDoiDaNhan: DecimalString
    /** Chỉ có khi có quyền GIA_VON_XEM. */
    donGiaDuKien?: Vnd
  }>
  phieuNhap: Array<{ maPhieuNhap: string; trangThai: TrangThaiPhieuNhap; thoiDiemNhap: IsoInstant }>
}

export interface DatHangNhapBody {
  maNhaCungCap: string
  ngayDuKienGiao: LocalDate | null
  chiTiet: Array<{ maSKU: string; maDonVi: string; soLuong: DecimalString; donGiaDuKien: Vnd }>
  ghiChu: string | null
  trangThai: 'NHAP' | 'DA_GUI'
}

export type TrangThaiPhieuNhap = 'PHIEU_TAM' | 'HOAN_THANH' | 'DA_HUY'

export interface PhieuNhapTomTat {
  maPhieuNhap: string
  /** KIEM_KE_THUA: sinh khi cân bằng kho cho phần đếm vượt số đã nhập của lô (DMC-02). */
  loaiPhieu: 'NHAP_MUA' | 'TON_DAU_KY' | 'KIEM_KE_THUA'
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  /** Chỉ KIEM_KE_THUA: phiếu kiểm kho sinh ra phiếu nhập này. */
  maPhieuKiemKho: string | null
  maDatHangNhap: string | null
  trangThai: TrangThaiPhieuNhap
  thoiDiemNhap: IsoInstant
  ngayNghiepVu: LocalDate
  soDong: number
  /** Tiền — chỉ có khi có quyền GIA_VON_XEM. */
  tongCong?: Vnd
  daTra?: Vnd
  conNo?: Vnd
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface PhieuNhap extends PhieuNhapTomTat {
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    donViCoBan: DonViHienThi
    theoDoiHanSuDung: boolean
    maDonVi: string
    tenDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    donGia?: Vnd
    giamGia?: Vnd
    thanhTien?: Vnd
    /** null khi phiếu tạm (lô tạo lúc hoàn thành). */
    maLoHang: string | null
    ngaySanXuat: LocalDate | null
    hanSuDung: LocalDate | null
    soLoNhaSanXuat: string | null
  }>
  tongTienHang?: Vnd
  giamGiaPhieu?: Vnd
  chiPhiNhap?: Vnd
  lyDoHuy: string | null
  phieuChi: Array<{ maPhieu: string; soTien: Vnd; phuongThuc: PhuongThucThanhToan }>
}

export interface PhieuNhapBody {
  maNhaCungCap: string
  maDatHangNhap: string | null
  chiTiet: Array<{
    maSKU: string
    maDonVi: string
    soLuong: DecimalString
    donGia: Vnd
    giamGia: Vnd
    ngaySanXuat: LocalDate | null
    hanSuDung: LocalDate | null
    soLoNhaSanXuat: string | null
  }>
  giamGiaPhieu: Vnd
  chiPhiNhap: Vnd
  daTra: Vnd
  phuongThucTra: 'TIEN_MAT' | 'CHUYEN_KHOAN'
  ghiChu: string | null
  hoanThanh: boolean
}

export interface MuaHangListParams extends ListParams {
  trangThai?: string
  maNhaCungCap?: string
  q?: string
}

export interface TraHangNhap {
  maTraHangNhap: string
  maNhaCungCap: string
  tenNhaCungCap: string
  maPhieuNhapGoc: string | null
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongTien?: Vnd
  nccDaHoanTien?: Vnd
  ghiChu: string | null
  nguoiTao: string
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    tenDonVi: string
    soLuong: DecimalString
    maLoHang: string
    hanSuDung: LocalDate | null
    donGiaTra?: Vnd
    thanhTien?: Vnd
  }>
}

export interface TraHangNhapBody {
  maNhaCungCap: string
  maPhieuNhapGoc: string | null
  chiTiet: Array<{ maLoHang: string; soLuongQuyDoi: DecimalString; donGiaTra: Vnd }>
  nccDaHoanTien: Vnd
  phuongThucHoan: 'TIEN_MAT' | 'CHUYEN_KHOAN'
  ghiChu: string | null
}

// ---------- Khuyến mại ----------
/** Tình trạng hiển thị = trạng thái + thời gian hiệu lực + lượt dùng. */
export type TinhTrangKhuyenMai =
  'NHAP' | 'CHUA_BAT_DAU' | 'DANG_CHAY' | 'TAM_DUNG' | 'HET_LUOT' | 'DA_HET_HAN' | 'KET_THUC'

export interface KhuyenMai extends KhuyenMaiQuyTac {
  tenKhuyenMai: string
  moTa: string | null
  tinhTrang: TinhTrangKhuyenMai
  /** Hàng tặng kèm tên, đơn vị, giá (để POS hiển thị dòng quà tặng). */
  hangTangChiTiet: Array<{
    maSKU: string
    tenSanPham: string
    soLuong: DecimalString
    maDonVi: string
    tenDonVi: string
    giaBan: Vnd
    hanCheDoTuoi: 18 | null
  }>
  nguonDeXuat: 'THU_CONG' | 'AI-03'
  maDeXuatAI: string | null
  loaiDuLieu: LoaiDuLieu
  nguoiTao: string
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

export interface KhuyenMaiListParams extends ListParams {
  q?: string
  tinhTrang?: TinhTrangKhuyenMai
  hinhThuc?: KhuyenMaiQuyTac['hinhThuc']
}

export interface KhuyenMaiListMeta extends ListMeta {
  tongHop: { dangChay: number; coDuLieuMoPhong: boolean }
}

export interface KhuyenMaiBody extends KhuyenMaiInput {
  kichHoat: boolean
}

/** POST /khuyen-mai/xem-truoc — phạm vi & biên sau KM (rào chắn B-11). */
export interface KhuyenMaiXemTruoc {
  soSKU: number
  soDongDonVi: number
  soViPham: number
  nhomViPham: Array<{ maDanhMuc: string; tenDanhMuc: string; maDanhMucCha: string | null; soSKU: number }>
  mau: MarginRow[]
  bienToiThieuPhanTram: number
}

// ---------- Sổ quỹ ----------
export type NhomThuChi =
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

export interface PhieuThuChi {
  maPhieu: string
  loaiPhieu: 'THU' | 'CHI'
  nhomThuChi: NhomThuChi
  phuongThuc: PhuongThucThanhToan
  soTien: Vnd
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
  tenNguoiTao: string
  /** Lập tay (thu/chi khác) — hủy được; phiếu theo chứng từ chỉ đổi theo chứng từ gốc. */
  nhapTay: boolean
}

/** TIEN_MAT = quỹ tiền mặt (két quầy + quỹ chung); NGAN_HANG = chuyển khoản, thẻ, ví. */
export type LoaiQuy = 'TIEN_MAT' | 'NGAN_HANG'

export interface SoQuyListParams extends ListParams {
  tuNgay?: LocalDate
  denNgay?: LocalDate
  loaiQuy?: LoaiQuy
  loaiPhieu?: 'THU' | 'CHI'
  nhomThuChi?: NhomThuChi
  trangThai?: 'HOAN_THANH' | 'DA_HUY'
  q?: string
}

export interface SoQuyListMeta extends ListMeta {
  /** Theo quỹ đang lọc (vắng loaiQuy = mọi quỹ), chỉ phiếu hoàn thành; đầu kỳ = trước tuNgay. */
  tongHop: { quyDauKy: Vnd; tongThu: Vnd; tongChi: Vnd; tonCuoiKy: Vnd }
}

export interface PhieuThuChiBody {
  loaiPhieu: 'THU' | 'CHI'
  nhomThuChi: NhomThuChi
  phuongThuc: PhuongThucThanhToan
  soTien: Vnd
  doiTac: {
    loai: 'KHACH_HANG' | 'NHA_CUNG_CAP' | 'NHAN_VIEN' | 'KHAC'
    ma: string | null
    ten: string | null
  } | null
  hachToanKetQuaKinhDoanh: boolean
  ghiChu: string | null
}

// ---------- AI Center (Phase 2 · Sprint UI-4) ----------
export type AiModuleId = 'AI-01' | 'AI-02' | 'AI-03' | 'AI-04' | 'AI-05'

/** Phần đầu envelope AI (CLAUDE.md §11.2) + cờ dữ liệu cũ tính theo Cau_hinh.ai.soGioCanhBaoDuLieuCu (INV-02). */
export interface AiEnvelopeMeta {
  moduleId: AiModuleId
  moduleName: string
  contractVersion: string
  generatedAt: IsoInstant
  evaluationDate: LocalDate
  dataAsOf: LocalDate | null
  modelVersion: string
  datasetVersion: string | null
  provenance: string
  isSynthetic: boolean
  decisionPolicy: string
  warnings: string[]
  summary: Record<string, unknown>
  recordCount: number
  /** Cũ hơn `soGioCanhBao` giờ → giao diện gắn cảnh báo AI_OUTPUT_STALE. */
  stale: boolean
  soGioCanhBao: number
}

/** S6: NGAM = AI tính và lưu để so với thực tế, chưa hiện cho duyệt; HIEN = hiện đề xuất. */
export type AiCheDo = 'NGAM' | 'HIEN'
export type AiModuleDeXuat = 'AI-02' | 'AI-03' | 'AI-04'
export const AI_MODULE_DE_XUAT: readonly AiModuleDeXuat[] = ['AI-02', 'AI-03', 'AI-04']
export interface AiCheDoModule {
  cheDo: AiCheDo
  /** true = chưa ai chọn — chế độ mặc định theo dữ liệu (hóa đơn thật → ngầm, mô phỏng → hiện). */
  macDinh: boolean
}

/** Cảnh báo vận hành AI trên chuông (S6): lượt chạy lỗi, đầu ra cũ, lệch dữ liệu, sai số tăng vọt, gợi ý bật. */
export interface AiCanhBaoVanHanh {
  ma: string
  mucDo: 'CAO' | 'TRUNG_BINH' | 'THONG_TIN'
  noiDung: string
  link: string
}

export interface AiTongQuan {
  modules: Array<{ moduleId: AiModuleId; moduleName: string; meta: AiEnvelopeMeta | null }>
  choDuyet: { nhapHang: number; giamGia: number }
  /** AI-02 mức P1/P2 (OUT_OF_STOCK + STOCKOUT_RISK) — số trên chuông thông báo (0 khi AI-02 đang chạy ngầm). */
  canhBaoUuTien: number
  cheDo: Record<AiModuleDeXuat, AiCheDoModule>
  canhBaoVanHanh: AiCanhBaoVanHanh[]
}

/** Tồn đầu kỳ khi bắt đầu bán thật (chủ dự án chốt 18/11/2026: file Excel/CSV + sửa trên màn hình). */
export interface TonDauKyDong {
  /** Mã hàng (SPxxxxxx) hoặc mã vạch. */
  maHang: string
  /** Trống = đơn vị cơ bản. */
  maDonVi: string | null
  soLuong: DecimalString
  /** dd/mm/yyyy hoặc yyyy-mm-dd; bắt buộc với hàng theo dõi HSD. */
  hanSuDung: string | null
  ngaySanXuat: string | null
  /** Giá vốn / đơn vị của dòng; null = giá nhập gần nhất NCC chính → giá vốn tham khảo. */
  giaVon: Vnd | null
}
export interface TonDauKyDongKetQua {
  dong: number
  maSKU: string | null
  tenSanPham: string | null
  maDonVi: string | null
  heSoQuyDoi: DecimalString
  soLuong: string
  soLuongQuyDoi: DecimalString | null
  hanSuDung: LocalDate | null
  ngaySanXuat: string | null
  giaVon: Vnd | null
  nguonGiaVon: 'NHAP_TAY' | 'GIA_NHAP_NCC_CHINH' | 'GIA_VON_THAM_KHAO' | null
  thanhTien: Vnd
  loi: Record<string, string>
}
export interface TonDauKyTrangThai {
  /** false = đã có hóa đơn → không nhập tồn đầu kỳ nữa. */
  duocNhap: boolean
  /** Lô mô phỏng còn trong database (nên khởi tạo chế độ bán thật trước). */
  soLoMoPhong: number
  soMatHangCoTon: number
  soMatHangDangBan: number
  phieu: Array<{
    maPhieuNhap: string
    thoiDiemNhap: IsoInstant | null
    soDong: number
    tongCong: Vnd
    nguoiTao: string
  }>
}

/** Sao lưu MongoDB (§17 — chủ dự án chốt 18/11/2026: mã hóa, chép ra ngoài, 01:30, giữ 14 ngày + 8 Chủ nhật). */
export interface SaoLuuBan {
  file: string
  taoLuc: IsoInstant
  kichThuoc: number
  daChepRaNgoai: boolean
  /** Bản tự tạo trước thao tác xóa / ghi đè dữ liệu (vd. "ban-that") — giữ vĩnh viễn; null = bản thường. */
  truocThaoTac?: string | null
}
export interface SaoLuuTrangThai {
  batTuDong: boolean
  lich: string | null
  lanTiepTheo: IsoInstant | null
  dangChay: boolean
  lanCuoi: {
    luc: IsoInstant
    thanhCong: boolean
    file: string | null
    thongBao: string
    chepRaNgoai: boolean
    nguoiChay: string
  } | null
  banMoiNhatLuc: IsoInstant | null
  /** Quá 26 giờ chưa có bản sao lưu mới. */
  quaHan: boolean
  thuMuc: string
  thuMucNgoai: string | null
  thuMucNgoaiSanSang: boolean
  /** Mã nhận diện khóa (8 ký tự đầu SHA-256) — để đối chiếu khóa đã chép ra ngoài, KHÔNG phải khóa. */
  maKhoa: string
  giu: { ngay: number; chuNhat: number }
  danhSach: SaoLuuBan[]
}

export interface AiLuotChay {
  dangChay: boolean
  loai: 'HANG_NGAY' | 'HUAN_LUYEN' | null
  nguoiChay: string | null
  batDauLuc: IsoInstant | null
  ketThucLuc: IsoInstant | null
  thanhCong: boolean | null
  thongBao: string | null
  /** Giờ chạy hằng ngày (giờ VN) và lần chạy kế tiếp; null = máy chủ không bật hẹn giờ. */
  lichHangNgay: string | null
  lanChayTiepTheo: IsoInstant | null
  /** Nơi chạy lớp AI: máy chủ này, hoặc máy tính tại cửa hàng (máy chủ Render không chạy Python — DMC-31). Thiếu = máy chủ. */
  noiChay?: 'MAY_CHU' | 'MAY_CUA_HANG'
}

export interface AiChapNhan {
  moduleId: AiModuleDeXuat
  tongPhanHoi: number
  duyet: number
  sua: number
  tuChoi: number
  /** (duyệt + sửa) / tổng — 28 ngày gần nhất và toàn bộ. */
  tyLeChapNhan28: number | null
  tyLeChapNhan: number | null
  lyDoTuChoi: Array<{ lyDo: string; soLan: number }>
}

/**
 * GET /pos/hang-hay-ban — tab "Hay bán" của lưới chọn hàng nhanh trên POS (không có máy quét mã vạch — chủ dự án chốt
 * 19/11/2026): mặt hàng bán nhiều nhất 30 ngày qua theo sổ kho; chưa đủ số bán → gợi ý theo dự báo AI-01.
 */
export interface PosHangHayBan {
  nguon: 'HOA_DON' | 'DU_BAO' | 'TRONG'
  soNgay: number
  maSKU: string[]
}

// ---------------------------------------------------------------- S9: mùa vụ, lễ tết, thời tiết
/** % tăng (+) / giảm (−) của một nhóm hàng; maDanhMuc = nhóm lá / nhóm cha, '*' = mọi nhóm. */
export interface HeSoNhom {
  maDanhMuc: string
  phanTram: number
}
export interface GiaiDoanMuaVu {
  /** Ngày so với ngày sự kiện (âm = trước). */
  tu: number
  den: number
  ten: string
  heSo: HeSoNhom[]
}
/** DMC-29: Cau_hinh.ai.muaVu[]. */
export interface MucMuaVuDaSua {
  ma: string
  bat: boolean
  heSo?: HeSoNhom[]
  giaiDoan?: GiaiDoanMuaVu[]
  ngaySua: IsoInstant
  nguoiSua: string
}
export type LoaiMucMuaVu = 'MUA' | 'LE_TET' | 'THOI_TIET'
/** Một mục của bảng hệ số (mặc định ghép phần đã sửa hiện tại). */
export interface MucMuaVu {
  ma: string
  ten: string
  loai: LoaiMucMuaVu
  /** Khi nào áp dụng, viết sẵn tiếng Việt ("Tháng 5–8", "15/8 âm lịch", "Mưa ≥ 30 mm"). */
  khiNao: string
  moTa: string | null
  bat: boolean
  daSua: boolean
  ngaySua: IsoInstant | null
  heSo: HeSoNhom[] | null
  giaiDoan: GiaiDoanMuaVu[] | null
  /** Bảng mặc định của mục (để so / khôi phục). */
  macDinh: { heSo: HeSoNhom[] | null; giaiDoan: GiaiDoanMuaVu[] | null }
}
export interface NgayMuaVu {
  ngay: LocalDate
  mua: string[]
  suKien: Array<{ ma: string; ten: string; giaiDoan: string }>
  thoiTiet: { nhietCao: number; luongMua: number; quyTac: string[] } | null
  /** Nhóm hàng tăng / giảm hôm đó (đã gộp mùa × lễ × thời tiết), lớn → nhỏ theo |%|. */
  nhom: Array<{ maDanhMuc: string; tenDanhMuc: string; phanTram: number }>
}
/** GET /ai/lich-mua-vu (S9). */
export interface AiLichMuaVu {
  meta: AiEnvelopeMeta | null
  /** Hệ số có nhân vào dự báo chính không (chỉ khi dự báo chính là phương pháp thống kê trên dữ liệu cửa hàng). */
  apDung: boolean
  lyDo: string | null
  thoiTiet: { nguon: string | null; layLuc: IsoInstant | null; soNgay: number; lyDo: string | null } | null
  lich: NgayMuaVu[]
  muc: MucMuaVu[]
  /** Bảng đã sửa sau lượt chạy AI gần nhất → áp dụng từ lượt sau. */
  choChayLai: boolean
  danhMuc: Array<{ maDanhMuc: string; tenDanhMuc: string; capDo: number }>
}
export interface SuaMucMuaVuBody {
  ma: string
  /** true = bỏ phần đã sửa, về bảng mặc định. */
  khoiPhuc?: boolean
  bat?: boolean
  heSo?: HeSoNhom[]
  giaiDoan?: GiaiDoanMuaVu[]
}

/** GET /ai/van-hanh (S6). `theoDoi` = ai_monitoring.json do lớp AI ghi (chấm đề xuất ngầm, lệch dữ liệu, huấn luyện lại). */
export interface AiVanHanh {
  cheDo: Record<AiModuleDeXuat, AiCheDoModule>
  luotChay: AiLuotChay | null
  ketQuaChayCuoi: {
    ok: boolean
    startedAt: string | null
    finishedAt: string | null
    modules: Record<string, { ok: boolean; error?: string }>
  } | null
  theoDoi: Record<string, unknown> | null
  chapNhan: AiChapNhan[]
  moHinhDuBao: string | null
}

export type AiHanhDong = 'DUYET' | 'SUA' | 'TU_CHOI'

/** Phản hồi mới nhất của người duyệt với một bản ghi đề xuất (AI_phan_hoi). */
export interface AiPhanHoi {
  hanhDong: AiHanhDong
  lyDo: string | null
  maChungTuTao: string | null
  maNguoiDung: string
  tenNguoiDung: string
  thoiDiem: IsoInstant
  giaTriCuoi: Record<string, unknown> | null
}

export type AiMucCanhBao = 'OUT_OF_STOCK' | 'STOCKOUT_RISK' | 'LOW_STOCK' | 'NORMAL' | 'INSUFFICIENT_DATA'

/** Cảnh báo phụ của AI-02 (Phase 6 · S4) — đi kèm mức chính, không loại trừ nhau. */
export type AiLoaiCanhBaoPhu = 'NEAR_EXPIRY' | 'DEAD_STOCK' | 'LEDGER_MISMATCH'
export const AI_LOAI_CANH_BAO_PHU: readonly AiLoaiCanhBaoPhu[] = [
  'NEAR_EXPIRY',
  'DEAD_STOCK',
  'LEDGER_MISMATCH',
]
export interface AiCanhBaoPhu {
  loai: AiLoaiCanhBaoPhu
  chiTiet: string
}

export interface AiCanhBaoTonKho {
  /** Khóa bản ghi trong envelope (mã SKU của lần chạy AI). */
  maBanGhi: string
  maSKU: string | null
  tenSanPham: string
  donVi: DonViHienThi | null
  alertLevel: AiMucCanhBao
  priorityRank: number
  currentAvailableStock: number
  stockoutDay: number | null
  runwayDays: number | null
  total7dDemand: number
  expiredQty7d: number
  incomingQty7d: number
  leadTimeDays: number | null
  leadTimeStatus: string
  riskReason: string
  recommendation: string
  /** Có thể bán HIỆN TẠI theo dữ liệu cửa hàng (để so với lúc AI chạy). */
  coTheBanHienTai: DecimalString | null
  /**
   * S4: PROBABILISTIC_AI01 = phân mức theo xác suất hết hàng (khoảng dự báo P50/P90 của AI-01); DETERMINISTIC_MEAN =
   * theo nhu cầu trung bình (không có khoảng dự báo); KHONG_AP_DUNG = đã hết hàng / thiếu dữ liệu.
   */
  riskMethod: 'PROBABILISTIC_AI01' | 'DETERMINISTIC_MEAN' | 'KHONG_AP_DUNG'
  /** Cửa sổ "trước khi kịp nhập" (ngày, ≥ lead time) và xác suất hết hàng trong cửa sổ / cửa sổ + chu kỳ 7 ngày (0–1). */
  protectionDays: number | null
  stockoutProbability: number | null
  stockoutProbabilityCycle: number | null
  /** Số lần "khách hỏi mà hết hàng" 7 ngày qua (envelope ≥ 1.6; bản cũ = 0). */
  khachHoi7Ngay: number
  canhBaoPhu: AiCanhBaoPhu[]
}

export interface AiDeXuatNhap {
  maBanGhi: string
  maSKU: string | null
  tenSanPham: string
  donVi: DonViHienThi | null
  priority:
    | 'URGENT_REORDER'
    | 'REORDER_NOW'
    | 'REORDER_SOON'
    | 'NO_REORDER'
    | 'OVERSTOCK_RISK'
    /** Dự báo cũ > 2 ngày (F-04), hàng mới chưa có lịch sử, lệch kho — không duyệt được. */
    | 'INSUFFICIENT_DATA'
  status: 'RECOMMENDED' | 'REQUIRES_MANAGER_REVIEW' | 'NO_ORDER_NEEDED' | 'INSUFFICIENT_DATA'
  priorityRank: number
  currentAvailableStock: number
  expectedStockAtArrival: number
  runwayDays: number | null
  leadTimeDays: number | null
  leadTimeStatus: string
  dailyAvgDemand: number
  safetyStock: number
  reorderPoint: number
  targetMaxStock: number
  recommendedOrderQty: DecimalString
  /** Tiền — chỉ có khi có quyền GIA_VON_XEM. */
  donGiaDuKien?: Vnd | null
  estimatedOrderCost?: Vnd
  expectedDeliveryDate: LocalDate | null
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  supplierSelectionReason: string | null
  reason: string
  /**
   * S4: QUANTILE_ORDER_UP_TO = nhập tới mức theo phân vị (α theo ABC-XYZ); NEWSVENDOR = hàng tươi (hàng thừa coi như
   * hủy); BUFFER_DAYS = số ngày tồn an toàn (không có khoảng dự báo); KHONG_AP_DUNG = thiếu dữ liệu.
   */
  policy: 'QUANTILE_ORDER_UP_TO' | 'NEWSVENDOR' | 'BUFFER_DAYS' | 'KHONG_AP_DUNG'
  /** Nhóm ABC-XYZ (AX … CZ), null = chưa phân loại; nguồn: RSMART_HOA_DON / FORECAST_AI01 / CHUA_PHAN_LOAI. */
  abcXyz: string | null
  abcXyzSource: string
  /** Mức phục vụ α (nhập tới mức) hoặc tỷ lệ tới hạn CR (newsvendor), 0–1. */
  serviceLevel: number | null
  /** Chu kỳ đặt R (ngày): 7, hàng tươi 1, hoặc theo lịch giao của NCC. */
  reviewPeriodDays: number
  stockoutProbabilityBeforeArrival: number | null
  /** Số lần "khách hỏi mà hết hàng" 7 ngày qua (envelope ≥ 1.6; bản cũ = 0). */
  khachHoi7Ngay: number
  /** Lãi gộp có thể mất nếu không nhập (thiếu kỳ vọng × biên) — chỉ có khi có quyền GIA_VON_XEM. */
  priorityScoreVnd?: Vnd
  /** Đơn vị NCC giao và số lượng theo đơn vị đó — chỉ khi khác đơn vị cơ bản. */
  donViNhap: string | null
  soLuongTheoDonViNhap: DecimalString | null
  /** Gộp từ 2 mã cũ của cùng một mặt hàng (seed đã gộp hàng trùng) → giữ đề xuất ưu tiên cao hơn. */
  gopTuMaCu: string[]
  phanHoi: AiPhanHoi | null
}

export interface AiDeXuatNhapNhom {
  maNhaCungCap: string | null
  tenNhaCungCap: string
  dangHopTac: boolean
  records: AiDeXuatNhap[]
  tongTien?: Vnd
  /** Σ lãi gộp có thể mất của các dòng chờ duyệt (S4 — xếp NCC theo rủi ro × biên; chỉ khi có quyền GIA_VON_XEM). */
  tongLaiGopCoTheMat?: Vnd
}

/** S5: lô cận hạn 1–7 ngày / giờ vàng cuối ngày (lô, theo khung giờ) / tồn chậm – tồn đọng (cả mặt hàng). */
export type AiLoaiDeXuatGiamGia = 'NEAR_EXPIRY' | 'GOLDEN_HOUR' | 'SLOW_MOVING'

export interface AiDeXuatGiamGia {
  /** Khóa duyệt: mã lô (lô cận hạn, giờ vàng) hoặc mã hàng (tồn chậm). */
  maBanGhi: string
  recordType: AiLoaiDeXuatGiamGia
  maSKU: string | null
  tenSanPham: string
  /** null với tồn chậm (KM áp cho cả mặt hàng). */
  maLoHang: string | null
  hanSuDung: LocalDate | null
  daysUntilExpiry: number | null
  availableQuantity: number
  tonLoHienTai: DecimalString | null
  allocatedDemand: number
  inventoryPressureRatio: number
  originalPrice: Vnd
  giaBanHienTai: Vnd | null
  unitCost?: Vnd
  /** % (2 chữ số thập phân) — trần an toàn & mức AI đề xuất. */
  maxSafeDiscountPct: string
  proposedDiscountPct: string
  discountedPrice: Vnd
  effectiveGrossMarginPct?: string
  riskLevel: string
  status: string
  reason: string
  phanHoi: AiPhanHoi | null
  /** S5: EXPECTED_VALUE (tối ưu theo độ co giãn) / TARGET_RUNWAY (tồn chậm) / TRIAL (tồn đọng — thử) / HEURISTIC_IPR. */
  method: string
  elasticityUsed: number | null
  /** ELASTICITY_PRIOR_CONFIG (số tham khảo theo nhóm) / ELASTICITY_CATEGORY_INVOICE / ELASTICITY_INVOICE_SHRUNK. */
  elasticitySource: string | null
  /** LOW (số tham khảo) / MEDIUM / HIGH (đo trên hóa đơn của chính mặt hàng). */
  confidence: string
  expectedSellThrough: number | null
  expectedSellThroughNoDiscount: number | null
  expectedWasteUnits: number | null
  expectedWasteUnitsNoDiscount: number | null
  runwayDaysBefore: number | null
  runwayDaysAfter: number | null
  promoStart: LocalDate | null
  promoEnd: LocalDate | null
  /** Giờ vàng: khung giờ áp dụng (giờ VN). */
  khungGio: { tu: string; den: string } | null
  /** Tiền — chỉ có khi có quyền GIA_VON_XEM: thay đổi doanh thu thu hồi (lô) / lãi gộp (tồn chậm), vốn giải phóng. */
  expectedGrossProfitImpact?: Vnd | null
  freedCapitalVnd?: Vnd | null
}

/** Phương pháp dự báo AI-01 (Phase 6 · S3). Mặc định trung bình 14 ngày — chủ dự án chốt 17/11/2026. */
export type PhuongPhapDuBao = 'BASELINE_MA14' | 'MA14_THEO_THU' | 'TSB' | 'LGBM_V4' | 'LGBM_TSB' | 'TB_CO_VE'
export const PHUONG_PHAP_DU_BAO: readonly PhuongPhapDuBao[] = [
  'BASELINE_MA14',
  'MA14_THEO_THU',
  'TSB',
  'LGBM_V4',
  'LGBM_TSB',
  'TB_CO_VE',
]

/** PUT /cau-hinh/phuong-phap-du-bao — khác BASELINE_MA14 chỉ bật được khi đạt điều kiện trên bảng điểm AI-01. */
export interface PhuongPhapDuBaoBody {
  phuongPhapDuBao: PhuongPhapDuBao
}

/** Bảng điểm phương pháp trên hóa đơn thật (AI-01 summary.methodScoreboard) — gate CLAUDE.md §16.3. */
export interface AiBangDiem {
  soTuan: number
  dieuKien: {
    soTuanToiThieu: number
    tyLeWapeToiDa: number
    lechToiDaPhanTram: number
    doPhuP90: [number, number]
  }
  phuongPhap: Array<{
    ma: PhuongPhapDuBao
    ten: string
    wape: number | null
    lechPhanTram: number | null
    doPhuP90: number | null
    tyLeSoVoiTb14: number | null
    datDieuKien: boolean
    lyDo: string[]
  }>
  datDieuKien: PhuongPhapDuBao[]
}

export interface AiDuBaoMatHang {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  /** Dự kiến bán 7 ngày tới (đơn vị cơ bản). */
  duBao7Ngay: number
  /** Đã bán 7 ngày gần nhất (theo lịch sử AI dùng); null nếu không có lịch sử. */
  daBan7Ngay: number | null
  doanhThu7Ngay: Vnd
  /** Có thể bán hiện tại (đơn vị cơ bản). */
  coTheBan: DecimalString | null
  /** Có thể bán < dự kiến bán 7 ngày → có thể thiếu hàng. */
  coTheThieu: boolean
}
export interface AiDuBaoNhom {
  maDanhMuc: string
  tenDanhMuc: string
  soMatHang: number
  doanhThu7Ngay: Vnd
  /** Doanh thu (giá bán hiện tại × số đã bán) 7 ngày gần nhất; null nếu không có lịch sử. */
  doanhThu7NgayQua: Vnd | null
  /** Tăng / giảm so với 7 ngày qua (%); null nếu không so được. */
  thayDoiPct: number | null
  /** Ảnh hưởng mùa vụ / lễ tết / thời tiết trung bình trong 7 ngày (%); null nếu AI chưa tính. */
  muaVuPct: number | null
  soMatHangCoTheThieu: number
  /** Mặt hàng bán nhiều nhất (theo doanh thu dự kiến), tối đa 10. */
  matHang: AiDuBaoMatHang[]
}

export interface AiDuBao {
  meta: AiEnvelopeMeta
  /** Lịch sử 28 ngày: HOA_DON = hóa đơn trong DB (AI-01 chạy trên hóa đơn thật — Phase 6 · S2); MO_PHONG = dữ liệu huấn luyện mô phỏng. */
  /** KHOI_DONG (S8): lịch sử khởi động — mô phỏng gần đây trước ngày mở bán + hóa đơn thật. */
  nguonLichSu: 'HOA_DON' | 'MO_PHONG' | 'KHOI_DONG'
  /** Phương pháp dự báo chính (BASELINE_MA14 mặc định trên hóa đơn thật; LGBM_V4 trên dữ liệu mô phỏng). */
  phuongPhap: string
  phuongPhapTen: string
  /** Bảng điểm phương pháp — chỉ có khi AI-01 chạy trên hóa đơn thật. */
  bangDiem: AiBangDiem | null
  cuaHang: Array<{ ngay: LocalDate; expectedUnits: number }>
  lichSuCuaHang: Array<{ ngay: LocalDate; soLuong: number }>
  /** Dự báo 7 ngày tới gộp theo nhóm hàng cấp 1 (20/11/2026 — chủ dự án: dễ nắm bắt hơn từng mặt hàng). */
  nhom: AiDuBaoNhom[]
  sku: {
    maSKU: string
    tenSanPham: string
    donVi: DonViHienThi | null
    lichSu: Array<{ ngay: LocalDate; soLuong: number }>
    duBao: Array<{
      ngay: LocalDate
      expectedUnits: number
      operationalUnits: number
      /** Dự báo của mô hình LightGBM (chỉ để so) khi dự báo chính là baseline; null nếu không có. */
      modelExpectedUnits: number | null
      /** Mức cao (P90) — 90% khả năng bán không vượt; null với kết quả AI cũ chưa có khoảng dự báo. */
      p90: number | null
    }>
  } | null
}

export interface AiHieuQuaKm {
  maBanGhi: string
  promotionId: string
  promotionName: string
  /** true = KM có trong cửa hàng (Nhóm A); false = kịch bản giả định của AI (Nhóm B). */
  coTrongCuaHang: boolean
  scenarioType: string
  startDate: LocalDate
  endDate: LocalDate
  durationDays: number
  salesUpliftPct: number | null
  gpUpliftPct: number | null
  incrementalSalesUnits: number | null
  incrementalGrossProfit: number | null
  postPromoDipPct: number | null
  sellThroughRate: number | null
  growthTier: string | null
  financialSafety: string
  outcomeStatus: string
  confidenceLevel: string
  duringRevenue: number | null
  baselineRevenue: number | null
  evaluationNotes: string[]
  /**
   * S5: số liệu nền phản thực (dự báo AI-01 lập từ ngày trước KM) và lãi ròng tăng thêm = lãi tăng thêm − ăn mòn hàng
   * cùng nhóm − kéo cầu sớm 14 ngày sau − hàng tặng, kèm khoảng tin cậy 95% từ các cửa sổ không KM.
   */
  baselineMethod: string | null
  counterfactualUnits: number | null
  incrementalGrossProfitCf: number | null
  cannibalizationGrossProfit: number | null
  pullForwardGrossProfit: number | null
  giftCost: number | null
  netIncrementalGrossProfit: number | null
  netCiLow: number | null
  netCiHigh: number | null
  placeboWindows: number
  /** CI95_PLACEBO / KHONG_DU_CUA_SO_PLACEBO / KHONG_AP_DUNG. */
  conclusionBasis: string | null
}

export interface AiSanPham {
  duBao: AiDuBao['sku']
  duBaoMeta: AiEnvelopeMeta | null
  duBaoNguonLichSu: AiDuBao['nguonLichSu'] | null
  duBaoPhuongPhap: string | null
  canhBao: AiCanhBaoTonKho | null
  canhBaoMeta: AiEnvelopeMeta | null
  deXuatNhap: AiDeXuatNhap | null
  deXuatNhapMeta: AiEnvelopeMeta | null
  deXuatGiamGia: AiDeXuatGiamGia[]
}

export interface DuyetNhapBody {
  generatedAt: IsoInstant
  chiTiet: Array<{ maBanGhi: string; soLuong: DecimalString }>
  ghiChu: string | null
}
export interface DuyetNhapKetQua {
  donNhap: Array<{ maDatHangNhap: string; maNhaCungCap: string; soDong: number }>
}
export interface DuyetGiamGiaBody {
  generatedAt: IsoInstant
  maBanGhi: string
  phanTramGiam: DecimalString
}
export interface TuChoiBody {
  generatedAt: IsoInstant
  maBanGhi: string[]
  lyDo: string
}

// ---------- Báo cáo & Tổng quan ----------
export interface KpiNgay {
  ngay: LocalDate
  soDon: number
  doanhThu: Vnd
  traHang: Vnd
  doanhThuThuan: Vnd
  /** Chỉ có khi có quyền BAO_CAO_LOI_NHUAN. */
  laiGop?: Vnd
}

export interface DoanhThuNgay {
  ngay: LocalDate
  doanhThu: Vnd
  /** Ngày trước khởi tạo hệ thống: số liệu MÔ PHỎNG (không có hóa đơn). */
  moPhong: boolean
}

export interface TongQuan {
  homNay: KpiNgay
  homQua: KpiNgay
  doanhThu30Ngay: DoanhThuNgay[]
  top7Ngay: Array<{
    maSKU: string
    tenSanPham: string
    soLuong: DecimalString
    tenDonVi: string
    doanhThu: Vnd
  }>
  top7NgayCoMoPhong: boolean
  canhBao: {
    soHetHang: number
    hetHang: Array<{ maSKU: string; tenSanPham: string }>
    soLoSapHetHan: number
    sapHetHan: Array<{
      maLoHang: string
      maSKU: string
      tenSanPham: string
      hanSuDung: LocalDate
      soLuongTon: DecimalString
    }>
    soLoHetHanChoHuy: number
  }
  /** Khách hỏi mà hết hàng hôm nay (Nhu_cau_bi_mat): số lần + 5 mặt hàng / mô tả bị hỏi nhiều nhất. */
  khachHoiHetHang: { homNay: number; top: Array<{ maSKU: string | null; ten: string; soLan: number }> }
  ai: AiTongQuan | null
}

export interface CuoiNgay {
  ngay: LocalDate
  kpi: KpiNgay
  soHoaDonHuy: number
  theoPhuongThuc: Record<PhuongThucThanhToan, Vnd>
  theoCa: Array<{
    maCa: string
    tenNguoiDung: string
    trangThai: 'DANG_MO' | 'DA_DONG'
    soHoaDon: number
    doanhThu: Vnd
    tienMatThu: Vnd
    tienMatChi: Vnd
    chenhLech: Vnd | null
  }>
  theoNhanVien: Array<{ maNguoiDung: string; tenNguoiDung: string; soHoaDon: number; doanhThu: Vnd }>
  hangBan: Array<{
    maSKU: string
    tenSanPham: string
    tenDonVi: string
    soLuong: DecimalString
    doanhThu: Vnd
    laiGop?: Vnd
  }>
  thuChi: Array<{ nhomThuChi: NhomThuChi; loaiPhieu: 'THU' | 'CHI'; soPhieu: number; soTien: Vnd }>
}

export interface BaoCaoBanHangDong {
  ky: string
  tuNgay: LocalDate
  denNgay: LocalDate
  /** null khi kỳ chỉ có số liệu mô phỏng (không có hóa đơn). */
  soDon: number | null
  doanhThu: Vnd
  traHang: Vnd
  doanhThuThuan: Vnd
  laiGop?: Vnd
  coMoPhong: boolean
}
export interface BaoCaoBanHang {
  nhom: 'ngay' | 'tuan' | 'thang'
  dong: BaoCaoBanHangDong[]
  tongHop: Omit<BaoCaoBanHangDong, 'ky' | 'tuNgay' | 'denNgay'>
}

export interface BaoCaoHangHoaDong {
  maSKU: string
  tenSanPham: string
  tenDanhMuc: string
  tenDonVi: string
  soLuong: DecimalString
  doanhThu: Vnd
  giaVon?: Vnd
  laiGop?: Vnd
  /** % biên lãi gộp, 1 chữ số thập phân. */
  bienLai?: string
  coMoPhong: boolean
}
export interface BaoCaoHangHoaMeta extends ListMeta {
  tongHop: { soLuongMatHang: number; doanhThu: Vnd; giaVon?: Vnd; laiGop?: Vnd; coMoPhong: boolean }
}
export const BAO_CAO_HANG_HOA_ORDER = ['doanhThu', 'soLuong', 'laiGop'] as const

export interface XuatNhapTonDong {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  tonDauKy: DecimalString
  nhap: DecimalString
  xuatBan: DecimalString
  khachTra: DecimalString
  traNcc: DecimalString
  xuatHuy: DecimalString
  kiemKho: DecimalString
  tonCuoiKy: DecimalString
  /** Giá trị theo giá vốn — chỉ có khi có quyền GIA_VON_XEM. */
  giaTriDauKy?: Vnd
  giaTriNhap?: Vnd
  giaTriXuat?: Vnd
  giaTriCuoiKy?: Vnd
}
export interface XuatNhapTonMeta extends ListMeta {
  tongHop: { giaTriDauKy?: Vnd; giaTriNhap?: Vnd; giaTriXuat?: Vnd; giaTriCuoiKy?: Vnd; soMatHang: number }
}

export interface BaoCaoHanSuDung {
  nhom: Array<{
    ma: 'HET_HAN' | 'DUOI_3_NGAY' | 'TU_4_DEN_7' | 'TU_8_DEN_30' | 'TREN_30' | 'KHONG_THEO_DOI'
    nhan: string
    soLo: number
    soLuongTon: DecimalString
    giaTri?: Vnd
  }>
}

// ---------- Thiết lập ----------
export interface CuaHangBody {
  tenCuaHang: string
  diaChi: string | null
  tinhThanh: string | null
  soDienThoai: string | null
  maSoThue: string | null
  hoatDong24h: boolean
  gioMoCua: string | null
  gioDongCua: string | null
  /** Tài khoản nhận chuyển khoản cho VietQR động; vắng = giữ nguyên, null = bỏ. */
  taiKhoanNhanTien?: CuaHang['taiKhoanNhanTien']
}

export interface CauHinhBody {
  quyTacGiamGia: CauHinh['quyTacGiamGia']
  tonKho: Pick<CauHinh['tonKho'], 'soNgayCanhBaoHetHan' | 'soNgayNgungBanTruocHSD'>
  ai: CauHinh['ai']
}

export interface NguoiDung {
  maNguoiDung: string
  tenDangNhap: string
  hoTen: string
  maVaiTro: string
  tenVaiTro: string
  soDienThoai: string | null
  trangThai: 'CHO_KICH_HOAT' | 'HOAT_DONG' | 'KHOA'
  lanDangNhapCuoi: IsoInstant | null
  ngayTao: IsoInstant
}
export interface NguoiDungBody {
  tenDangNhap: string
  hoTen: string
  maVaiTro: string
  soDienThoai: string | null
  trangThai: 'CHO_KICH_HOAT' | 'HOAT_DONG' | 'KHOA'
}

export interface ThuongHieuBody {
  tenThuongHieu: string
  laNhanHangRieng: boolean
}

// ---------------------------------------------------------------- Khách hỏi mà hết hàng (Nhu_cau_bi_mat, 18/11/2026)
/** Ghi một lần khách hỏi mua mà không có (đủ) hàng: mặt hàng đang có (`maSKU`) HOẶC hàng chưa kinh doanh (`moTaHangHoa`). */
export interface NhuCauBiMatBody {
  maSKU: string | null
  moTaHangHoa: string | null
  /** Số lượng khách cần, theo đơn vị cơ bản của mặt hàng; null = không hỏi số lượng. */
  soLuongUocTinh: DecimalString | null
}

export interface NhuCauBiMat {
  id: string
  maSKU: string | null
  tenSanPham: string | null
  tenDonVi: string | null
  moTaHangHoa: string | null
  soLuongUocTinh: DecimalString | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  maNguoiDung: string
  tenNguoiDung: string
  maCa: string | null
  /** true = cùng người vừa ghi cùng mặt hàng trong 60 giây (bấm lặp) — trả lại lần ghi trước, không ghi thêm. */
  trung: boolean
}

export interface KhachHoiMatHang {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  soLan: number
  /** Số ngày khác nhau có khách hỏi trong khoảng. */
  soNgay: number
  /** Tổng số lượng khách cần (chỉ các lần có ghi số lượng). */
  soLuongUocTinh: DecimalString
  lanCuoi: IsoInstant
  /** Có thể bán lúc xem báo cáo (FEFO, trừ giữ chỗ / hết hạn). */
  soLuongCoTheBan: DecimalString
}

export interface BaoCaoKhachHoi {
  tuNgay: LocalDate
  denNgay: LocalDate
  tongLan: number
  theoMatHang: KhachHoiMatHang[]
  hangChuaKinhDoanh: Array<{ moTa: string; soLan: number; lanCuoi: IsoInstant }>
  /** 200 lần ghi gần nhất trong khoảng. */
  ganDay: NhuCauBiMat[]
}

// ---------------------------------------------------------------- Theo dõi chạy thử (Phase 7, DMC-25)
export interface MucTieuChayThu {
  /** Thời gian bán 5 món (trung vị, giây) tối đa. */
  giayBan5Mon: number
  /** Lệch tồn khi kiểm kê tối đa (% giá trị hàng được kiểm). */
  lechTonToiDaPhanTram: number
  /** Tỷ lệ mặt hàng đang bán có giao dịch tối thiểu (%). */
  tyLeMatHangCoGiaoDichPhanTram: number
  soNgayBanThatToiThieu: number
}

export const MUC_TIEU_CHAY_THU_MAC_DINH: MucTieuChayThu = {
  giayBan5Mon: 30,
  lechTonToiDaPhanTram: 2,
  tyLeMatHangCoGiaoDichPhanTram: 70,
  soNgayBanThatToiThieu: 14,
}

export type ChiTieuChayThuMa =
  | 'THOI_GIAN_BAN'
  | 'LECH_TON'
  | 'MAT_HANG_CO_GIAO_DICH'
  | 'SO_NGAY_BAN_THAT'
  | 'HANG_HUY'
  | 'KHACH_HOI_HET_HANG'
  | 'DUYET_DE_XUAT_AI'

/** DAT / CHUA_DAT: có mục tiêu; THEO_DOI: chỉ theo dõi (chưa có mốc so); CHUA_CO_DU_LIEU. */
export type KetQuaChiTieu = 'DAT' | 'CHUA_DAT' | 'THEO_DOI' | 'CHUA_CO_DU_LIEU'

export interface ChiTieuChayThu {
  ma: ChiTieuChayThuMa
  ten: string
  /** Giá trị hiển thị sẵn (VD "24 giây", "1,3%"). */
  giaTri: string | null
  /** Mục tiêu hiển thị sẵn (VD "≤ 30 giây"); null = chỉ theo dõi. */
  mucTieu: string | null
  ketQua: KetQuaChiTieu
  ghiChu: string
}

export interface TuanChayThu {
  /** Thứ Hai đầu tuần (giờ VN). */
  tu: LocalDate
  den: LocalDate
  soHoaDon: number
  /** Hóa đơn có đo thời gian (≤ 30 phút). */
  soHoaDonCoDo: number
  giayMoiHoaDonTrungVi: number | null
  /** Ước tính 5 món = trung vị giây/món × 5. */
  giay5MonUocTinh: number | null
  soPhieuKiemKho: number
  lechTonPhanTram: number | null
  soPhieuHuy: number
  /** Chỉ khi xem được giá vốn. */
  giaTriHuy?: Vnd
  khachHoiHetHang: number
  deXuatDuyet: number
  deXuatSua: number
  deXuatTuChoi: number
}

export interface BaoCaoChayThu {
  /** Ngày có hóa đơn thật đầu tiên (giờ VN); null = chưa bán. */
  batDau: LocalDate | null
  homNay: LocalDate
  soNgayBanThat: number
  /** Ngày có hóa đơn trong khoảng từ batDau tới hôm nay. */
  soNgayCoBan: number
  mucTieu: MucTieuChayThu
  chiTieu: ChiTieuChayThu[]
  /** Tối đa 8 tuần gần nhất, mới nhất trước. */
  theoTuan: TuanChayThu[]
  lyDoTuChoiAi: Array<{ lyDo: string; soLan: number }>
  /** Tiến độ chuẩn bị mở bán (tồn đầu kỳ, giá đã xác minh, mã vạch thật) trên mặt hàng đang kinh doanh. */
  chuanBi: ChuanBiMoBan
  /** Tiến độ tới 90 ngày hóa đơn thật (điều kiện huấn luyện lại AI-01 — CLAUDE.md §16.3). */
  ngayToiHuanLuyenAi: number
}

// ---------------------------------------------------------------- Mã vạch thật & giá bán từ file (Phase 7, 18/11/2026)
/** Một dòng file: mã hàng + mã vạch thật (một hoặc nhiều, cách nhau bởi , ; hoặc khoảng trắng) và/hoặc giá bán. */
export interface MaVachGiaDong {
  maHang: string
  /** Đơn vị của giá bán (mã hoặc tên); null = đơn vị cơ bản. */
  maDonVi: string | null
  maVach: string | null
  giaBan: number | null
}

export interface MaVachGiaDongKetQua {
  /** Thứ tự dòng trong danh sách gửi lên (0…). */
  dong: number
  maSKU: string | null
  tenSanPham: string | null
  maDonVi: string | null
  /** Mã vạch sẽ thêm (đã bỏ mã trùng chính mặt hàng này). */
  maVachThem: string[]
  giaCu: number | null
  giaMoi: number | null
  /** Lỗi theo field: maHang, maDonVi, maVach, giaBan. */
  loi: Record<string, string>
}

export interface MaVachGiaKetQua {
  soMatHang: number
  soMaVachThem: number
  soGiaDoi: number
  /** Mặt hàng có giá được xác nhận (kể cả giá không đổi) → giaDaXacMinh = true. */
  soGiaXacMinh: number
}

export interface ChuanBiMoBan {
  soMatHangDangBan: number
  coTon: number
  daXacMinhGia: number
  /** Có mã vạch phụ (mã in trên bao bì) hoặc mã PLU (hàng cân). */
  coMaVachThat: number
  /** Mặt hàng còn thiếu ít nhất một mục (theo nhóm hàng, tên). */
  conThieu: Array<{
    maSKU: string
    tenSanPham: string
    nhomHang: string
    maDonVi: string
    theoDoiHanSuDung: boolean
    giaBan: number
    thieuTon: boolean
    thieuGia: boolean
    thieuMaVach: boolean
  }>
}
