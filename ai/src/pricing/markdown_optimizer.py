"""Chọn mức giảm theo kỳ vọng cho AI-03 (Phase 6 · S5, CLAUDE.md §12 AI-03 — thay bảng ngưỡng IPR; sửa F-06).

Với mỗi mức d trong thang {0, 5, …, 30}% ≤ trần an toàn (biên ≥ sàn — chủ dự án chốt không bán dưới giá vốn):
- giá sau giảm làm tròn an toàn (số nguyên, 0,5 lên — F-16);
- cầu D(d) = D₀ · (1 − d)^ε, phân phối gamma (độ lệch từ khoảng dự báo AI-01, hoặc Poisson);
- lượng bán kỳ vọng E[min(D(d), Q)], hàng còn lại khi hết hạn Q − E[min(·)];
- lô (cận hạn, giờ vàng): mục tiêu = doanh thu thu hồi − ăn mòn lô mới cùng mặt hàng (một phần lượng bán THÊM lấy từ cầu
  tương lai của lô mới, giá đủ). Giá vốn lô cũ là chi phí chìm.
- tồn chậm (không hỏng): mức thấp nhất đưa số ngày đủ bán về ≤ mục tiêu sau thời gian KM; báo lãi gộp thay đổi và vốn giải
  phóng để quản lý cân nhắc (giảm giá hàng không hỏng thường làm giảm lãi gộp).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional

import pricing.config as cfg
from demand_distribution import expected_shortage
from pricing.discount_engine import round_discounted_price_safely
from pricing.elasticity import Elasticity


@dataclass
class LadderStep:
    discount: float          # mức giảm thực tế sau làm tròn giá
    price: float
    expected_sold: float
    expected_left: float
    revenue: float
    cannibalization: float
    objective: float

    def as_dict(self) -> Dict[str, float]:
        return {
            "discount": round(self.discount, 4), "price": self.price, "expectedSold": round(self.expected_sold, 2),
            "expectedLeft": round(self.expected_left, 2), "revenue": round(self.revenue),
            "objective": round(self.objective),
        }


@dataclass
class Optimization:
    best: LadderStep
    base: LadderStep
    ladder: List[LadderStep] = field(default_factory=list)


def expected_sold(mu: float, var: float, qty: float) -> float:
    """E[min(D, Q)] với D gamma(μ, σ²)."""
    if mu <= 0 or qty <= 0:
        return 0.0
    return max(0.0, min(qty, mu - expected_shortage(mu, max(var, 1e-9), qty)))


def ladder_rates(max_safe: float) -> List[float]:
    rates = [d for d in cfg.DISCOUNT_LADDER if d <= max_safe + 1e-9]
    top = int(max_safe * 100) / 100  # trần an toàn làm tròn xuống 1%
    if max_safe > 0 and top > 0 and top not in rates and top < cfg.DISCOUNT_LADDER[1]:
        rates.append(top)  # trần < 5%: vẫn thử mức nhỏ nhất an toàn
    return sorted(set(rates))


def _steps(qty: float, mu: float, var: float, price: float, cost: float, elasticity: Elasticity, max_safe: float,
           newer_stock: float) -> List[LadderStep]:
    steps: List[LadderStep] = []
    base_sold: Optional[float] = None
    for rate in ladder_rates(max_safe):
        p, eff, _m = round_discounted_price_safely(
            price, cost, rate, cfg.PRICE_ROUNDING_UNIT, cfg.MIN_GROSS_MARGIN, cfg.MAX_DISCOUNT_RATE
        )
        k = elasticity.multiplier(eff)
        sold = expected_sold(mu * k, var * k, qty)
        if base_sold is None:
            base_sold = sold
        extra = max(0.0, sold - base_sold)
        cannib = cfg.CANNIBALIZATION_SHARE * min(extra, newer_stock) * price if newer_stock > 0 else 0.0
        revenue = p * sold
        steps.append(LadderStep(eff, p, sold, max(0.0, qty - sold), revenue, cannib, revenue - cannib))
    return steps


def optimize_lot(qty: float, mu: float, var: float, price: float, cost: float, elasticity: Elasticity,
                 max_safe: float, newer_stock: float = 0.0) -> Optimization:
    """Mức giảm tối đa doanh thu thu hồi − ăn mòn lô mới (các mức gần nhau trong 1% → mức thấp hơn)."""
    steps = _steps(qty, mu, var, price, cost, elasticity, max_safe, newer_stock)
    top = max(s.objective for s in steps)
    tol = abs(top) * cfg.OBJECTIVE_TIE_TOLERANCE
    best = next(s for s in steps if s.objective >= top - tol)
    return Optimization(best=best, base=steps[0], ladder=steps)


def runway_from_today(step: LadderStep, qty: float, daily_mu: float, elasticity: Elasticity,
                      promo_days: int = cfg.SLOW_MOVING_PROMO_DAYS) -> float:
    """Số ngày tới khi bán hết: còn hàng sau KM → thời gian KM + phần còn lại / cầu thường; hết trong KM → Q / cầu khi giảm."""
    if daily_mu <= 0:
        return float("inf")
    if step.expected_left > 0.5:
        return promo_days + step.expected_left / daily_mu
    return qty / (daily_mu * elasticity.multiplier(step.discount))


def optimize_slow_moving(qty: float, daily_mu: float, daily_var: float, price: float, cost: float,
                         elasticity: Elasticity, max_safe: float, promo_days: int = cfg.SLOW_MOVING_PROMO_DAYS,
                         target_runway: float = cfg.SLOW_MOVING_TARGET_RUNWAY_DAYS) -> Optimization:
    """Mức thấp nhất đưa số ngày đủ bán TÍNH TỪ HÔM NAY về ≤ mục tiêu (KM chạy `promo_days` ngày, sau đó bán theo cầu
    thường); không đạt → mức có lượng bán cao nhất. Mục tiêu (objective) = lãi gộp trong thời gian KM."""
    mu, var = daily_mu * promo_days, daily_var * promo_days
    steps = []
    for s in _steps(qty, mu, var, price, cost, elasticity, max_safe, 0.0):
        s.objective = s.expected_sold * (s.price - cost)
        steps.append(s)
    base = steps[0]
    reach = [s for s in steps if runway_from_today(s, qty, daily_mu, elasticity, promo_days) <= target_runway]
    if reach:
        best = reach[0]
    else:
        best = max(steps, key=lambda s: (s.expected_sold - base.expected_sold, -s.discount))
        if best.expected_sold - base.expected_sold < 1.0:
            best = base
    return Optimization(best=best, base=base, ladder=steps)
