"""Rolling backtesting module for AI-01 Demand Forecasting.

Implements multi-window rolling backtesting over 4 distinct 7-day windows,
plus evaluation on the independent final 7-day holdout window.
Compares Seasonal Naive Baseline vs LightGBM on every window.
"""

from typing import Dict, List, Any, Tuple
import time
import pandas as pd
import numpy as np

import config
from models import SeasonalNaiveBaseline, LightGBMForecaster
from evaluate import calculate_metrics, evaluate_dataframe


def run_window_evaluation(
    df_feat: pd.DataFrame,
    feature_cols: List[str],
    train_end: str,
    test_start: str,
    test_end: str,
    window_name: str,
    key_cols: List[str] = None,
) -> Dict[str, Any]:
    """Train on data <= train_end and evaluate 7-day forecast on test_start..test_end."""
    key_cols = key_cols or ["family"]
    dates = pd.to_datetime(df_feat["date"])
    
    # Split train and test slices strictly by time
    train_mask = (dates <= pd.to_datetime(train_end)) & (df_feat["sales_lag_28"].notna())
    test_mask = (dates >= pd.to_datetime(test_start)) & (dates <= pd.to_datetime(test_end))

    df_train = df_feat[train_mask].copy()
    df_test = df_feat[test_mask].copy()

    if df_train.empty or df_test.empty:
        raise ValueError(f"Empty train or test set in window {window_name}")

    # 1. Seasonal Naive Baseline
    naive = SeasonalNaiveBaseline(key_cols=key_cols)
    naive.fit(df_train)
    df_naive_pred = naive.predict(df_test)
    naive_metrics = calculate_metrics(
        df_test["sales"].values, df_naive_pred["sales_pred"].values
    )

    # 2. LightGBM Forecaster
    # Use the last 7 days of training set as early validation if desired, or fit on all train
    X_train = df_train[feature_cols]
    y_train = df_train["sales"].values
    
    val_split_date = pd.to_datetime(train_end) - pd.Timedelta(days=7)
    val_sub_mask = pd.to_datetime(df_train["date"]) > val_split_date
    
    X_tr = X_train[~val_sub_mask]
    y_tr = y_train[~val_sub_mask]
    X_val = X_train[val_sub_mask]
    y_val = y_train[val_sub_mask]

    start_train_time = time.time()
    lgb_model = LightGBMForecaster()
    lgb_model.fit(X_tr, y_tr, X_val=X_val, y_val=y_val)
    train_duration = time.time() - start_train_time

    X_test = df_test[feature_cols]
    lgb_preds = lgb_model.predict(X_test)
    
    df_test_eval = df_test.copy()
    df_test_eval["sales_pred"] = lgb_preds
    df_test_eval["sales_naive_pred"] = df_naive_pred["sales_pred"].values
    
    lgb_eval = evaluate_dataframe(df_test_eval, true_col="sales", pred_col="sales_pred")
    naive_eval = evaluate_dataframe(df_test_eval, true_col="sales", pred_col="sales_naive_pred")

    return {
        "window_name": window_name,
        "train_end": train_end,
        "test_start": test_start,
        "test_end": test_end,
        "train_rows": len(df_train),
        "test_rows": len(df_test),
        "train_duration_sec": train_duration,
        "naive_metrics": naive_eval["overall"],
        "lgb_metrics": lgb_eval["overall"],
        "lgb_by_family": lgb_eval["by_group"],
        "naive_by_family": naive_eval["by_group"],
        "predictions_df": df_test_eval[
            ["date", "family", "sales", "sales_naive_pred", "sales_pred"]
        ],
        "model": lgb_model,
    }


def run_rolling_backtest(
    df_feat: pd.DataFrame,
    feature_cols: List[str],
    windows: List[Dict[str, str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Execute rolling backtesting over multiple 7-day windows and summarize."""
    windows = windows or config.BACKTEST_WINDOWS
    results = []

    print(f"Starting Rolling Backtesting over {len(windows)} windows...")
    for idx, w in enumerate(windows, 1):
        print(f"  -> Window {idx}/{len(windows)}: {w['name']} (Test: {w['test_start']} to {w['test_end']})")
        res = run_window_evaluation(
            df_feat=df_feat,
            feature_cols=feature_cols,
            train_end=w["train_end"],
            test_start=w["test_start"],
            test_end=w["test_end"],
            window_name=w["name"],
        )
        results.append(res)
        print(
            f"     Seasonal Naive: WAPE={res['naive_metrics']['wape']:.2f}% | "
            f"LightGBM: WAPE={res['lgb_metrics']['wape']:.2f}% "
            f"(Train time: {res['train_duration_sec']:.2f}s)"
        )

    # Average metrics across windows
    avg_naive_wape = np.mean([r["naive_metrics"]["wape"] for r in results])
    avg_lgb_wape = np.mean([r["lgb_metrics"]["wape"] for r in results])
    avg_naive_rmse = np.mean([r["naive_metrics"]["rmse"] for r in results])
    avg_lgb_rmse = np.mean([r["lgb_metrics"]["rmse"] for r in results])
    avg_naive_mae = np.mean([r["naive_metrics"]["mae"] for r in results])
    avg_lgb_mae = np.mean([r["lgb_metrics"]["mae"] for r in results])

    summary = {
        "num_windows": len(windows),
        "avg_naive": {"mae": avg_naive_mae, "rmse": avg_naive_rmse, "wape": avg_naive_wape},
        "avg_lgb": {"mae": avg_lgb_mae, "rmse": avg_lgb_rmse, "wape": avg_lgb_wape},
        "wape_improvement_pct": ((avg_naive_wape - avg_lgb_wape) / avg_naive_wape) * 100,
    }

    return results, summary
