"""Configuration constants for AI-02 Inventory Alert System."""

from pathlib import Path

# Paths
AI_DIR = Path(__file__).resolve().parent.parent.parent
PROJECT_ROOT = AI_DIR.parent
PROCESSED_DATA_DIR = AI_DIR / "data" / "processed"
REPORTS_DIR = AI_DIR / "reports"
SNAPSHOT_FILE = PROCESSED_DATA_DIR / "inventory_snapshot.json"

# Business Parameters
HORIZON_DAYS = 7
STOCKOUT_WARNING_DAYS = 5  # Alert STOCKOUT_RISK if runway <= 5 days
LOW_STOCK_RUNWAY_BUFFER = 2.0  # Buffer days beyond lead time for LOW_STOCK

# Default Lead Times by Category (Explicitly tagged as ESTIMATED)
# Used only when supplier lead time is unrecorded
ESTIMATED_CATEGORY_LEAD_TIMES = {
    "DM_BANH_KEO": 3.0,
    "DM_DO_UONG": 3.0,
    "DM_SUA": 2.0,
    "DM_BANH_MI": 1.0,
    "DM_THUC_PHAM": 3.0,
    "DM_DAU_AN": 4.0,
    "DM_GIA_VI": 4.0,
    "DM_GIA_DUNG": 5.0,
    "DM_GAO": 4.0,
}
DEFAULT_FALLBACK_LEAD_TIME = 3.0
