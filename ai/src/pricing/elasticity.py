"""Độ co giãn giá cho AI-03 (Phase 6 · S5, CLAUDE.md §12 AI-03; sửa F-06).

Chủ dự án chốt 17/11/2026: khi chưa có hóa đơn thật → SỐ THAM KHẢO THEO NHÓM HÀNG (cấu hình, nhãn ước lượng chưa kiểm
chứng); có hóa đơn với đủ ngày bán giảm giá thì học từ số thật và co dần về số đo được.

Mô hình cầu: D(d) = D₀ · (1 − d)^ε (ε < 0) — giảm d thì cầu nhân (1 − d)^ε.
Ước lượng từ hóa đơn (mỗi mặt hàng): hồi quy Poisson  lượng bán ngày ~ exp(β₀ + ε·log(giá thực trả / giá niêm yết) + thứ),
chỉ ngày không bị kiểm duyệt hết hàng; giá thực trả = doanh thu sau mọi giảm giá / lượng bán (ngày không bán: giá niêm
yết). Co về nhóm cấp 1 rồi về số tham khảo:  ε = w·ε_mặt hàng + (1 − w)·ε_nhóm,  w = n_giảm / (n_giảm + K)
(n_giảm = số ngày bán với giá thấp hơn niêm yết ≥ 3%), ε_nhóm co về số tham khảo theo cùng cách. Mọi ngưỡng là POC.
"""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

import pricing.config as cfg

SOURCE_PRIOR = "ELASTICITY_PRIOR_CONFIG"          # số tham khảo cấu hình theo nhóm — chưa kiểm chứng
SOURCE_CATEGORY = "ELASTICITY_CATEGORY_INVOICE"   # đo trên hóa đơn của các mặt hàng cùng nhóm, co về số tham khảo
SOURCE_SKU = "ELASTICITY_INVOICE_SHRUNK"          # đo trên hóa đơn của chính mặt hàng, co về nhóm


@dataclass(frozen=True)
class Elasticity:
    value: float          # ε (< 0)
    source: str
    weight: float         # trọng số số đo của chính mặt hàng (0 – 1)
    discount_days: int    # số ngày bán giảm giá đã quan sát

    def multiplier(self, discount: float) -> float:
        """Hệ số cầu khi giảm `discount` (0 – 1)."""
        return (1.0 - discount) ** self.value if discount < 1 else float("inf")


def clip(e: float) -> float:
    return min(cfg.ELASTICITY_MAX, max(cfg.ELASTICITY_MIN, e))


def prior_for(category_l1: Optional[str]) -> float:
    return cfg.ELASTICITY_PRIOR_BY_CATEGORY.get(category_l1 or "", cfg.DEFAULT_ELASTICITY_PRIOR)


class ElasticityBook:
    """ε theo mặt hàng: số đo trên hóa đơn (nếu có) co về nhóm cấp 1, nhóm co về số tham khảo."""

    def __init__(self, category_l1: Dict[str, Optional[str]],
                 estimates: Optional[Dict[str, Tuple[float, int]]] = None):
        self.category_l1 = category_l1
        self.estimates = estimates or {}
        groups: Dict[str, List[Tuple[float, int]]] = defaultdict(list)
        for sku, (e, n) in self.estimates.items():
            groups[category_l1.get(sku) or ""].append((e, n))
        self.group: Dict[str, Tuple[float, int]] = {}
        for g, rows in groups.items():
            n_total = sum(n for _, n in rows)
            mean = sum(e * n for e, n in rows) / n_total if n_total else prior_for(g)
            w = n_total / (n_total + cfg.ELASTICITY_SHRINK_DAYS)
            self.group[g] = (clip(w * mean + (1 - w) * prior_for(g)), n_total)

    def for_sku(self, sku: str) -> Elasticity:
        g = self.category_l1.get(sku) or ""
        base, src = (self.group[g][0], SOURCE_CATEGORY) if g in self.group else (prior_for(g), SOURCE_PRIOR)
        if sku in self.estimates:
            e, n = self.estimates[sku]
            w = n / (n + cfg.ELASTICITY_SHRINK_DAYS)
            return Elasticity(round(clip(w * e + (1 - w) * base), 4), SOURCE_SKU, round(w, 4), n)
        return Elasticity(round(base, 4), src, 0.0, 0)

    def summary(self) -> Dict[str, object]:
        return {
            "skuMeasured": len(self.estimates),
            "categoriesMeasured": sorted(g for g in self.group if g),
            "priorByCategory": cfg.ELASTICITY_PRIOR_BY_CATEGORY,
            "defaultPrior": cfg.DEFAULT_ELASTICITY_PRIOR,
            "shrinkDays": cfg.ELASTICITY_SHRINK_DAYS,
        }


def fit_sku_elasticity(units: np.ndarray, price_ratio: np.ndarray, dow: np.ndarray) -> Optional[Tuple[float, int]]:
    """ε của một mặt hàng (Poisson GLM có hệ số thứ) và số ngày giảm giá; None nếu chưa đủ dữ liệu."""
    from sklearn.linear_model import PoissonRegressor

    ok = np.isfinite(units) & np.isfinite(price_ratio) & (price_ratio > 0)
    units, price_ratio, dow = units[ok], price_ratio[ok], dow[ok]
    n_disc = int((price_ratio <= 1 - cfg.ELASTICITY_DISCOUNT_MIN).sum())
    if len(units) < cfg.ELASTICITY_MIN_DAYS or n_disc < cfg.ELASTICITY_MIN_DISCOUNT_DAYS or units.sum() < 20:
        return None
    X = np.column_stack([np.log(price_ratio)] + [(dow == k).astype(float) for k in range(1, 7)])
    model = PoissonRegressor(alpha=1e-6, max_iter=500)
    model.fit(X, units)
    e = float(model.coef_[0])
    if not math.isfinite(e):
        return None
    return clip(e), n_disc


def estimate_from_invoices(snap, history, category_l1: Dict[str, Optional[str]]) -> ElasticityBook:
    """ElasticityBook từ hóa đơn thật (history = rsmart_sales_history.SalesHistory); chưa có hóa đơn → chỉ số tham khảo."""
    if history is None or not history.has_real_data:
        return ElasticityBook(category_l1)
    from promotion_analytics.real_sales_provider import real_sales_lines

    revenue: Dict[Tuple[str, object], float] = defaultdict(float)
    qty: Dict[Tuple[str, object], float] = defaultdict(float)
    for sku, lines in real_sales_lines(snap, history.data_end).items():
        for l in lines:
            revenue[(sku, l.sale_date)] += l.total_revenue
            qty[(sku, l.sale_date)] += l.quantity
    frame = history.frame
    frame = frame[~frame["is_censored"].astype(bool)]
    estimates: Dict[str, Tuple[float, int]] = {}
    for sku, g in frame.groupby("sku"):
        dates = list(pd.to_datetime(g["date"]).dt.date)
        units = g["sales_units"].to_numpy(dtype=float)
        list_price = g["price_vnd"].to_numpy(dtype=float)
        ratio = np.ones(len(units))
        for i, d in enumerate(dates):
            q = qty.get((sku, d), 0.0)
            if q > 0 and list_price[i] > 0:
                ratio[i] = max(0.05, min(1.5, revenue[(sku, d)] / q / list_price[i]))
        dow = np.array([d.weekday() for d in dates])
        fit = fit_sku_elasticity(units, ratio, dow)
        if fit is not None:
            estimates[sku] = fit
    return ElasticityBook(category_l1, estimates)
