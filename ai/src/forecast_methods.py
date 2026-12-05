"""Các phương pháp dự báo AI-01, phân loại cầu và khoảng dự báo (Phase 6 · S3).

- Phương pháp (cùng được chấm điểm trên hóa đơn thật — forecast_scoreboard.py):
  BASELINE_MA14 (mặc định, chủ dự án chốt 17/11/2026), MA14_THEO_THU, TSB, LGBM_V4 (khóa cũ — mô hình đang dùng là v5
  từ S7), LGBM_TSB, TB_CO_VE (06/12/2026: trung bình 14 ngày co về trung bình 91 ngày —
  bài chấm tiến KiotViet 11/2026 cho thấy trung bình ngắn bám nhiễu; báo cáo ai/reports/AI01_TB_CO_VE.md).
- Phân loại cầu Syntetos–Boylan (2005): ADI ≥ 1,32 và/hoặc CV² ≥ 0,49 → INTERMITTENT / ERRATIC / LUMPY (CLAUDE.md §12
  AI-01.5); hàng gián đoạn dùng TSB (Teunter–Syntetos–Babai) — tự cài vài công thức, không thêm thư viện nặng.
- Khoảng dự báo P50/P90/P95: split-conformal trên phần dư của tập hiệu chỉnh, phân tầng theo mức dự báo × khoảng ngày
  (1–7, 8–14, 15–21) — CLAUDE.md §12 AI-01.4. Gate độ phủ P90 ∈ [0,85; 0,95] (§16.3).

Ma trận đầu vào `pivot`: ngày × mặt hàng, NaN = không quan sát được (chưa mở bán / ngày bị kiểm duyệt do hết hàng).
"""

from __future__ import annotations

from typing import Any, Dict, Iterable, Optional, Tuple

import numpy as np
import pandas as pd

METHOD_LABELS: Dict[str, str] = {
    "BASELINE_MA14": "Trung bình 14 ngày",
    "MA14_THEO_THU": "Trung bình 14 ngày × hệ số thứ của cửa hàng",
    "TSB": "TSB (hàng bán chậm, gián đoạn)",
    "LGBM_V4": "Mô hình LightGBM v5",  # khóa giữ nguyên (Cau_hinh.ai.phuongPhapDuBao); mô hình = v5 từ S7
    "LGBM_TSB": "LightGBM v5, hàng gián đoạn dùng TSB",
    "TB_CO_VE": "Trung bình 14 ngày co về trung bình 91 ngày",
}
METHODS = tuple(METHOD_LABELS)
DEFAULT_METHOD = "BASELINE_MA14"

# Syntetos–Boylan (2005) — ngưỡng chuẩn của tài liệu
ADI_CUTOFF = 1.32
CV2_CUTOFF = 0.49
SB_WINDOW_DAYS = 91
INTERMITTENT_CLASSES = frozenset({"INTERMITTENT", "LUMPY", "NO_DEMAND"})

# POC heuristic, chưa kiểm chứng trên dữ liệu thật (CLAUDE.md §11.3)
MA_MIN_OBSERVED_DAYS = 7          # < 7 ngày còn hàng trong 14 ngày → trung bình 28 ngày
TSB_ALPHA = 0.1                   # làm trơn độ lớn đơn hàng
TSB_BETA = 0.1                    # làm trơn xác suất có bán
WEEKDAY_INDEX_CLIP = (0.5, 2.0)
# TB_CO_VE — POC heuristic: chọn trên bộ mô phỏng v2 (holdout 8/2026), KiotViet 09/2026, bộ hóa đơn mẫu RSMart; tháng
# 11/2026 KiotViet chỉ để xác nhận (ý tưởng đến từ chính bài chấm đó → không hoàn toàn độc lập). Xem AI01_TB_CO_VE.md.
SHRINK_LONG_DAYS = 91             # mức dài hạn = trung bình 91 ngày quan sát được tới T
SHRINK_K_LONG = 28.0              # f = (n14·TB14 + k·TB91) / (n14 + k): đủ lịch sử → 1/3 TB14 + 2/3 TB91


def ma14(pivot: pd.DataFrame, origin: pd.Timestamp) -> pd.Series:
    """Trung bình bán / ngày 14 ngày tới T (bỏ NaN); < 7 ngày quan sát → 28 ngày; không có → NaN."""
    w14 = pivot.loc[origin - pd.Timedelta(days=13):origin]
    w28 = pivot.loc[origin - pd.Timedelta(days=27):origin]
    m14, n14, m28 = w14.mean(), w14.count(), w28.mean()
    return m14.where(n14 >= MA_MIN_OBSERVED_DAYS, m28)


