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

# S4 — cảnh báo theo xác suất (CLAUDE.md §12 AI-02). POC heuristic, chưa kiểm chứng trên dữ liệu thật.
STOCKOUT_RISK_PROBABILITY = 0.30  # P(hết hàng trước khi kịp nhập) ≥ 30% → STOCKOUT_RISK (§12: cấu hình được)
MIN_PROTECTION_DAYS = 3           # cửa sổ "trước khi kịp nhập" = max(lead time, 3 ngày)
REVIEW_PERIOD_DAYS = 7            # chu kỳ đặt hàng → LOW_STOCK khi P(hết trong cửa sổ + 7 ngày) ≥ ngưỡng
FORECAST_DAYS = 21                # số ngày dự báo đọc từ AI-01 v4
NEAR_EXPIRY_DAYS = 7              # lô còn 1–7 ngày → cảnh báo phụ NEAR_EXPIRY (nối sang AI-03)
DEAD_STOCK_DAYS = 30              # còn tồn mà không bán được 30 ngày → cảnh báo phụ DEAD_STOCK

# Lead time: catalog_facts.LeadTimeBook (đo được → NCC_San_pham → nhóm cấp 1 trong category_config) — sửa F-02.
