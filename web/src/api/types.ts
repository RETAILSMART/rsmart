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
export interface ListResponse<T> {
  data: T[]
  meta: ListMeta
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
 * KHÔNG chứa giá vốn — giá vốn là dữ liệu nhạy cảm, chỉ trả cho vai trò có quyền GIA_VON_XEM (Phase 1).
 */
export interface SanPhamListItem extends Omit<SanPham, 'giaVonThamKhao' | 'donViQuyDoi'> {
  tenDanhMuc: string
  tenDanhMucCha: string | null
  tenThuongHieu: string | null
  donVi: DonViHienThi
  donViQuyDoi: Array<DonViQuyDoi & { tenDonVi: string }>
  /** Tồn vật lý hiện tại (đơn vị cơ bản). */
  soLuongTon: DecimalString
  /** HSD sớm nhất trong các lô còn tồn (kể cả lô đã hết hạn chờ xuất hủy); null nếu không có lô theo dõi HSD. */
  hsdSomNhat: LocalDate | null
}

export interface SanPhamListParams extends ListParams {
  /** Tìm theo tên (không dấu), mã hàng, mã cũ, mã vạch. */
  q?: string
}
