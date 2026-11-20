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


def _ceil_div(a: int, b: int) -> int:
    return -(-a // b)


def _round_half_up_div(a: int, b: int) -> int:
    """round(a / b) kiểu 0,5 lên (a ≥ 0, b > 0) — như frontend/src/domain/pricing.ts."""
    return (2 * a + b) // (2 * b)


def round_discounted_price_safely(
    original_price: float,
    unit_cost: float,
    target_discount_rate: float,
    rounding_unit: int = cfg.PRICE_ROUNDING_UNIT,
    min_margin: float = cfg.MIN_GROSS_MARGIN,
    max_rate: Optional[float] = None,
) -> Tuple[float, float, float]:
    """Round discounted price to nearest currency unit without violating the gross-margin floor.

    Tính bằng SỐ NGUYÊN (VND × bps), làm tròn 0,5 LÊN về bội `rounding_unit` — đúng như hệ thống áp khi tạo KM
    (frontend/src/domain/pricing.ts `safeDiscountedPrice`; sửa F-16: trước đây round() của Python làm tròn về số chẵn nên
    25.000đ giảm 15% ra 21.200đ thay vì 21.300đ). Thứ tự: làm tròn → không vượt trần (làm tròn LÊN) → không phá sàn
    biên (làm tròn LÊN, R10-10) → không vượt giá gốc.

    Returns:
        (rounded_price, effective_discount_rate, effective_gross_margin)
    """
    if original_price <= 0 or unit_cost <= 0:
        return original_price, 0.0, 0.0

    P = int(round(original_price))
    C = int(round(unit_cost))
    unit = int(rounding_unit)
    m_pct = int(round(min_margin * 100))
    floor_price = _ceil_div(C * 100, 100 - m_pct)  # giá thấp nhất giữ biên ≥ sàn

    # If original price itself cannot satisfy min margin
    if P < floor_price:
        margin = (original_price - unit_cost) / original_price
        return original_price, 0.0, margin

    bps = min(10_000, max(0, int(round(target_discount_rate * 10_000))))
    price = _round_half_up_div(P * (10_000 - bps), unit * 10_000) * unit

    # Trần: giá ≥ P × (100 − trần%) / 100
    if max_rate is not None:
        keep = P * (100 - int(round(max_rate * 100)))
        if price * 100 < keep:
            price = _ceil_div(keep, 100 * unit) * unit

    # Sàn biên (R10-10): giá ≥ C / (1 − m) → làm tròn LÊN
    if price < floor_price:
        price = _ceil_div(C * 100, (100 - m_pct) * unit) * unit

    if price > P:
        price = P

    effective_discount = max(0.0, (P - price) / P)
    effective_margin = (price - C) / price if price > 0 else 0.0
    return float(price), effective_discount, effective_margin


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


def _confidence(elasticity) -> str:
    from pricing.elasticity import SOURCE_PRIOR, SOURCE_SKU
    if elasticity.source == SOURCE_SKU and elasticity.weight >= 0.5:
        return "HIGH"
    return "LOW" if elasticity.source == SOURCE_PRIOR else "MEDIUM"


def _vnd(x: float) -> str:
    return f"{x:,.0f}đ".replace(",", ".")


def analyze_batch_discount(
    batch: NearExpiryBatch,
    allocated_demand: float,
    ipr: float,
    current_date: date,
    promotions_data: List[Dict],
    is_historical_sim: bool = False,
    elasticity=None,
    demand_variance: Optional[float] = None,
    newer_stock: float = 0.0,
    golden_hour: Optional[Dict] = None,
) -> DiscountRecommendation:
    """Analyze a single batch candidate and produce a rigorous discount recommendation.

    S5: `elasticity` (pricing.elasticity.Elasticity) có → chọn mức giảm theo kỳ vọng (markdown_optimizer) thay bảng ngưỡng
    IPR; `golden_hour` = {dailyMean, dailyVar, share, shareSource} → đề xuất giảm giá khung giờ cuối ngày bán cuối.
    """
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
            record_type="GOLDEN_HOUR" if golden_hour else "NEAR_EXPIRY",
            record_key=batch.batch_id,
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

    opt = None
    gh_qty = gh_mu = gh_var = None
    # 4. Determine heuristic proposed discount based on IPR and days remaining
    # Note: Clearly classified as heuristic rules for POC testing, NOT ML-proven optimal.
    if elasticity is not None:
        from pricing.markdown_optimizer import optimize_lot
        if golden_hour:
            share = golden_hour["share"]
            gh_mu = golden_hour["dailyMean"] * share
            gh_var = golden_hour["dailyVar"] * share
            gh_qty = max(0.0, batch.quantity - golden_hour["dailyMean"] * (1 - share))
            qty, mu, var = gh_qty, gh_mu, gh_var
        else:
            qty, mu, var = batch.quantity, allocated_demand, demand_variance if demand_variance else allocated_demand
        risk_level = (
            "LOW" if ipr <= cfg.IPR_LOW_THRESHOLD else "MEDIUM" if ipr <= cfg.IPR_MEDIUM_THRESHOLD
            else "HIGH" if ipr <= cfg.IPR_HIGH_THRESHOLD else "CRITICAL"
        )
        if golden_hour and gh_qty < 0.5:
            heuristic_discount, base_status = 0.0, DiscountStatus.NO_DISCOUNT_NEEDED
            base_reason = (
                f"Ngày bán cuối: dự kiến bán hết trước {cfg.GOLDEN_HOUR_START} (tồn {batch.quantity:g}, nhu cầu cả ngày "
                f"{golden_hour['dailyMean']:.1f}) — chưa cần giảm giờ vàng."
            )
        else:
            opt = optimize_lot(qty, mu, var, batch.original_price, batch.unit_cost, elasticity, max_safe, newer_stock)
            b0, b = opt.base, opt.best
            heuristic_discount = b.discount
            base_status = DiscountStatus.SUGGESTED if b.discount > 0 else DiscountStatus.NO_DISCOUNT_NEEDED
            scope = (f"khung {cfg.GOLDEN_HOUR_START}–{cfg.GOLDEN_HOUR_END} ngày bán cuối (còn ~{qty:.1f} lúc "
                     f"{cfg.GOLDEN_HOUR_START}, nhu cầu khung giờ {mu:.1f})" if golden_hour
                     else f"{days_left} ngày còn lại (nhu cầu dành cho lô {mu:.1f})")
            eps = f"độ co giãn {elasticity.value:g} ({'số tham khảo theo nhóm' if elasticity.weight == 0 else 'đo trên hóa đơn'})"
            if b.discount > 0:
                base_reason = (
                    f"Không giảm: bán kỳ vọng {b0.expected_sold:.1f}/{qty:.1f}, dự kiến hủy {b0.expected_left:.1f}. "
                    f"Giảm {b.discount*100:.1f}% trong {scope}: bán {b.expected_sold:.1f}, hủy {b.expected_left:.1f}, "
                    f"doanh thu thu hồi {'+' if b.objective >= b0.objective else ''}{_vnd(b.objective - b0.objective)}"
                    f"{' (đã trừ ăn mòn lô mới ' + _vnd(b.cannibalization) + ')' if b.cannibalization else ''}; {eps}."
                )
            elif b0.expected_left > 0.5:
                base_reason = (
                    f"Giảm giá không thu hồi thêm được: trong {scope} bán kỳ vọng {b0.expected_sold:.1f}/{qty:.1f}, "
                    f"dự kiến hủy {b0.expected_left:.1f}"
                    f"{' (không có nhu cầu dự báo cho lô)' if mu <= 0 else ''} — cân nhắc xuất hủy / chuyển dùng; {eps}."
                )
            else:
                base_reason = f"Không cần giảm: trong {scope} dự kiến bán hết ({b0.expected_sold:.1f}/{qty:.1f}); {eps}."
            if b.expected_left > 0.5 and b.discount > 0:
                base_reason += (
                    f" Ở mức giảm này vẫn dự kiến hủy {b.expected_left:.1f} sản phẩm (không giảm dưới sàn biên lãi "
                    f"{cfg.MIN_GROSS_MARGIN*100:.0f}%)."
                )
    elif ipr <= cfg.IPR_LOW_THRESHOLD:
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

    extra: Dict = {"record_type": "GOLDEN_HOUR" if golden_hour else "NEAR_EXPIRY", "record_key": batch.batch_id}
    if elasticity is not None:
        from pricing.markdown_optimizer import expected_sold as _sold
        qty = gh_qty if golden_hour else batch.quantity
        mu = gh_mu if golden_hour else allocated_demand
        var = gh_var if golden_hour else (demand_variance if demand_variance else allocated_demand)
        k = elasticity.multiplier(effective_discount)
        sold = _sold(mu * k, var * k, qty) if mu else 0.0
        sold0 = _sold(mu, var, qty) if mu else 0.0
        extra_units = max(0.0, sold - sold0)
        cannib = cfg.CANNIBALIZATION_SHARE * min(extra_units, newer_stock) * batch.original_price if newer_stock > 0 else 0.0
        extra.update(
            method="EXPECTED_VALUE",
            elasticity_used=elasticity.value,
            elasticity_source=elasticity.source,
            elasticity_weight=elasticity.weight,
            expected_sell_through=round(sold, 2),
            expected_sell_through_no_discount=round(sold0, 2),
            expected_waste_units=round(max(0.0, qty - sold), 2),
            expected_waste_units_no_discount=round(max(0.0, qty - sold0), 2),
            expected_gross_profit_impact=round(rounded_price * sold - batch.original_price * sold0 - cannib),
            cannibalization_cost=round(cannib),
            promo_start=current_date,
            promo_end=current_date if golden_hour else batch.expiry_date - timedelta(days=1),
            confidence=_confidence(elasticity),
            discount_ladder=[st.as_dict() for st in opt.ladder] if opt else [],
        )
        if golden_hour:
            extra.update(time_window_from=cfg.GOLDEN_HOUR_START, time_window_to=cfg.GOLDEN_HOUR_END,
                         demand_share_source=golden_hour.get("shareSource"))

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
        **extra,
    )


