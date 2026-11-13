"""Configuration constants and defaults for AI-04 Smart Replenishment."""

from pathlib import Path

# Paths
REPLENISHMENT_DIR = Path(__file__).resolve().parent
SRC_DIR = REPLENISHMENT_DIR.parent
AI_DIR = SRC_DIR.parent
PROJECT_ROOT = AI_DIR.parent
DATA_DIR = AI_DIR / "data"
PROCESSED_DATA_DIR = DATA_DIR / "processed"
REPORTS_DIR = AI_DIR / "reports"
SNAPSHOT_FILE = PROCESSED_DATA_DIR / "inventory_snapshot.json"

# Planning Horizons and Cycles
DEFAULT_REVIEW_PERIOD_DAYS = 7          # Standard retail periodic review cycle (R = 7 days)
MAX_SIMULATION_DAYS = 21                # Lookahead forecast window (covers LT + Review Period)
OVERSTOCK_RUNWAY_DAYS = 30.0            # Runway threshold beyond which an item is flagged as OVERSTOCK_RISK

# Service Level & Safety Stock Parameters (POC Assumptions)
# Z-score for target cycle service level (e.g., Z = 1.65 ~ 95% service level)
DEFAULT_SERVICE_LEVEL_Z = 1.65

# Category Buffer Days (Used for Safety Stock estimation: SS = d_avg * buffer_days)
CATEGORY_BUFFER_DAYS = {
    "DM_BANH_KEO": 1.5,
    "DM_DO_UONG": 1.5,
    "DM_SUA": 1.0,                      # Shorter buffer for perishables
    "DM_BANH_MI": 0.5,                  # Very short buffer for fresh bakery
    "DM_THUC_PHAM": 1.0,
    "DM_DAU_AN": 2.0,
    "DM_GIA_VI": 2.0,
    "DM_GIA_DUNG": 3.0,                 # Non-perishable general merchandise
    "DM_GAO": 2.0,
    "DM_HOA_PHAM": 2.5,
}
DEFAULT_BUFFER_DAYS = 1.5

# Estimated Supplier Lead Times by Category (Explicitly tagged ESTIMATED)
ESTIMATED_CATEGORY_LEAD_TIMES = {
    "DM_BANH_KEO": 3,
    "DM_DO_UONG": 2,
    "DM_SUA": 2,
    "DM_BANH_MI": 1,
    "DM_THUC_PHAM": 2,
    "DM_DAU_AN": 3,
    "DM_GIA_VI": 3,
    "DM_GIA_DUNG": 5,
    "DM_GAO": 3,
    "DM_HOA_PHAM": 4,
}
DEFAULT_ESTIMATED_LEAD_TIME = 3

# Shelf-Life Guard Defaults (Days of shelf-life for newly delivered batches by category)
# Note: Used when batch-specific manufacturing shelf life is not specified in catalog.
ESTIMATED_SHELF_LIFE_DAYS = {
    "DM_BANH_MI": 5,                    # Fresh bakery: 5 days
    "DM_SUA": 25,                       # Yogurt / pasteurized milk: 25 days
    "DM_THUC_PHAM": 15,                 # Fresh food: 15 days
    "DM_BANH_KEO": 180,                 # Confectionery: 6 months
    "DM_DO_UONG": 180,                  # Beverages: 6 months
    "DM_DAU_AN": 365,                   # Cooking oil: 1 year
    "DM_GIA_VI": 365,                   # Spices: 1 year
    "DM_GAO": 180,                      # Rice: 6 months
    "DM_GIA_DUNG": 3650,                # Non-perishable: 10 years
    "DM_HOA_PHAM": 730,                 # Home care: 2 years
}
DEFAULT_SHELF_LIFE_DAYS = 180

# POC Shelf-Life Guard Buffer Ratio (alpha = 0.75)
# Note: Explicitly documented as an experimental POC heuristic ratio, NOT a 100% waste guarantee.
SHELF_LIFE_GUARD_ALPHA = 0.75

# Data Provenance Tags
DEMAND_PROVENANCE_TAG = "MO_PHONG_KIEM_THU_AI04"
LEAD_TIME_STATUS_ESTIMATED = "ESTIMATED"
LEAD_TIME_STATUS_CONTRACTED = "CONTRACTED"
LEAD_TIME_STATUS_UNKNOWN = "UNKNOWN"
HISTORICAL_DATE_TAG = "HISTORICAL_DATE_SIMULATION"
LIVE_DATE_TAG = "DANH_GIA_HIEN_TAI"
SUPPLIER_CANDIDATE_TAG = "NHA_CUNG_CAP_UNG_VIEN"
COST_PROVENANCE_TAG = "GIA_VON_THAM_KHAO_TU_SAN_PHAM"
