"""RETAILSMART AI-Final Phase 2 — Demand Forecasting Configuration.

Configuration parameters, file paths, model constraints, and rolling evaluation windows
for 691 SKU x 7-day demand forecasting on calibrated synthetic retail dataset (v2).
"""

from pathlib import Path

# Base Paths
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data" / "processed" / "vietnam_retail"
MODELS_DIR = BASE_DIR / "models"
REPORTS_DIR = BASE_DIR / "reports"

# Input Artifacts
DATA_CSV_PATH = DATA_DIR / "sku_daily_sales.csv"
DATA_METADATA_PATH = DATA_DIR / "dataset_metadata.json"

# Output Artifacts
# v3 (16/11/2026, F-03): huấn luyện theo mã hàng rsmart, LƯU bảng mã SKU/nhóm/đơn vị trong artifact.
# v2 (mã cũ SP_xxx, không lưu bảng mã) ở models/archive/lgb_retailsmart_sku_7d_v2.joblib (INV-12).
# v4 (17/11/2026, Phase 6 · S3): 21 ngày, KHÔNG dùng mã hàng làm đặc trưng, P50/P90/P95 (conformal), âm lịch, KM đã lên
# lịch, early stopping + Optuna. v3 ở models/archive/ (INV-12).
# S7 (19/11/2026): mô hình MẶC ĐỊNH = v5 (v2 mô phỏng + neo hóa đơn thật KiotViet — retailsmart_train_v5.py, qua cổng
# AI_FINAL_05). v4 chuyển vào archive/; retailsmart_train.py (v4) chỉ ghi vào MODEL_V4_PATH — không bao giờ ghi đè v5.
MODEL_OUTPUT_PATH = MODELS_DIR / "lgb_retailsmart_sku_21d_v5.joblib"
MODEL_V4_PATH = MODELS_DIR / "archive" / "lgb_retailsmart_sku_21d_v4.joblib"
PREVIOUS_MODEL_PATH = MODELS_DIR / "archive" / "lgb_retailsmart_sku_7d_v3.joblib"
FORECAST_SNAPSHOT_PATH = REPORTS_DIR / "retailsmart_forecast_holdout_snapshot.csv"
REPORT_OUTPUT_PATH = REPORTS_DIR / "AI_FINAL_04_lightgbm_v4_21d_report.md"

# Kaggle Ecuador Legacy Model (Must be preserved, NEVER overwritten)
LEGACY_KAGGLE_MODEL_PATH = MODELS_DIR / "lgb_store1_family_7d.joblib"

# Global Constraints
RANDOM_SEED = 42
CPU_THREADS = 4
HORIZON_DAYS = 21                   # v4: AI-04 cần thời gian giao hàng + chu kỳ đặt (tới 21 ngày)
EXPECTED_SKU_COUNT = 691            # mã cũ trong file mô phỏng gốc (kiểm SHA trước khi đổi mã)
EXPECTED_TOTAL_RECORDS = 420128
EXPECTED_MAPPED_SKU_COUNT = 673     # sau khi đổi sang mã rsmart (18 cặp trùng đã gộp)
EXPECTED_CSV_SHA256 = "ed2eae10b2bfe2ad2e7e548e9cb47f870d56ffa5f84b89162dff6802f6788069"
PROVENANCE_TAG = "TRAINED_ON_SYNTHETIC_RETAILSMART_DATA"
DATASET_VERSION = "synthetic_mini_store_v2"
MODEL_VERSION = "lgb_retailsmart_sku_21d_v5"       # mô hình mặc định
MODEL_V4_VERSION = "lgb_retailsmart_sku_21d_v4"
# Nhãn của mô hình mặc định (INV-11: giữ nhãn mô phỏng, thêm nguồn neo KiotViet)
ACTIVE_PROVENANCE_TAG = "TRAINED_ON_SYNTHETIC_RETAILSMART_DATA+KIOTVIET_ANCHORED"
ACTIVE_DATASET_VERSION = "synthetic_mini_store_v2+kiotviet_neo_v1"
SKU_CODE_SYSTEM = "rsmart"          # khóa SKU của model = San_pham.maSKU (DMC-17)

