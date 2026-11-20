/**
 * Bộ màu thương hiệu RSMart — NGUỒN DUY NHẤT (đã duyệt 13/11/2026: trắng chủ đạo + xanh lá + cam).
 * Mọi cặp chữ/nền dùng cho chữ đều đạt WCAG AA ≥ 4.5:1 (kiểm bằng test src/app/contrast.test.ts).
 */
export const BRAND = {
  // Xanh lá — màu chính: nút chính, menu đang chọn, link, trạng thái tốt
  green: '#15803D',
  greenHover: '#166534',
  greenActive: '#14532D',
  greenBg: '#F0FDF4',
  greenBgStrong: '#DCFCE7',
  greenBorder: '#BBF7D0',
  // Cam — điểm nhấn: nút "Bán hàng", khuyến mại, sắp hết hạn
  orange: '#C2410C',
  orangeHover: '#9A3412',
  orangeActive: '#7C2D12',
  orangeBright: '#F97316', // chỉ dùng cho viền/icon/chấm trang trí — KHÔNG đặt chữ trắng lên
  orangeBg: '#FFF7ED',
  orangeBorder: '#FED7AA',
  // Đỏ — hết hạn, lỗi
  red: '#B91C1C',
  redBg: '#FEF2F2',
  redBorder: '#FECACA',
  // Thông tin
  info: '#1D4ED8',
  // Trung tính
  text: '#1F2937',
  textSecondary: '#646C7A', // ≥ 4.8:1 trên mọi nền đang dùng (#6B7280 chỉ đạt 4.47 trên nền trang)
  neutralText: '#4B5563',
  neutralBg: '#F3F4F6',
  border: '#D1D5DB',
  borderSecondary: '#E5E7EB',
  bgLayout: '#F5F6F7',
  surface: '#FFFFFF',
  tableHeaderBg: '#F9FAFB',
  // Biểu đồ: số thật = green; số mô phỏng / dự báo = chartAlt (+ vân chéo khi là mô phỏng).
  // Cặp green ↔ chartAlt đã qua validator của skill dataviz (CVD ΔE 23, tritan 7,5 → bắt buộc mã hóa phụ: vân + chú giải).
  chartAlt: '#2A78D6',
  chartGrid: '#E5E7EB',
} as const

export type BrandColor = keyof typeof BRAND

/** Các cặp chữ/nền thực sự được dùng để hiển thị chữ (kiểm tương phản tự động). */
export const TEXT_PAIRS: ReadonlyArray<{ name: string; fg: string; bg: string }> = [
  { name: 'Chữ thường trên nền trắng', fg: BRAND.text, bg: BRAND.surface },
  { name: 'Chữ phụ trên nền trắng', fg: BRAND.textSecondary, bg: BRAND.surface },
  { name: 'Chữ phụ trên nền trang', fg: BRAND.textSecondary, bg: BRAND.bgLayout },
  { name: 'Chữ phụ trên đầu bảng', fg: BRAND.textSecondary, bg: BRAND.tableHeaderBg },
  { name: 'Chữ phụ trên dòng đang chọn', fg: BRAND.textSecondary, bg: BRAND.greenBg },
  { name: 'Link trên dòng đang chọn + rê chuột', fg: BRAND.green, bg: BRAND.greenBgStrong },
  { name: 'Chữ phụ trên dòng đang chọn + rê chuột', fg: BRAND.textSecondary, bg: BRAND.greenBgStrong },
  { name: 'Chữ phụ trên nền xám nhạt', fg: BRAND.textSecondary, bg: BRAND.neutralBg },
  { name: 'Chữ trắng trên nút xanh', fg: BRAND.surface, bg: BRAND.green },
  { name: 'Chữ trắng trên nút xanh (hover)', fg: BRAND.surface, bg: BRAND.greenHover },
  { name: 'Chữ trắng trên nút cam "Bán hàng"', fg: BRAND.surface, bg: BRAND.orange },
  { name: 'Chữ trắng trên nút cam (hover)', fg: BRAND.surface, bg: BRAND.orangeHover },
  { name: 'Chữ trắng trên nút đỏ', fg: BRAND.surface, bg: BRAND.red },
  { name: 'Link xanh trên nền trắng', fg: BRAND.green, bg: BRAND.surface },
  { name: 'Nhãn "Còn hạn"', fg: BRAND.green, bg: BRAND.greenBg },
  { name: 'Nhãn "Sắp hết hạn"', fg: BRAND.orange, bg: BRAND.orangeBg },
  { name: 'Nhãn "Hết hạn"', fg: BRAND.red, bg: BRAND.redBg },
  { name: 'Nhãn trung tính', fg: BRAND.neutralText, bg: BRAND.neutralBg },
  { name: 'Chữ thường trên đầu bảng', fg: BRAND.text, bg: BRAND.tableHeaderBg },
  { name: 'Chữ thường trên dòng đang chọn', fg: BRAND.text, bg: BRAND.greenBg },
  { name: 'Chữ trắng trên nền thông tin', fg: BRAND.surface, bg: BRAND.info },
]
