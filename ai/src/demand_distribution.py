"""Phân phối nhu cầu cộng dồn nhiều ngày từ dự báo AI-01 (P50/P90 từng ngày) — dùng cho AI-02 / AI-04 (Phase 6 · S4).

- Độ lệch chuẩn một ngày: σ_d = (P90 − P50) / 1,2816 (khoảng dự báo conformal của AI-01); không có P90 → Poisson √μ_d.
- Tổng N ngày: μ = Σ μ_d, σ² = Σ σ_d² (giả định các ngày độc lập — POC, đánh giá thấp phương sai khi cầu tương quan).
- Phân phối gamma cùng μ, σ² (không âm, lệch phải như cầu bán lẻ): phân vị Q_α (AI-04 nhập tới mức), xác suất cầu vượt
  tồn P(D > I) (AI-02 cảnh báo hết hàng).
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from typing import Dict, Optional, Tuple

from scipy.stats import gamma

Z90 = 1.2815515655446004


def day_sigma(mean: float, p50: Optional[float], p90: Optional[float]) -> float:
    if p90 is not None and p50 is not None and p90 > p50:
        return (p90 - p50) / Z90
    return math.sqrt(max(mean, 0.0))


def window_moments(
    means: Dict[date, float],
    quantiles: Optional[Dict[date, Tuple[Optional[float], Optional[float]]]],
    start: date,
    days: int,
) -> Tuple[float, float]:
    """(μ, σ²) của tổng nhu cầu `days` ngày kể từ `start`; ngày thiếu dự báo dùng trung bình các ngày có (tối đa 21)."""
    if days <= 0:
        return 0.0, 0.0
    known = [v for v in means.values() if v is not None]
    fill = sum(known) / len(known) if known else 0.0
    mu = var = 0.0
    for i in range(days):
        d = start + timedelta(days=i)
        m = max(0.0, float(means.get(d, fill)))
        p50, p90 = (quantiles or {}).get(d, (None, None))
        mu += m
        var += day_sigma(m, p50, p90) ** 2
    return mu, var


def _shape_scale(mu: float, var: float) -> Tuple[float, float]:
    var = max(var, 1e-9)
    return mu * mu / var, var / mu


def quantile(mu: float, var: float, alpha: float) -> float:
    """Q_α của tổng nhu cầu (gamma); μ = 0 → 0."""
    if mu <= 0:
        return 0.0
    k, theta = _shape_scale(mu, var)
    return float(gamma.ppf(alpha, k, scale=theta))


def prob_exceeds(mu: float, var: float, stock: float) -> float:
    """P(tổng nhu cầu > tồn): xác suất hết hàng trong cửa sổ; μ = 0 → 0."""
    if mu <= 0:
        return 0.0
    if stock <= 0:
        return 1.0
    k, theta = _shape_scale(mu, var)
    return float(gamma.sf(stock, k, scale=theta))


def expected_shortage(mu: float, var: float, stock: float) -> float:
    """E[(D − I)⁺]: lượng thiếu kỳ vọng khi tồn I phục vụ tổng nhu cầu D (gamma) — AI-04 xếp hạng theo lãi gộp có thể mất."""
    if mu <= 0:
        return 0.0
    if stock <= 0:
        return mu - max(stock, 0.0)
    k, theta = _shape_scale(mu, var)
    return max(0.0, float(mu * gamma.sf(stock, k + 1, scale=theta) - stock * gamma.sf(stock, k, scale=theta)))