def tb_co_ve(pivot: pd.DataFrame, origin: pd.Timestamp, k_long: float = SHRINK_K_LONG) -> pd.Series:
    """(n14 × TB14 + k × TB91) / (n14 + k), bỏ NaN (ngày hết hàng / chưa mở bán); không có ngày quan sát nào trong 91
    ngày → NaN. Ít ngày quan sát gần đây → nghiêng về mức 91 ngày."""
    w14 = pivot.loc[origin - pd.Timedelta(days=13):origin]
    wl = pivot.loc[origin - pd.Timedelta(days=SHRINK_LONG_DAYS - 1):origin]
    m14, n14 = w14.mean(), w14.count()
    ml, nl = wl.mean(), wl.count()
    return ((n14 * m14.fillna(0.0) + k_long * ml) / (n14 + k_long)).where(nl > 0)


def weekday_index(pivot: pd.DataFrame, origin: pd.Timestamp) -> np.ndarray:
    """Hệ số thứ của CẢ CỬA HÀNG từ 28 ngày tới T (thứ 2 = 0 … CN = 6); thiếu dữ liệu → 1."""
    totals = pivot.loc[origin - pd.Timedelta(days=27):origin].sum(axis=1, min_count=1).dropna()
    if len(totals) < 21 or totals.mean() <= 0:
        return np.ones(7)
    by_dow = totals.groupby(totals.index.dayofweek).mean().reindex(range(7))
    idx = (by_dow / totals.mean()).fillna(1.0).to_numpy()
    return np.clip(idx, *WEEKDAY_INDEX_CLIP)


def tsb(pivot: pd.DataFrame, origin: pd.Timestamp, alpha: float = TSB_ALPHA, beta: float = TSB_BETA) -> pd.Series:
    """TSB: xác suất có bán p và độ lớn khi có bán z làm trơn mũ (bỏ ngày NaN); dự báo = p × z (phẳng)."""
    arr = pivot.loc[:origin].to_numpy(dtype=float)
    if arr.shape[0] == 0:
        return pd.Series(np.nan, index=pivot.columns)
    k = min(28, arr.shape[0])
    head = arr[:k]
    obs = (~np.isnan(head)).sum(axis=0)
    p = np.where(obs > 0, (head > 0).sum(axis=0) / np.maximum(obs, 1), np.nan)
    z = _nanmean_cols(np.where(head > 0, head, np.nan))
    for t in range(k, arr.shape[0]):
        y = arr[t]
        seen = ~np.isnan(y)
        p = np.where(seen & np.isnan(p), 0.0, p)
        p = np.where(seen, p + beta * ((y > 0).astype(float) - p), p)
        bought = seen & (y > 0)
        z = np.where(bought & np.isnan(z), y, z)
        z = np.where(bought, z + alpha * (y - z), z)
    out = np.where(np.isnan(p), np.nan, np.nan_to_num(p) * np.nan_to_num(z))
    return pd.Series(out, index=pivot.columns)


def _nanmean_cols(a: np.ndarray) -> np.ndarray:
    cnt = (~np.isnan(a)).sum(axis=0)
    total = np.nansum(a, axis=0)
    return np.where(cnt > 0, total / np.maximum(cnt, 1), np.nan)


def demand_classes(pivot: pd.DataFrame, origin: pd.Timestamp, window_days: int = SB_WINDOW_DAYS) -> Dict[str, str]:
    """Phân loại Syntetos–Boylan trên tối đa 91 ngày quan sát được tới T."""
    win = pivot.loc[origin - pd.Timedelta(days=window_days - 1):origin]
    out: Dict[str, str] = {}
    for sku in win.columns:
        s = win[sku].dropna()
        nz = s[s > 0]
        if len(s) == 0 or len(nz) == 0:
            out[sku] = "NO_DEMAND"
            continue
        adi = len(s) / len(nz)
        cv2 = float((nz.std(ddof=0) / nz.mean()) ** 2) if len(nz) > 1 else 0.0
        if adi < ADI_CUTOFF:
            out[sku] = "SMOOTH" if cv2 < CV2_CUTOFF else "ERRATIC"
        else:
            out[sku] = "INTERMITTENT" if cv2 < CV2_CUTOFF else "LUMPY"
    return out


