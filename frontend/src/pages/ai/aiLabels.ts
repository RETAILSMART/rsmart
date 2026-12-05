import type {
  AiDeXuatGiamGia,
  AiDeXuatNhap,
  AiLoaiCanhBaoPhu,
  AiMucCanhBao,
  PhuongPhapDuBao,
} from '../../api/types.ts'
import type { BrandTone } from '../../components/BrandTag.tsx'

/** AI-03 (S5): loại đề xuất giảm giá; tồn chậm "thử" (tồn đọng, không đo được cầu) tách nhãn riêng. */
export const LOAI_GIAM_GIA: Record<string, { label: string; tone: BrandTone }> = {
  NEAR_EXPIRY: { label: 'Cận hạn', tone: 'orange' },
  GOLDEN_HOUR: { label: 'Giờ vàng', tone: 'orange' },
  SLOW_MOVING: { label: 'Tồn chậm', tone: 'neutral' },
  DEAD_STOCK: { label: 'Tồn đọng — thử giảm', tone: 'neutral' },
}
export const loaiGiamGia = (r: Pick<AiDeXuatGiamGia, 'recordType' | 'method'>) =>
  r.recordType === 'SLOW_MOVING' && r.method === 'TRIAL' ? 'DEAD_STOCK' : r.recordType

export const NGUON_CO_GIAN: Record<string, string> = {
  ELASTICITY_PRIOR_CONFIG: 'số tham khảo theo nhóm hàng (chưa kiểm chứng)',
  ELASTICITY_CATEGORY_INVOICE: 'đo trên hóa đơn của nhóm hàng',
  ELASTICITY_INVOICE_SHRUNK: 'đo trên hóa đơn của mặt hàng',
}

export const DO_TIN_CAY: Record<string, string> = { LOW: 'thấp', MEDIUM: 'vừa', HIGH: 'cao' }

/** Tỷ lệ 0–1 → "30%". */
export const pct = (v: number) => `${Math.round(v * 100)}%`

/** Cảnh báo phụ AI-02 (Phase 6 · S4). */
export const CANH_BAO_PHU: Record<AiLoaiCanhBaoPhu, { label: string; tone: BrandTone }> = {
  NEAR_EXPIRY: { label: 'Lô sắp hết hạn', tone: 'orange' },
  DEAD_STOCK: { label: 'Không bán được 30 ngày', tone: 'neutral' },
  LEDGER_MISMATCH: { label: 'Lệch sổ kho', tone: 'red' },
}

/** Chính sách tính số lượng nhập AI-04 (Phase 6 · S4). */
export const CHINH_SACH_NHAP: Record<AiDeXuatNhap['policy'], { label: string; giaiThich: string }> = {
  QUANTILE_ORDER_UP_TO: {
    label: 'Theo mức phục vụ',
    giaiThich:
      'Nhập tới mức đủ bán trong thời gian giao hàng + chu kỳ đặt với xác suất bằng mức phục vụ (theo nhóm ABC-XYZ), cộng phần dự kiến hết hạn.',
  },
  NEWSVENDOR: {
    label: 'Hàng tươi',
    giaiThich:
      'Hạn dùng ngắn hơn thời gian giao hàng + chu kỳ đặt: cân bằng lãi mất khi thiếu với hàng hủy khi thừa (hàng thừa coi như hủy) — tỷ lệ = biên lãi / giá bán.',
  },
  BUFFER_DAYS: {
    label: 'Số ngày tồn an toàn',
    giaiThich: 'Dự báo không có khoảng tin cậy: tồn an toàn = nhu cầu trung bình × số ngày theo nhóm hàng.',
  },
  KHONG_AP_DUNG: { label: '—', giaiThich: 'Chưa tính được (thiếu dữ liệu).' },
}

