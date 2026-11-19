"""Huấn luyện & đánh giá AI-01 v4 (Phase 6 · S3 — chủ dự án chốt 17/11/2026).

1. Kiểm tra trước huấn luyện (SHA-256, số dòng, mã hàng, không âm / NaN / trùng khóa, model cũ còn nguyên, không rò rỉ).
2. Ma trận huấn luyện: gốc T mỗi 3 ngày, 21 bước, mục tiêu ≤ 30/06/2026; bộ đặc trưng v4 (không mã hàng).
3. Optuna (ngân sách nhỏ, tập huấn luyện thưa) + dừng sớm trên tập TUNE (tháng 7) — F-12.
4. Khoảng dự báo P50/P90/P95 cho MỌI phương pháp: split-conformal trên tập CALIB (tháng 7) — F-05.
5. Holdout tháng 8: 4 cửa sổ tuần (7 ngày, so được với v3) + 2 gốc 21 ngày; so với baseline mạnh nhất (F-10, §16.3);
   hàng gián đoạn chấm thêm bằng pinball P90 (CLAUDE.md §12 AI-01.5).
6. Kiểm "chuyển sang hóa đơn": dự báo trên bộ hóa đơn mẫu 35 ngày so với mức bán thực của nó (lý do bỏ mã hàng).
7. Lưu artifact v4 (v3 chuyển vào models/archive/ — INV-12), snapshot CSV, báo cáo AI_FINAL_04 (mọi số sinh từ code — INV-13).
Toàn bộ trên DỮ LIỆU MÔ PHỎNG (synthetic_mini_store_v2) — không phải độ chính xác tại cửa hàng.
"""

from __future__ import annotations

import hashlib
import json
import platform
import shutil
import subprocess
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import lightgbm
import numpy as np
import pandas as pd

from forecast_methods import (
    INTERMITTENT_CLASSES,
    METHOD_LABELS,
    METHODS,
    IntervalTable,
    demand_classes,
    method_forecasts,
)
from retailsmart_feature_engineering import (
    FEATURE_COLUMNS,
    FEATURE_SET,
    HORIZON_MAX,
    RetailsmartFeaturePipeline,
    verify_leakage_immunity,
)
from retailsmart_forecast_config import (
    CALIB_ORIGINS,
    CPU_THREADS,
    DATA_CSV_PATH,
    DATA_METADATA_PATH,
    DATASET_VERSION,
    EARLY_STOPPING_ROUNDS,
    EXPECTED_CSV_SHA256,
    EXPECTED_MAPPED_SKU_COUNT,
    EXPECTED_SKU_COUNT,
    EXPECTED_TOTAL_RECORDS,
    FORECAST_SNAPSHOT_PATH,
    HOLDOUT_21D_ORIGINS,
    HOLDOUT_WINDOWS,
    LEGACY_KAGGLE_MODEL_PATH,
    LGBM_PARAMS,
    MODEL_V4_PATH as MODEL_OUTPUT_PATH,
    MODEL_V4_VERSION as MODEL_VERSION,
    MODELS_DIR,
    OPTUNA_ORIGIN_FREQ,
    OPTUNA_TRIALS,
    PREVIOUS_MODEL_PATH,
    PROVENANCE_TAG,
    RANDOM_SEED,
    REPORT_OUTPUT_PATH,
    SKU_CODE_SYSTEM,
    TRAIN_ORIGIN_END,
    TRAIN_ORIGIN_FREQ,
    TRAIN_ORIGIN_START,
    TUNE_ORIGINS,
)
from retailsmart_metrics import calculate_metrics_dict, calculate_safe_wape
from retailsmart_models import RetailsmartLGBMForecaster
from rsmart_data import load_snapshot
from rsmart_training_data import load_training_frame, products_without_history

VELOCITY_MIN_FAST_MEDIUM = 0.6   # giống phân tầng v3: ≥ 0,6 đơn vị / ngày (MA28 tại gốc) = nhóm nhanh + vừa
TRANSFER_SKUS_MIN_SALES = 20     # mặt hàng có ≥ 20 đơn vị bán trong 28 ngày mẫu mới đưa vào bảng kiểm chuyển giao


