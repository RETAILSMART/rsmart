"""Phân loại ABC-XYZ cho AI-04 (Phase 6 · S4, CLAUDE.md §12 AI-04) → mức phục vụ α của chính sách nhập tới mức.

- ABC theo DOANH THU: xếp giảm dần, nhóm đầu chiếm 80% doanh thu là A, tới 95% là B, còn lại C (`ABC_REVENUE_SHARES`).
- XYZ theo độ biến động doanh số TUẦN (hệ số biến thiên CV = độ lệch chuẩn / trung bình): X < 0,5 ≤ Y < 1,0 ≤ Z.
- Nguồn, theo thứ tự:
  1. RSMART_HOA_DON — hóa đơn thật 13 tuần gần nhất (cửa hàng có ≥ 28 ngày hóa đơn); mặt hàng < 28 ngày lịch sử → chưa
     phân loại (dùng DEFAULT_SERVICE_LEVEL).
  2. FORECAST_AI01 — chưa đủ hóa đơn thật: ABC theo doanh thu dự báo 21 ngày (nhu cầu kỳ vọng × giá bán), XYZ theo độ rộng
     khoảng dự báo tuần (σ tuần từ P50/P90 / nhu cầu kỳ vọng tuần). Không dùng trực tiếp doanh số mô phỏng.
Ngưỡng và bảng α là POC heuristic (replenishment/config.py), chưa hiệu chỉnh trên dữ liệu thật.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Dict, Iterable, Optional, Tuple

import pandas as pd

import replenishment.config as cfg
from demand_distribution import day_sigma

SOURCE_HISTORY = "RSMART_HOA_DON"
SOURCE_FORECAST = "FORECAST_AI01"
SOURCE_NONE = "CHUA_PHAN_LOAI"


@dataclass(frozen=True)
class AbcXyz:
    abc: Optional[str]
    xyz: Optional[str]
    source: str
    revenue_share: Optional[float] = None   # tỷ trọng doanh thu của mặt hàng
    weekly_cv: Optional[float] = None

    @property
    def code(self) -> Optional[str]:
        return f"{self.abc}{self.xyz}" if self.abc and self.xyz else None

    @property
    def service_level(self) -> float:
        return cfg.SERVICE_LEVEL_BY_CLASS.get(self.code or "", cfg.DEFAULT_SERVICE_LEVEL)


UNCLASSIFIED = AbcXyz(None, None, SOURCE_NONE)


def _abc(revenue: Dict[str, float]) -> Dict[str, Tuple[str, float]]:
    total = sum(max(0.0, v) for v in revenue.values())
    out: Dict[str, Tuple[str, float]] = {}
    cum = 0.0
    a_lim, b_lim = cfg.ABC_REVENUE_SHARES
    for sku, rev in sorted(revenue.items(), key=lambda kv: (-kv[1], kv[0])):
        share = max(0.0, rev) / total if total > 0 else 0.0
        cls = "A" if total > 0 and rev > 0 and cum < a_lim else "B" if total > 0 and rev > 0 and cum < b_lim else "C"
        out[sku] = (cls, share)
        cum += share
    return out


def _xyz(cv: Optional[float]) -> str:
    x_lim, y_lim = cfg.XYZ_CV_LIMITS
    if cv is None or not math.isfinite(cv):
        return "Z"
    return "X" if cv < x_lim else "Y" if cv < y_lim else "Z"


def classify_from_history(
    frame: pd.DataFrame,
    data_end: date,
    eligible: Iterable[str],
    window_days: int = cfg.ABC_XYZ_WINDOW_DAYS,
) -> Dict[str, AbcXyz]:
    """ABC-XYZ từ lịch sử bán thật (frame của rsmart_sales_history: date, sku, sales_units, price_vnd)."""
    eligible = set(eligible)
    if frame is None or frame.empty or not eligible:
        return {}
    weeks = window_days // 7
    start = data_end - timedelta(days=weeks * 7 - 1)
    df = frame[frame["sku"].isin(eligible)].copy()
    df["d"] = pd.to_datetime(df["date"]).dt.date
    df = df[(df["d"] >= start) & (df["d"] <= data_end)]
    if df.empty:
        return {}
    units = df["sales_units"].fillna(0.0).astype(float)
    df["rev"] = units * df["price_vnd"].astype(float)
    df["units"] = units
    df["week"] = df["d"].map(lambda d: (data_end - d).days // 7)
    revenue = df.groupby("sku")["rev"].sum().to_dict()
    abc = _abc({s: float(revenue.get(s, 0.0)) for s in eligible})
    # Chỉ tuần mặt hàng có mặt đủ 7 ngày (mặt hàng mở bán giữa kỳ không bị tính tuần thiếu)
    week_days = df.groupby(["sku", "week"])["d"].count()
    week_units = df.groupby(["sku", "week"])["units"].sum()
    out: Dict[str, AbcXyz] = {}
    for sku in eligible:
        full = [float(week_units[(sku, w)]) for w in range(weeks) if week_days.get((sku, w), 0) == 7]
        cv = None
        if len(full) >= 4:
            m = sum(full) / len(full)
            sd = math.sqrt(sum((x - m) ** 2 for x in full) / len(full))
            cv = sd / m if m > 0 else None
        cls, share = abc[sku]
        out[sku] = AbcXyz(cls, _xyz(cv), SOURCE_HISTORY, round(share, 6), None if cv is None else round(cv, 4))
    return out


def classify_from_forecast(
    means: Dict[str, Dict[date, float]],
    quantiles: Dict[str, Dict[date, Tuple[Optional[float], Optional[float]]]],
    prices: Dict[str, float],
    start: date,
) -> Dict[str, AbcXyz]:
    """ABC-XYZ từ dự báo AI-01 (khi chưa đủ hóa đơn thật)."""
    if not means:
        return {}
    revenue = {s: sum(max(0.0, v) for v in m.values()) * float(prices.get(s) or 0.0) for s, m in means.items()}
    abc = _abc(revenue)
    out: Dict[str, AbcXyz] = {}
    for sku, m in means.items():
        q = quantiles.get(sku) or {}
        mu = var = 0.0
        for i in range(7):
            d = start + timedelta(days=i)
            v = max(0.0, float(m.get(d, 0.0)))
            p50, p90 = q.get(d, (None, None))
            mu += v
            var += day_sigma(v, p50, p90) ** 2
        cv = math.sqrt(var) / mu if mu > 0 else None
        cls, share = abc[sku]
        out[sku] = AbcXyz(cls, _xyz(cv), SOURCE_FORECAST, round(share, 6), None if cv is None else round(cv, 4))
    return out
