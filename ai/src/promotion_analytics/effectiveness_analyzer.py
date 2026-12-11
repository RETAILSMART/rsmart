"""Core Effectiveness Analyzer and Hierarchical Classifier for AI-05.

Implements:
- FIX-01: Zero baseline handling (no fake 100% uplift, BASELINE_ZERO tag).
- FIX-02: Data sufficiency first (flags INSUFFICIENT_DATA before classification).
- FIX-03: Exhaustive, non-contradictory classification (handles all trade-offs).
- FIX-05: Clearance rate corrections (handles 0 initial stock -> NOT_APPLICABLE).
- Post-promotion dip detection.
"""

from datetime import date
from typing import Dict, List, Optional, Tuple

import promotion_analytics.config as cfg
from promotion_analytics.baseline_estimator import (
    compute_matched_period_baseline,
    compute_window_performance,
)
from promotion_analytics.financial_guardrails import evaluate_financial_safety
from promotion_analytics.schemas import (
    BaselineMetrics,
    ClearanceStatus,
    FinancialSafetyStatus,
    NearExpiryClearanceMetrics,
    PromotionEvaluationResult,
    PromotionOutcomeStatus,
    PromotionScope,
    SalesLineItem,
    VolumeGrowthTier,
    WindowPerformanceMetrics,
)


def validate_data_sufficiency(
    promo: Dict,
    before_lines: List[SalesLineItem],
    during_lines: List[SalesLineItem],
    after_lines: List[SalesLineItem],
    target_skus: List[str],
) -> Tuple[bool, List[str]]:
    """Verify that essential data for evaluation is present (FIX-02)."""
    reasons: List[str] = []

    if not promo:
        reasons.append("MISSING_PROMOTION_DEFINITION")

    if not target_skus:
        reasons.append("EMPTY_TARGET_SKUS")

    start_date = promo.get("ngayBatDau")
    end_date = promo.get("ngayKetThuc")
    if not start_date or not end_date:
        reasons.append("MISSING_PROMO_DATE_WINDOW")

    # Check for presence of lines or valid observations
    total_lines = len(before_lines) + len(during_lines) + len(after_lines)
    if total_lines == 0:
        reasons.append("ZERO_TRANSACTION_OBSERVATIONS")

    is_sufficient = (len(reasons) == 0)
    return is_sufficient, reasons


def evaluate_near_expiry_clearance(
    during_lines: List[SalesLineItem],
    target_batch_id: Optional[str],
    initial_near_expiry_units: float,
    unit_cost: float,
) -> NearExpiryClearanceMetrics:
    """Evaluate stock clearance performance for AI-03 near-expiry promotions (FIX-05)."""
    # FIX-05: When initial near-expiry stock is 0 -> NOT_APPLICABLE
    if initial_near_expiry_units <= 0:
        return NearExpiryClearanceMetrics(
            target_batch_id=target_batch_id or "NONE",
            initial_near_expiry_units=0.0,
            units_cleared_before_expiry=0.0,
            units_remaining_at_expiry=0.0,
            clearance_rate_pct=None,
            estimated_at_risk_value=0.0,
            clearance_status=ClearanceStatus.NOT_APPLICABLE,
        )

    # Filter lines for the targeted batch
    batch_lines = [
        l for l in during_lines
        if (target_batch_id is None or l.batch_id == target_batch_id)
    ]
    cleared_units = sum(l.quantity for l in batch_lines)
    remaining_units = max(0.0, initial_near_expiry_units - cleared_units)
    clearance_rate = min(100.0, (cleared_units / initial_near_expiry_units) * 100.0)
    at_risk_val = remaining_units * unit_cost

    if clearance_rate >= (cfg.CLEARANCE_RATE_TARGET * 100.0 - 1e-5):
        status = ClearanceStatus.SUCCESS
    elif clearance_rate >= 30.0:
        status = ClearanceStatus.PARTIAL_CLEARANCE
    else:
        status = ClearanceStatus.FAILED_HIGH_WASTE

    return NearExpiryClearanceMetrics(
        target_batch_id=target_batch_id or "BATCH_TARGET",
        initial_near_expiry_units=round(initial_near_expiry_units, 2),
        units_cleared_before_expiry=round(cleared_units, 2),
        units_remaining_at_expiry=round(remaining_units, 2),
        clearance_rate_pct=round(clearance_rate, 2),
        estimated_at_risk_value=round(at_risk_val, 2),
        clearance_status=status,
    )