export const NGUON_ABC_XYZ: Record<string, string> = {
  RSMART_HOA_DON: 'theo hóa đơn 13 tuần gần nhất',
  FORECAST_AI01: 'theo dự báo AI-01 (chưa đủ 28 ngày hóa đơn)',
  CHUA_PHAN_LOAI: 'chưa phân loại (mặt hàng mới / thiếu dữ liệu)',
}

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
  MARGIN_DILUTION_TRAP: { label: 'Bán nhiều hơn nhưng lãi giảm', tone: 'red' },
  VOLUME_GROWTH_NO_PROFIT_GAIN: { label: 'Tăng số lượng, không tăng lãi', tone: 'orange' },
  INEFFECTIVE: { label: 'Không hiệu quả', tone: 'red' },
  NO_REVENUE: { label: 'Không phát sinh doanh thu', tone: 'red' },
  CLEARANCE_SUCCESS: { label: 'Xả hàng thành công', tone: 'green' },
  CLEARANCE_PARTIAL_OR_FAILED: { label: 'Xả hàng chưa hết', tone: 'orange' },
  CLEARANCE_NOT_APPLICABLE: { label: 'Không có hàng cận hạn để xả', tone: 'neutral' },
  FINANCIAL_SAFETY_VIOLATION: { label: 'Vi phạm an toàn tài chính', tone: 'red' },
  INSUFFICIENT_BASELINE: { label: 'Thiếu số liệu nền', tone: 'neutral' },
  INSUFFICIENT_DATA: { label: 'Thiếu dữ liệu', tone: 'neutral' },
  NOT_EVALUABLE: { label: 'Chưa đánh giá được (KM chưa kết thúc)', tone: 'neutral' },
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
  MARGIN_VIOLATION: { label: 'Dưới sàn biên lợi nhuận', tone: 'red' },
  DISCOUNT_CAP_VIOLATION: { label: 'Vượt trần giảm giá', tone: 'red' },
  LINE_LEVEL_VIOLATION: { label: 'Có dòng vi phạm trần / sàn', tone: 'red' },
  CRITICAL_DOUBLE_VIOLATION: { label: 'Vi phạm trần giảm & sàn biên', tone: 'red' },
}

/** Nguồn lịch sử bán vẽ cạnh dự báo AI-01 (Phase 6 · S2). */
export const NHAN_LICH_SU: Record<'HOA_DON' | 'MO_PHONG' | 'KHOI_DONG', string> = {
  HOA_DON: 'Đã bán (hóa đơn)',
  MO_PHONG: 'Đã bán (mô phỏng)',
  KHOI_DONG: 'Lịch sử khởi động (mô phỏng + hóa đơn)',
}

/** Phương pháp dự báo chính của AI-01 — BASELINE_MA14 khi chạy trên hóa đơn thật (chủ dự án chốt 17/11/2026). */
export const nhanDuBao = (phuongPhap: string | null | undefined) =>
  phuongPhap === 'BASELINE_MA14'
    ? 'Dự báo (trung bình 14 ngày)'
    : phuongPhap && phuongPhap in PHUONG_PHAP_TEN && phuongPhap !== 'LGBM_V4'
      ? `Dự báo (${PHUONG_PHAP_TEN[phuongPhap as PhuongPhapDuBao].toLowerCase()})`
      : 'Dự báo AI-01 (kỳ vọng)'

export const GIAI_THICH_BASELINE =
  'Dự báo chính = trung bình bán 14 ngày gần nhất của mặt hàng (bỏ ngày hết hàng). Mô hình AI chạy song song để so, ' +
  'chỉ thay trung bình 14 ngày khi thắng trên ít nhất 8 tuần dữ liệu thật.'

export const labelOr = <T extends { label: string }>(
  map: Record<string, T>,
  code: string,
  fallback: NoInfer<T>,
): T => map[code] ?? { ...fallback, label: code }

/** Phương pháp dự báo AI-01 (Phase 6 · S3). */
export const PHUONG_PHAP_TEN: Record<PhuongPhapDuBao, string> = {
  BASELINE_MA14: 'Trung bình 14 ngày',
  MA14_THEO_THU: 'Trung bình 14 ngày × hệ số thứ',
  TSB: 'TSB (hàng bán chậm, gián đoạn)',
  LGBM_V4: 'Mô hình LightGBM v5',
  LGBM_TSB: 'LightGBM v5 + TSB cho hàng gián đoạn',
  TB_CO_VE: 'Trung bình 14 ngày co về trung bình 91 ngày',
}
