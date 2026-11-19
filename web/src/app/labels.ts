/** Nhãn tiếng Việt cho các mã liệt kê của API (hiển thị). */
import type {
  HinhThucKhuyenMai,
  NguonLeadTime,
  NhomThuChi,
  TinhTrangKhuyenMai,
  DieuKienBaoQuan,
  LichSuGiaDong,
  LoaiGiaoDichKho,
  PhieuNhapTomTat,
  PhuongThucThanhToan,
  Quyen,
  SanPham,
} from '../api/types.ts'

export const LOAI_GIAO_DICH_LABEL: Record<LoaiGiaoDichKho, string> = {
  TON_DAU_KY: 'Tồn đầu kỳ',
  NHAP_HANG: 'Nhập hàng',
  BAN_HANG: 'Bán hàng',
  TRA_HANG: 'Khách trả hàng',
  TRA_HANG_NHAP: 'Trả hàng nhập',
  KIEM_KHO: 'Kiểm kho',
  XUAT_HUY: 'Xuất hủy',
  HUY_HOA_DON: 'Hủy hóa đơn',
  HUY_TRA_HANG: 'Hủy phiếu trả hàng',
  DIEU_CHINH: 'Điều chỉnh',
}

/** Loại phiếu nhập (KIEM_KE_THUA — DMC-02: sinh khi cân bằng kho cho phần đếm vượt số đã nhập của lô). */
export const LOAI_PHIEU_NHAP_LABEL: Record<PhieuNhapTomTat['loaiPhieu'], string> = {
  NHAP_MUA: 'Nhập mua',
  TON_DAU_KY: 'Tồn đầu kỳ',
  KIEM_KE_THUA: 'Kiểm kê thừa',
}

export const NGUON_GIA_LABEL: Record<LichSuGiaDong['nguon'], string> = {
  KHOI_TAO: 'Khởi tạo hệ thống',
  THU_CONG: 'Sửa giá thủ công',
  AI_03_DA_DUYET: 'Đề xuất AI-03 (đã duyệt)',
  IMPORT: 'Import',
}

export const BAO_QUAN_LABEL: Record<DieuKienBaoQuan, string> = {
  THUONG: 'Nhiệt độ thường',
  MAT: 'Ngăn mát',
  DONG_LANH: 'Đông lạnh',
}

export const LOAI_HANG_LABEL: Record<SanPham['loaiHang'], string> = {
  HANG_HOA: 'Hàng hóa',
  DICH_VU: 'Dịch vụ',
  COMBO: 'Combo',
}

export const PHUONG_THUC_LABEL: Record<PhuongThucThanhToan, string> = {
  TIEN_MAT: 'Tiền mặt',
  CHUYEN_KHOAN: 'Chuyển khoản',
  THE: 'Thẻ',
  VI_DIEN_TU: 'Ví điện tử',
}

export const NHOM_THU_CHI_LABEL: Record<NhomThuChi, string> = {
  BAN_HANG: 'Bán hàng',
  THU_NO_KHACH: 'Thu nợ khách',
  THU_KHAC: 'Thu khác',
  TRA_HANG_KHACH: 'Hoàn tiền khách trả hàng',
  NHAP_HANG: 'Trả tiền nhập hàng',
  TRA_NO_NCC: 'Trả nợ nhà cung cấp',
  NCC_HOAN_TIEN: 'NCC hoàn tiền',
  CHI_PHI_VAN_HANH: 'Chi phí vận hành',
  CHI_KHAC: 'Chi khác',
  CHENH_LECH_KET_CA: 'Chênh lệch kết ca',
  COC_DAT_HANG: 'Tiền cọc đặt hàng',
}

export const HINH_THUC_KM_LABEL: Record<HinhThucKhuyenMai, string> = {
  GIAM_GIA_HANG: 'Giảm giá hàng',
  GIAM_GIA_HOA_DON: 'Giảm giá hóa đơn',
  MUA_HANG_TANG_HANG: 'Mua hàng tặng hàng',
  GIA_THEO_SO_LUONG: 'Giá theo số lượng',
  TANG_DIEM: 'Tặng điểm',
}

export const TINH_TRANG_KM: Record<
  TinhTrangKhuyenMai,
  { label: string; tone: 'green' | 'orange' | 'red' | 'neutral' }
