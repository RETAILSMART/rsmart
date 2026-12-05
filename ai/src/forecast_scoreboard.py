"""Chấm điểm các phương pháp dự báo trên HÓA ĐƠN THẬT (Phase 6 · S3 — chủ dự án chốt 17/11/2026).

Mỗi tuần đã qua (gốc T = ngày dữ liệu cuối − 7k) dựng dự báo 7 ngày của MỌI phương pháp chỉ từ dữ liệu ≤ T (KM đã lên lịch:
chỉ KM tạo ≤ T), so với bán thực T+1..T+7 (bỏ ngày bị kiểm duyệt). Một phương pháp "đạt điều kiện" thay trung bình 14 ngày
khi (CLAUDE.md §16.3): ≥ 8 tuần, WAPE nhóm nhanh + vừa ≤ 0,95 × trung bình 14 ngày, |lệch| ≤ 5%, độ phủ P90 ∈ [0,85; 0,95].
Đạt điều kiện chỉ là BÁO: dự báo chính đổi khi quản lý bật trong Thiết lập (Cau_hinh.ai.phuongPhapDuBao) — AI không tự đổi.
Đủ ≥ 4 tuần → hiệu chỉnh lại khoảng dự báo từ phần dư thật: chỉ thay ô (tầng mức dự báo × khoảng ngày) có đủ mẫu thật,
ô khác giữ bảng hiệu chỉnh trên dữ liệu mô phỏng (tránh bảng thật bị chi phối bởi hàng trăm mặt hàng không bán).
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence

import numpy as np
import pandas as pd

from forecast_methods import (  # noqa: I001
    DEFAULT_METHOD,
    METHOD_LABELS,
    METHODS,
    IntervalTable,
    complete_tables,
    demand_classes,
    method_forecasts,
)
from retailsmart_feature_engineering import PromoWindow, RetailsmartFeaturePipeline

GATE_MIN_WEEKS = 8
GATE_WAPE_RATIO = 0.95
GATE_MAX_ABS_BIAS = 5.0
GATE_COVERAGE = (0.85, 0.95)
MAX_WEEKS = 26                     # chấm tối đa 26 tuần gần nhất
VELOCITY_MIN_FAST_MEDIUM = 0.6     # nhóm nhanh + vừa: MA28 tại gốc ≥ 0,6 / ngày (như báo cáo huấn luyện)
REAL_RECALIB_MIN_WEEKS = 4         # POC heuristic: ≥ 4 tuần hóa đơn mới hiệu chỉnh khoảng dự báo từ phần dư thật


def score_methods(
    frame: pd.DataFrame,
    data_end,
    forecaster,
    encoder: Dict[str, Any],
    promo_schedule: Optional[Sequence[PromoWindow]],
    tables: Dict[str, IntervalTable],
) -> Dict[str, Any]:
    """Bảng điểm + bảng khoảng dự báo hiệu chỉnh trên hóa đơn (khi đủ dữ liệu). `frame`: lịch sử thật (NaN = kiểm duyệt)."""
    tables = complete_tables(tables)
    pipeline = RetailsmartFeaturePipeline(frame, encoder=encoder, promo_schedule=promo_schedule)
    pivot = pipeline.sales_pivot
    starts = pd.to_datetime(frame.groupby("sku")["date"].min())
    end = pd.Timestamp(data_end)
    origins: List[pd.Timestamp] = []
    t = end - pd.Timedelta(days=7)
    while len(origins) < MAX_WEEKS and len(starts) and t - pd.Timedelta(days=27) >= starts.min():
        origins.append(t)
        t -= pd.Timedelta(days=7)

    acc = {m: {"abs": 0.0, "act": 0.0, "pred": 0.0, "hit": 0, "n": 0} for m in METHODS}
    residuals: Dict[str, List[np.ndarray]] = {m: [] for m in METHODS}
    weekly: List[Dict[str, Any]] = []
    for origin in sorted(origins):
        elig = [s for s in pipeline.skus if starts[s] <= origin - pd.Timedelta(days=27)]
        if not elig:
            continue
        feats = pipeline.extract_features_for_origin(origin, 7, include_target=True)
        feats = feats[feats["sku"].isin(set(elig))]
        pred = dict(zip(zip(feats["sku"], feats["horizon"].astype(int)), forecaster.predict(feats).astype(float)))
        sub = pivot.loc[:origin]
        mf = method_forecasts(sub, origin, elig, 7, model_pred=pred, classes=demand_classes(sub, origin))
        actual = feats.set_index(["sku", "horizon"])["target_sales"]
        mf["actual"] = [actual.get((s, int(h)), np.nan) for s, h in zip(mf["sku"], mf["horizon"])]
        mf = mf[mf["actual"].notna() & mf[list(METHODS)].notna().all(axis=1)]  # cùng tập điểm cho mọi phương pháp
        if mf.empty:
            continue
        m28 = sub.loc[origin - pd.Timedelta(days=27):origin].mean()
        fm = mf["sku"].map(lambda s: bool(m28.get(s, 0) >= VELOCITY_MIN_FAST_MEDIUM)).to_numpy()
        y = mf["actual"].to_numpy(dtype=float)
        h = mf["horizon"].to_numpy()
        week: Dict[str, Any] = {"origin": origin.date().isoformat(), "points": int(len(mf))}
        for m in METHODS:
            p = mf[m].to_numpy(dtype=float)
            a = acc[m]
            a["abs"] += float(np.abs(y[fm] - p[fm]).sum())
            a["act"] += float(y[fm].sum())
            a["pred"] += float(p[fm].sum())
            q90 = tables[m].quantiles(p, h)["p90"]
            a["hit"] += int((y <= q90).sum())
            a["n"] += int(len(y))
            residuals[m].append(np.stack([y, p, h]))
            week[m] = round(float(np.abs(y[fm] - p[fm]).sum() / y[fm].sum() * 100), 2) if y[fm].sum() > 0 else None
        weekly.append(week)

    def summary(m: str) -> Dict[str, Any]:
        a = acc[m]
        wape = a["abs"] / a["act"] * 100 if a["act"] > 0 else None
        bias = (a["pred"] - a["act"]) / a["act"] * 100 if a["act"] > 0 else None
        cov = a["hit"] / a["n"] if a["n"] else None
        return {"wape": wape, "bias": bias, "cov": cov}

    base = summary(DEFAULT_METHOD)
    methods: Dict[str, Any] = {}
    for m in METHODS:
        s = summary(m)
        ratio = s["wape"] / base["wape"] if s["wape"] is not None and base["wape"] else None
        reasons = []
        if len(weekly) < GATE_MIN_WEEKS:
            reasons.append(f"mới có {len(weekly)}/{GATE_MIN_WEEKS} tuần")
        if ratio is None or ratio > GATE_WAPE_RATIO:
            reasons.append("sai số chưa thấp hơn 5% so với trung bình 14 ngày")
        if s["bias"] is None or abs(s["bias"]) > GATE_MAX_ABS_BIAS:
            reasons.append(f"lệch vượt ±{GATE_MAX_ABS_BIAS:g}%")
        if s["cov"] is None or not (GATE_COVERAGE[0] <= s["cov"] <= GATE_COVERAGE[1]):
            reasons.append("độ phủ P90 ngoài [0,85; 0,95]")
        methods[m] = {
            "label": METHOD_LABELS[m],
            "weeks": len(weekly),
            "wapeFastMedium": None if s["wape"] is None else round(s["wape"], 2),
            "biasPct": None if s["bias"] is None else round(s["bias"], 2),
            "coverageP90": None if s["cov"] is None else round(s["cov"], 3),
            "ratioToBaseline": None if ratio is None else round(ratio, 3),
            "eligible": m != DEFAULT_METHOD and not reasons,
            "reasons": [] if m == DEFAULT_METHOD else reasons,
        }

    real_tables: Dict[str, IntervalTable] = {}
    if len(weekly) >= REAL_RECALIB_MIN_WEEKS:
        for m in METHODS:
            if not residuals[m]:
                continue
            r = np.concatenate(residuals[m], axis=1)
            real = IntervalTable.fit(r[0], r[1], r[2], source="REAL")
            cells = {k: v for k, v in real.table.items() if "_h" in k}  # chỉ ô tầng × khoảng ngày đủ mẫu
            if cells:
                real_tables[m] = IntervalTable(
                    {**tables[m].table, **cells}, source=f"REAL_BACKTEST:{len(weekly)}_TUAN:{len(cells)}_O+{tables[m].source}"
                )
    return {
        "weeks": len(weekly),
        "baseline": DEFAULT_METHOD,
        "gate": {
            "minWeeks": GATE_MIN_WEEKS,
            "maxWapeRatio": GATE_WAPE_RATIO,
            "maxAbsBiasPct": GATE_MAX_ABS_BIAS,
            "coverageP90": list(GATE_COVERAGE),
            "velocityMinFastMedium": VELOCITY_MIN_FAST_MEDIUM,
        },
        "methods": methods,
        "weekly": weekly,
        "eligibleMethods": [m for m in METHODS if methods[m]["eligible"]],
        "_tables": real_tables,  # không ghi ra envelope
    }