def analyze_slow_moving(
    sku: str,
    sku_name: str,
    category: str,
    available_qty: float,
    daily_mean: Optional[float],
    daily_var: Optional[float],
    original_price: float,
    unit_cost: float,
    elasticity,
    current_date: date,
    promotions_data: List[Dict],
    days_since_last_sale: Optional[int] = None,
    is_historical_sim: bool = False,
) -> DiscountRecommendation:
    """Tồn chậm / tồn đọng (hàng không dễ hỏng — S5, chủ dự án chốt 17/11/2026): đề xuất KM xả tồn theo mặt hàng.

    - Tồn chậm (đủ bán > 60 ngày): mức thấp nhất đưa số ngày đủ bán từ hôm nay về ≤ 60 sau 30 ngày KM, kèm lãi gộp thay đổi
      và vốn giải phóng; không mức nào giúp → không đề xuất.
    - Tồn đọng (30 ngày không bán, không đo được cầu): đề xuất THỬ mức DEAD_STOCK_TRIAL_DISCOUNT (≤ trần an toàn), AI-05 đo lại.
    Luôn giữ biên ≥ sàn (không bán dưới giá vốn).
    """
    from pricing.markdown_optimizer import optimize_slow_moving, runway_from_today

    date_tag = cfg.HISTORICAL_DATE_TAG if is_historical_sim else cfg.LIVE_DATE_TAG
    days = cfg.SLOW_MOVING_PROMO_DAYS
    mu = max(0.0, daily_mean or 0.0)
    runway0 = available_qty / mu if mu > 0 else None
    margin0 = (original_price - unit_cost) / original_price if original_price > 0 else 0.0

    def rec(status: DiscountStatus, reason: str, discount: float = 0.0, price: Optional[float] = None,
            risk: str = "MEDIUM", approval: str = "CHO_PHE_DUYET", **kw) -> DiscountRecommendation:
        p = original_price if price is None else price
        return DiscountRecommendation(
            sku=sku, batch_id="", sku_name=sku_name, category=category, expiry_date=None, days_until_expiry=None,
            available_quantity=available_qty, allocated_demand=round(mu * days, 2),
            inventory_pressure_ratio=round(available_qty / (mu * days + 0.001), 2),
            original_price=original_price, unit_cost=unit_cost,
            max_safe_discount=kw.pop("max_safe", 0.0), proposed_discount=discount, discounted_price=p,
            effective_gross_margin=(p - unit_cost) / p if p > 0 else 0.0, risk_level=risk, status=status,
            approval_status=approval, reason=reason, date_provenance=date_tag,
            data_provenance=cfg.DEMAND_PROVENANCE_TAG, pricing_provenance=cfg.PRICING_PROVENANCE_TAG,
            cost_provenance=cfg.COST_PROVENANCE_TAG, record_type="SLOW_MOVING", record_key=sku,
            elasticity_used=elasticity.value, elasticity_source=elasticity.source,
            elasticity_weight=elasticity.weight, confidence=_confidence(elasticity),
            runway_days_before=None if runway0 is None else round(runway0, 1),
            promo_start=current_date, promo_end=current_date + timedelta(days=days - 1), **kw,
        )

    if original_price <= 0 or unit_cost <= 0:
        return rec(DiscountStatus.INSUFFICIENT_DATA,
                   f"Dữ liệu giá không hợp lệ: Giá bán={original_price}, Giá vốn={unit_cost}.", approval="KHONG_AP_DUNG")
    max_safe = calculate_max_safe_discount(original_price, unit_cost, cfg.MIN_GROSS_MARGIN, cfg.MAX_DISCOUNT_RATE)
    if max_safe <= 0:
        return rec(DiscountStatus.NO_SAFE_DISCOUNT,
                   f"Tồn chậm nhưng biên gốc {margin0*100:.1f}% không đủ để giảm mà vẫn giữ sàn "
                   f"{cfg.MIN_GROSS_MARGIN*100:.0f}% — cân nhắc ngừng nhập.", risk="HIGH", approval="KHONG_AP_DUNG")
    promo_info, conflict = evaluate_existing_promotion(sku, category, current_date, original_price, unit_cost, promotions_data)
    if conflict:
        return rec(DiscountStatus.PROMOTION_CONFLICT, conflict, risk="HIGH", approval="KHONG_AP_DUNG", max_safe=max_safe)

    dead = days_since_last_sale is not None and days_since_last_sale >= cfg.DEAD_STOCK_DAYS
    if dead and mu < 0.05:
        target = min(cfg.DEAD_STOCK_TRIAL_DISCOUNT, max_safe)
        price, eff, _m = round_discounted_price_safely(original_price, unit_cost, target, cfg.PRICE_ROUNDING_UNIT,
                                                       cfg.MIN_GROSS_MARGIN, cfg.MAX_DISCOUNT_RATE)
        if promo_info and promo_info.discount_rate >= eff:
            return rec(DiscountStatus.PROMOTION_ALREADY_ACTIVE,
                       f"Tồn đọng {days_since_last_sale} ngày; đang có KM '{promo_info.promo_id}' "
                       f"{promo_info.discount_rate*100:.1f}% — giữ nguyên, theo dõi.", approval="KHONG_AP_DUNG",
                       max_safe=max_safe)
        return rec(DiscountStatus.SUGGESTED,
                   f"Tồn đọng: {days_since_last_sale} ngày không bán được, còn {available_qty:g}. Không đo được nhu cầu "
                   f"nên chưa ước lượng được hiệu quả — đề xuất THỬ giảm {eff*100:.1f}% trong {days} ngày (AI-05 sẽ đo "
                   f"lại), giải phóng tối đa {_vnd(available_qty * unit_cost)} vốn nếu bán hết.",
                   discount=eff, price=price, risk="HIGH", max_safe=max_safe, method="TRIAL")

    if mu <= 0:
        return rec(DiscountStatus.INSUFFICIENT_DATA, "Không có dự báo nhu cầu cho mặt hàng.", approval="KHONG_AP_DUNG",
                   max_safe=max_safe)
    var = daily_var if daily_var and daily_var > 0 else mu
    opt = optimize_slow_moving(available_qty, mu, var, original_price, unit_cost, elasticity, max_safe)
    b0, b = opt.base, opt.best
    r_after = runway_from_today(b, available_qty, mu, elasticity)
    common = dict(
        max_safe=max_safe, method="TARGET_RUNWAY",
        expected_sell_through=round(b.expected_sold, 2), expected_sell_through_no_discount=round(b0.expected_sold, 2),
        expected_gross_profit_impact=round(b.objective - b0.objective),
        freed_capital_vnd=round((b.expected_sold - b0.expected_sold) * unit_cost),
        runway_days_after=round(r_after, 1), discount_ladder=[st.as_dict() for st in opt.ladder],
    )
    risk = "HIGH" if runway0 and runway0 > 2 * cfg.SLOW_MOVING_RUNWAY_DAYS else "MEDIUM"
    if b.discount <= 0:
        why = ("giảm giá trong trần an toàn không làm bán thêm đáng kể" if r_after > cfg.SLOW_MOVING_TARGET_RUNWAY_DAYS
               else "tự bán về mức mục tiêu")
        return rec(DiscountStatus.NO_DISCOUNT_NEEDED,
                   f"Tồn chậm (đủ bán {runway0:.0f} ngày): {why} — chưa đề xuất giảm; cân nhắc ngừng / giảm nhập.",
                   risk=risk, approval="KHONG_AP_DUNG", **common)
    if promo_info and promo_info.discount_rate >= b.discount:
        return rec(DiscountStatus.PROMOTION_ALREADY_ACTIVE,
                   f"Tồn chậm (đủ bán {runway0:.0f} ngày); đang có KM '{promo_info.promo_id}' "
                   f"{promo_info.discount_rate*100:.1f}% ≥ mức cần — giữ nguyên.", risk=risk, approval="KHONG_AP_DUNG",
                   **common)
    reach = r_after <= cfg.SLOW_MOVING_TARGET_RUNWAY_DAYS
    reason = (
        f"Tồn chậm: còn {available_qty:g}, đủ bán {runway0:.0f} ngày. Giảm {b.discount*100:.1f}% trong {days} ngày: bán "
        f"{b.expected_sold:.1f} thay vì {b0.expected_sold:.1f}, còn đủ bán ~{r_after:.0f} ngày"
        f"{'' if reach else ' (chưa về ' + str(cfg.SLOW_MOVING_TARGET_RUNWAY_DAYS) + ' ngày ở trần an toàn)'}; "
        f"giải phóng thêm {_vnd(common['freed_capital_vnd'])} vốn, lãi gộp trong kỳ "
        f"{'+' if common['expected_gross_profit_impact'] >= 0 else ''}{_vnd(common['expected_gross_profit_impact'])}; "
        f"độ co giãn {elasticity.value:g} ({'số tham khảo theo nhóm' if elasticity.weight == 0 else 'đo trên hóa đơn'})."
    )
    return rec(DiscountStatus.SUGGESTED, reason, discount=b.discount, price=b.price, risk=risk, **common)