def run_pre_training_verification() -> Tuple[bool, Dict[str, Any]]:
    if not DATA_METADATA_PATH.exists():
        return False, {"error": f"Thiếu metadata {DATA_METADATA_PATH}"}
    if not DATA_CSV_PATH.exists():
        return False, {"error": f"Thiếu dữ liệu {DATA_CSV_PATH}"}
    sha = hashlib.sha256(DATA_CSV_PATH.read_bytes()).hexdigest()
    if sha != EXPECTED_CSV_SHA256:
        return False, {"error": f"SHA-256 lệch: {sha}"}
    df = pd.read_csv(DATA_CSV_PATH)
    checks = {
        "rows": len(df) == EXPECTED_TOTAL_RECORDS,
        "skus": df["sku"].nunique() == EXPECTED_SKU_COUNT,
        "bounds": df["date"].min() == "2025-01-01" and df["date"].max() == "2026-08-31",
        "non_negative": bool((df["sales_units"] >= 0).all()),
        "no_nan": int(df.isna().sum().sum()) == 0,
        "unique_keys": int(df.duplicated(subset=["date", "sku"]).sum()) == 0,
        "provenance": bool((df["data_provenance"] == "SYNTHETIC_OFFLINE_FOR_STUDY").all()),
        "legacy_model": LEGACY_KAGGLE_MODEL_PATH.exists(),
    }
    bad = [k for k, ok in checks.items() if not ok]
    if bad:
        return False, {"error": f"Kiểm tra thất bại: {bad}"}
    return True, {"sha256": sha, **checks}


def _matrix(pipeline: RetailsmartFeaturePipeline, origins: List[pd.Timestamp], horizons: int,
            max_target: Optional[pd.Timestamp] = None) -> pd.DataFrame:
    """Ma trận đặc trưng gọn (chỉ đặc trưng + mục tiêu, float32/int32) — máy 8 GB RAM."""
    parts = []
    for o in origins:
        df = pipeline.extract_features_for_origin(o, horizons, include_target=True)
        if max_target is not None:
            df = df[pd.to_datetime(df["target_date"]) <= max_target]
        df = df[df["target_sales"].notna()]
        parts.append(df[FEATURE_COLUMNS + ["target_sales"]].astype(
            {c: (np.int32 if c in ("cat_idx", "unit_idx", "day_of_week", "month", "horizon") else np.float32)
             for c in FEATURE_COLUMNS + ["target_sales"]}
        ))
    return pd.concat(parts, ignore_index=True)


def _tune(pipeline: RetailsmartFeaturePipeline, tune_df: pd.DataFrame) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    import optuna

    optuna.logging.set_verbosity(optuna.logging.WARNING)
    sparse_origins = pd.date_range(TRAIN_ORIGIN_START, TRAIN_ORIGIN_END, freq=OPTUNA_ORIGIN_FREQ)
    sparse = _matrix(pipeline, list(sparse_origins), HORIZON_MAX)
    y_tune = tune_df["target_sales"].to_numpy()
    trials: List[Dict[str, Any]] = []

    def objective(trial) -> float:
        params = {
            **LGBM_PARAMS,
            "num_leaves": trial.suggest_int("num_leaves", 15, 127, log=True),
            "min_child_samples": trial.suggest_int("min_child_samples", 20, 200, log=True),
            "learning_rate": trial.suggest_float("learning_rate", 0.02, 0.15, log=True),
            "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
            "subsample": trial.suggest_float("subsample", 0.6, 1.0),
            "subsample_freq": 1,
            "reg_lambda": trial.suggest_float("reg_lambda", 1e-3, 10.0, log=True),
            "tweedie_variance_power": trial.suggest_float("tweedie_variance_power", 1.05, 1.6),
            "max_depth": -1,
        }
        m = RetailsmartLGBMForecaster(params=params).fit(
            sparse, sparse["target_sales"].to_numpy(), eval_set=(tune_df, y_tune), early_stopping_rounds=EARLY_STOPPING_ROUNDS
        )
        wape = calculate_safe_wape(y_tune, m.predict(tune_df))
        trials.append({"trial": trial.number, "wape": wape, "trees": int(m.model.best_iteration_ or 0), **trial.params})
        return float(wape)

    study = optuna.create_study(direction="minimize", sampler=optuna.samplers.TPESampler(seed=RANDOM_SEED))
    study.optimize(objective, n_trials=OPTUNA_TRIALS, show_progress_bar=False)
    best = {**LGBM_PARAMS, **study.best_params, "subsample_freq": 1, "max_depth": -1}
    return best, trials


