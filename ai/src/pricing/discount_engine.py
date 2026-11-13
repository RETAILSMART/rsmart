"""Core mathematical calculation and FEFO demand-allocation engine for AI-03."""

import math
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import pricing.config as cfg
from pricing.promo_checker import evaluate_existing_promotion
from pricing.schemas import (
    DiscountRecommendation,
    DiscountStatus,
    NearExpiryBatch,
)


def calculate_max_safe_discount(
    original_price: float,
    unit_cost: float,
    min_margin: float = cfg.MIN_GROSS_MARGIN,
    max_rate: float = cfg.MAX_DISCOUNT_RATE,
) -> float:
    """Calculate the maximum allowable discount rate that guarantees gross margin >= min_margin.

    Formula Derivation:
        gross_margin = (P_d - C) / P_d >= min_margin
        P_d * (1 - min_margin) >= C
        P_0 * (1 - d) >= C / (1 - min_margin)
        1 - d >= C / ((1 - min_margin) * P_0)
        d <= 1 - C / ((1 - min_margin) * P_0)
        max_safe_discount = min(max_rate, 1 - C / ((1 - min_margin) * P_0))
    """
    if original_price <= 0 or unit_cost <= 0:
        return 0.0

    target_denominator = (1.0 - min_margin) * original_price
    if target_denominator <= 0:
        return 0.0

    cost_ratio = unit_cost / target_denominator
    raw_safe_discount = 1.0 - cost_ratio

    if raw_safe_discount <= 0.0:
        # Initial gross margin is <= min_margin (5%); no positive safe discount is possible
        return 0.0

    return min(max_rate, raw_safe_discount)


def round_discounted_price_safely(
    original_price: float,
    unit_cost: float,
    target_discount_rate: float,
    rounding_unit: int = cfg.PRICE_ROUNDING_UNIT,
    min_margin: float = cfg.MIN_GROSS_MARGIN,
    max_rate: Optional[float] = None,
) -> Tuple[float, float, float]:
    """Round discounted price to nearest currency unit without violating the gross-margin floor.

    R10-10: margin is re-checked AFTER rounding; if rounding broke the floor the
    price is rounded UP. If max_rate is given, rounding may never push the
    effective discount above the configured cap (rounded UP instead).

    Returns:
        (rounded_price, effective_discount_rate, effective_gross_margin)
    """
    if original_price <= 0 or unit_cost <= 0:
        return original_price, 0.0, 0.0

    min_safe_price = unit_cost / (1.0 - min_margin)

    # If original price itself cannot satisfy min margin
    if original_price < min_safe_price:
        margin = (original_price - unit_cost) / original_price
        return original_price, 0.0, margin

    raw_price = original_price * (1.0 - target_discount_rate)

    # Standard rounding to nearest rounding_unit
    candidate_price = round(raw_price / rounding_unit) * rounding_unit

    # Cap check: rounding to nearest must not exceed the configured maximum discount
    if max_rate is not None:
        min_capped_price = original_price * (1.0 - max_rate)
        if candidate_price < min_capped_price:
            candidate_price = math.ceil(min_capped_price / rounding_unit) * rounding_unit

    # Safety check (R10-10): if rounded price falls below min_safe_price, round UP to preserve the margin floor
    if candidate_price < min_safe_price:
        candidate_price = math.ceil(min_safe_price / rounding_unit) * rounding_unit

    # Ensure price does not exceed original price
    if candidate_price > original_price:
        candidate_price = original_price

    effective_discount = max(0.0, (original_price - candidate_price) / original_price)
    effective_margin = (candidate_price - unit_cost) / candidate_price if candidate_price > 0 else 0.0

    return float(candidate_price), effective_discount, effective_margin


