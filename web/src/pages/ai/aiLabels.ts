import type { AiDeXuatNhap, AiMucCanhBao } from '../../api/types.ts'
import type { BrandTone } from '../../components/BrandTag.tsx'

/** Nhãn tiếng Việt cho mã trạng thái trong envelope AI (giữ mã gốc ở tooltip/CSV để đối chiếu). */
export const MUC_CANH_BAO: Record<AiMucCanhBao, { label: string; tone: BrandTone }> = {
  OUT_OF_STOCK: { label: 'Hết hàng', tone: 'red' },
  STOCKOUT_RISK: { label: 'Nguy cơ hết hàng', tone: 'orange' },
  LOW_STOCK: { label: 'Tồn thấp', tone: 'orange' },
  NORMAL: { label: 'Bình thường', tone: 'green' },
  INSUFFICIENT_DATA: { label: 'Thiếu dữ liệu', tone: 'neutral' },
}

export const UU_TIEN_NHAP: Record<AiDeXuatNhap['priority'], { label: string; tone: BrandTone }> = {
  URGENT_REORDER: { label: 'Nhập gấp', tone: 'red' },
  REORDER_NOW: { label: 'Nhập ngay', tone: 'orange' },
  REORDER_SOON: { label: 'Sắp cần nhập', tone: 'orange' },
  NO_REORDER: { label: 'Chưa cần nhập', tone: 'neutral' },
  OVERSTOCK_RISK: { label: 'Nguy cơ tồn đọng', tone: 'neutral' },
  INSUFFICIENT_DATA: { label: 'Thiếu dữ liệu', tone: 'neutral' },
}

export const TRANG_THAI_NHAP: Record<AiDeXuatNhap['status'], string> = {
  RECOMMENDED: 'Đề xuất',
  REQUIRES_MANAGER_REVIEW: 'Cần quản lý xem',
  NO_ORDER_NEEDED: 'Không cần đặt',
  INSUFFICIENT_DATA: 'Thiếu dữ liệu',
}

export const LEAD_TIME_STATUS: Record<string, string> = {
  ESTIMATED: 'ước lượng',
  MEASURED: 'đo được',
  CONTRACTED: 'theo hợp đồng',
  UNKNOWN: 'chưa rõ',
}

export const RUI_RO: Record<string, { label: string; tone: BrandTone }> = {
  LOW: { label: 'Thấp', tone: 'green' },
  MEDIUM: { label: 'Trung bình', tone: 'orange' },
  HIGH: { label: 'Cao', tone: 'red' },
  CRITICAL: { label: 'Rất cao', tone: 'red' },
}

export const KET_QUA_KM: Record<string, { label: string; tone: BrandTone }> = {
  HIGHLY_EFFECTIVE: { label: 'Rất hiệu quả', tone: 'green' },
  MODERATELY_EFFECTIVE: { label: 'Hiệu quả vừa', tone: 'green' },
  LOW_EFFECTIVE: { label: 'Hiệu quả thấp', tone: 'orange' },
  MIXED_RESULT: { label: 'Kết quả lẫn lộn', tone: 'orange' },
  INEFFECTIVE: { label: 'Không hiệu quả', tone: 'red' },
  CLEARANCE_SUCCESS: { label: 'Xả hàng thành công', tone: 'green' },
  FINANCIAL_SAFETY_VIOLATION: { label: 'Vi phạm an toàn tài chính', tone: 'red' },
  INSUFFICIENT_BASELINE: { label: 'Thiếu số liệu nền', tone: 'neutral' },
  INCONCLUSIVE: { label: 'Chưa kết luận được', tone: 'neutral' },
}

export const TANG_TRUONG: Record<string, string> = {
  STRONG_GROWTH: 'Tăng mạnh',
  TARGET_MET: 'Đạt mục tiêu',
  LOW_GROWTH: 'Tăng ít',
  NEGLIGIBLE_GROWTH: 'Gần như không tăng',
  UNDEFINED: 'Không xác định',
}

export const AN_TOAN_TAI_CHINH: Record<string, { label: string; tone: BrandTone }> = {
  SAFE: { label: 'An toàn', tone: 'green' },
  CRITICAL_DOUBLE_VIOLATION: { label: 'Vi phạm trần giảm & sàn biên', tone: 'red' },
}

export const labelOr = <T extends { label: string }>(
  map: Record<string, T>,
  code: string,
  fallback: NoInfer<T>,
): T => map[code] ?? { ...fallback, label: code }
