/**
 * Số điện thoại Việt Nam — luật DÙNG CHUNG cho form giao diện và máy chủ (khớp pattern của schema MongoDB, DMC-20):
 * - `DI_DONG` (khách hàng — SĐT là khóa tìm khách ở POS): 10 chữ số, bắt đầu 0.
 * - `LIEN_HE` (nhà cung cấp, cửa hàng, nhân viên): thêm số máy bàn 11 chữ số bắt đầu 02 (VD Đà Nẵng 0236 3888 999).
 * Khi nhập được phép có khoảng trắng / dấu chấm; lưu dạng chỉ chữ số.
 */
export type LoaiSoDienThoai = 'DI_DONG' | 'LIEN_HE'

const PATTERN: Record<LoaiSoDienThoai, RegExp> = {
  DI_DONG: /^0\d{9}$/,
  LIEN_HE: /^(0\d{9}|02\d{9})$/,
}

const MESSAGE: Record<LoaiSoDienThoai, string> = {
  DI_DONG: 'SĐT gồm 10 chữ số, bắt đầu bằng 0',
  LIEN_HE: 'SĐT di động 10 số, hoặc máy bàn 11 số bắt đầu 02',
}

/** Bỏ khoảng trắng / dấu chấm; chuỗi rỗng → null. */
export function normalizePhone(raw: string | null | undefined): string | null {
  const t = raw?.replace(/[\s.]/g, '') ?? ''
  return t ? t : null
}

/** Lỗi của một SĐT ĐÃ chuẩn hóa (null = hợp lệ). */
export function phoneError(sdt: string, loai: LoaiSoDienThoai): string | null {
  return PATTERN[loai].test(sdt) ? null : MESSAGE[loai]
}
