"""Financial Capital Safety Guardrails for AI-05 Promotion Analytics.

Implements FIX-06:
- Per-line validation (max 30% discount, min 5% gross margin, max discount cap).
- Program-level aggregation and violation reporting.
- Protects capital from loss-making promotions.
"""

from typing import List, Tuple

import promotion_analytics.config as cfg
from promotion_analytics.schemas import (
    FinancialSafetyStatus,
    SalesLineItem,
    WindowPerformanceMetrics,
)


def evaluate_financial_safety(
    during_lines: List[SalesLineItem],
    during_metrics: WindowPerformanceMetrics,
    configured_pct_discount: float = 0.0,
) -> Tuple[FinancialSafetyStatus, List[str]]:
    """Audit line items and program metrics against financial safety guardrails.

    Returns:
        (FinancialSafetyStatus, audit_flags)
    """
    audit_flags: List[str] = []

    # 1. Line-level audit
    has_line_margin_violation = False
    has_line_discount_violation = False
    has_negative_price = False
    has_invalid_cost = False

    promo_lines = [l for l in during_lines if l.is_promo_applied]

    for item in promo_lines:
        if item.actual_unit_price < 0:
            has_negative_price = True
            audit_flags.append(f"NEGATIVE_PRICE_{item.line_id}")

        if item.unit_cost <= 0:
            has_invalid_cost = True
            audit_flags.append(f"INVALID_COGS_{item.line_id}")

        # Check line-level discount cap (30%)
        if item.original_unit_price > 0:
            eff_disc_rate = item.discount_unit_amount / item.original_unit_price
            if eff_disc_rate > (cfg.MAX_DISCOUNT_RATE + 1e-5):
                has_line_discount_violation = True
                audit_flags.append(f"LINE_DISCOUNT_EXCEEDS_30PCT_{item.line_id}")

        # Check line-level gross margin (5%)
        if item.actual_unit_price > 0:
            eff_margin = (item.actual_unit_price - item.unit_cost) / item.actual_unit_price
            if eff_margin < (cfg.MIN_GROSS_MARGIN - 1e-5):
                has_line_margin_violation = True
                audit_flags.append(f"LINE_MARGIN_BELOW_5PCT_{item.line_id}")

    # 2. Program-level audit
    has_program_margin_violation = False
    has_program_discount_violation = False

    if during_metrics.net_revenue > 0:
        if during_metrics.gross_margin_pct < (cfg.MIN_GROSS_MARGIN * 100.0 - 1e-5):
            has_program_margin_violation = True
            audit_flags.append("PROGRAM_MARGIN_BELOW_5PCT")

    if configured_pct_discount > (cfg.MAX_DISCOUNT_RATE + 1e-5):
        has_program_discount_violation = True
        audit_flags.append("CONFIGURED_DISCOUNT_EXCEEDS_30PCT")

    # 3. Classify overall status
    is_margin_bad = has_program_margin_violation or has_line_margin_violation
    is_discount_bad = has_program_discount_violation or has_line_discount_violation

    if is_margin_bad and is_discount_bad:
        status = FinancialSafetyStatus.CRITICAL_DOUBLE_VIOLATION
    elif is_margin_bad:
        status = FinancialSafetyStatus.MARGIN_VIOLATION
    elif is_discount_bad:
        status = FinancialSafetyStatus.DISCOUNT_CAP_VIOLATION
    elif has_line_margin_violation or has_line_discount_violation:
        status = FinancialSafetyStatus.LINE_LEVEL_VIOLATION
    else:
        status = FinancialSafetyStatus.SAFE

    return status, audit_flags