# Target transform & training-origin sampling (v2 fix, 2026-11-10)
# v1 trained L2 regression on log1p(y) and inverted with expm1 -> systematic
# under-forecast (~-28% bias, Jensen's inequality on intermittent counts).
# v2 trains a Tweedie objective on raw units (no retransformation bias) and
# samples origins every 3 days so every (day_of_week x horizon) pair is seen
# in training (7-day stepping pinned all origins to the same weekday).
TARGET_TRANSFORM = "none"          # "none" (v2) | "log1p" (legacy v1 artifacts)
TRAIN_ORIGIN_START = "2025-01-29"
TRAIN_ORIGIN_END = "2026-06-09"    # v4: gốc cuối có T+21 ≤ TRAIN_TARGET_END
TRAIN_ORIGIN_FREQ = "3D"

# Temporal Windows Definition (Target dates)
DATASET_START_DATE = "2025-01-01"
DATASET_END_DATE = "2026-08-31"

TRAIN_TARGET_START = "2025-01-29"   # Earliest target having 28 days of lookback
TRAIN_TARGET_END = "2026-06-30"     # 18 months

VAL_TARGET_START = "2026-07-01"       # July 2026 (Month 19)
VAL_TARGET_END = "2026-07-31"

HOLDOUT_TARGET_START = "2026-08-01"   # August 2026 (Month 20)
HOLDOUT_TARGET_END = "2026-08-31"

# 4 Non-overlapping Weekly Rolling Backtesting Windows for Validation (July 2026)
VALIDATION_WINDOWS = [
    {
        "name": "Validation_Window_1",
        "origin": "2026-06-30",
        "target_start": "2026-07-01",
        "target_end": "2026-07-07",
    },
    {
        "name": "Validation_Window_2",
        "origin": "2026-07-07",
        "target_start": "2026-07-08",
        "target_end": "2026-07-14",
    },
    {
        "name": "Validation_Window_3",
        "origin": "2026-07-14",
        "target_start": "2026-07-15",
        "target_end": "2026-07-21",
    },
    {
        "name": "Validation_Window_4",
        "origin": "2026-07-21",
        "target_start": "2026-07-22",
        "target_end": "2026-07-28",
    },
]

# 4 Non-overlapping Weekly Rolling Backtesting Windows for Final Holdout (August 2026)
HOLDOUT_WINDOWS = [
    {
        "name": "Holdout_Window_1",
        "origin": "2026-07-31",
        "target_start": "2026-08-01",
        "target_end": "2026-08-07",
    },
    {
        "name": "Holdout_Window_2",
        "origin": "2026-08-07",
        "target_start": "2026-08-08",
        "target_end": "2026-08-14",
    },
    {
        "name": "Holdout_Window_3",
        "origin": "2026-08-14",
        "target_start": "2026-08-15",
        "target_end": "2026-08-21",
    },
    {
        "name": "Holdout_Window_4",
        "origin": "2026-08-21",
        "target_start": "2026-08-22",
        "target_end": "2026-08-28",
    },
]

# v4: tách tập thẩm định tháng 7 — dừng sớm + Optuna trên TUNE, hiệu chỉnh khoảng dự báo (conformal) trên CALIB
TUNE_ORIGINS = ["2026-06-30", "2026-07-03"]        # mục tiêu tới 24/07
CALIB_ORIGINS = ["2026-07-06", "2026-07-09"]       # mục tiêu tới 30/07
HOLDOUT_21D_ORIGINS = ["2026-07-31", "2026-08-07"]  # 21 ngày, mục tiêu tới 28/08
OPTUNA_TRIALS = 12
OPTUNA_ORIGIN_FREQ = "9D"           # Optuna chạy trên tập huấn luyện thưa (máy 8 GB RAM)
EARLY_STOPPING_ROUNDS = 50
MAX_TREES = 1500

# LightGBM Regressor Hyperparameters
LGBM_PARAMS = {
    "objective": "tweedie",
    "tweedie_variance_power": 1.2,
    "metric": "mae",
    "boosting_type": "gbdt",
    "n_estimators": MAX_TREES,      # v4: dừng sớm theo TUNE (v3: 120 cây cố định — F-12)
    "learning_rate": 0.05,
    "num_leaves": 31,
    "max_depth": 6,
    "min_child_samples": 20,
    "subsample": 0.8,
    "colsample_bytree": 0.8,
    "random_state": RANDOM_SEED,
    "n_jobs": CPU_THREADS,
    "verbose": -1,
}
