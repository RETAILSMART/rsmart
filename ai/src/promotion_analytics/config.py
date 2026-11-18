"""Configuration constants and thresholds for AI-05 Promotion Effectiveness Analysis."""

from pathlib import Path

# Paths
PROMOTION_ANALYTICS_DIR = Path(__file__).resolve().parent
SRC_DIR = PROMOTION_ANALYTICS_DIR.parent
AI_DIR = SRC_DIR.parent
PROJECT_ROOT = AI_DIR.parent
DATA_DIR = AI_DIR / "data"
PROCESSED_DATA_DIR = DATA_DIR / "processed"
REPORTS_DIR = AI_DIR / "reports"

AI03_SNAPSHOT_FILE = REPORTS_DIR / "near_expiry_discounts_snapshot.csv"

# Controlled Simulation Parameters
SIMULATION_RANDOM_SEED = 42
DEFAULT_BEFORE_DAYS = 14
DEFAULT_AFTER_DAYS = 14

# Rào chắn tài chính — đọc từ Cau_hinh qua business_rules, CÙNG nguồn với AI-03 (sửa F-07; trước đây hard-code 0.30 /
# 0.05 / 500đ nên quản lý nâng trần lên 40% thì AI-03 đề xuất 40% nhưng AI-05 lại gắn nhãn vi phạm).
# Mã cờ "…EXCEEDS_30PCT" / "…BELOW_5PCT" giữ tên cũ để không vỡ hợp đồng; ý nghĩa: vượt trần / dưới sàn ĐANG CẤU HÌNH.
from business_rules import load_business_rules as _load_business_rules  # noqa: E402

_RULES = _load_business_rules()
MIN_GROSS_MARGIN = _RULES["markdown"]["minGrossMarginRate"]
MAX_DISCOUNT_RATE = _RULES["markdown"]["maxDiscountRate"]
PRICE_ROUNDING_UNIT = _RULES["markdown"]["priceRoundingUnitVnd"]

# Volume Growth Tiers (POC Configuration, not industry standards)
SALES_UPLIFT_STRONG_THRESHOLD = 0.20     # >= 20.0%: Strong volume growth
SALES_UPLIFT_TARGET_THRESHOLD = 0.15     # >= 15.0%: Target volume growth met
SALES_UPLIFT_LOW_THRESHOLD = 0.05        # >= 5.0%: Low volume growth
                                         # < 5.0%: Negligible growth / Ineffective

# Near-Expiry Clearance Thresholds (AI-03 Integration)
CLEARANCE_RATE_TARGET = 0.70        # 70.0% minimum clearance rate for near-expiry promotion success

# Post-Promotion Dip Threshold
POST_PROMOTION_DIP_THRESHOLD = 0.25 # 25.0% drop in daily sales (After vs Before) indicates stockpiling

# Provenance Tags & Audit Metadata
# Bản chạy thật (Phase 6 · S2): chỉ hóa đơn trong DB. Nhãn mô phỏng dưới đây chỉ còn cho bộ mô phỏng dùng trong test.
REAL_PROVENANCE_TAG = "RSMART_HOA_DON"
REAL_SCENARIO_TYPE = "RSMART_HOA_DON"
CONFIDENCE_LEVEL_REAL = "POINT_ESTIMATE_NO_CI"  # trước lớp phản thực S5 (ghi đè bằng CI95_PLACEBO / NO_CI)
# ---- Phase 6 · S5: số liệu nền phản thực + khoảng tin cậy placebo (causal.py). POC, chưa kiểm chứng ----
PLACEBO_MIN_WINDOWS = 20            # cửa sổ không KM tối thiểu để có khoảng tin cậy 95% (ít hơn → chưa kết luận được)
PLACEBO_LOOKBACK_DAYS = 182         # tìm cửa sổ placebo trong 26 tuần trước KM
PLACEBO_MAX_FALSE_POSITIVE = 0.10   # gate §16.3 AI-05
CONFIDENCE_LEVEL_CI = "CI95_PLACEBO"
CONFIDENCE_LEVEL_NO_CI = "NO_CI"
PROVENANCE_TAG = "MO_PHONG_KIEM_THU_AI05"
COST_PROVENANCE_TAG = "GIA_VON_THAM_KHAO_MO_PHONG"
PRICE_PROVENANCE_TAG = "GIA_BAN_HIEN_TAI_CO_DINH"
AI03_HYPOTHETICAL_TAG = "HYPOTHETICAL_AI03_CLEARANCE_SCENARIO"
APPROVAL_STATUS_DEFAULT = "CHO_PHE_DUYET"
CONFIDENCE_LEVEL_SIMULATED = "POINT_ESTIMATE_SIMULATED"  # S5: bỏ nhãn gán cứng SIMULATED_HIGH_CONFIDENCE

# Unit of Measure (UOM) Configuration
# In Chuoi_Ban_le Don_vi_tinh, only continuous measurement units allow fractional/decimal sales (choPhepSoLe: true)
DECIMAL_UOM_CODES = {"KG", "G", "L", "ML"}