def _methods_at(pipeline: RetailsmartFeaturePipeline, model: RetailsmartLGBMForecaster, origin: pd.Timestamp,
                horizons: int) -> pd.DataFrame:
    """Dự báo mọi phương pháp + thực tế tại gốc T (dữ liệu ≤ T)."""
    feats = pipeline.extract_features_for_origin(origin, horizons, include_target=True)
    pred = dict(zip(zip(feats["sku"], feats["horizon"].astype(int)), model.predict(feats).astype(float)))
    sub = pipeline.sales_pivot.loc[:origin]
    classes = demand_classes(sub, origin)
    mf = method_forecasts(sub, origin, pipeline.skus, horizons, model_pred=pred, classes=classes)
    mf["actual"] = feats.sort_values(["sku", "horizon"])["target_sales"].to_numpy()
    m28 = sub.loc[origin - pd.Timedelta(days=27):origin].mean()
    mf["fast_medium"] = mf["sku"].map(lambda s: bool(m28.get(s, 0) >= VELOCITY_MIN_FAST_MEDIUM))
    mf["origin"] = origin.strftime("%Y-%m-%d")
    mf["target_date"] = [(origin + pd.Timedelta(days=int(h))).strftime("%Y-%m-%d") for h in mf["horizon"]]
    return mf


def _evaluate(frame: pd.DataFrame, tables: Dict[str, IntervalTable]) -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    fm = frame[frame["fast_medium"]]
    inter = frame[frame["demandClass"].isin(INTERMITTENT_CLASSES)]
    for m in METHODS:
        ok = frame[m].notna()
        all_m = calculate_metrics_dict(frame.loc[ok, "actual"].to_numpy(), frame.loc[ok, m].to_numpy())
        fm_ok = fm[m].notna()
        fm_m = calculate_metrics_dict(fm.loc[fm_ok, "actual"].to_numpy(), fm.loc[fm_ok, m].to_numpy())
        q = tables[m].quantiles(frame[m].to_numpy(), frame["horizon"].to_numpy())
        y = frame["actual"].to_numpy()
        valid = ~np.isnan(q["p90"])
        cov90 = float(np.mean(y[valid] <= q["p90"][valid])) if valid.any() else None
        cov95 = float(np.mean(y[valid] <= q["p95"][valid])) if valid.any() else None
        iq = tables[m].quantiles(inter[m].to_numpy(), inter["horizon"].to_numpy())["p90"]
        iy = inter["actual"].to_numpy()
        iv = ~np.isnan(iq)
        pinball = float(np.mean(np.maximum(0.9 * (iy[iv] - iq[iv]), -0.1 * (iy[iv] - iq[iv])))) if iv.any() else None
        out[m] = {"all": all_m, "fast_medium": fm_m, "coverage_p90": cov90, "coverage_p95": cov95,
                  "intermittent_pinball_p90": pinball}
    return out


