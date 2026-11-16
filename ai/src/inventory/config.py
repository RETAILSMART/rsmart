"""Configuration constants for AI-02 Inventory Alert System."""

from pathlib import Path

# Paths
AI_DIR = Path(__file__).resolve().parent.parent.parent
PROJECT_ROOT = AI_DIR.parent
PROCESSED_DATA_DIR = AI_DIR / "data" / "processed"
REPORTS_DIR = AI_DIR / "reports"

# Business Parameters
HORIZON_DAYS = 7
STOCKOUT_WARNING_DAYS = 5  # Alert STOCKOUT_RISK if runway <= 5 days
LOW_STOCK_RUNWAY_BUFFER = 2.0  # Buffer days beyond lead time for LOW_STOCK

# Lead time: catalog_facts.LeadTimeBook (đo được → NCC_San_pham → nhóm cấp 1 trong category_config) — sửa F-02.