def classify_promotion_outcome(
    is_sufficient: bool,
    sufficiency_reasons: List[str],
    during_metrics: WindowPerformanceMetrics,
    baseline_metrics: BaselineMetrics,
    sales_uplift_pct: Optional[float],
    incremental_gp: float,
    financial_safety: FinancialSafetyStatus,
    scope: PromotionScope,
    clearance_metrics: Optional[NearExpiryClearanceMetrics],
) -> Tuple[VolumeGrowthTier, PromotionOutcomeStatus, List[str]]:
    """Hierarchical, exhaustive, and non-contradictory outcome classifier (FIX-03)."""
    notes: List[str] = []

    # 1. FIX-02: Check Data Sufficiency First
    if not is_sufficient:
        notes.extend(sufficiency_reasons)
        return VolumeGrowthTier.UNDEFINED, PromotionOutcomeStatus.INSUFFICIENT_DATA, notes

    # 2. Check Zero Revenue in During Window
    if during_metrics.net_revenue <= 0.0 or during_metrics.units_sold <= 0.0:
        notes.append("Không phát sinh doanh thu trong giai đoạn khuyến mãi.")
        return VolumeGrowthTier.NEGLIGIBLE_GROWTH, PromotionOutcomeStatus.NO_REVENUE, notes

    # 3. Determine Volume Growth Tier
    growth_tier = VolumeGrowthTier.UNDEFINED
    if sales_uplift_pct is None:
        growth_tier = VolumeGrowthTier.UNDEFINED
        notes.append("Trước KM gần như không bán nên không tính được % bán tăng.")
    elif sales_uplift_pct >= (cfg.SALES_UPLIFT_STRONG_THRESHOLD * 100.0 - 1e-5):
        growth_tier = VolumeGrowthTier.STRONG_GROWTH
    elif sales_uplift_pct >= (cfg.SALES_UPLIFT_TARGET_THRESHOLD * 100.0 - 1e-5):
        growth_tier = VolumeGrowthTier.TARGET_MET
    elif sales_uplift_pct >= (cfg.SALES_UPLIFT_LOW_THRESHOLD * 100.0 - 1e-5):
        growth_tier = VolumeGrowthTier.LOW_GROWTH
    else:
        growth_tier = VolumeGrowthTier.NEGLIGIBLE_GROWTH

    # 4. Critical Financial Safety Override (Takes precedence over volume growth)
    if financial_safety != FinancialSafetyStatus.SAFE:
        notes.append(
            {
                FinancialSafetyStatus.MARGIN_VIOLATION: "Chương trình làm lãi gộp xuống dưới mức tối thiểu",
                FinancialSafetyStatus.DISCOUNT_CAP_VIOLATION: "Chương trình giảm quá mức giảm tối đa của cửa hàng",
                FinancialSafetyStatus.LINE_LEVEL_VIOLATION: "Có mặt hàng bị giảm quá mức hoặc lãi dưới mức tối thiểu",
                FinancialSafetyStatus.CRITICAL_DOUBLE_VIOLATION: "Chương trình vừa giảm quá mức vừa làm lãi dưới mức tối thiểu",
            }.get(financial_safety, "Chương trình vi phạm an toàn vốn")
            + " — không tính là hiệu quả dù bán tăng."
        )
        return growth_tier, PromotionOutcomeStatus.FINANCIAL_SAFETY_VIOLATION, notes

    # 5. Clearance Promotions (AI-03 Integration)
    if scope == PromotionScope.GIAI_PHONG_CAN_HAN and clearance_metrics:
        if clearance_metrics.clearance_status == ClearanceStatus.NOT_APPLICABLE:
            notes.append("Không có hàng cận hạn ban đầu để giải phóng.")
            return growth_tier, PromotionOutcomeStatus.CLEARANCE_NOT_APPLICABLE, notes
        elif clearance_metrics.clearance_status == ClearanceStatus.SUCCESS:
            notes.append(
                f"Giải phóng cận hạn thành công: bán được {clearance_metrics.clearance_rate_pct:g}% "
                f"(mục tiêu ≥ {cfg.CLEARANCE_RATE_TARGET * 100:.0f}%)."
            )
            return growth_tier, PromotionOutcomeStatus.CLEARANCE_SUCCESS, notes
        else:
            notes.append(
                f"Giải phóng cận hạn chưa đạt: bán được {clearance_metrics.clearance_rate_pct:g}%, "
                f"còn {clearance_metrics.units_remaining_at_expiry:g} khi hết hạn."
            )
            return growth_tier, PromotionOutcomeStatus.CLEARANCE_PARTIAL_OR_FAILED, notes

    # 6. FIX-01: Zero Baseline Case (Baseline Q = 0)
    if sales_uplift_pct is None:
        notes.append(
            "Không có số bán trước KM để so sánh (hàng mới) — chưa kết luận được."
        )
        return growth_tier, PromotionOutcomeStatus.INSUFFICIENT_BASELINE, notes

    # 7. Exhaustive Hierarchy for General Commercial Promotions
    # Case 7.1: High volume uplift >= 20%
    if sales_uplift_pct >= (cfg.SALES_UPLIFT_STRONG_THRESHOLD * 100.0 - 1e-5):
        if incremental_gp > 0:
            notes.append("Tăng trưởng mạnh mẽ cả về sản lượng và lợi nhuận gộp.")
            return growth_tier, PromotionOutcomeStatus.HIGHLY_EFFECTIVE, notes
        elif incremental_gp == 0:
            notes.append("Bán tăng mạnh nhưng không có thêm lãi gộp.")
            return growth_tier, PromotionOutcomeStatus.VOLUME_GROWTH_NO_PROFIT_GAIN, notes
        else:  # incremental_gp < 0
            notes.append("Bán tăng mạnh nhưng lãi gộp tăng thêm bị âm (giảm giá ăn hết lãi).")
            return growth_tier, PromotionOutcomeStatus.MARGIN_DILUTION_TRAP, notes

    # Case 7.2: Target met 15% <= uplift < 20%
    elif sales_uplift_pct >= (cfg.SALES_UPLIFT_TARGET_THRESHOLD * 100.0 - 1e-5):
        if incremental_gp > 0:
            notes.append("Đạt kỳ vọng tăng trưởng sản lượng và lợi nhuận gộp dương.")
            return growth_tier, PromotionOutcomeStatus.MODERATELY_EFFECTIVE, notes
        elif incremental_gp == 0:
            notes.append("Đạt kỳ vọng sản lượng nhưng không gia tăng thêm lợi nhuận gộp.")
            return growth_tier, PromotionOutcomeStatus.VOLUME_GROWTH_NO_PROFIT_GAIN, notes
        else:  # incremental_gp < 0
            notes.append("Bẫy pha loãng lợi nhuận: Đạt kỳ vọng sản lượng nhưng lợi nhuận gộp bị sụt giảm.")
            return growth_tier, PromotionOutcomeStatus.MARGIN_DILUTION_TRAP, notes

    # Case 7.3: Low growth 5% <= uplift < 15%
    elif sales_uplift_pct >= (cfg.SALES_UPLIFT_LOW_THRESHOLD * 100.0 - 1e-5):
        if incremental_gp > 0:
            notes.append("Sản lượng tăng nhẹ và lợi nhuận gộp tăng nhẹ (Kết quả hỗn hợp).")
            return growth_tier, PromotionOutcomeStatus.MIXED_RESULT, notes
        else:
            notes.append("Hiệu quả thấp: Tăng trưởng sản lượng thấp và lợi nhuận gộp không tăng.")
            return growth_tier, PromotionOutcomeStatus.LOW_EFFECTIVE, notes

    # Case 7.4: Negligible growth uplift < 5%
    else:
        if incremental_gp > 0:
            notes.append("Sản lượng không tăng đáng kể nhưng lợi nhuận gộp vẫn dương (Kết quả hỗn hợp).")
            return growth_tier, PromotionOutcomeStatus.MIXED_RESULT, notes
        else:
            notes.append("Không hiệu quả: Khuyến mãi không kích thích được sức mua so với ngày thường.")
            return growth_tier, PromotionOutcomeStatus.INEFFECTIVE, notes


