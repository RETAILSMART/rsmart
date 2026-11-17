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

# ---- Phase 6 · S4 (CLAUDE.md §12 AI-04; chủ dự án chốt 17/11/2026). POC heuristic, CHƯA kiểm chứng trên dữ liệu thật ----
# Nhập tới mức theo phân vị: S = Q_α(nhu cầu trong LT + R) + hàng dự kiến hết hạn trong kỳ; α theo nhóm ABC-XYZ.
SERVICE_LEVEL_BY_CLASS = {
    "AX": 0.98, "AY": 0.97, "AZ": 0.95,
    "BX": 0.96, "BY": 0.95, "BZ": 0.93,
    "CX": 0.93, "CY": 0.92, "CZ": 0.90,
}
DEFAULT_SERVICE_LEVEL = 0.95        # mặt hàng chưa phân loại được (mới, chưa đủ lịch sử)
ABC_REVENUE_SHARES = (0.80, 0.95)   # A: nhóm đầu chiếm 80% doanh thu, B: tới 95%, C: phần còn lại
XYZ_CV_LIMITS = (0.5, 1.0)          # hệ số biến thiên doanh số TUẦN: X < 0,5 ≤ Y < 1,0 ≤ Z
ABC_XYZ_WINDOW_DAYS = 91            # 13 tuần gần nhất
ABC_XYZ_MIN_DAYS = 28               # lịch sử thật tối thiểu để phân loại theo hóa đơn
# Hàng tươi (HSD còn lại khi nhận ≤ LT + R) → newsvendor: Q* = F⁻¹(CR), CR = (p − c) / (p − s).
NEWSVENDOR_SALVAGE_VALUE_RATE = 0.0  # chủ dự án chốt: hàng tươi thừa không thu hồi — coi như hủy (s = 0)
URGENT_STOCKOUT_PROBABILITY = 0.30   # P(hết hàng trước khi hàng về) ≥ 30% → URGENT (cùng ngưỡng AI-02)
# Hàng có HSD còn lại khi nhận < chu kỳ 7 ngày mà NCC chưa khai lịch giao → giả định đặt / nhận mỗi ngày (cửa hàng 24/7
# nhận hàng tươi hằng ngày). Không có giả định này, lô 3–6 ngày không thể phủ chu kỳ 7 ngày (mô phỏng: đáp ứng ~45%).
FRESH_REVIEW_PERIOD_DAYS = 1
# Không giới hạn ngân sách (chủ dự án chốt): AI xếp hạng theo lãi gộp có thể mất (rủi ro × biên), tổng tiền theo NCC.

# Giữ lại cho chính sách cũ (buffer_days) — dùng khi KHÔNG có khoảng dự báo (P50/P90) và để so sánh trong mô phỏng.
DEFAULT_SERVICE_LEVEL_Z = 1.65  # (không dùng — thay bằng SERVICE_LEVEL_BY_CLASS)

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