def allocate_sku_demand_fefo(
    batches: List[NearExpiryBatch],
    daily_demands: Dict[date, float],
    current_date: date,
    total_reserved_stock: float = 0.0,
) -> Dict[str, Tuple[float, float, float]]:
    """Allocate daily SKU demand across batches using strict FEFO.

    Prevents double-counting of demand across multiple batches of the same SKU.

    Returns:
        Dict mapping batch_id -> (available_qty, allocated_demand, inventory_pressure_ratio)
    """
    allocation_results: Dict[str, Tuple[float, float, float]] = {}

    # Sort batches by expiry_date ASCENDING (FEFO)
    active_candidates = [
        b for b in batches
        if b.status == "HOAT_DONG" and b.expiry_date > current_date and b.quantity > 0
    ]
    active_candidates.sort(key=lambda b: b.expiry_date)

    # Create mutable copy of daily demands
    rem_demands = {d: float(daily_demands.get(d, 0.0)) for d in daily_demands}

    # Deduct reserved stock from earliest batches first if any
    rem_reserved = total_reserved_stock
    effective_quantities: Dict[str, float] = {}
    for b in active_candidates:
        q = b.quantity
        if rem_reserved > 0:
            deduct = min(q, rem_reserved)
            q -= deduct
            rem_reserved -= deduct
        effective_quantities[b.batch_id] = max(0.0, q)

    for b in active_candidates:
        b_qty = effective_quantities[b.batch_id]
        if b_qty <= 0:
            allocation_results[b.batch_id] = (0.0, 0.0, 0.0)
            continue

        # Available days for this batch: from current_date up to (b.expiry_date - 1)
        validity_end = b.expiry_date - timedelta(days=1)
        available_demand_window = 0.0

        cur = current_date
        while cur <= validity_end and cur in rem_demands:
            available_demand_window += rem_demands[cur]
            cur += timedelta(days=1)

        # IPR = Quantity / (Available Demand + epsilon)
        ipr = b_qty / (available_demand_window + 0.001)

        # Deplete demand absorbed by this batch from remaining demand
        needed = b_qty
        cur = current_date
        while cur <= validity_end and cur in rem_demands and needed > 0:
            take = min(needed, rem_demands[cur])
            rem_demands[cur] -= take
            needed -= take
            cur += timedelta(days=1)

        allocation_results[b.batch_id] = (b_qty, available_demand_window, ipr)

    return allocation_results