> = {
  NHAP: { label: 'Nháp', tone: 'neutral' },
  CHUA_BAT_DAU: { label: 'Sắp diễn ra', tone: 'orange' },
  DANG_CHAY: { label: 'Đang chạy', tone: 'green' },
  TAM_DUNG: { label: 'Tạm dừng', tone: 'orange' },
  HET_LUOT: { label: 'Hết lượt', tone: 'neutral' },
  DA_HET_HAN: { label: 'Hết hạn', tone: 'neutral' },
  KET_THUC: { label: 'Kết thúc', tone: 'neutral' },
}

export const NGUON_LEAD_TIME_LABEL: Record<NguonLeadTime, string> = {
  CONTRACTED: 'Theo hợp đồng',
  MEASURED: 'Đo từ phiếu nhập',
  ESTIMATED: 'Ước lượng',
  UNKNOWN: 'Chưa biết',
}

export const THU_LABEL = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const

/** Nhãn quyền theo nhóm chức năng — ma trận phân quyền (Thiết lập → Người dùng & phân quyền). */
export const QUYEN_NHOM: ReadonlyArray<{ nhom: string; quyen: ReadonlyArray<{ ma: Quyen; nhan: string }> }> =
  [
    {
      nhom: 'Hàng hóa & giá',
      quyen: [
        { ma: 'HANG_HOA_XEM', nhan: 'Xem hàng hóa' },
        { ma: 'HANG_HOA_SUA', nhan: 'Thêm/sửa hàng hóa' },
        { ma: 'GIA_VON_XEM', nhan: 'Xem giá vốn' },
        { ma: 'GIA_BAN_SUA', nhan: 'Sửa giá bán' },
      ],
    },
    {
      nhom: 'Bán hàng',
      quyen: [
        { ma: 'BAN_HANG', nhan: 'Bán hàng (POS)' },
        { ma: 'GIAM_GIA_DONG', nhan: 'Giảm giá dòng/hóa đơn' },
        { ma: 'GIAM_GIA_VUOT_NGUONG', nhan: 'Giảm giá vượt ngưỡng' },
        { ma: 'HOA_DON_HUY', nhan: 'Hủy hóa đơn' },
        { ma: 'TRA_HANG', nhan: 'Trả hàng' },
        { ma: 'KET_CA', nhan: 'Mở/kết ca' },
        { ma: 'KET_CA_DUYET', nhan: 'Duyệt chênh lệch kết ca' },
      ],
    },
    {
      nhom: 'Mua hàng & kho',
      quyen: [
        { ma: 'DAT_HANG_NHAP', nhan: 'Đặt hàng nhập' },
        { ma: 'NHAP_HANG', nhan: 'Nhập hàng' },
        { ma: 'TRA_HANG_NHAP', nhan: 'Trả hàng nhập' },
        { ma: 'KIEM_KHO', nhan: 'Kiểm kho' },
        { ma: 'XUAT_HUY', nhan: 'Xuất hủy' },
      ],
    },
    {
      nhom: 'Đối tác, khuyến mại, sổ quỹ',
      quyen: [
        { ma: 'KHACH_HANG_QUAN_LY', nhan: 'Quản lý khách hàng' },
        { ma: 'NHA_CUNG_CAP_QUAN_LY', nhan: 'Quản lý nhà cung cấp' },
        { ma: 'KHUYEN_MAI_QUAN_LY', nhan: 'Quản lý khuyến mại' },
        { ma: 'SO_QUY_XEM', nhan: 'Xem sổ quỹ' },
        { ma: 'SO_QUY_GHI', nhan: 'Lập phiếu thu/chi' },
      ],
    },
    {
      nhom: 'Báo cáo & AI',
      quyen: [
        { ma: 'BAO_CAO_XEM', nhan: 'Xem báo cáo' },
        { ma: 'BAO_CAO_LOI_NHUAN', nhan: 'Xem lợi nhuận' },
        { ma: 'AI_XEM', nhan: 'Xem đề xuất AI' },
        { ma: 'AI_DUYET', nhan: 'Duyệt/từ chối đề xuất AI' },
      ],
    },
    {
      nhom: 'Hệ thống',
      quyen: [
        { ma: 'CAU_HINH_SUA', nhan: 'Sửa cửa hàng & quy tắc kinh doanh' },
        { ma: 'NGUOI_DUNG_QUAN_LY', nhan: 'Quản lý người dùng' },
      ],
    },
  ]
