"""Evaluation metrics module for RETAILSMART SKU Demand Forecasting (Phase 2).

Implements:
- Safe WAPE with zero-denominator guard (returns None / NaN, never 0.0%).
- MAE, RMSE, and Percentage Forecast Bias.
- Micro (global pooled) vs Macro (unweighted average) WAPE.
- Segmented breakdowns by Forecast Horizon (1..7), Category, Velocity Tier (Fast/Med/Slow),
  and Intermittent/Zero-heavy SKUs.
- Store-level aggregated daily demand evaluation.
"""

from typing import Dict, List, Optional, Any
import numpy as np
import pandas as pd


def calculate_safe_wape(y_true: np.ndarray, y_pred: np.ndarray) -> Optional[float]:
    """Calculate Weighted Absolute Percentage Error (WAPE).

    Formula: WAPE = (sum |y_true - y_pred| / sum y_true) * 100
    If sum(y_true) == 0, returns None (Undefined) to prevent deceptive 0.0% reporting.
    """
    y_true_arr = np.asarray(y_true, dtype=float)
    y_pred_arr = np.asarray(y_pred, dtype=float)

    denom = np.sum(y_true_arr)
    if denom <= 0:
        return None
    return float((np.sum(np.abs(y_true_arr - y_pred_arr)) / denom) * 100.0)


def calculate_metrics_dict(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, Any]:
    """Calculate MAE, RMSE, WAPE, and Forecast Bias for a set of predictions."""
    y_true_arr = np.asarray(y_true, dtype=float)
    y_pred_arr = np.asarray(y_pred, dtype=float)
    n = len(y_true_arr)

    if n == 0:
        return {"count": 0, "total_actual": 0.0, "total_pred": 0.0, "mae": None, "rmse": None, "wape": None, "bias_pct": None}

    abs_diff = np.abs(y_true_arr - y_pred_arr)
    sq_diff = (y_true_arr - y_pred_arr) ** 2

    mae = float(np.mean(abs_diff))
    rmse = float(np.sqrt(np.mean(sq_diff)))
    wape = calculate_safe_wape(y_true_arr, y_pred_arr)

    sum_true = float(np.sum(y_true_arr))
    sum_pred = float(np.sum(y_pred_arr))

    if sum_true > 0:
        bias_pct = float(((sum_pred - sum_true) / sum_true) * 100.0)
    else:
        bias_pct = None

    return {
        "count": n,
        "total_actual": sum_true,
        "total_pred": sum_pred,
        "mae": mae,
        "rmse": rmse,
        "wape": wape,
        "bias_pct": bias_pct,
    }


def evaluate_forecast_dataframe(
    df: pd.DataFrame,
    true_col: str = "actual",
    pred_col: str = "pred",
) -> Dict[str, Any]:
    """Comprehensive evaluation of forecast performance across all required dimensions."""
    overall = calculate_metrics_dict(df[true_col].values, df[pred_col].values)

    # 1. Macro WAPE (Average of per-SKU WAPEs where denominator > 0)
    sku_wapes = []
    for _, sku_df in df.groupby("sku"):
        w = calculate_safe_wape(sku_df[true_col].values, sku_df[pred_col].values)
        if w is not None:
            sku_wapes.append(w)
    macro_wape = float(np.mean(sku_wapes)) if sku_wapes else None

    # 2. Horizon breakdown (h = 1..7)
    horizon_results = []
    if "horizon" in df.columns:
        for h, h_df in df.groupby("horizon"):
            m = calculate_metrics_dict(h_df[true_col].values, h_df[pred_col].values)
            m["horizon"] = int(h)
            horizon_results.append(m)

    # 3. Category breakdown
    category_results = []
    if "category_id" in df.columns:
        for cat, c_df in df.groupby("category_id"):
            m = calculate_metrics_dict(c_df[true_col].values, c_df[pred_col].values)
            m["category_id"] = str(cat)
            category_results.append(m)
        category_results.sort(key=lambda x: x["total_actual"], reverse=True)

    # 4. Velocity Tier breakdown (Fast, Medium, Slow)
    tier_results = []
    if "velocity_tier" in df.columns:
        for tier, t_df in df.groupby("velocity_tier"):
            m = calculate_metrics_dict(t_df[true_col].values, t_df[pred_col].values)
            m["velocity_tier"] = str(tier)
            tier_results.append(m)

    # 5. Intermittent / Zero-heavy SKUs (e.g. SKUs where actual zero proportion >= 70%)
    sku_zero_props = df.groupby("sku")[true_col].apply(lambda s: (s == 0).mean())
    intermittent_skus = set(sku_zero_props[sku_zero_props >= 0.70].index)
    intermittent_df = df[df["sku"].isin(intermittent_skus)]
    if len(intermittent_df) > 0:
        intermittent_metrics = calculate_metrics_dict(
            intermittent_df[true_col].values, intermittent_df[pred_col].values
        )
        intermittent_metrics["sku_count"] = len(intermittent_skus)
    else:
        intermittent_metrics = None

    # 6. Store-level Aggregated Daily Demand Evaluation
    # (Sum across all SKUs per target date: Total Store Units Actual vs Predicted)
    if "target_date" in df.columns:
        daily_store = df.groupby("target_date").agg(
            total_actual=(true_col, "sum"),
            total_pred=(pred_col, "sum")
        ).reset_index()
        store_metrics = calculate_metrics_dict(
            daily_store["total_actual"].values, daily_store["total_pred"].values
        )
        store_metrics["num_days"] = len(daily_store)
        store_metrics["daily_mean_actual"] = float(daily_store["total_actual"].mean())
        store_metrics["daily_mean_pred"] = float(daily_store["total_pred"].mean())
    else:
        store_metrics = None

    return {
        "overall": overall,
        "macro_wape": macro_wape,
        "horizon_breakdown": horizon_results,
        "category_breakdown": category_results,
        "tier_breakdown": tier_results,
        "intermittent_metrics": intermittent_metrics,
        "store_aggregate_metrics": store_metrics,
    }
