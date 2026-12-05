"""AI-05 · số liệu nền phản thực, ăn mòn nội bộ, kéo cầu sớm, khoảng tin cậy bằng cửa sổ placebo (Phase 6 · S5).

CLAUDE.md §12 AI-05 (sửa phần còn lại của F-07):
- Số liệu nền phản thực = dự báo của phương pháp AI-01 đang dùng (Cau_hinh.ai.phuongPhapDuBao; mô hình LightGBM → trung
  bình 14 ngày × hệ số thứ) lập TỪ NGÀY TRƯỚC KM (chỉ dữ liệu trước KM) cho cả thời gian KM và 14 ngày sau.
- Lãi tăng thêm = lãi gộp thực tế − phản thực (mặt hàng KM); ăn mòn = Σ(phản thực − thực tế) của hàng CÙNG NHÓM LÁ không
  KM (dương = ăn mòn, âm = lan tỏa); kéo cầu sớm = thiếu hụt so với phản thực trong 14 ngày sau KM; hàng tặng = giá vốn
  dòng quà tặng ghi mã KM ngoài nhóm hàng KM. Lãi ròng = lãi tăng thêm − ăn mòn − kéo cầu sớm − hàng tặng.
- Bất định: tính đúng chỉ số lãi ròng trên các cửa sổ KHÔNG có KM cùng độ dài (placebo) trước KM → phân phối sai số;
  khoảng tin cậy 95% = lãi ròng − [phân vị 97,5%; 2,5%] của sai số. Cần ≥ PLACEBO_MIN_WINDOWS cửa sổ; khoảng chứa 0 hoặc
  thiếu cửa sổ → "chưa kết luận được" (INCONCLUSIVE).
- Kiểm định placebo toàn cục: mỗi cửa sổ placebo so với khoảng của các cửa sổ còn lại → tỷ lệ "phát hiện nhầm" (≤ 10%).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

import numpy as np
import pandas as pd

import promotion_analytics.config as cfg
from forecast_methods import ma14, tb_co_ve, tsb, weekday_index

STAT_METHODS = ("BASELINE_MA14", "MA14_THEO_THU", "TSB", "TB_CO_VE")
MODEL_FALLBACK = "MA14_THEO_THU"


def baseline_method(configured: Optional[str]) -> str:
    return configured if configured in STAT_METHODS else MODEL_FALLBACK


@dataclass
class WindowStat:
    units_actual: float
    units_cf: float
    gp_actual: float
    gp_cf: float
    cannib_units: float
    cannib_gp: float
    pull_units: float
    pull_gp: float

    @property
    def incremental_gp(self) -> float:
        return self.gp_actual - self.gp_cf

    def net(self, gift_cost: float = 0.0) -> float:
        return self.incremental_gp - self.cannib_gp - self.pull_gp - gift_cost


@dataclass
class CausalResult:
    method: str
    stat: WindowStat
    gift_cost: float
    post_days: int
    placebo: List[float] = field(default_factory=list)
    ci: Optional[Tuple[float, float]] = None

    @property
    def net(self) -> float:
        return self.stat.net(self.gift_cost)


class SalesCube:
    """Lượng bán / lãi gộp theo ngày × mặt hàng từ hóa đơn thật (dùng chung cho mọi KM của một lượt chạy)."""

    def __init__(self, history, lines_by_sku: Dict[str, list], unit_gp_fallback: Dict[str, float]):
        f = history.frame.copy()
        f["date"] = pd.to_datetime(f["date"])
        idx = pd.date_range(history.store_start, history.data_end, freq="D")
        self.actual = f.pivot_table(index="date", columns="sku", values="sales_units", aggfunc="sum").reindex(idx)
        cens = f.assign(v=f["sales_units"].where(~f["is_censored"].astype(bool)))
        self.observed = cens.pivot_table(index="date", columns="sku", values="v", aggfunc="sum", dropna=False).reindex(idx)
        gp: Dict[Tuple[str, date], float] = {}
        unit: Dict[str, List[Tuple[date, float, float, bool]]] = {}
        for sku, lines in lines_by_sku.items():
            for l in lines:
                key = (sku, l.sale_date)
                gp[key] = gp.get(key, 0.0) + (l.total_revenue - l.total_cogs)
                unit.setdefault(sku, []).append((l.sale_date, l.quantity, l.total_revenue - l.total_cogs, l.is_promo_applied))
        self.gp = gp
        self.unit_lines = unit
        self.unit_gp_fallback = unit_gp_fallback
        self.start, self.end = history.store_start, history.data_end

    def unit_gp(self, sku: str, origin: date) -> float:
        """Lãi gộp / đơn vị ngày thường (không KM) 28 ngày tới gốc; chưa bán → giá bán − giá vốn hiện hành."""
        q = g = 0.0
        for d, qty, gpv, promo in self.unit_lines.get(sku, []):
            if origin - timedelta(days=27) <= d <= origin and not promo:
                q += qty
                g += gpv
        return g / q if q > 0 else self.unit_gp_fallback.get(sku, 0.0)

    def gp_actual(self, sku: str, start: date, days: int) -> float:
        return sum(self.gp.get((sku, start + timedelta(days=i)), 0.0) for i in range(days))

    def units_actual(self, skus: Sequence[str], start: date, days: int) -> np.ndarray:
        cols = [s for s in skus if s in self.actual.columns]
        win = self.actual.loc[pd.Timestamp(start):pd.Timestamp(start + timedelta(days=days - 1)), cols].fillna(0.0)
        return win.sum(axis=0).reindex(list(skus)).fillna(0.0).to_numpy()

    def counterfactual(self, skus: Sequence[str], origin: date, start_offset: int, days: int, method: str) -> np.ndarray:
        """Σ dự báo / mặt hàng cho ngày origin+start_offset+1 … +days (chỉ dữ liệu ≤ origin); không tính được → NaN."""
        cols = [s for s in skus if s in self.observed.columns]
        piv = self.observed.loc[:pd.Timestamp(origin), cols]
        o = pd.Timestamp(origin)
        if method == "TSB":
            level = tsb(piv, o)
        elif method == "TB_CO_VE":
            level = tb_co_ve(piv, o)
        else:
            level = ma14(piv, o)
        level = level.reindex(list(skus))
        if method == "MA14_THEO_THU":
            wd = weekday_index(self.observed.loc[:o], o)
            factor = sum(wd[(o + pd.Timedelta(days=start_offset + h)).dayofweek] for h in range(1, days + 1))
        else:
            factor = float(days)
        return level.to_numpy(dtype=float) * factor


def window_stat(cube: SalesCube, targets: Sequence[str], others: Sequence[str], start: date, days: int,
                post_days: int, method: str) -> Optional[WindowStat]:
    origin = start - timedelta(days=1)
    cf_t = cube.counterfactual(targets, origin, 0, days, method)
    ok_t = ~np.isnan(cf_t)
    if not ok_t.any():
        return None
    t = [s for s, ok in zip(targets, ok_t) if ok]
    cf_t = cf_t[ok_t]
    act_t = cube.units_actual(t, start, days)
    ugp_t = np.array([cube.unit_gp(s, origin) for s in t])
    gp_act_t = sum(cube.gp_actual(s, start, days) for s in t)
    cannib_u = cannib_g = 0.0
    if others:
        cf_o = cube.counterfactual(others, origin, 0, days, method)
        ok_o = ~np.isnan(cf_o)
        o = [s for s, ok in zip(others, ok_o) if ok]
        if o:
            cf_o = cf_o[ok_o]
            act_o = cube.units_actual(o, start, days)
            ugp_o = np.array([cube.unit_gp(s, origin) for s in o])
            cannib_u = float((cf_o - act_o).sum())
            cannib_g = float((cf_o * ugp_o).sum() - sum(cube.gp_actual(s, start, days) for s in o))
    pull_u = pull_g = 0.0
    if post_days > 0:
        post_start = start + timedelta(days=days)
        cf_p = cube.counterfactual(t, origin, days, post_days, method)
        cf_p = np.nan_to_num(cf_p)
        act_p = cube.units_actual(t, post_start, post_days)
        pull_u = float((cf_p - act_p).sum())
        pull_g = float((cf_p * ugp_t).sum() - sum(cube.gp_actual(s, post_start, post_days) for s in t))
    return WindowStat(
        units_actual=float(act_t.sum()), units_cf=float(cf_t.sum()), gp_actual=gp_act_t,
        gp_cf=float((cf_t * ugp_t).sum()), cannib_units=cannib_u, cannib_gp=cannib_g, pull_units=pull_u, pull_gp=pull_g,
    )


def promo_days_by_sku(promotions: List[Dict], sku_scope) -> Dict[str, Set[date]]:
    """Ngày có KM (không nháp) theo mặt hàng — để loại khỏi cửa sổ placebo và khỏi nhóm ăn mòn."""
    from promotion_analytics.db_reader import parse_date
    out: Dict[str, Set[date]] = {}
    for p in promotions:
        if p.get("trangThai") == "NHAP":
            continue
        a, b = parse_date(p.get("ngayBatDau")), parse_date(p.get("ngayKetThuc"))
        if a is None or b is None:
            continue
        days = {a + timedelta(days=i) for i in range((b - a).days + 1)}
        for sku in sku_scope(p):
            out.setdefault(sku, set()).update(days)
    return out


def evaluate(cube: SalesCube, targets: Sequence[str], others: Sequence[str], start: date, end: date, method: str,
             promo_days: Dict[str, Set[date]], gift_cost: float = 0.0) -> Optional[CausalResult]:
    days = (end - start).days + 1
    post = max(0, min(cfg.DEFAULT_AFTER_DAYS, (cube.end - end).days))
    stat = window_stat(cube, targets, others, start, days, post, method)
    if stat is None:
        return None
    res = CausalResult(method=method, stat=stat, gift_cost=gift_cost, post_days=post)
    # Cửa sổ placebo: cùng độ dài + cùng số ngày sau, kết thúc trước KM, đủ 14 ngày nền, không trùng KM của nhóm hàng
    earliest = max(cube.start + timedelta(days=cfg.DEFAULT_BEFORE_DAYS), start - timedelta(days=cfg.PLACEBO_LOOKBACK_DAYS))
    latest = start - timedelta(days=days + post)
    busy = set().union(*(promo_days.get(s, set()) for s in targets)) if targets else set()
    s = earliest
    while s <= latest:
        span = {s + timedelta(days=i) for i in range(days + post)}
        if not (span & busy):
            w = window_stat(cube, targets, others, s, days, post, method)
            if w is not None:
                res.placebo.append(w.net())
        s += timedelta(days=1)
    if len(res.placebo) >= cfg.PLACEBO_MIN_WINDOWS:
        lo, hi = np.quantile(res.placebo, [0.025, 0.975])
        res.ci = (res.net - float(hi), res.net - float(lo))
    return res


def placebo_false_positive_rate(placebo_sets: Iterable[List[float]]) -> Tuple[Optional[float], int]:
    """Mỗi cửa sổ placebo so với khoảng 95% của các cửa sổ còn lại cùng KM → tỷ lệ 'phát hiện nhầm' và số cửa sổ."""
    flagged = total = 0
    for vals in placebo_sets:
        if len(vals) < cfg.PLACEBO_MIN_WINDOWS:
            continue
        arr = np.asarray(vals)
        for i, v in enumerate(arr):
            rest = np.delete(arr, i)
            lo, hi = np.quantile(rest, [0.025, 0.975])
            flagged += int(v < lo or v > hi)
            total += 1
    return (round(flagged / total, 4) if total else None), total
