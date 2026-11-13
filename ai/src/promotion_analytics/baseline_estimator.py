"""Matched-Period Day-of-Week Normalized Baseline Estimator for AI-05."""

from datetime import date, timedelta
from typing import Dict, List, Optional, Set, Tuple

from promotion_analytics.schemas import (
    BaselineMetrics,
    DailyObservation,
    SalesLineItem,
    WindowPerformanceMetrics,
)


def aggregate_sales_into_daily_observations(
    lines: List[SalesLineItem],
    window_start: date,
    window_end: date,
    observed_dates: Optional[Set[date]] = None,
) -> Dict[date, DailyObservation]:
    """Group sales lines into daily observations, distinguishing zero-sales from missing days."""
    total_days = (window_end - window_start).days + 1
    daily_obs: Dict[date, DailyObservation] = {}

    # Initialize all dates in window
    for d_idx in range(total_days):
        current_d = window_start + timedelta(days=d_idx)
        # If observed_dates is provided, only mark observed dates as is_observed=True
        is_observed = True if observed_dates is None else (current_d in observed_dates)
        daily_obs[current_d] = DailyObservation(
            sale_date=current_d,
            is_observed=is_observed,
            has_sales=False,
            units_sold=0.0,
            net_revenue=0.0,
            cogs=0.0,
            gross_profit=0.0,
        )

    # Accumulate line items
    for item in lines:
        if window_start <= item.sale_date <= window_end:
            obs = daily_obs.get(item.sale_date)
            if obs:
                obs.is_observed = True
                obs.has_sales = True
                obs.units_sold += item.quantity
                obs.net_revenue += item.total_revenue
                obs.cogs += item.total_cogs
                obs.gross_profit += (item.total_revenue - item.total_cogs)

    return daily_obs


def compute_window_performance(
    window_name: str,
    lines: List[SalesLineItem],
    window_start: date,
    window_end: date,
    observed_dates: Optional[Set[date]] = None,
) -> WindowPerformanceMetrics:
    """Compute aggregated metrics for a specified time window."""
    total_days = (window_end - window_start).days + 1
    daily_obs = aggregate_sales_into_daily_observations(lines, window_start, window_end, observed_dates)

    observed_days = sum(1 for obs in daily_obs.values() if obs.is_observed)
    units_sold = sum(obs.units_sold for obs in daily_obs.values() if obs.is_observed)
    net_revenue = sum(obs.net_revenue for obs in daily_obs.values() if obs.is_observed)
    total_cogs = sum(obs.cogs for obs in daily_obs.values() if obs.is_observed)
    gross_profit = net_revenue - total_cogs
    total_discount = sum(
        item.line_discount_cost
        for item in lines
        if window_start <= item.sale_date <= window_end
    )

    gm_pct = (gross_profit / net_revenue * 100.0) if net_revenue > 0 else 0.0
    asp = (net_revenue / units_sold) if units_sold > 0 else 0.0
    daily_avg = (units_sold / observed_days) if observed_days > 0 else 0.0

    return WindowPerformanceMetrics(
        window_name=window_name,
        total_days=total_days,
        observed_days=observed_days,
        units_sold=round(units_sold, 2),
        net_revenue=round(net_revenue, 2),
        total_cogs=round(total_cogs, 2),
        gross_profit=round(gross_profit, 2),
        gross_margin_pct=round(gm_pct, 2),
        average_selling_price=round(asp, 2),
        total_discount_cost=round(total_discount, 2),
        daily_avg_units=round(daily_avg, 2),
    )


def compute_matched_period_baseline(
    before_lines: List[SalesLineItem],
    before_start: date,
    before_end: date,
    during_start: date,
    during_end: date,
    observed_dates: Optional[Set[date]] = None,
) -> BaselineMetrics:
    """Construct counterfactual baseline for During window normalized by day-of-week from Before window.

    Handles FIX-01 (Zero baseline), missing days, and duration scaling.
    """
    during_days = (during_end - during_start).days + 1
    before_obs = aggregate_sales_into_daily_observations(before_lines, before_start, before_end, observed_dates)

    # Group observed Before days by day-of-week (0=Monday ... 6=Sunday)
    dow_units: Dict[int, List[float]] = {i: [] for i in range(7)}
    dow_rev: Dict[int, List[float]] = {i: [] for i in range(7)}
    dow_cogs: Dict[int, List[float]] = {i: [] for i in range(7)}

    valid_before_obs = [obs for obs in before_obs.values() if obs.is_observed]
    for obs in valid_before_obs:
        dow = obs.sale_date.weekday()
        dow_units[dow].append(obs.units_sold)
        dow_rev[dow].append(obs.net_revenue)
        dow_cogs[dow].append(obs.cogs)

    fallback_used = False
    missing_days_count = len(before_obs) - len(valid_before_obs)

    # Compute global averages for fallback
    global_avg_units = (
        sum(obs.units_sold for obs in valid_before_obs) / len(valid_before_obs)
        if valid_before_obs
        else 0.0
    )
    global_avg_rev = (
        sum(obs.net_revenue for obs in valid_before_obs) / len(valid_before_obs)
        if valid_before_obs
        else 0.0
    )
    global_avg_cogs = (
        sum(obs.cogs for obs in valid_before_obs) / len(valid_before_obs)
        if valid_before_obs
        else 0.0
    )

    # Synthesize counterfactual values day-by-day across During window
    synth_units = 0.0
    synth_rev = 0.0
    synth_cogs = 0.0

    for d_idx in range(during_days):
        target_d = during_start + timedelta(days=d_idx)
        dow = target_d.weekday()

        if dow_units[dow]:
            synth_units += sum(dow_units[dow]) / len(dow_units[dow])
            synth_rev += sum(dow_rev[dow]) / len(dow_rev[dow])
            synth_cogs += sum(dow_cogs[dow]) / len(dow_cogs[dow])
        else:
            fallback_used = True
            synth_units += global_avg_units
            synth_rev += global_avg_rev
            synth_cogs += global_avg_cogs

    synth_gp = synth_rev - synth_cogs
    synth_gm = (synth_gp / synth_rev * 100.0) if synth_rev > 0 else 0.0
    is_zero = (round(synth_units, 2) <= 0.0)

    return BaselineMetrics(
        window_name="BASELINE",
        total_days=during_days,
        units_sold=round(synth_units, 2),
        net_revenue=round(synth_rev, 2),
        total_cogs=round(synth_cogs, 2),
        gross_profit=round(synth_gp, 2),
        gross_margin_pct=round(synth_gm, 2),
        is_zero_baseline=is_zero,
        fallback_used=fallback_used,
        missing_days_count=missing_days_count,
    )
