"""Configuration constants and thresholds for AI-03 Near-Expiry Discount Optimization."""

from pathlib import Path

# Paths
PRICING_DIR = Path(__file__).resolve().parent
SRC_DIR = PRICING_DIR.parent
AI_DIR = SRC_DIR.parent
PROJECT_ROOT = AI_DIR.parent
DATA_DIR = AI_DIR / "data"
PROCESSED_DATA_DIR = DATA_DIR / "processed"
REPORTS_DIR = AI_DIR / "reports"

# Business & Financial Constraints — loaded from shared config/business-rules.json
# R10-11: AI markdown cap is manager-configurable; 5% gross-margin floor is mandatory.
from business_rules import load_business_rules as _load_business_rules

_RULES = _load_business_rules()
MAX_DISCOUNT_RATE = _RULES["markdown"]["maxDiscountRate"]       # manager-configured cap (default 30%)
MIN_GROSS_MARGIN = _RULES["markdown"]["minGrossMarginRate"]     # >= 5% enforced by loader
NEAR_EXPIRY_MIN_DAYS = 1            # Batches expiring in >= 1 day
NEAR_EXPIRY_MAX_DAYS = 7            # Batches expiring in <= 7 days

# Currency Rounding (VND)
# R10-10: round discounted price to a multiple of 100 VND, then re-check margin (round UP if needed)
PRICE_ROUNDING_UNIT = _RULES["markdown"]["priceRoundingUnitVnd"]

# Inventory Pressure Ratio (IPR) Heuristic Thresholds (POC Testing)
# Note: These are heuristic thresholds for POC testing, NOT claimed to be ML-proven optimal.
IPR_LOW_THRESHOLD = 0.7             # IPR <= 0.7: Low risk -> 0% discount (demand is sufficient)
IPR_MEDIUM_THRESHOLD = 1.0          # 0.7 < IPR <= 1.0: Medium risk -> 10% discount
IPR_HIGH_THRESHOLD = 1.5            # 1.0 < IPR <= 1.5: High risk -> 15% - 20% discount
# IPR > 1.5: Critical risk -> max_safe_discount (up to the configured MAX_DISCOUNT_RATE)

# ---- Phase 6 · S5 (CLAUDE.md §12 AI-03; chủ dự án chốt 17/11/2026). POC heuristic, CHƯA kiểm chứng trên dữ liệu thật ----
# Độ co giãn tham khảo theo nhóm cấp 1 (ε < 0: giảm 10% → cầu × 0,9^ε). Ước lượng theo khoảng thường gặp của hàng tạp hóa
# (khuyến mại giảm giá hàng đóng gói ε ≈ −1,5 … −2,5; hàng thiết yếu, gia vị ít co giãn hơn) — thay bằng số đo trên hóa đơn
# khi đủ ngày bán giảm giá (pricing/elasticity.py).
ELASTICITY_PRIOR_BY_CATEGORY = {
    "DM_SUA": -1.8,
    "DM_RAU_CU_TRAI_CAY": -1.5,
    "DM_THIT_HAI_SAN": -1.3,
    "DM_THUC_PHAM_CHE_BIEN": -1.6,
    "DM_BANH_KEO": -2.2,
    "DM_DO_UONG": -2.0,
    "DM_GIA_VI": -1.0,
    "DM_THUC_PHAM_KHO": -1.4,
    "DM_HOA_PHAM": -1.6,
    "DM_CHAM_SOC_CA_NHAN": -1.5,
    "DM_GIA_DUNG": -1.2,
    "DM_ME_BE": -1.2,
    "DM_VAN_PHONG_PHAM": -1.0,
}
DEFAULT_ELASTICITY_PRIOR = -1.5
ELASTICITY_MIN, ELASTICITY_MAX = -5.0, -0.3   # chặn số đo vô lý (ε dương / quá lớn do nhiễu)
ELASTICITY_MIN_DAYS = 56                      # ngày quan sát (không kiểm duyệt) tối thiểu để đo cho một mặt hàng
ELASTICITY_MIN_DISCOUNT_DAYS = 7              # ngày bán với giá thực trả thấp hơn niêm yết ≥ 3%
ELASTICITY_DISCOUNT_MIN = 0.03
ELASTICITY_SHRINK_DAYS = 21                   # w = n_giảm / (n_giảm + 21): 21 ngày giảm giá → nửa số đo, nửa nhóm

# Tối ưu kỳ vọng: chọn mức trong thang dưới đây (≤ trần an toàn) tối đa doanh thu thu hồi − ăn mòn lô mới cùng mặt hàng.
DISCOUNT_LADDER = (0.0, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30)
CANNIBALIZATION_SHARE = 0.5     # phần lượng bán THÊM của lô giảm giá lấy từ cầu tương lai của lô mới (giá đủ)
OBJECTIVE_TIE_TOLERANCE = 0.01  # các mức trong 1% của mức tốt nhất → chọn mức giảm thấp hơn

# Giờ vàng cuối ngày: món chế biến sẵn, bánh mì còn ngày bán cuối (chủ dự án chốt: từ 20:00, quản lý sửa trong KM nháp)
GOLDEN_HOUR_LEAF_CATEGORIES = ("DM_MON_CHE_BIEN_SAN", "DM_BANH_MI_NGOT")
GOLDEN_HOUR_START = "20:00"
GOLDEN_HOUR_END = "23:59"
GOLDEN_HOUR_DEMAND_SHARE = 0.25  # phần nhu cầu trong ngày rơi vào 20:00–24:00 khi chưa đo được từ hóa đơn (cửa hàng 24/7)
GOLDEN_HOUR_MIN_INVOICE_DAYS = 14

# Tồn chậm / tồn đọng (hàng không dễ hỏng; luôn giữ biên ≥ sàn — chủ dự án chốt không bán dưới giá vốn)
SLOW_MOVING_RUNWAY_DAYS = 60     # đủ bán > 60 ngày → tồn chậm
SLOW_MOVING_TARGET_RUNWAY_DAYS = 60
SLOW_MOVING_PROMO_DAYS = 30      # thời gian chạy KM xả tồn đề xuất
DEAD_STOCK_DAYS = 30             # còn tồn mà 30 ngày không bán được → tồn đọng
DEAD_STOCK_TRIAL_DISCOUNT = 0.15 # không đo được nhu cầu → đề xuất thử mức này (≤ trần an toàn), AI-05 đo lại
DEAD_STOCK_MIN_VALUE_VND = 300_000  # chỉ đề xuất thử cho mặt hàng giam ≥ 300.000đ vốn (tồn × giá vốn)…
DEAD_STOCK_MAX_PROPOSALS = 20       # …và tối đa 20 mặt hàng giam nhiều vốn nhất mỗi lượt (còn lại: cảnh báo AI-02)

# Provenance Tags
DEMAND_PROVENANCE_TAG = "MO_PHONG_KIEM_THU_AI03"
PRICING_PROVENANCE_TAG = "MO_PHONG_TU_FILE_GOC"
COST_PROVENANCE_TAG = "GIA_VON_THAM_KHAO_TU_SAN_PHAM"
HISTORICAL_DATE_TAG = "HISTORICAL_DATE_SIMULATION"
LIVE_DATE_TAG = "DANH_GIA_HIEN_TAI"
