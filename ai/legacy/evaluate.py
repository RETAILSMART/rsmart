"""Evaluation metrics and comparison module for AI-01.

Provides MAE, RMSE, and WAPE calculation, per-family breakdowns,
and comparison between Baseline and Machine Learning models.
"""

from typing import Dict, Any
import numpy as np
import pandas as pd


def calculate_wape(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Calculate Weighted Absolute Percentage Error (WAPE).

    WAPE = (sum |y_true - y_pred| / sum y_true) * 100
    Standard metric in retail supply chain demand forecasting.
    """
    y_true_arr = np.asarray(y_true, dtype=float)
    y_pred_arr = np.asarray(y_pred, dtype=float)
    denom = np.sum(y_true_arr)
    if denom == 0:
        return 0.0 if np.all(y_pred_arr == 0) else 100.0
    return float((np.sum(np.abs(y_true_arr - y_pred_arr)) / denom) * 100.0)


def calculate_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
    """Calculate MAE, RMSE, and WAPE for given predictions."""
    y_true_arr = np.asarray(y_true, dtype=float)
    y_pred_arr = np.asarray(y_pred, dtype=float)
    
    mae = float(np.mean(np.abs(y_true_arr - y_pred_arr)))
    rmse = float(np.sqrt(np.mean((y_true_arr - y_pred_arr) ** 2)))
    wape = calculate_wape(y_true_arr, y_pred_arr)
    
    return {
        "mae": mae,
        "rmse": rmse,
        "wape": wape,
    }


def evaluate_dataframe(
    df: pd.DataFrame,
    true_col: str = "sales",
    pred_col: str = "sales_pred",
    group_col: str = "family"
) -> Dict[str, Any]:
    """Evaluate overall and per-group metrics (e.g. per product family)."""
    overall = calculate_metrics(df[true_col].values, df[pred_col].values)
    
    per_group = []
    for grp_val, grp_df in df.groupby(group_col):
        grp_metrics = calculate_metrics(grp_df[true_col].values, grp_df[pred_col].values)
        per_group.append({
            group_col: grp_val,
            "total_sales": float(grp_df[true_col].sum()),
            "mae": grp_metrics["mae"],
            "rmse": grp_metrics["rmse"],
            "wape": grp_metrics["wape"],
            "count": len(grp_df)
        })
    
    per_group_df = pd.DataFrame(per_group).sort_values("total_sales", ascending=False)
    
    return {
        "overall": overall,
        "by_group": per_group_df
    }


def format_comparison_table(
    baseline_metrics: Dict[str, float],
    lgb_metrics: Dict[str, float]
) -> pd.DataFrame:
    """Format side-by-side comparison between Baseline and LightGBM."""
    records = []
    for metric in ["mae", "rmse", "wape"]:
        base_val = baseline_metrics[metric]
        lgb_val = lgb_metrics[metric]
        diff = lgb_val - base_val
        rel_diff = ((lgb_val - base_val) / base_val * 100) if base_val != 0 else 0.0
        better = "LightGBM" if diff < 0 else ("Baseline" if diff > 0 else "Equal")
        
        unit = "%" if metric == "wape" else ""
        records.append({
            "Metric": metric.upper(),
            f"Seasonal Naive ({unit})" if unit else "Seasonal Naive": f"{base_val:.4f}{unit}",
            f"LightGBM ({unit})" if unit else "LightGBM": f"{lgb_val:.4f}{unit}",
            "Diff (LGB - Base)": f"{diff:+.4f}{unit}",
            "Relative Improvement": f"{-rel_diff:+.2f}%",
            "Winner": better
        })
    return pd.DataFrame(records)
