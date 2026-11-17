"""RETAILSMART AI-01 — 7-day forward demand forecast (inference).

Loads the trained LightGBM artifact, builds features strictly from data known
at the forecast origin T (last available sales date unless overridden) and
predicts T+1..T+7 for every SKU. Publishes the result as the AI-01 envelope
consumed by AI-02/03/04 and by the backend.

Notes:
- Future holidays come from vietnam_holidays.csv (a pre-known calendar), so
  using them is not leakage. Future promotions are unknown -> 0 (stated in warnings).
- Phase 6 · S2: sales history = REAL invoices of DB rsmart when the DB has any (rsmart_sales_history), otherwise the
  synthetic dataset. With real history a SKU needs ≥ 28 days since it went on sale (owner decision 17/11/2026); fewer
  days → summary.insufficientHistoryDays (not forecast). Stock-out days (≥ 2 h) are excluded from rolling statistics.
  The model itself is still trained on synthetic data → isSynthetic stays true.
- Output carries both the expected value (float, use for planning) and the
  UOM-rounded operational value (integers for discrete units).
- F-03 (v3): SKU keys are rsmart codes (San_pham.maSKU) and the SKU/category/unit
  indices come from the encoder saved in the model artifact. SKUs the model never
  saw (new products, no history) are cold-start: listed in summary.coldStartSkus,
  never forecast with another SKU's index.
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
from rsmart_data import RsmartSnapshot, load_snapshot
from rsmart_sales_history import MIN_HISTORY_DAYS, REAL_PROVENANCE
from rsmart_training_data import load_sales_frame, products_without_history
from retailsmart_forecast_config import (
    DATA_CSV_PATH,
    DATASET_VERSION,
    MODEL_OUTPUT_PATH,
    PROVENANCE_TAG,
    HORIZON_DAYS,
)
from retailsmart_models import RetailsmartLGBMForecaster
from ai01_forecast_reader import MAX_FORECAST_GAP_DAYS

AI_DIR = Path(__file__).resolve().parent.parent
HOLIDAYS_CSV_PATH = AI_DIR / "data" / "processed" / "vietnam_holidays.csv"


def _today_vn() -> date:
    """Ngày nghiệp vụ hôm nay theo giờ Việt Nam (máy chạy cron có thể đặt múi giờ khác)."""
    from datetime import datetime

    from rsmart_data import VN_TZ

    return datetime.now(VN_TZ).date()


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
    snapshot: Optional[RsmartSnapshot] = None,
    as_of: Optional[date] = None,
) -> Tuple[pd.DataFrame, Dict]:
    """Return (forecast_df, info) for horizons 1..7 from the origin date (rsmart SKU codes).

    `as_of` = evaluation date (real invoices of that day are incomplete and excluded from the history).
    """
    forecaster = forecaster or RetailsmartLGBMForecaster.load(str(model_path))
    encoder = forecaster.metadata_.get("sku_encoder")
    if not encoder:
        raise RuntimeError(
            f"Model {forecaster.metadata_.get('model_version', model_path)} chưa lưu bảng mã SKU (F-03) — "
            "huấn luyện lại: python ai/src/retailsmart_train.py"
        )
    snap = snapshot
    history = None
    if raw_df is None:
        snap = snap or load_snapshot()
        raw_df, src = load_sales_frame(snap, data_path, as_of=as_of)
        history = src["history"]
    insufficient: Dict[str, int] = history.insufficient if history is not None else {}
    sales_history = history.summary() if history is not None else {"source": "SYNTHETIC", "datasetVersion": DATASET_VERSION}
    model_version = forecaster.metadata_.get("model_version", "unknown")
    if raw_df.empty:
        # Có hóa đơn thật nhưng chưa mặt hàng nào đủ 28 ngày → không dự báo, mọi mặt hàng "chưa đủ dữ liệu"
        cold = set(products_without_history(snap, raw_df)) - set(insufficient) if snap is not None else set()
        empty = pd.DataFrame(columns=[
            "sku", "categoryId", "unitId", "forecastOrigin", "forecastDate", "horizon", "expectedUnits", "operationalUnits",
        ])
        return empty, {
            "origin": history.data_end, "dataAsOf": history.data_end, "modelVersion": model_version,
            "targetTransform": forecaster.target_transform, "holidayDaysFilledFromCalendar": 0, "skuCount": 0,
            "coldStartSkus": sorted(cold), "insufficientHistoryDays": insufficient, "salesHistory": sales_history,
        }
    if history is not None:
        return _forecast_real(raw_df, history, forecaster, encoder, snap, holidays_path, origin_date, sales_history)
    pipeline = RetailsmartFeaturePipeline(raw_df, encoder=encoder)
    cold_start = set(pipeline.unknown_skus)
    if snap is not None:
        cold_start |= set(products_without_history(snap, raw_df))
    last_date = pipeline.sales_pivot.index.max()
    origin = pd.Timestamp(origin_date) if origin_date else last_date
    if origin > last_date:
        raise ValueError(f"Origin {origin.date()} is after the last observed sales date {last_date.date()}.")

    feats, holiday_filled = _features(pipeline, origin, holidays_path)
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
        "modelVersion": model_version,
        "targetTransform": forecaster.target_transform,
        "holidayDaysFilledFromCalendar": holiday_filled,
        "skuCount": int(out["sku"].nunique()),
        "coldStartSkus": sorted(cold_start),
        "insufficientHistoryDays": {},
        "salesHistory": sales_history,
        "forecastMethod": "LGBM",
    }
    return out, info


def _features(pipeline: RetailsmartFeaturePipeline, origin: pd.Timestamp, holidays_path: Path) -> Tuple[pd.DataFrame, int]:
    """Đặc trưng tại gốc T (chỉ dữ liệu ≤ T) + lịch nghỉ lễ đã biết cho các ngày mục tiêu ngoài dữ liệu bán."""
    feats = pipeline.extract_features_for_origin(origin, horizon_days=HORIZON_DAYS, include_target=False)
    holidays = _load_future_holidays(holidays_path)
    filled = 0
    for h in range(1, HORIZON_DAYS + 1):
        target = origin + pd.Timedelta(days=h)
        if holidays and target not in pipeline.holiday_series.index and target in holidays:
            feats.loc[feats["horizon"] == h, "is_holiday"] = holidays[target]
            filled += 1
    return feats, filled


# Baseline MA14 — dự báo chính khi lịch sử là hóa đơn thật (chủ dự án chốt 17/11/2026: mô hình học trên dữ liệu mô phỏng
# chưa qua quality gate §16.3 trên dữ liệu thật → chạy song song để so, chỉ thay baseline khi thắng ≥ 8 tuần).
BASELINE_METHOD = "BASELINE_MA14"
BASELINE_WINDOW_DAYS = 14
BASELINE_MIN_OBSERVED_DAYS = 7      # POC heuristic: < 7 ngày còn hàng trong 14 ngày → dùng 28 ngày
SHADOW_DEVIATION_FACTOR = 2.0       # chỉ để thống kê độ lệch mô hình ↔ baseline (không dùng để chọn)


def _baseline_ma14(frame: pd.DataFrame, origin: pd.Timestamp) -> Dict[str, float]:
    """Trung bình bán / ngày của 14 ngày tới gốc T, bỏ ngày bị kiểm duyệt (NaN); ít ngày còn hàng → 28 ngày; không có → NaN."""
    pivot = frame.assign(date=pd.to_datetime(frame["date"])).pivot(index="date", columns="sku", values="sales_units")
    w14 = pivot.loc[origin - pd.Timedelta(days=BASELINE_WINDOW_DAYS - 1):origin]
    w28 = pivot.loc[origin - pd.Timedelta(days=27):origin]
    m14, n14, m28 = w14.mean(), w14.count(), w28.mean()
    return {s: float(m14[s] if n14[s] >= BASELINE_MIN_OBSERVED_DAYS else m28[s]) for s in pivot.columns}


def _forecast_real(
    frame: pd.DataFrame,
    history,
    forecaster: RetailsmartLGBMForecaster,
    encoder: Dict,
    snap: Optional[RsmartSnapshot],
    holidays_path: Path,
    origin_date: Optional[str],
    sales_history: Dict,
) -> Tuple[pd.DataFrame, Dict]:
    """Hóa đơn thật: dự báo chính = baseline MA14 cho mọi mặt hàng đủ 28 ngày; LightGBM (mã nó biết) = modelExpectedUnits."""
    insufficient = history.insufficient
    last_date = pd.Timestamp(history.data_end)
    origin = pd.Timestamp(origin_date) if origin_date else last_date
    if origin > last_date:
        raise ValueError(f"Origin {origin.date()} is after the last observed sales date {last_date.date()}.")
    hist_frame = frame[pd.to_datetime(frame["date"]) <= origin]
    base = _baseline_ma14(hist_frame, origin)
    censored_all = sorted(s for s, v in base.items() if np.isnan(v))

    # Mô hình chạy song song (shadow) cho mã có trong bảng mã của model
    pipeline = RetailsmartFeaturePipeline(hist_frame, encoder=encoder)
    feats, holiday_filled = _features(pipeline, origin, holidays_path)
    model_pred = dict(zip(zip(feats["sku"], feats["horizon"].astype(int)), forecaster.predict(feats).astype(float)))

    meta = frame.drop_duplicates("sku").set_index("sku")
    rows = []
    for sku in sorted(s for s, v in base.items() if not np.isnan(v)):
        unit = meta.loc[sku, "unit_id"]
        op = forecaster.postprocess_for_uom(np.full(HORIZON_DAYS, base[sku]), [unit] * HORIZON_DAYS)
        for h in range(1, HORIZON_DAYS + 1):
            m = model_pred.get((sku, h))
            rows.append({
                "sku": sku,
                "categoryId": meta.loc[sku, "category_id"],
                "unitId": unit,
                "forecastOrigin": origin.date().isoformat(),
                "forecastDate": (origin + pd.Timedelta(days=h)).date().isoformat(),
                "horizon": h,
                "expectedUnits": round(base[sku], 4),
                "operationalUnits": float(op[h - 1]),
                "forecastMethod": BASELINE_METHOD,
                "modelExpectedUnits": None if m is None else round(m, 4),
            })
    out = pd.DataFrame(rows)

    # So sánh mô hình ↔ baseline (sinh từ dữ liệu — INV-13)
    ratios = []
    for sku in out["sku"].unique() if len(out) else []:
        m7 = [model_pred.get((sku, h)) for h in range(1, HORIZON_DAYS + 1)]
        if None not in m7 and base[sku] > 0:
            ratios.append(sum(m7) / (base[sku] * HORIZON_DAYS))
    shadow = {
        "modelVersion": forecaster.metadata_.get("model_version", "unknown"),
        "comparedSkus": len(ratios),
        "modelUnknownSkus": len(pipeline.unknown_skus),
        "medianModelToBaselineRatio": round(float(np.median(ratios)), 3) if ratios else None,
        "skusModelOver2x": sum(1 for r in ratios if r > SHADOW_DEVIATION_FACTOR),
        "skusModelUnderHalf": sum(1 for r in ratios if r < 1 / SHADOW_DEVIATION_FACTOR),
        "switchPolicy": "Chỉ thay baseline khi mô hình thắng trên ≥ 8 tuần dữ liệu thật (CLAUDE.md §16.3).",
    }
    cold = set(products_without_history(snap, frame)) if snap is not None else set()
    cold -= set(insufficient) | set(censored_all)
    info = {
        "origin": origin.date(),
        "dataAsOf": last_date.date(),
        "modelVersion": f"{BASELINE_METHOD.lower()}+shadow:{shadow['modelVersion']}",
        "targetTransform": "none",
        "holidayDaysFilledFromCalendar": holiday_filled,
        "skuCount": int(out["sku"].nunique()) if len(out) else 0,
        "coldStartSkus": sorted(cold),
        "insufficientHistoryDays": insufficient,
        "censoredHistorySkus": censored_all,
        "salesHistory": sales_history,
        "forecastMethod": BASELINE_METHOD,
        "shadowModel": shadow,
    }
    return out, info


def build_ai01_envelope(forecast_df: pd.DataFrame, info: Dict, evaluation_date: Optional[date] = None):
    evaluation_date = evaluation_date or _today_vn()
    hist = info.get("salesHistory") or {"source": "SYNTHETIC"}
    real = hist.get("source") == REAL_PROVENANCE
    if real:
        shadow = info.get("shadowModel") or {}
        warnings: List[str] = [
            f"Lịch sử bán: hóa đơn thật {hist['storeStart']} → {hist['dataEnd']} ({hist['realDays']} ngày, "
            f"{hist.get('invoiceCount', 0)} hóa đơn).",
            "Dự báo chính = trung bình bán 14 ngày gần nhất của từng mặt hàng (bỏ ngày hết hàng; ít ngày còn hàng thì 28 ngày)"
            " — chưa tính thứ trong tuần, lễ, khuyến mại. Mô hình LightGBM (huấn luyện trên dữ liệu mô phỏng) chạy song song "
            "(modelExpectedUnits) để so; chỉ thay baseline khi thắng trên ≥ 8 tuần dữ liệu thật (CLAUDE.md §16.3, chủ dự án "
            "chốt 17/11/2026).",
        ]
        if shadow.get("comparedSkus"):
            warnings.append(
                f"So với baseline, mô hình lệch > 2 lần ở {shadow['skusModelOver2x']} mặt hàng (cao) và "
                f"{shadow['skusModelUnderHalf']} mặt hàng (thấp) / {shadow['comparedSkus']} mặt hàng so được "
                f"(tỷ lệ trung vị {shadow['medianModelToBaselineRatio']})."
            )
        if hist.get("censoredSkuDays"):
            warnings.append(
                f"{hist['censoredSkuDays']} ngày-mặt hàng hết hàng ≥ {hist['censorMinHours']:g} giờ được loại khỏi thống kê "
                "trượt (bán 0 do hết hàng, không phải do không có cầu)."
            )
        if hist.get("weatherMissingDays"):
            warnings.append(
                f"{hist['weatherMissingDays']}/{hist['realDays']} ngày chưa có dữ liệu thời tiết (file thời tiết chưa cập nhật)."
            )
    else:
        warnings = ["Mô hình huấn luyện trên dữ liệu mô phỏng (synthetic_mini_store_v2); chưa kiểm chứng trên hóa đơn thật."]
    warnings += [
        "Khuyến mãi tương lai chưa biết nên đặt on_promotion = 0 cho toàn bộ ngày dự báo.",
        "Dùng expectedUnits cho lập kế hoạch; operationalUnits đã làm tròn theo đơn vị tính.",
    ]
    insufficient = info.get("insufficientHistoryDays") or {}
    if insufficient:
        warnings.append(
            f"{len(insufficient)} mặt hàng mới có dưới {MIN_HISTORY_DAYS} ngày lịch sử bán — chưa dự báo (chủ dự án chốt 17/11/2026)."
        )
    gap_days = (evaluation_date - info["dataAsOf"]).days
    if gap_days > MAX_FORECAST_GAP_DAYS:
        warnings.append(
            f"Dữ liệu bán hàng dừng ở {info['dataAsOf'].isoformat()}, cũ hơn ngày đánh giá {gap_days} ngày "
            f"(tối đa {MAX_FORECAST_GAP_DAYS}): AI-02/03/04 trả 'Thiếu dữ liệu' thay vì dùng dự báo cũ (F-04)."
        )
    censored_all = info.get("censoredHistorySkus") or []
    if censored_all:
        warnings.append(f"{len(censored_all)} mặt hàng gần như hết hàng suốt 28 ngày qua — không đo được nhu cầu, chưa dự báo.")
    cold = info.get("coldStartSkus") or []
    if cold:
        warnings.append(f"{len(cold)} mặt hàng chưa có lịch sử bán (cold-start) — chưa dự báo, không đoán.")
    store_daily = (
        forecast_df.groupby("forecastDate")["expectedUnits"].sum().round(2) if len(forecast_df) else pd.Series(dtype=float)
    )
    summary = {
        "forecastOrigin": info["origin"].isoformat(),
        "horizonDays": HORIZON_DAYS,
        "skuCount": info["skuCount"],
        "targetTransform": info["targetTransform"],
        "storeDailyExpectedUnits": store_daily.to_dict(),
        "dataGapDays": gap_days,
        "maxForecastGapDays": MAX_FORECAST_GAP_DAYS,
        "skuCodeSystem": "rsmart",
        "coldStartCount": len(cold),
        "coldStartSkus": cold,
        "insufficientHistoryCount": len(insufficient),
        "insufficientHistoryDays": insufficient,
        "censoredHistorySkus": censored_all,
        "salesHistory": hist,
        "forecastMethod": info.get("forecastMethod", "LGBM"),
        **({"shadowModel": info["shadowModel"]} if info.get("shadowModel") else {}),
    }
    return build_envelope(
        "AI-01",
        forecast_df.to_dict(orient="records"),
        evaluation_date=evaluation_date,
        data_as_of=info["dataAsOf"],
        model_version=info["modelVersion"],
        dataset_version=REAL_PROVENANCE.lower() if real else DATASET_VERSION,
        # Hóa đơn thật: dự báo chính tính hoàn toàn từ hóa đơn (baseline); mô hình mô phỏng chỉ chạy song song.
        provenance=f"{BASELINE_METHOD}:{REAL_PROVENANCE}+SHADOW:{PROVENANCE_TAG}" if real else PROVENANCE_TAG,
        is_synthetic=not real,
        warnings=warnings,
        summary=summary,
    )


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-01 7-day forward forecast")
    parser.add_argument("--origin", type=str, default=None, help="Forecast origin YYYY-MM-DD (default: last sales date)")
    parser.add_argument("--date", type=str, default=None, help="Business evaluation date YYYY-MM-DD (default: today)")
    args = parser.parse_args()
    eval_date = date.fromisoformat(args.date) if args.date else _today_vn()
    df, info = forecast_next_7_days(origin_date=args.origin)
    path = write_envelope(build_ai01_envelope(df, info, eval_date))
    print(f"AI-01 forecast written: {path} ({len(df)} rows, origin {info['origin']})")


if __name__ == "__main__":
    main()