def analyze_promotion_effectiveness(
    promo: Dict,
    before_lines: List[SalesLineItem],
    during_lines: List[SalesLineItem],
    after_lines: List[SalesLineItem],
    target_skus: List[str],
    before_start: date,
    before_end: date,
    during_start: date,
    during_end: date,
    after_start: date,
    after_end: date,
    scope: PromotionScope = PromotionScope.DANH_MUC,
    initial_stock_during: float = 0.0,
    near_expiry_target_batch: Optional[str] = None,
    near_expiry_initial_units: float = 0.0,
    unit_cost_ref: float = 20000.0,
    scenario_type: str = "MONGODB_PROMOTION_SIMULATION",
) -> PromotionEvaluationResult:
    """Orchestrate complete promotion effectiveness evaluation."""
    promo_id = promo.get("maKhuyenMai", "KM_UNKNOWN")
    promo_name = promo.get("tenKhuyenMai", "Chương trình khuyến mãi")
    duration_days = (during_end - during_start).days + 1

    # 1. Validate data sufficiency
    is_sufficient, sufficiency_reasons = validate_data_sufficiency(
        promo, before_lines, during_lines, after_lines, target_skus
    )

    # 2. Compute performance metrics across windows
    before_metrics = compute_window_performance("BEFORE", before_lines, before_start, before_end)
    during_metrics = compute_window_performance("DURING", during_lines, during_start, during_end)
    after_metrics = compute_window_performance("AFTER", after_lines, after_start, after_end)

    # 3. Compute baseline
    baseline_metrics = compute_matched_period_baseline(
        before_lines, before_start, before_end, during_start, during_end
    )

    # 4. Financial Guardrails
    cfg_discount = float(promo.get("phanTramGiam") or 0.0) / 100.0
    financial_safety, safety_audit_flags = evaluate_financial_safety(
        during_lines, during_metrics, configured_pct_discount=cfg_discount
    )

    # 5. Incremental & Uplift Calculations (FIX-01)
    sales_uplift_pct: Optional[float] = None
    gp_uplift_pct: Optional[float] = None
    audit_flags: List[str] = list(safety_audit_flags)

    if baseline_metrics.is_zero_baseline or baseline_metrics.units_sold <= 0.0:
        sales_uplift_pct = None
        audit_flags.append("BASELINE_ZERO")
    else:
        sales_uplift_pct = round(
            ((during_metrics.units_sold - baseline_metrics.units_sold) / baseline_metrics.units_sold) * 100.0, 2
        )

    if baseline_metrics.gross_profit == 0.0:
        gp_uplift_pct = None
    else:
        gp_uplift_pct = round(
            ((during_metrics.gross_profit - baseline_metrics.gross_profit) / abs(baseline_metrics.gross_profit)) * 100.0, 2
        )

    incremental_sales = round(during_metrics.units_sold - baseline_metrics.units_sold, 2)
    incremental_gp = round(during_metrics.gross_profit - baseline_metrics.gross_profit, 2)

    # Sell-through rate
    total_available_stock = initial_stock_during if initial_stock_during > 0 else (during_metrics.units_sold * 1.5)
    sell_through_rate = round(
        min(100.0, (during_metrics.units_sold / total_available_stock) * 100.0), 2
    ) if total_available_stock > 0 else 0.0

    # Post-promotion dip detection
    post_promo_dip: Optional[float] = None
    if before_metrics.daily_avg_units > 0 and after_metrics.observed_days > 0:
        daily_before = before_metrics.daily_avg_units
        daily_after = after_metrics.daily_avg_units
        if daily_after < daily_before:
            dip_pct = ((daily_before - daily_after) / daily_before) * 100.0
            post_promo_dip = round(dip_pct, 2)
            if dip_pct >= (cfg.POST_PROMOTION_DIP_THRESHOLD * 100.0 - 1e-5):
                audit_flags.append("POST_PROMOTION_DIP_DETECTED")

    # 6. Near-Expiry Clearance Metrics (AI-03 Integration)
    clearance_metrics: Optional[NearExpiryClearanceMetrics] = None
    if scope == PromotionScope.GIAI_PHONG_CAN_HAN or near_expiry_initial_units > 0:
        clearance_metrics = evaluate_near_expiry_clearance(
            during_lines,
            target_batch_id=near_expiry_target_batch,
            initial_near_expiry_units=near_expiry_initial_units,
            unit_cost=unit_cost_ref,
        )

    # 7. Classify Outcome
    growth_tier, outcome_status, eval_notes = classify_promotion_outcome(
        is_sufficient=is_sufficient,
        sufficiency_reasons=sufficiency_reasons,
        during_metrics=during_metrics,
        baseline_metrics=baseline_metrics,
        sales_uplift_pct=sales_uplift_pct,
        incremental_gp=incremental_gp,
        financial_safety=financial_safety,
        scope=scope,
        clearance_metrics=clearance_metrics,
    )

    confidence = cfg.CONFIDENCE_LEVEL_SIMULATED if is_sufficient else "INSUFFICIENT_DATA"

    return PromotionEvaluationResult(
        promotion_id=promo_id,
        promotion_name=promo_name,
        scope=scope,
        target_ids=target_skus,
        start_date=during_start,
        end_date=during_end,
        duration_days=duration_days,
        before_metrics=before_metrics,
        during_metrics=during_metrics,
        after_metrics=after_metrics,
        baseline_metrics=baseline_metrics,
        sales_uplift_pct=sales_uplift_pct,
        gp_uplift_pct=gp_uplift_pct,
        incremental_sales_units=incremental_sales,
        incremental_gross_profit=incremental_gp,
        sell_through_rate=sell_through_rate,
        post_promo_dip_pct=post_promo_dip,
        clearance_metrics=clearance_metrics,
        growth_tier=growth_tier,
        financial_safety=financial_safety,
        outcome_status=outcome_status,
        provenance_tag=cfg.PROVENANCE_TAG,
        confidence_level=confidence,
        approval_status=cfg.APPROVAL_STATUS_DEFAULT,
        scenario_type=scenario_type,
        audit_flags=audit_flags,
        evaluation_notes=eval_notes,
    )
