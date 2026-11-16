"""RETAILSMART AI-01 Demand Forecasting Configuration.

Global constraints and hyperparameters for Store x Family 7-day demand forecasting.
Strictly read-only data paths, max 4 CPU threads, max 500 boosting rounds.
"""

from pathlib import Path

# Paths
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data" / "processed" / "favorita"
MODELS_DIR = BASE_DIR / "models"
REPORTS_DIR = BASE_DIR / "reports"

# Raw input files (strictly read-only from processed/favorita)
TRAIN_FILE = DATA_DIR / "train.csv"
TEST_FILE = DATA_DIR / "test.csv"
STORES_FILE = DATA_DIR / "stores.csv"
OIL_FILE = DATA_DIR / "oil_cleaned.csv"
HOLIDAYS_FILE = DATA_DIR / "holidays_events.csv"

# Global Constraints
CPU_THREADS = 4
MAX_BOOSTING_ROUNDS = 500
HORIZON_DAYS = 7
DEFAULT_STORE_NBR = 1
RANDOM_SEED = 42

# Time Splits
# Dataset bounds: 2013-01-01 to 2017-08-15
DATA_START_DATE = "2013-01-01"
HOLDOUT_START_DATE = "2017-08-09"
HOLDOUT_END_DATE = "2017-08-15"

# 4 Rolling Backtesting Windows of 7 days each
BACKTEST_WINDOWS = [
    {
        "name": "Backtest_Window_1",
        "train_end": "2017-07-11",
        "test_start": "2017-07-12",
        "test_end": "2017-07-18",
    },
    {
        "name": "Backtest_Window_2",
        "train_end": "2017-07-18",
        "test_start": "2017-07-19",
        "test_end": "2017-07-25",
    },
    {
        "name": "Backtest_Window_3",
        "train_end": "2017-07-25",
        "test_start": "2017-07-26",
        "test_end": "2017-08-01",
    },
    {
        "name": "Backtest_Window_4",
        "train_end": "2017-08-01",
        "test_start": "2017-08-02",
        "test_end": "2017-08-08",
    },
]

# Independent Final Holdout Test Window
HOLDOUT_WINDOW = {
    "name": "Final_Holdout_Test",
    "train_end": "2017-08-08",
    "test_start": "2017-08-09",
    "test_end": "2017-08-15",
}

# LightGBM Default Hyperparameters (max 4 threads, max 500 rounds)
LGBM_PARAMS = {
    "objective": "regression",
    "metric": "rmse",
    "boosting_type": "gbdt",
    "learning_rate": 0.05,
    "num_leaves": 31,
    "min_child_samples": 20,
    "feature_fraction": 0.8,
    "bagging_fraction": 0.8,
    "bagging_freq": 1,
    "n_estimators": MAX_BOOSTING_ROUNDS,
    "n_jobs": CPU_THREADS,
    "random_state": RANDOM_SEED,
    "verbose": -1,
}