def _transfer_check(model: RetailsmartLGBMForecaster, encoder: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Dự báo 7 ngày trên bộ hóa đơn mẫu (35 ngày) so với mức bán 28 ngày gần nhất của chính nó."""
    try:
        from rsmart_sales_history import build_sales_history
        from sample_invoices import FIXTURE, SAMPLE_EVAL_DATE, sample_snapshot
    except ImportError:
        return None
    if not FIXTURE.exists():
        return None
    hist = build_sales_history(sample_snapshot(), as_of=SAMPLE_EVAL_DATE)
    ff = hist.forecast_frame()
    pipe = RetailsmartFeaturePipeline(ff, encoder=encoder)
    origin = pd.Timestamp(hist.data_end)
    feats = pipe.extract_features_for_origin(origin, 7, include_target=False)
    pred = feats.assign(p=model.predict(feats)).groupby("sku")["p"].mean()
    actual = pipe.sales_pivot.loc[origin - pd.Timedelta(days=27):origin]
    rows = []
    for sku in actual.columns:
        tot = float(actual[sku].sum())
        if tot >= TRANSFER_SKUS_MIN_SALES:
            mean = float(actual[sku].mean())
            rows.append({"sku": sku, "actual_mean_28d": round(mean, 2), "model_mean_7d": round(float(pred[sku]), 2),
                         "ratio": round(float(pred[sku]) / mean, 2) if mean > 0 else None})
    ratios = [r["ratio"] for r in rows if r["ratio"] is not None]
    return {"rows": rows, "median_ratio": float(np.median(ratios)) if ratios else None,
            "min_ratio": min(ratios) if ratios else None, "max_ratio": max(ratios) if ratios else None}


def _archive_previous_model() -> Optional[str]:
    """INV-12: model đang chạy (v3) chuyển vào models/archive/ trước khi lưu v4 (không ghi đè, không xóa)."""
    v3 = MODELS_DIR / "lgb_retailsmart_sku_7d_v3.joblib"
    if not v3.exists():
        return None
    PREVIOUS_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    try:
        subprocess.run(["git", "mv", str(v3), str(PREVIOUS_MODEL_PATH)], check=True, capture_output=True,
                       cwd=str(MODELS_DIR.parent.parent))
    except (subprocess.CalledProcessError, FileNotFoundError):
        shutil.move(str(v3), str(PREVIOUS_MODEL_PATH))
    return str(PREVIOUS_MODEL_PATH.relative_to(MODELS_DIR.parent.parent))


def run_pipeline() -> Dict[str, Any]:
    t0 = time.time()
    print("=" * 80 + "\nAI-01 v4 — huấn luyện & đánh giá (dữ liệu mô phỏng)\n" + "=" * 80)
    ok, pre = run_pre_training_verification()
    if not ok:
        raise RuntimeError(f"Kiểm tra trước huấn luyện thất bại: {pre}")

    snap = load_snapshot()
    frame = load_training_frame(raw_df=pd.read_csv(DATA_CSV_PATH), snapshot=snap)
    if frame["sku"].nunique() != EXPECTED_MAPPED_SKU_COUNT:
        raise RuntimeError(f"Số mã sau khi đổi mã {frame['sku'].nunique()} ≠ {EXPECTED_MAPPED_SKU_COUNT}")
    leak_ok, leak_msg = verify_leakage_immunity(frame, "2026-06-30", HORIZON_MAX)
    if not leak_ok:
        raise RuntimeError(leak_msg)
    print(f"[1] {leak_msg}")
    cold_start = products_without_history(snap, frame)
    pipeline = RetailsmartFeaturePipeline(frame)

    train_origins = list(pd.date_range(TRAIN_ORIGIN_START, TRAIN_ORIGIN_END, freq=TRAIN_ORIGIN_FREQ))
    t_feat = time.time()
    train_df = _matrix(pipeline, train_origins, HORIZON_MAX, pd.Timestamp("2026-06-30"))
    tune_df = _matrix(pipeline, [pd.Timestamp(o) for o in TUNE_ORIGINS], HORIZON_MAX, pd.Timestamp("2026-07-31"))
    print(f"[2] Ma trận huấn luyện {train_df.shape}, TUNE {tune_df.shape} ({time.time() - t_feat:.1f}s)")

    t_tune = time.time()
    best_params, trials = _tune(pipeline, tune_df)
    tune_sec = time.time() - t_tune
    print(f"[3] Optuna {OPTUNA_TRIALS} lượt ({tune_sec:.0f}s): {json.dumps({k: best_params[k] for k in ('num_leaves', 'learning_rate', 'tweedie_variance_power')})}")

    t_fit = time.time()
    model = RetailsmartLGBMForecaster(params=best_params).fit(
        train_df, train_df["target_sales"].to_numpy(),
        eval_set=(tune_df, tune_df["target_sales"].to_numpy()), early_stopping_rounds=EARLY_STOPPING_ROUNDS,
    )
    fit_sec = time.time() - t_fit
    best_iter = int(model.model.best_iteration_ or best_params["n_estimators"])
    print(f"[4] Huấn luyện xong ({fit_sec:.0f}s, {best_iter} cây)")

    calib = pd.concat([_methods_at(pipeline, model, pd.Timestamp(o), HORIZON_MAX) for o in CALIB_ORIGINS])
    calib = calib[pd.to_datetime(calib["target_date"]) <= pd.Timestamp("2026-07-31")]
    calib = calib[calib["actual"].notna()]
    tables = {
        m: IntervalTable.fit(calib["actual"], calib[m], calib["horizon"], source=f"SYNTHETIC_CALIB:{','.join(CALIB_ORIGINS)}")
        for m in METHODS
    }
    print(f"[5] Khoảng dự báo hiệu chỉnh trên {len(calib):,} điểm")

    weekly = pd.concat([_methods_at(pipeline, model, pd.Timestamp(w["origin"]), 7) for w in HOLDOUT_WINDOWS])
    long = pd.concat([_methods_at(pipeline, model, pd.Timestamp(o), HORIZON_MAX) for o in HOLDOUT_21D_ORIGINS])
    long = long[pd.to_datetime(long["target_date"]) <= pd.Timestamp("2026-08-31")]
    eval_7 = _evaluate(weekly, tables)
    eval_21 = _evaluate(long, tables)
    by_bucket = {}
    for label, lo, hi in (("1–7", 1, 7), ("8–14", 8, 14), ("15–21", 15, 21)):
        part = long[(long["horizon"] >= lo) & (long["horizon"] <= hi) & long["fast_medium"]]
        by_bucket[label] = {m: calculate_safe_wape(part["actual"].to_numpy(), part[m].to_numpy()) for m in METHODS}
    transfer = _transfer_check(model, pipeline.encoder)
    print(f"[6] Holdout: WAPE (nhanh+vừa, 7 ngày) LGBM_V4 {eval_7['LGBM_V4']['fast_medium']['wape']:.2f}% · "
          f"MA14 {eval_7['BASELINE_MA14']['fast_medium']['wape']:.2f}%")

    previous = None
    archived = _archive_previous_model()
    prev_path = PREVIOUS_MODEL_PATH if PREVIOUS_MODEL_PATH.exists() else None
    if prev_path:
        meta = RetailsmartLGBMForecaster.load(str(prev_path)).metadata_
        previous = {"model_version": meta.get("model_version"), "holdout": meta.get("holdout_metrics")}
    model.metadata_.update({
        "feature_set": FEATURE_SET,
        "horizon_max": HORIZON_MAX,
        "feature_encoder": pipeline.encoder,
        "intervals": {m: t.to_dict() for m, t in tables.items()},
        "training_dataset_version": DATASET_VERSION,
        "dataset_sha256": EXPECTED_CSV_SHA256,
        "training_timestamp": datetime.now().isoformat(),
        "best_iteration": best_iter,
        "optuna_trials": trials,
        "holdout_metrics": eval_7["LGBM_V4"]["all"],
        "holdout_fast_medium": eval_7["LGBM_V4"]["fast_medium"],
        "sku_code_system": SKU_CODE_SYSTEM,
        "cold_start_skus_at_training": cold_start,
        "python_version": platform.python_version(),
        "lightgbm_version": lightgbm.__version__,
    })
    MODEL_OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    model.save(str(MODEL_OUTPUT_PATH), extra_metadata={"model_version": MODEL_VERSION, "dataset_version": DATASET_VERSION,
                                                       "data_provenance": PROVENANCE_TAG})
    print(f"[7] Lưu {MODEL_OUTPUT_PATH.name}" + (f" (v3 → {archived})" if archived else ""))

    first = weekly[weekly["origin"] == HOLDOUT_WINDOWS[0]["origin"]]
    snap_q = tables["LGBM_V4"].quantiles(first["LGBM_V4"].to_numpy(), first["horizon"].to_numpy())
    units = frame.drop_duplicates("sku").set_index("sku")["unit_id"]
    pd.DataFrame({
        "forecast_origin": first["origin"], "forecast_date": first["target_date"], "horizon": first["horizon"],
        "sku": first["sku"], "unit_id": first["sku"].map(units), "expected_sales_units": first["LGBM_V4"].round(4),
        "p50": np.round(snap_q["p50"], 4), "p90": np.round(snap_q["p90"], 4), "p95": np.round(snap_q["p95"], 4),
        "actual_sales_units": first["actual"], "demand_class": first["demandClass"],
        "model_version": MODEL_VERSION, "dataset_version": DATASET_VERSION, "data_provenance": PROVENANCE_TAG,
    }).to_csv(FORECAST_SNAPSHOT_PATH, index=False)

    report = build_report(
        facts={
            "train_rows": len(train_df), "train_origins": len(train_origins), "tune_rows": len(tune_df),
            "calib_rows": len(calib), "weekly_rows": len(weekly), "long_rows": len(long), "sku_count": len(pipeline.skus),
            "cold_start": len(cold_start), "groups": len(pipeline.encoder["cat_to_idx"]), "leak_msg": leak_msg,
            "best_iter": best_iter, "tune_sec": tune_sec, "fit_sec": fit_sec, "total_sec": time.time() - t0,
            "classes": dict(pd.Series(weekly.drop_duplicates("sku")["demandClass"]).value_counts()),
        },
        best_params=best_params, trials=trials, eval_7=eval_7, eval_21=eval_21, by_bucket=by_bucket,
        importances=model.feature_importances_, previous=previous, transfer=transfer,
    )
    REPORT_OUTPUT_PATH.write_text(report, encoding="utf-8")
    print(f"[8] Báo cáo {REPORT_OUTPUT_PATH.name} ({time.time() - t0:.0f}s)")
    return {"status": "PASS", "eval_7": eval_7, "eval_21": eval_21, "transfer": transfer}


def _pct(v: Optional[float]) -> str:
    return "—" if v is None else f"{v:.2f}%"


def build_report(facts, best_params, trials, eval_7, eval_21, by_bucket, importances, previous, transfer) -> str:
    """Báo cáo AI-01 v4 — mọi con số lấy từ kết quả chạy (INV-13)."""
    fm = {m: eval_7[m]["fast_medium"] for m in METHODS}
    best_base = min(("BASELINE_MA14", "MA14_THEO_THU"), key=lambda m: fm[m]["wape"])
    lg = fm["LGBM_V4"]
    ratio = lg["wape"] / fm[best_base]["wape"]
    cov = eval_7["LGBM_V4"]["coverage_p90"]
    gates = [
        ("WAPE nhanh+vừa ≤ 0,95 × baseline mạnh nhất", ratio <= 0.95, f"{lg['wape']:.2f}% / {fm[best_base]['wape']:.2f}% ({METHOD_LABELS[best_base]}) = {ratio:.3f}"),
        ("|Lệch| ≤ 5%", abs(lg["bias_pct"]) <= 5, f"{lg['bias_pct']:+.2f}%"),
        ("Độ phủ P90 ∈ [0,85; 0,95]", cov is not None and 0.85 <= cov <= 0.95, f"{cov:.3f}" if cov is not None else "—"),
    ]
    lines = [
        f"# AI-01 v4 — báo cáo huấn luyện & đánh giá (`{MODEL_VERSION}`)",
        "",
        f"Sinh tự động bởi `ai/src/retailsmart_train.py` lúc {datetime.now():%Y-%m-%d %H:%M}. Dữ liệu: **mô phỏng** "
        f"`{DATASET_VERSION}` (SHA-256 `{EXPECTED_CSV_SHA256[:16]}…`) — kết quả chỉ chứng minh mô hình học được quy luật "
        "của bộ sinh dữ liệu, **không phải độ chính xác tại cửa hàng**. Nhãn `" + PROVENANCE_TAG + "`.",
        "",
        "## 1. Thay đổi so với v3 (Phase 6 · S3 — chủ dự án chốt 17/11/2026)",
        "",
        "- Dự báo **21 ngày** (v3: 7) — AI-04 không còn phải lặp mẫu hình tuần cho ngày 8–21.",
        "- **Bỏ mã hàng khỏi đặc trưng**; nhóm hàng cấp 1 "
        f"({facts['groups']} nhóm) thay nhóm lá; bỏ giá tuyệt đối, thêm tỷ lệ giá / trung bình 28 ngày.",
        "- Thêm âm lịch Việt Nam (ngày, tháng âm, mùng 1/rằm, số ngày tới Tết — UTC+7), tuần lương, KM đã lên lịch.",
        f"- Optuna {len(trials)} lượt + dừng sớm ({facts['best_iter']} cây; v3: 120 cây cố định — F-12).",
        "- Khoảng dự báo P50/P90/P95 cho mọi phương pháp (split-conformal theo mức dự báo × khoảng ngày — F-05).",
        f"- Kiểm rò rỉ (`verify_leakage_immunity`): {facts['leak_msg']}",
        "",
        "## 2. Dữ liệu",
        "",
        f"- Huấn luyện: {facts['train_origins']} gốc mỗi {TRAIN_ORIGIN_FREQ} từ {TRAIN_ORIGIN_START} đến {TRAIN_ORIGIN_END}, "
        f"{facts['train_rows']:,} mẫu (mục tiêu ≤ 30/06/2026). {facts['sku_count']} mã có lịch sử, {facts['cold_start']} mã chưa có.",
        f"- Dừng sớm / Optuna: gốc {', '.join(TUNE_ORIGINS)} ({facts['tune_rows']:,} mẫu). Hiệu chỉnh khoảng dự báo: gốc "
        f"{', '.join(CALIB_ORIGINS)} ({facts['calib_rows']:,} điểm).",
        f"- Holdout tháng 8: 4 cửa sổ tuần ({facts['weekly_rows']:,} điểm) + gốc {', '.join(HOLDOUT_21D_ORIGINS)} 21 ngày "
        f"({facts['long_rows']:,} điểm). Phân loại cầu (Syntetos–Boylan) tại gốc đầu: "
        + ", ".join(f"{k} {v}" for k, v in facts["classes"].items()) + ".",
        "",
        "## 3. Holdout 7 ngày — mọi phương pháp",
        "",
        "| Phương pháp | WAPE nhanh+vừa | Lệch nhanh+vừa | WAPE tất cả | Độ phủ P90 | Độ phủ P95 | Pinball P90 hàng gián đoạn |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for m in METHODS:
        e = eval_7[m]
        lines.append(
            f"| {METHOD_LABELS[m]} (`{m}`) | {_pct(e['fast_medium']['wape'])} | {e['fast_medium']['bias_pct']:+.2f}% | "
            f"{_pct(e['all']['wape'])} | {e['coverage_p90']:.3f} | {e['coverage_p95']:.3f} | {e['intermittent_pinball_p90']:.3f} |"
        )
    if previous and previous.get("holdout"):
        lines += ["", f"Tham chiếu v3 (`{previous['model_version']}`, metadata artifact, cùng 4 cửa sổ, mọi mặt hàng): "
                  f"WAPE {_pct(previous['holdout'].get('wape'))}, lệch {previous['holdout'].get('bias_pct', 0):+.2f}%."]
    lines += [
        "",
        "## 4. Holdout 21 ngày — WAPE nhanh+vừa theo khoảng ngày",
        "",
        "| Phương pháp | 1–7 | 8–14 | 15–21 | Độ phủ P90 (21 ngày) |",
        "|---|---:|---:|---:|---:|",
    ]
    for m in METHODS:
        lines.append(f"| {METHOD_LABELS[m]} | {_pct(by_bucket['1–7'][m])} | {_pct(by_bucket['8–14'][m])} | "
                     f"{_pct(by_bucket['15–21'][m])} | {eval_21[m]['coverage_p90']:.3f} |")
    lines += ["", "## 5. Quality gate §16.3 cho LightGBM v4 (trên dữ liệu mô phỏng — tham khảo)", "",
              "| Tiêu chí | Kết quả | Số liệu |", "|---|---|---|"]
    lines += [f"| {name} | {'ĐẠT' if ok else 'CHƯA ĐẠT'} | {val} |" for name, ok, val in gates]
    lines += ["", "Trên hóa đơn thật, dự báo chính vẫn là trung bình 14 ngày cho tới khi một phương pháp thắng ≥ 8 tuần "
              "**và** quản lý bật trong Thiết lập (chủ dự án chốt 17/11/2026)."]
    if transfer:
        lines += ["", "## 6. Kiểm trên bộ hóa đơn mẫu 35 ngày (sinh qua API POS)", "",
                  f"Mặt hàng bán ≥ {TRANSFER_SKUS_MIN_SALES} đơn vị trong 28 ngày: dự báo trung bình 7 ngày của v4 / mức bán "
                  f"trung bình 28 ngày. Trung vị {transfer['median_ratio']:.2f}, thấp nhất {transfer['min_ratio']:.2f}, "
                  f"cao nhất {transfer['max_ratio']:.2f}.", "",
                  "| Mã hàng | Bán TB 28 ngày | v4 dự báo TB | Tỷ lệ |", "|---|---:|---:|---:|"]
        lines += [f"| {r['sku']} | {r['actual_mean_28d']:g} | {r['model_mean_7d']:g} | {r['ratio']} |" for r in transfer["rows"]]
    lines += ["", "## 7. Đặc trưng quan trọng nhất (gain)", "", "| # | Đặc trưng | Gain |", "|---:|---|---:|"]
    lines += [f"| {i + 1} | `{r.feature}` | {r.importance_gain:,.0f} |" for i, r in importances.head(12).iterrows()]
    lines += ["", "## 8. Siêu tham số (Optuna)", "",
              "```json", json.dumps({k: best_params[k] for k in sorted(best_params) if k not in ("verbose",)}, indent=1), "```",
              "", f"Thời gian: Optuna {facts['tune_sec']:.0f}s, huấn luyện {facts['fit_sec']:.0f}s, tổng {facts['total_sec']:.0f}s "
              f"({CPU_THREADS} luồng)."]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    run_pipeline()
