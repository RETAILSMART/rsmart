"""RETAILSMART AI-01 — 7-day forward demand forecast (inference).

Loads the trained LightGBM artifact, builds features strictly from data known
at the forecast origin T (last available sales date unless overridden) and
predicts T+1..T+7 for every SKU. Publishes the result as the AI-01 envelope
consumed by AI-02/03/04 and by the backend.

Notes:
- Future holidays come from vietnam_holidays.csv (a pre-known calendar), so
  using them is not leakage. Future promotions are unknown -> 0 (stated in warnings).
- Output carries both the expected value (float, use for planning) and the
  UOM-rounded operational value (integers for discrete units).
"""

from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from ai_output_contract import build_envelope, write_envelope
from retailsmart_feature_engineering import RetailsmartFeaturePipeline
from retailsmart_forecast_config import (
    DATA_CSV_PATH,
    DATASET_VERSION,
    MODEL_OUTPUT_PATH,
    PROVENANCE_TAG,
    HORIZON_DAYS,
)
from retailsmart_models import RetailsmartLGBMForecaster

AI_DIR = Path(__file__).resolve().parent.parent
HOLIDAYS_CSV_PATH = AI_DIR / "data" / "processed" / "vietnam_holidays.csv"


def _load_future_holidays(path: Path) -> Dict[pd.Timestamp, int]:
    if not path.exists():
        return {}
    hol = pd.read_csv(path, usecols=["date", "is_holiday"])
    hol["date"] = pd.to_datetime(hol["date"])
    return dict(zip(hol["date"], hol["is_holiday"].astype(int)))


def forecast_next_7_days(
    origin_date: Optional[str] = None,
    model_path: Path = MODEL_OUTPUT_PATH,
    data_path: Path = DATA_CSV_PATH,
    holidays_path: Path = HOLIDAYS_CSV_PATH,
    raw_df: Optional[pd.DataFrame] = None,
    forecaster: Optional[RetailsmartLGBMForecaster] = None,
) -> Tuple[pd.DataFrame, Dict]:
    """Return (forecast_df, info) for horizons 1..7 from the origin date."""
    raw_df = raw_df if raw_df is not None else pd.read_csv(data_path)
    pipeline = RetailsmartFeaturePipeline(raw_df)
    last_date = pipeline.sales_pivot.index.max()
    origin = pd.Timestamp(origin_date) if origin_date else last_date
    if origin > last_date:
        raise ValueError(f"Origin {origin.date()} is after the last observed sales date {last_date.date()}.")

    feats = pipeline.extract_features_for_origin(origin, horizon_days=HORIZON_DAYS, include_target=False)

    # Fill the pre-known holiday calendar for target dates beyond the sales dataset.
    holidays = _load_future_holidays(holidays_path)
    holiday_filled = 0
    if holidays:
        for h in range(1, HORIZON_DAYS + 1):
            target = origin + pd.Timedelta(days=h)
            if target not in pipeline.holiday_series.index and target in holidays:
                feats.loc[feats["horizon"] == h, "is_holiday"] = holidays[target]
                holiday_filled += 1

    forecaster = forecaster or RetailsmartLGBMForecaster.load(str(model_path))
    expected = forecaster.predict(feats)
    unit_ids = [pipeline.sku_metadata.loc[s, "unit_id"] for s in feats["sku"]]
    operational = forecaster.postprocess_for_uom(expected, unit_ids)

    out = pd.DataFrame({
        "sku": feats["sku"].values,
        "categoryId": [pipeline.sku_metadata.loc[s, "category_id"] for s in feats["sku"]],
        "unitId": unit_ids,
        "forecastOrigin": origin.date().isoformat(),
        "forecastDate": pd.to_datetime(feats["target_date"]).dt.date.astype(str).values,
        "horizon": feats["horizon"].astype(int).values,
        "expectedUnits": np.round(expected.astype(float), 4),
        "operationalUnits": operational.astype(float),
    }).sort_values(["sku", "horizon"]).reset_index(drop=True)

    info = {
        "origin": origin.date(),
        "dataAsOf": last_date.date(),
        "modelVersion": forecaster.metadata_.get("model_version", "unknown"),
        "targetTransform": forecaster.target_transform,
        "holidayDaysFilledFromCalendar": holiday_filled,
        "skuCount": int(out["sku"].nunique()),
    }
    return out, info


def build_ai01_envelope(forecast_df: pd.DataFrame, info: Dict, evaluation_date: Optional[date] = None):
    evaluation_date = evaluation_date or date.today()
    warnings: List[str] = [
        "Mô hình huấn luyện trên dữ liệu mô phỏng (synthetic_mini_store_v2); chưa kiểm chứng trên hóa đơn thật.",
        "Khuyến mãi tương lai chưa biết nên đặt on_promotion = 0 cho toàn bộ ngày dự báo.",
        "Dùng expectedUnits cho lập kế hoạch; operationalUnits đã làm tròn theo đơn vị tính.",
    ]
    gap_days = (evaluation_date - info["dataAsOf"]).days
    if gap_days > 1:
        warnings.append(
            f"Dữ liệu bán hàng dừng ở {info['dataAsOf'].isoformat()}, cũ hơn ngày đánh giá {gap_days} ngày; "
            "các module sau sẽ ánh xạ dự báo theo thứ trong tuần."
        )
    store_daily = forecast_df.groupby("forecastDate")["expectedUnits"].sum().round(2)
    summary = {
        "forecastOrigin": info["origin"].isoformat(),
        "horizonDays": HORIZON_DAYS,
        "skuCount": info["skuCount"],
        "targetTransform": info["targetTransform"],
        "storeDailyExpectedUnits": store_daily.to_dict(),
        "dataGapDays": gap_days,
    }
    return build_envelope(
        "AI-01",
        forecast_df.to_dict(orient="records"),
        evaluation_date=evaluation_date,
        data_as_of=info["dataAsOf"],
        model_version=info["modelVersion"],
        dataset_version=DATASET_VERSION,
        provenance=PROVENANCE_TAG,
        is_synthetic=True,
        warnings=warnings,
        summary=summary,
    )


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-01 7-day forward forecast")
    parser.add_argument("--origin", type=str, default=None, help="Forecast origin YYYY-MM-DD (default: last sales date)")
    parser.add_argument("--date", type=str, default=None, help="Business evaluation date YYYY-MM-DD (default: today)")
    args = parser.parse_args()
    eval_date = date.fromisoformat(args.date) if args.date else date.today()
    df, info = forecast_next_7_days(origin_date=args.origin)
    path = write_envelope(build_ai01_envelope(df, info, eval_date))
    print(f"AI-01 forecast written: {path} ({len(df)} rows, origin {info['origin']})")


if __name__ == "__main__":
    main()