def analyze_batch_discount(
    batch: NearExpiryBatch,
    allocated_demand: float,
    ipr: float,
    current_date: date,
    promotions_data: List[Dict],
    is_historical_sim: bool = False,
) -> DiscountRecommendation:
    """Analyze a single batch candidate and produce a rigorous discount recommendation."""
    days_left = (batch.expiry_date - current_date).days
    date_provenance = cfg.HISTORICAL_DATE_TAG if is_historical_sim else cfg.LIVE_DATE_TAG

    # Default baseline container for excluded / invalid cases
    def make_excluded(status: DiscountStatus, reason: str, risk: str = "LOW") -> DiscountRecommendation:
        return DiscountRecommendation(
            sku=batch.sku,
            batch_id=batch.batch_id,
            sku_name=batch.sku_name,
            category=batch.category,
            expiry_date=batch.expiry_date,
            days_until_expiry=days_left,
            available_quantity=max(0.0, batch.quantity),
            allocated_demand=allocated_demand,
            inventory_pressure_ratio=ipr,
            original_price=batch.original_price,
            unit_cost=batch.unit_cost,
            max_safe_discount=0.0,
            proposed_discount=0.0,
            discounted_price=batch.original_price,
            effective_gross_margin=((batch.original_price - batch.unit_cost) / batch.original_price)
            if batch.original_price > 0 else 0.0,
            risk_level=risk,
            status=status,
            approval_status="KHONG_AP_DUNG",
            reason=reason,
            date_provenance=date_provenance,
        )

    # 1. Validation exclusions
    if batch.status != "HOAT_DONG":
        return make_excluded(DiscountStatus.DAMAGED_EXCLUDED, f"Lô hàng có trạng thái không bán được ({batch.status}).")

    if not batch.is_active_product:
        return make_excluded(DiscountStatus.DISCONTINUED_PRODUCT, "Sản phẩm đã ngừng kinh doanh trên toàn hệ thống.")

    if days_left <= 0:
        return make_excluded(DiscountStatus.EXPIRED_EXCLUDED, f"Lô hàng đã hết hạn sử dụng ({days_left} ngày).")

    if not (cfg.NEAR_EXPIRY_MIN_DAYS <= days_left <= cfg.NEAR_EXPIRY_MAX_DAYS):
        return make_excluded(
            DiscountStatus.OUT_OF_RANGE_EXCLUDED,
            f"HSD còn {days_left} ngày, nằm ngoài khoảng theo dõi cận hạn (1-7 ngày)."
        )

    if batch.quantity <= 0:
        return make_excluded(DiscountStatus.ZERO_STOCK_EXCLUDED, "Số lượng tồn của lô hàng bằng 0.")

    if batch.original_price <= 0 or batch.unit_cost <= 0:
        return make_excluded(
            DiscountStatus.INSUFFICIENT_DATA,
            f"Dữ liệu giá không hợp lệ: Giá bán={batch.original_price}, Giá vốn={batch.unit_cost}."
        )

    # 2. Financial feasibility: max safe discount
    max_safe = calculate_max_safe_discount(
        original_price=batch.original_price,
        unit_cost=batch.unit_cost,
        min_margin=cfg.MIN_GROSS_MARGIN,
        max_rate=cfg.MAX_DISCOUNT_RATE,
    )

    if max_safe <= 0.0:
        return make_excluded(
            DiscountStatus.NO_SAFE_DISCOUNT,
            f"Biên lợi nhuận gốc không đủ 5% (Giá bán={batch.original_price:,.0f}, Giá vốn={batch.unit_cost:,.0f}). "
            f"Không có mức giảm dương nào đảm bảo điều kiện lợi nhuận tối thiểu.",
            risk="HIGH",
        )

    # 3. Check existing promotions and detect conflicts
    promo_info, promo_conflict = evaluate_existing_promotion(
        sku=batch.sku,
        category=batch.category,
        current_date=current_date,
        original_price=batch.original_price,
        unit_cost=batch.unit_cost,
        promotions_data=promotions_data,
    )

    if promo_conflict:
        return make_excluded(DiscountStatus.PROMOTION_CONFLICT, promo_conflict, risk="HIGH")

    # 4. Determine heuristic proposed discount based on IPR and days remaining
    # Note: Clearly classified as heuristic rules for POC testing, NOT ML-proven optimal.
    if ipr <= cfg.IPR_LOW_THRESHOLD:
        heuristic_discount = 0.0
        risk_level = "LOW"
        base_status = DiscountStatus.NO_DISCOUNT_NEEDED
        base_reason = f"Nhu cầu dự kiến ({allocated_demand:.1f}) đủ hấp thụ lượng tồn ({batch.quantity:.0f}) trước HSD (IPR = {ipr:.2f} <= {cfg.IPR_LOW_THRESHOLD:.2f})."
    elif ipr <= cfg.IPR_MEDIUM_THRESHOLD:
        heuristic_discount = min(max_safe, 0.10)
        risk_level = "MEDIUM"
        base_status = DiscountStatus.SUGGESTED
        base_reason = f"Nguy cơ tồn đọng nhẹ (IPR = {ipr:.2f}). Đề xuất mức giảm kích cầu 10% (trong trần an toàn {max_safe*100:.1f}%)."
    elif ipr <= cfg.IPR_HIGH_THRESHOLD:
        target_rate = 0.20 if days_left <= 3 else 0.15
        heuristic_discount = min(max_safe, target_rate)
        risk_level = "HIGH"
        base_status = DiscountStatus.SUGGESTED
        base_reason = f"Nguy cơ tồn đọng cao (IPR = {ipr:.2f}, còn {days_left} ngày). Đề xuất mức giảm {target_rate*100:.0f}% (trong trần an toàn {max_safe*100:.1f}%)."
    else:
        # Critical risk: apply max safe discount
        heuristic_discount = max_safe
        risk_level = "CRITICAL"
        base_status = DiscountStatus.SUGGESTED
        base_reason = f"Nguy cơ tồn đọng rất nghiêm trọng (IPR = {ipr:.2f}). Đề xuất áp dụng trần giảm giá an toàn vốn ({max_safe*100:.1f}%)."

    # 5. Integrate with active promotion if applicable
    final_target_discount = heuristic_discount
    promo_str = "KHONG_CO"

    if promo_info:
        promo_str = f"{promo_info.promo_id} ({promo_info.discount_rate*100:.1f}%)"
        if not promo_info.allows_stacking:
            if promo_info.discount_rate >= heuristic_discount:
                final_target_discount = promo_info.discount_rate
                base_status = DiscountStatus.PROMOTION_ALREADY_ACTIVE
                base_reason = (
                    f"Đang áp dụng khuyến mãi '{promo_info.promo_id}' ({promo_info.discount_rate*100:.1f}%, không cộng dồn), "
                    f"đã bao phủ hoặc vượt mức đề xuất cận hạn ({heuristic_discount*100:.1f}%). Giữ nguyên khuyến mãi."
                )
            else:
                final_target_discount = heuristic_discount
                base_reason += (
                    f" [Lưu ý: Đang có KM '{promo_info.promo_id}' {promo_info.discount_rate*100:.1f}% không cộng dồn. "
                    f"Đề xuất nâng lên {heuristic_discount*100:.1f}% theo diện cận hạn, cần Admin duyệt thay thế]."
                )
        else:
            combined = min(max_safe, cfg.MAX_DISCOUNT_RATE, promo_info.discount_rate + heuristic_discount)
            add_rate = combined - promo_info.discount_rate
            final_target_discount = combined
            base_reason = (
                f"Cộng dồn KM '{promo_info.promo_id}' ({promo_info.discount_rate*100:.1f}%) với ưu đãi cận hạn {add_rate*100:.1f}%. "
                f"Tổng mức giảm {combined*100:.1f}% (khống chế trong trần an toàn {max_safe*100:.1f}%)."
            )

    # 6. Apply safe VND rounding
    rounded_price, effective_discount, effective_margin = round_discounted_price_safely(
        original_price=batch.original_price,
        unit_cost=batch.unit_cost,
        target_discount_rate=final_target_discount,
        rounding_unit=cfg.PRICE_ROUNDING_UNIT,
        min_margin=cfg.MIN_GROSS_MARGIN,
        max_rate=cfg.MAX_DISCOUNT_RATE,
    )

    return DiscountRecommendation(
        sku=batch.sku,
        batch_id=batch.batch_id,
        sku_name=batch.sku_name,
        category=batch.category,
        expiry_date=batch.expiry_date,
        days_until_expiry=days_left,
        available_quantity=batch.quantity,
        allocated_demand=allocated_demand,
        inventory_pressure_ratio=ipr,
        original_price=batch.original_price,
        unit_cost=batch.unit_cost,
        max_safe_discount=max_safe,
        proposed_discount=effective_discount,
        discounted_price=rounded_price,
        effective_gross_margin=effective_margin,
        risk_level=risk_level,
        status=base_status,
        approval_status="CHO_PHE_DUYET",
        reason=base_reason,
        active_promotion_info=promo_str,
        data_provenance=cfg.DEMAND_PROVENANCE_TAG,
        date_provenance=date_provenance,
        pricing_provenance=cfg.PRICING_PROVENANCE_TAG,
        cost_provenance=cfg.COST_PROVENANCE_TAG,
    )
