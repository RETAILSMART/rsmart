/** Nhãn tiếng Việt cho các mã liệt kê của API (hiển thị). */
import type {
  DieuKienBaoQuan,
  LichSuGiaDong,
  LoaiGiaoDichKho,
  PhuongThucThanhToan,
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
  HUY_PHIEU_NHAP: 'Hủy phiếu nhập',
  DIEU_CHINH: 'Điều chỉnh',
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