def method_forecasts(
    pivot: pd.DataFrame,
    origin: pd.Timestamp,
    skus: Iterable[str],
    horizons: int,
    model_pred: Optional[Dict[Tuple[str, int], float]] = None,
    classes: Optional[Dict[str, str]] = None,
) -> pd.DataFrame:
    """Dự báo của mọi phương pháp tại gốc T: một dòng / (mặt hàng, bước), một cột / phương pháp (NaN = không tính được)."""
    skus = list(skus)
    base = ma14(pivot, origin).reindex(skus)
    shrunk = tb_co_ve(pivot, origin).reindex(skus)
    tsb_f = tsb(pivot, origin).reindex(skus)
    wd = weekday_index(pivot, origin)
    classes = classes if classes is not None else demand_classes(pivot, origin)
    rows = []
    for sku in skus:
        b, t, c, sv = float(base[sku]), float(tsb_f[sku]), classes.get(sku, "NO_DEMAND"), float(shrunk[sku])
        for h in range(1, horizons + 1):
            dow = (origin + pd.Timedelta(days=h)).dayofweek
            m = model_pred.get((sku, h)) if model_pred is not None else None
            m = float("nan") if m is None else float(m)
            rows.append((sku, h, b, b * wd[dow], t, m, t if c in INTERMITTENT_CLASSES else m, sv, c))
    return pd.DataFrame(
        rows,
        columns=["sku", "horizon", "BASELINE_MA14", "MA14_THEO_THU", "TSB", "LGBM_V4", "LGBM_TSB", "TB_CO_VE", "demandClass"],
    )


# ---------------------------------------------------------------- khoảng dự báo (split-conformal)
TIER_EDGES = (0.5, 2.0, 5.0)        # mức dự báo / ngày
QUANTILE_LEVELS = (0.5, 0.9, 0.95)
MIN_CELL_SAMPLES = 200              # ít hơn → gộp các khoảng ngày của tầng đó, rồi toàn bộ


def _cells(yhat: np.ndarray, h: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    return np.digitize(yhat, TIER_EDGES), np.minimum((np.asarray(h) - 1) // 7, 2)


class IntervalTable:
    """Phân vị phần dư (thực − dự báo) theo (tầng mức dự báo, khoảng ngày); P = max(0, dự báo + phân vị)."""

    def __init__(self, table: Dict[str, Dict[str, float]], source: str):
        self.table = table
        self.source = source

    @classmethod
    def fit(cls, y: np.ndarray, yhat: np.ndarray, h: np.ndarray, source: str) -> "IntervalTable":
        y, yhat, h = (np.asarray(a, dtype=float) for a in (y, yhat, h))
        ok = ~np.isnan(y) & ~np.isnan(yhat)
        y, yhat, h = y[ok], yhat[ok], h[ok]
        r = y - yhat
        tier, hb = _cells(yhat, h)
        table: Dict[str, Dict[str, float]] = {}

        def q(mask: np.ndarray) -> Dict[str, float]:
            return {**{f"q{int(p * 100)}": float(np.quantile(r[mask], p)) for p in QUANTILE_LEVELS}, "n": int(mask.sum())}

        if len(r):
            table["all"] = q(np.ones(len(r), dtype=bool))
        for t in range(len(TIER_EDGES) + 1):
            mt = tier == t
            if mt.sum() >= MIN_CELL_SAMPLES:
                table[f"t{t}"] = q(mt)
            for b in range(3):
                mc = mt & (hb == b)
                if mc.sum() >= MIN_CELL_SAMPLES:
                    table[f"t{t}_h{b}"] = q(mc)
        return cls(table, source)

    def quantiles(self, yhat: np.ndarray, h: np.ndarray) -> Dict[str, np.ndarray]:
        yhat = np.asarray(yhat, dtype=float)
        tier, hb = _cells(np.nan_to_num(yhat), h)
        out = {f"p{int(p * 100)}": np.full(len(yhat), np.nan) for p in QUANTILE_LEVELS}
        for i in range(len(yhat)):
            cell = self.table.get(f"t{tier[i]}_h{hb[i]}") or self.table.get(f"t{tier[i]}") or self.table.get("all")
            if cell is None or np.isnan(yhat[i]):
                continue
            for p in QUANTILE_LEVELS:
                out[f"p{int(p * 100)}"][i] = max(0.0, yhat[i] + cell[f"q{int(p * 100)}"])
        out["p90"] = np.fmax(out["p90"], out["p50"])
        out["p95"] = np.fmax(out["p95"], out["p90"])
        return out

    def to_dict(self) -> Dict[str, Any]:
        return {"source": self.source, "tierEdges": list(TIER_EDGES), "cells": self.table}

    @classmethod
    def from_dict(cls, d: Dict[str, Any]) -> "IntervalTable":
        return cls(d["cells"], d.get("source", "UNKNOWN"))


# Phương pháp thêm sau khi mô hình đã lưu bảng khoảng dự báo (INV-12: không ghi lại artifact) → mượn bảng của phương
# pháp gần nhất tới khi huấn luyện lại / bảng điểm trên hóa đơn thay bằng bảng đo được (nguồn ghi rõ "MUON_…").
BORROWED_INTERVALS = {"TB_CO_VE": "BASELINE_MA14"}


def complete_tables(tables: Dict[str, IntervalTable]) -> Dict[str, IntervalTable]:
    out = dict(tables)
    for m, src in BORROWED_INTERVALS.items():
        if m not in out and src in out:
            out[m] = IntervalTable(out[src].table, source=f"MUON_{src}:{out[src].source}")
    return out
