"""Huấn luyện lại AI-01 trên HÓA ĐƠN THẬT — Phase 6 · S6 (CLAUDE.md §12 AI-01.7, §16.3).

Chủ dự án chốt 18/11/2026: chấm điểm hằng tuần; CHỈ huấn luyện lại khi đủ 90 ngày hóa đơn thật; bản mới chỉ thay bản cũ khi
tốt hơn trên ≥ 8 tuần gần nhất và quản lý bật (như S3).

- `retrain_status`: số ngày hóa đơn, đã đến hạn chưa, ứng viên gần nhất + so sánh với mô hình đang dùng.
- `train_candidate`: LightGBM cùng bộ đặc trưng v4, tham số của mô hình đang dùng (không Optuna — dữ liệu thật còn ít),
  dừng sớm trên 3 gốc cuối; khoảng dự báo lấy từ mô hình đang dùng (bảng điểm hiệu chỉnh lại trên hóa đơn ≥ 4 tuần).
  Lưu `models/candidates/lgb_retailsmart_sku_21d_v6_hd<YYYYMMDD>.joblib` + .json — KHÔNG ghi đè mô hình đang dùng (INV-12).
- `compare_candidate`: chỉ trên các tuần SAU ngày dữ liệu cuối lúc huấn luyện (dữ liệu ứng viên chưa thấy) — WAPE nhóm nhanh
  + vừa và lệch của ứng viên so với mô hình đang dùng. Đạt khi ≥ 8 tuần, WAPE thấp hơn, |lệch| ≤ 5%.
- Mô hình dùng cho dự báo: `Cau_hinh.ai.moHinhDuBao` (DMC-23, backend ghi khi quản lý bật) → `active_model_path`.
CLI (backend gọi hằng tuần): python ai/src/retrain_real.py --if-due [--source auto|mongo|cache|seed]
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from retailsmart_forecast_config import MODEL_OUTPUT_PATH, MODELS_DIR  # noqa: E402

MIN_REAL_DAYS = 90
COMPARE_MIN_WEEKS = 8
MAX_ABS_BIAS_PCT = 5.0
CANDIDATE_DIR = MODELS_DIR / "candidates"
CANDIDATE_PREFIX = "lgb_retailsmart_sku_21d_v6_hd"  # S7: v5 = mô hình neo KiotViet; huấn luyện lại trên hóa đơn = v6
VELOCITY_MIN_FAST_MEDIUM = 0.6


def active_model_path(snap=None) -> Path:
    """Mô hình quản lý đã bật (Cau_hinh.ai.moHinhDuBao) nếu file còn; ngược lại mô hình mặc định v4."""
    name = None
    if snap is not None:
        cfg = (snap.collections.get("Cau_hinh") or [{}])[0]
        name = (cfg.get("ai") or {}).get("moHinhDuBao")
    if name:
        for d in (CANDIDATE_DIR, MODELS_DIR):
            p = d / Path(name).name
            if p.exists():
                return p
    return MODEL_OUTPUT_PATH


def _real_days(history) -> int:
    if history is None or not history.has_real_data:
        return 0
    return (history.data_end - history.store_start).days + 1


def latest_candidate() -> Optional[Dict[str, Any]]:
    if not CANDIDATE_DIR.exists():
        return None
    metas = sorted(CANDIDATE_DIR.glob(f"{CANDIDATE_PREFIX}*.json"))
    if not metas:
        return None
    try:
        return json.loads(metas[-1].read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def retrain_status(history, snap=None, compare: bool = True) -> Dict[str, Any]:
    days = _real_days(history)
    cand = latest_candidate()
    out: Dict[str, Any] = {
        "realDays": days, "minDays": MIN_REAL_DAYS, "due": days >= MIN_REAL_DAYS,
        "activeModel": active_model_path(snap).name, "candidate": None,
        "rule": f"Huấn luyện lại hằng tuần khi đủ {MIN_REAL_DAYS} ngày hóa đơn; bản mới chỉ dùng khi tốt hơn trên "
                f"≥ {COMPARE_MIN_WEEKS} tuần sau khi huấn luyện và quản lý bật.",
    }
    if cand:
        c = dict(cand)
        if compare and history is not None and history.has_real_data:
            path = CANDIDATE_DIR / cand["file"]
            if path.exists():
                c["comparison"] = compare_candidate(history, path, active_model_path(snap), snap)
                c["eligible"] = bool(c["comparison"].get("eligible"))
        out["candidate"] = c
    return out


def _wape_bias(y: np.ndarray, p: np.ndarray) -> Dict[str, Optional[float]]:
    if len(y) == 0 or y.sum() <= 0:
        return {"wape": None, "biasPct": None}
    return {"wape": round(float(np.abs(y - p).sum() / y.sum() * 100), 2),
            "biasPct": round(float((p.sum() - y.sum()) / y.sum() * 100), 2)}


def compare_candidate(history, candidate_path: Path, active_path: Path, snap=None) -> Dict[str, Any]:
    from retailsmart_feature_engineering import RetailsmartFeaturePipeline
    from retailsmart_forecast_inference import promotion_schedule
    from retailsmart_models import RetailsmartLGBMForecaster

    cand = RetailsmartLGBMForecaster.load(str(candidate_path))
    act = RetailsmartLGBMForecaster.load(str(active_path))
    train_end = date.fromisoformat(cand.metadata_.get("train_data_end"))
    frame = history.forecast_frame()
    end = pd.Timestamp(history.data_end)
    origins = []
    t = end - pd.Timedelta(days=7)
    while t >= pd.Timestamp(train_end):
        origins.append(t)
        t -= pd.Timedelta(days=7)
    res: Dict[str, Any] = {"weeks": len(origins), "minWeeks": COMPARE_MIN_WEEKS}
    if not origins:
        res.update(eligible=False, reason="Chưa có tuần nào sau ngày huấn luyện.")
        return res
    sched = promotion_schedule(snap) if snap is not None else None
    ys, pc, pa = [], [], []
    for model, bucket in ((cand, pc), (act, pa)):
        pipe = RetailsmartFeaturePipeline(frame, encoder=model.metadata_.get("feature_encoder"), promo_schedule=sched)
        for o in sorted(origins):
            feats = pipe.extract_features_for_origin(o, 7, include_target=True)
            m28 = pipe.sales_pivot.loc[o - pd.Timedelta(days=27):o].mean()
            feats = feats[feats["target_sales"].notna() & feats["sku"].map(lambda s: bool(m28.get(s, 0) >= VELOCITY_MIN_FAST_MEDIUM))]
            if feats.empty:
                continue
            bucket.append(model.predict(feats).astype(float))
            if model is cand:
                ys.append(feats["target_sales"].to_numpy(dtype=float))
    if not ys or len(pc) != len(pa):
        res.update(eligible=False, reason="Không đủ điểm để so.")
        return res
    y, c, a = np.concatenate(ys), np.concatenate(pc), np.concatenate(pa)
    mc, ma = _wape_bias(y, c), _wape_bias(y, a)
    ok = (len(origins) >= COMPARE_MIN_WEEKS and mc["wape"] is not None and ma["wape"] is not None
          and mc["wape"] < ma["wape"] and abs(mc["biasPct"] or 0) <= MAX_ABS_BIAS_PCT)
    res.update(candidate=mc, active=ma, eligible=bool(ok),
               reason=None if ok else (
                   f"Cần ≥ {COMPARE_MIN_WEEKS} tuần sau ngày huấn luyện" if len(origins) < COMPARE_MIN_WEEKS
                   else "Ứng viên chưa tốt hơn mô hình đang dùng (hoặc lệch > 5%)"))
    return res


def train_candidate(history, snap=None, n_estimators: Optional[int] = None, min_days: int = MIN_REAL_DAYS,
                    out_dir: Path = CANDIDATE_DIR) -> Dict[str, Any]:
    """Huấn luyện ứng viên trên hóa đơn thật (chỉ dữ liệu ≤ ngày dữ liệu cuối); không đụng mô hình đang dùng."""
    from retailsmart_feature_engineering import RetailsmartFeaturePipeline, FEATURE_COLUMNS
    from retailsmart_forecast_config import EARLY_STOPPING_ROUNDS, HORIZON_DAYS
    from retailsmart_forecast_inference import promotion_schedule
    from retailsmart_models import RetailsmartLGBMForecaster

    days = _real_days(history)
    if days < min_days:
        return {"trained": False, "reason": f"Mới có {days} ngày hóa đơn thật (cần ≥ {min_days})."}
    active = RetailsmartLGBMForecaster.load(str(active_model_path(snap)))
    frame = history.forecast_frame()
    pipe = RetailsmartFeaturePipeline(frame, promo_schedule=promotion_schedule(snap) if snap is not None else None)
    start, end = pd.Timestamp(history.store_start), pd.Timestamp(history.data_end)
    tune_origins = [end - pd.Timedelta(days=d) for d in (21, 14, 7)]
    train_origins = list(pd.date_range(start + pd.Timedelta(days=27), tune_origins[0] - pd.Timedelta(days=HORIZON_DAYS),
                                       freq="3D"))
    if not train_origins:
        return {"trained": False, "reason": "Chưa đủ gốc huấn luyện."}

    def matrix(origins, max_target):
        parts = []
        for o in origins:
            df = pipe.extract_features_for_origin(o, HORIZON_DAYS, include_target=True)
            df = df[(pd.to_datetime(df["target_date"]) <= max_target) & df["target_sales"].notna()]
            parts.append(df[FEATURE_COLUMNS + ["target_sales"]])
        return pd.concat(parts, ignore_index=True)

    train_df = matrix(train_origins, tune_origins[0])
    tune_df = matrix(tune_origins, end)
    params = dict(active.params)
    if n_estimators:
        params["n_estimators"] = n_estimators
    model = RetailsmartLGBMForecaster(params=params).fit(
        train_df, train_df["target_sales"].to_numpy(),
        eval_set=(tune_df, tune_df["target_sales"].to_numpy()), early_stopping_rounds=EARLY_STOPPING_ROUNDS,
    )
    stamp = history.data_end.strftime("%Y%m%d")
    name = f"{CANDIDATE_PREFIX}{stamp}.joblib"
    model.metadata_.update({
        **{k: v for k, v in active.metadata_.items() if k in ("feature_set", "horizon_max", "intervals", "sku_code_system")},
        "feature_encoder": pipe.encoder,
        "model_version": name.replace(".joblib", ""),
        "training_dataset_version": "RSMART_HOA_DON",
        "train_data_start": history.store_start.isoformat(),
        "train_data_end": history.data_end.isoformat(),
        "real_days": days,
        "parent_model": active.metadata_.get("model_version"),
        "training_timestamp": datetime.now().isoformat(),
        "train_rows": int(len(train_df)),
    })
    out_dir.mkdir(parents=True, exist_ok=True)
    model.save(str(out_dir / name), extra_metadata={"model_version": name.replace(".joblib", ""),
                                                    "dataset_version": "RSMART_HOA_DON", "data_provenance": "RSMART_HOA_DON"})
    meta = {"file": name, "modelVersion": name.replace(".joblib", ""), "trainDataEnd": history.data_end.isoformat(),
            "realDays": days, "trainRows": int(len(train_df)), "parentModel": active.metadata_.get("model_version"),
            "trainedAt": datetime.now().isoformat(timespec="seconds")}
    (out_dir / name.replace(".joblib", ".json")).write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"trained": True, **meta}


def main(argv: Optional[List[str]] = None) -> int:
    from rsmart_data import load_snapshot
    from rsmart_sales_history import build_sales_history

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--if-due", action="store_true", help="Chỉ huấn luyện khi đủ 90 ngày hóa đơn thật")
    ap.add_argument("--source", default=None, choices=["auto", "mongo", "cache", "seed"])
    args = ap.parse_args(argv)
    snap = load_snapshot(source=args.source)
    history = build_sales_history(snap)
    status = retrain_status(history, snap, compare=False)
    if args.if_due and not status["due"]:
        print(f"Chưa đến hạn huấn luyện lại: {status['realDays']}/{MIN_REAL_DAYS} ngày hóa đơn thật.")
        return 0
    out = train_candidate(history, snap)
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
