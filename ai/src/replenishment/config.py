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

# Planning Horizons and Cycles
DEFAULT_REVIEW_PERIOD_DAYS = 7          # Standard retail periodic review cycle (R = 7 days)
MAX_SIMULATION_DAYS = 21                # Lookahead forecast window (covers LT + Review Period)
OVERSTOCK_RUNWAY_DAYS = 30.0            # Runway threshold beyond which an item is flagged as OVERSTOCK_RISK

# Service Level & Safety Stock Parameters (POC Assumptions)
# Z-score for target cycle service level (e.g., Z = 1.65 ~ 95% service level)
DEFAULT_SERVICE_LEVEL_Z = 1.65

# Tồn an toàn theo nhóm cấp 1 của Danh_muc thật (SS = d_avg × buffer_days) — dùng chung category_config (sửa F-02).
# Lead time & HSD còn lại khi nhận: catalog_facts (đo được → NCC_San_pham → nhóm hàng), không còn bảng theo mã nhóm cũ.
from category_config import DEFAULT_SAFETY_BUFFER_DAYS as DEFAULT_BUFFER_DAYS  # noqa: E402
from category_config import SAFETY_BUFFER_DAYS as CATEGORY_BUFFER_DAYS  # noqa: E402

# POC Shelf-Life Guard Buffer Ratio (alpha = 0.75)
# Note: Explicitly documented as an experimental POC heuristic ratio, NOT a 100% waste guarantee.
SHELF_LIFE_GUARD_ALPHA = 0.75

# Data Provenance Tags
DEMAND_PROVENANCE_TAG = "MO_PHONG_KIEM_THU_AI04"
LEAD_TIME_STATUS_ESTIMATED = "ESTIMATED"
LEAD_TIME_STATUS_CONTRACTED = "CONTRACTED"
LEAD_TIME_STATUS_UNKNOWN = "UNKNOWN"
LEAD_TIME_STATUS_MEASURED = "MEASURED"
HISTORICAL_DATE_TAG = "HISTORICAL_DATE_SIMULATION"
LIVE_DATE_TAG = "DANH_GIA_HIEN_TAI"
SUPPLIER_CANDIDATE_TAG = "NHA_CUNG_CAP_UNG_VIEN"
COST_PROVENANCE_TAG = "GIA_VON_THAM_KHAO_TU_SAN_PHAM"
