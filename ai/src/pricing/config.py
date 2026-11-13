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
SNAPSHOT_FILE = PROCESSED_DATA_DIR / "inventory_snapshot.json"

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

# Provenance Tags
DEMAND_PROVENANCE_TAG = "MO_PHONG_KIEM_THU_AI03"
PRICING_PROVENANCE_TAG = "MO_PHONG_TU_FILE_GOC"
COST_PROVENANCE_TAG = "GIA_VON_THAM_KHAO_TU_SAN_PHAM"
HISTORICAL_DATE_TAG = "HISTORICAL_DATE_SIMULATION"
LIVE_DATE_TAG = "DANH_GIA_HIEN_TAI"
