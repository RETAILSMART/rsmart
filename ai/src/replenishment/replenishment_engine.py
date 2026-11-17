"""Core mathematical calculations, FEFO lead-time simulation, and priority ranking for AI-04.

Phase 6 · S4 (CLAUDE.md §12 AI-04): có khoảng dự báo P50/P90 của AI-01 →
- Hàng thường: nhập tới mức theo phân vị S = Q_α(nhu cầu trong LT + R) + hàng dự kiến hết hạn trong kỳ,
  Q = max(0, S − (tồn khả dụng + hàng chờ nhập về trong kỳ)); α theo nhóm ABC-XYZ.
- Hàng tươi (HSD còn lại khi nhận ≤ LT + R): newsvendor Q* = F⁻¹(CR), CR = (p − c)/(p − s), s = 0; trần d × HSD × 0,75.
- R = 7 ngày hoặc khoảng giữa 2 ngày giao theo lịch NCC; ngày hàng về = ngày giao đầu tiên ≥ hôm nay + LT.
- Ưu tiên trong cùng mức: lãi gộp có thể mất nếu không nhập (thiếu kỳ vọng × biên) — không giới hạn ngân sách.
Không có khoảng dự báo (nguồn mô phỏng cũ, test) → chính sách cũ SS = d × buffer_days (giữ nguyên).
"""

import math
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import replenishment.config as cfg
from demand_distribution import expected_shortage, prob_exceeds, quantile, window_moments
from replenishment.schemas import (
    BatchStock,
    IncomingOrder,
    ReplenishmentPriority,
    ReplenishmentRecommendation,
    ReplenishmentStatus,
    SKUReplenishmentContext,
)


def simulate_lead_time_fefo_depletion(
    batches: List[BatchStock],
    daily_demands: Dict[date, float],
    lead_time_days: int,
    current_date: date,
    incoming_orders: List[IncomingOrder],
    reserved_stock: float = 0.0,
) -> Tuple[bool, Optional[int], float, float, float, float]:
    """Simulate FEFO inventory depletion from current_date (t0) to arrival date (t0 + LT).

    Returns:
        (stockout_occurred_before_arrival,
         stockout_day,
         expected_stock_at_arrival,
         expired_qty_during_lead_time,
         unmet_demand_before_arrival,
         initial_available_stock)
    """
    # 1. Prepare active batches at t0 (exclude expired at t0 and damaged)
    active_batches: List[Dict] = []
    for b in batches:
        if b.expiry_date <= current_date:
            continue
        if b.status != "HOAT_DONG":
            continue
        active_batches.append({
            "batch_id": b.batch_id,
            "quantity": float(b.quantity),
            "expiry_date": b.expiry_date,
        })

    # Sort batches by expiry_date ASCENDING (FEFO)
    active_batches.sort(key=lambda x: x["expiry_date"])

    # Deduct reserved stock from earliest batches (do NOT double-deduct)
    rem_reserved = max(0.0, float(reserved_stock))
    for ab in active_batches:
        if rem_reserved <= 0:
            break
        take = min(ab["quantity"], rem_reserved)
        ab["quantity"] -= take
        rem_reserved -= take

    active_batches = [ab for ab in active_batches if ab["quantity"] > 0]
    initial_available_stock = sum(ab["quantity"] for ab in active_batches)

    # 2. Day-by-day simulation over lead time (days 0 to LT - 1)
    stockout_occurred = False
    stockout_day: Optional[int] = None
    expired_qty_lead_time = 0.0
    unmet_demand = 0.0

    for d_idx in range(lead_time_days):
        day_date = current_date + timedelta(days=d_idx)
        demand_today = max(0.0, float(daily_demands.get(day_date, 0.0)))

        # A) Expiry check at start of day
        remaining_batches = []
        for ab in active_batches:
            if ab["expiry_date"] <= day_date:
                expired_qty_lead_time += ab["quantity"]
            else:
                remaining_batches.append(ab)
        active_batches = remaining_batches

        # B) Confirmed incoming shipments arriving on this specific day
        for inc in incoming_orders:
            if inc.is_confirmed and inc.expected_delivery_date == day_date:
                active_batches.append({
                    "batch_id": inc.order_id,
                    "quantity": float(inc.quantity),
                    "expiry_date": day_date + timedelta(days=180),  # Fresh delivery
                })
                active_batches.sort(key=lambda x: x["expiry_date"])

        # C) Sales depletion via FEFO
        stock_before_sales = sum(ab["quantity"] for ab in active_batches)
        if stock_before_sales < demand_today:
            if not stockout_occurred:
                stockout_occurred = True
                stockout_day = d_idx + 1
            unmet_demand += (demand_today - stock_before_sales)
            active_batches = []
        else:
            needed = demand_today
            for ab in active_batches:
                if needed <= 0:
                    break
                take = min(ab["quantity"], needed)
                ab["quantity"] -= take
                needed -= take
            active_batches = [ab for ab in active_batches if ab["quantity"] > 0]

    # At arrival date (t0 + LT)
    expected_stock_at_arrival = sum(ab["quantity"] for ab in active_batches)
    return (
        stockout_occurred,
        stockout_day,
        expected_stock_at_arrival,
        expired_qty_lead_time,
        unmet_demand,
        initial_available_stock,
    )


def review_period(shelf_life_days: int, default_review: int = cfg.DEFAULT_REVIEW_PERIOD_DAYS) -> int:
    """R khi NCC chưa có lịch giao: 7 ngày; hàng HSD còn lại khi nhận < 7 ngày → đặt mỗi ngày (FRESH_REVIEW_PERIOD_DAYS)."""
    return default_review if shelf_life_days >= default_review else cfg.FRESH_REVIEW_PERIOD_DAYS


def delivery_schedule(
    weekdays: Optional[List[int]], current_date: date, lead_time_days: int, default_review: int
) -> Tuple[int, int]:
    """(số ngày tới khi hàng về, chu kỳ R). Có lịch giao (1 = Thứ Hai … 7 = Chủ nhật): hàng về ngày giao đầu tiên
    ≥ hôm nay + LT; R = khoảng tới ngày giao kế tiếp. Không có lịch: (LT, R mặc định)."""
    days = sorted({int(d) for d in (weekdays or []) if 1 <= int(d) <= 7})
    if not days:
        return lead_time_days, default_review

    def next_on_or_after(d: date) -> date:
        for i in range(7):
            x = d + timedelta(days=i)
            if x.isoweekday() in days:
                return x
        return d  # không xảy ra (days không rỗng)

    arrival = next_on_or_after(current_date + timedelta(days=lead_time_days))
    following = next_on_or_after(arrival + timedelta(days=1))
    return (arrival - current_date).days, (following - arrival).days


def _round_pack_moq(raw_qty: float, pack_size: int, moq: float) -> float:
    """Làm tròn lên bội quy cách, rồi lên MOQ (bội quy cách ≥ MOQ). Q_raw = 0 → 0 (không bao giờ đặt MOQ khi không cần)."""
    if raw_qty <= 0:
        return 0.0
    pack = max(1, int(pack_size))
    qty = math.ceil(raw_qty / pack - 1e-9) * pack
    if qty < moq:
        qty = math.ceil(moq / pack - 1e-9) * pack
    return float(qty)


def calculate_quantile_recommendation(
    context: SKUReplenishmentContext,
    daily_demands: Dict[date, float],
    daily_quantiles: Dict[date, Tuple[Optional[float], Optional[float]]],
    current_date: date,
    date_tag: str,
) -> ReplenishmentRecommendation:
    """Chính sách S4 (phân vị / newsvendor). Gọi sau khi đã kiểm lỗi dữ liệu, NCC, giá."""
    lt_days = max(1, context.lead_time_days)
    arrival_days, review = delivery_schedule(
        context.delivery_weekdays, current_date, lt_days, review_period(max(1, context.shelf_life_days))
    )
    window = arrival_days + review
    sim = dict(batches=context.batches, daily_demands=daily_demands, current_date=current_date,
               incoming_orders=context.incoming_orders, reserved_stock=context.reserved_stock)
    (stockout_before_arrival, stockout_day, stock_at_arrival, expired_lt, _unmet, available0) = \
        simulate_lead_time_fefo_depletion(lead_time_days=arrival_days, **sim)
    expired_window = simulate_lead_time_fefo_depletion(lead_time_days=window, **sim)[3]

    def incoming_within(days: int) -> float:
        end = current_date + timedelta(days=days)
        return sum(i.quantity for i in context.incoming_orders
                   if i.is_confirmed and current_date <= i.expected_delivery_date < end)

    mu_lt, var_lt = window_moments(daily_demands, daily_quantiles, current_date, arrival_days)
    mu_w, var_w = window_moments(daily_demands, daily_quantiles, current_date, window)
    d_avg = mu_w / window if window else 0.0
    inc_window = incoming_within(window)
    position_lt = available0 + incoming_within(arrival_days) - expired_lt
    p_before = prob_exceeds(mu_lt, var_lt, position_lt)
    position = available0 + inc_window                       # I_effective (§12 AI-04)
    short_no_order = expected_shortage(mu_w, var_w, position - expired_window)
    margin = max(0.0, context.selling_price - context.unit_cost)
    shelf_life = max(1, context.shelf_life_days)
    perishable = shelf_life <= window

    critical_ratio: Optional[float] = None
    if perishable:
        # Newsvendor cho lô mới: bán trong min(R, HSD còn lại) ngày kể từ khi hàng về; phần thừa hủy (s = 0)
        policy = "NEWSVENDOR"
        salvage = context.unit_cost * cfg.NEWSVENDOR_SALVAGE_VALUE_RATE
        cu, co = context.selling_price - context.unit_cost, context.unit_cost - salvage
        critical_ratio = round(cu / (cu + co), 4) if cu > 0 and cu + co > 0 else 0.0
        alpha = critical_ratio
        cover = min(review, shelf_life)
        mu_c, var_c = window_moments(daily_demands, daily_quantiles, current_date + timedelta(days=arrival_days), cover)
        demand_q = quantile(mu_c, var_c, alpha) if alpha > 0 else 0.0
        cap = d_avg * shelf_life * cfg.SHELF_LIFE_GUARD_ALPHA
        target = min(demand_q, cap)
        raw_order_qty = max(0.0, target - stock_at_arrival)
        safety_stock = max(0.0, demand_q - mu_c)
        reorder_point = quantile(mu_lt, var_lt, max(alpha, 0.5)) if mu_lt > 0 else 0.0
        compare_base, cap_compare = stock_at_arrival, cap
    else:
        policy = "QUANTILE_ORDER_UP_TO"
        alpha = context.service_level
        demand_q = quantile(mu_w, var_w, alpha)
        target_raw = demand_q + expired_window
        # Trần hạn dùng theo vị thế tồn hôm nay: tồn khi hàng về ≤ d × HSD còn lại × 0,75
        cap = d_avg * (arrival_days + shelf_life * cfg.SHELF_LIFE_GUARD_ALPHA)
        target = min(target_raw, cap)
        raw_order_qty = max(0.0, target - position)
        safety_stock = max(0.0, demand_q - mu_w)
        reorder_point = quantile(mu_lt, var_lt, alpha)
        compare_base, cap_compare = position, cap

    pack_size, moq = max(1, int(context.pack_size)), max(0.0, float(context.moq))
    recommended = _round_pack_moq(raw_order_qty, pack_size, moq)
    status = ReplenishmentStatus.RECOMMENDED if recommended > 0 else ReplenishmentStatus.NO_ORDER_NEEDED
    moq_pack_warning = ""
    if recommended > 0 and recommended > raw_order_qty and compare_base + recommended > cap_compare * 1.30:
        status = ReplenishmentStatus.REQUIRES_MANAGER_REVIEW
        moq_pack_warning = (
            f" Cảnh báo: làm tròn theo MOQ ({moq:g}) / quy cách ({pack_size}) làm số lượng đặt ({recommended:g}) vượt "
            f"ngưỡng hạn dùng an toàn ({cap_compare:.0f} SP) — cần quản lý xem xét."
        )
    if recommended == 0 and inc_window > 0:
        status = ReplenishmentStatus.INCOMING_COVERS_DEMAND

    runway_days = 0.0 if available0 <= 0 else (round(available0 / d_avg, 1) if d_avg > 0 else 999.0)
    cls = f"nhóm {context.abc_xyz}" if context.abc_xyz else "chưa phân loại ABC-XYZ"
    policy_note = (
        f"Hàng tươi (HSD còn lại khi nhận {shelf_life} ngày ≤ LT + R = {window}): newsvendor, tỷ lệ tới hạn "
        f"CR = (giá bán − giá vốn)/giá bán = {alpha:.0%} (hàng thừa coi như hủy) → nhu cầu P{alpha*100:.0f} "
        f"trong {min(review, shelf_life)} ngày bán được = {demand_q:.1f}."
        if perishable else
        f"Mức phục vụ {alpha:.0%} ({cls}): nhu cầu P{alpha*100:.0f} trong {window} ngày (giao hàng {arrival_days} + chu kỳ "
        f"{review}) = {demand_q:.1f}, kỳ vọng {mu_w:.1f}; hết hạn dự kiến {expired_window:.0f}."
    )
    loss_note = f" Lãi gộp có thể mất nếu không nhập ≈ {short_no_order * margin:,.0f}đ.".replace(",", ".") if short_no_order > 0.05 else ""

    if available0 <= 0 or p_before >= cfg.URGENT_STOCKOUT_PROBABILITY:
        priority, rank = ReplenishmentPriority.URGENT_REORDER, 1
        late = " Hàng chờ nhập về muộn — cần giục NCC." if recommended == 0 and inc_window > 0 else ""
        reason = (
            f"Nguy cơ đứt hàng trước khi hàng về: xác suất {p_before:.0%} trong {arrival_days} ngày "
            f"(tồn khả dụng {available0:g}, nhu cầu kỳ vọng {mu_lt:.1f}). {policy_note}{loss_note}{late}{moq_pack_warning}"
        )
    elif recommended > 0:
        priority, rank = ReplenishmentPriority.REORDER_NOW, 2
        reason = (
            f"Đặt trong chu kỳ này: vị thế tồn (khả dụng + chờ nhập) {position:g} thấp hơn mức cần {target:.1f}. "
            f"{policy_note}{loss_note}{moq_pack_warning}"
        )
    elif runway_days > cfg.OVERSTOCK_RUNWAY_DAYS or (target > 0 and available0 > target * 1.5):
        priority, rank = ReplenishmentPriority.OVERSTOCK_RISK, 5
        reason = (
            f"Tồn kho quá mức: đủ bán {runway_days:.1f} ngày (ngưỡng {cfg.OVERSTOCK_RUNWAY_DAYS:.0f}) hoặc vượt 1,5 × mức "
            f"cần ({target:.1f}). Tạm dừng nhập."
        )
    else:
        # Chu kỳ sau: vị thế hiện tại còn đủ cho thêm một chu kỳ R nữa ở cùng mức phục vụ?
        mu_n, var_n = window_moments(daily_demands, daily_quantiles, current_date, window + review)
        need_next = quantile(mu_n, var_n, alpha) if alpha > 0 else 0.0
        if not perishable and position - expired_window < need_next:
            priority, rank = ReplenishmentPriority.REORDER_SOON, 3
            reason = (
                f"Đủ cho chu kỳ này; sẽ cần nhập ở chu kỳ sau (nhu cầu P{alpha*100:.0f} trong {window + review} ngày "
                f"= {need_next:.1f} > vị thế {position - expired_window:.1f}). {policy_note}"
            )
        else:
            priority, rank = ReplenishmentPriority.NO_REORDER, 4
            inc = f" Đã có hàng chờ nhập {inc_window:g} về trong kỳ." if inc_window > 0 else ""
            reason = f"Tồn kho đủ: vị thế {position:g} ≥ mức cần {target:.1f}. {policy_note}{inc}"

    factor = context.purchase_unit_factor if context.purchase_unit_factor and context.purchase_unit_factor > 0 else 1.0
    return ReplenishmentRecommendation(
        sku=context.sku,
        sku_name=context.sku_name,
        category=context.category,
        priority=priority,
        status=status,
        priority_rank=rank,
        current_physical_stock=context.current_physical_stock,
        current_available_stock=available0,
        expected_stock_at_arrival=stock_at_arrival,
        expired_qty_during_lead_time=expired_lt,
        runway_days=runway_days,
        lead_time_days=arrival_days,
        lead_time_status=context.lead_time_status,
        daily_avg_demand=d_avg,
        lead_time_demand=mu_lt,
        safety_stock=safety_stock,
        reorder_point=reorder_point,
        target_max_stock=target,
        shelf_life_cap=cap,
        raw_order_qty=raw_order_qty,
        recommended_order_qty=recommended,
        estimated_order_cost=recommended * context.unit_cost,
        order_date=current_date,
        expected_delivery_date=current_date + timedelta(days=arrival_days),
        supplier_id=context.supplier.supplier_id if context.supplier else "UNKNOWN",
        supplier_name=context.supplier.supplier_name if context.supplier else "Chưa xác định",
        supplier_selection_reason=context.supplier.selection_reason if context.supplier else "Không có",
        reason=reason,
        data_provenance=cfg.DEMAND_PROVENANCE_TAG,
        date_provenance=date_tag,
        cost_provenance=cfg.COST_PROVENANCE_TAG,
        approval_status="CHO_PHE_DUYET",
        shelf_life_days=context.shelf_life_days,
        shelf_life_status=context.shelf_life_status,
        policy=policy,
        abc_xyz=context.abc_xyz,
        abc_xyz_source=context.abc_xyz_source,
        service_level=round(alpha, 4),
        critical_ratio=critical_ratio,
        review_period_days=review,
        demand_quantile=round(demand_q, 3),
        expected_expiry_in_window=round(expired_window, 3),
        stockout_probability_before_arrival=round(p_before, 4),
        expected_shortage_units=round(short_no_order, 3),
        priority_score_vnd=round(short_no_order * margin),
        pack_size=pack_size,
        moq=moq,
        pack_source=context.pack_source,
        moq_source=context.moq_source,
        purchase_unit=context.purchase_unit,
        purchase_unit_factor=factor,
        purchase_qty=round(recommended / factor, 3),
    )


def calculate_replenishment_recommendation(
    context: SKUReplenishmentContext,
    daily_demands: Dict[date, float],
    current_date: date,
    is_historical_sim: bool = False,
    has_data_error: bool = False,
    data_error_reason: str = "",
    daily_quantiles: Optional[Dict[date, Tuple[Optional[float], Optional[float]]]] = None,
) -> ReplenishmentRecommendation:
    """Compute mathematical replenishment metrics and classify priority status.

    S4: `daily_quantiles` (P50/P90 của AI-01) có → chính sách phân vị / newsvendor; không có → chính sách cũ (buffer_days).
    """
    date_tag = cfg.HISTORICAL_DATE_TAG if is_historical_sim else cfg.LIVE_DATE_TAG
    lt_days = max(1, context.lead_time_days)
    review_period = cfg.DEFAULT_REVIEW_PERIOD_DAYS

    # Helper for unresolvable/error cases
    def make_error_recommendation(reason: str) -> ReplenishmentRecommendation:
        return ReplenishmentRecommendation(
            sku=context.sku,
            sku_name=context.sku_name,
            category=context.category,
            priority=ReplenishmentPriority.INSUFFICIENT_DATA,
            status=ReplenishmentStatus.INSUFFICIENT_DATA,
            priority_rank=6,
            current_physical_stock=context.current_physical_stock,
            current_available_stock=max(0.0, context.current_physical_stock - context.reserved_stock),
            expected_stock_at_arrival=0.0,
            expired_qty_during_lead_time=0.0,
            runway_days=0.0,
            lead_time_days=lt_days,
            lead_time_status=context.lead_time_status,
            daily_avg_demand=0.0,
            lead_time_demand=0.0,
            safety_stock=0.0,
            reorder_point=0.0,
            target_max_stock=0.0,
            shelf_life_cap=0.0,
            raw_order_qty=0.0,
            recommended_order_qty=0.0,
            estimated_order_cost=0.0,
            order_date=current_date,
            expected_delivery_date=current_date + timedelta(days=lt_days),
            supplier_id=context.supplier.supplier_id if context.supplier else "UNKNOWN",
            supplier_name=context.supplier.supplier_name if context.supplier else "Chưa xác định",
            supplier_selection_reason="Không đủ dữ liệu nhà cung cấp hợp lệ",
            reason=reason,
            date_provenance=date_tag,
            shelf_life_days=context.shelf_life_days,
            shelf_life_status=context.shelf_life_status,
            policy="KHONG_AP_DUNG",
            abc_xyz=context.abc_xyz,
            abc_xyz_source=context.abc_xyz_source,
            pack_size=max(1, int(context.pack_size)),
            moq=max(0.0, float(context.moq)),
            pack_source=context.pack_source,
            moq_source=context.moq_source,
            purchase_unit=context.purchase_unit,
            purchase_unit_factor=context.purchase_unit_factor or 1.0,
        )

    if has_data_error:
        # Lỗi kho (lệch Ton_kho/lô, tồn âm) có dạng "SKU …: …"; thiếu dự báo (F-04, cold-start) là lý do riêng
        prefix = "Lỗi đối chiếu dữ liệu kho: " if data_error_reason.startswith("SKU ") else "Chưa đủ dữ liệu: "
        return make_error_recommendation(f"{prefix}{data_error_reason}")

    if not context.supplier or not context.supplier.is_active:
        return make_error_recommendation(
            "Không xác định được nhà cung cấp hợp lệ hoặc nhà cung cấp đã ngừng hoạt động."
        )

    if context.unit_cost <= 0 or context.selling_price <= 0:
        return make_error_recommendation(
            f"Dữ liệu giá không hợp lệ: Giá vốn={context.unit_cost}, Giá bán={context.selling_price}."
        )

    if daily_quantiles:
        return calculate_quantile_recommendation(context, daily_demands, daily_quantiles, current_date, date_tag)

    # 1. FEFO Simulation over Lead Time
    (
        stockout_before_arrival,
        stockout_day,
        expected_stock_at_arrival,
        expired_lead_time,
        unmet_demand,
        initial_available_stock,
    ) = simulate_lead_time_fefo_depletion(
        batches=context.batches,
        daily_demands=daily_demands,
        lead_time_days=lt_days,
        current_date=current_date,
        incoming_orders=context.incoming_orders,
        reserved_stock=context.reserved_stock,
    )

    # 2. Demand Metrics over Lead Time + Review Period
    total_eval_days = lt_days + review_period
    demands_list = [
        max(0.0, float(daily_demands.get(current_date + timedelta(days=i), 0.0)))
        for i in range(total_eval_days)
    ]
    total_demand = sum(demands_list)
    daily_avg_demand = total_demand / total_eval_days if total_eval_days > 0 else 0.0

    # Runway calculation
    if initial_available_stock <= 0:
        runway_days = 0.0
    elif daily_avg_demand > 0:
        runway_days = round(initial_available_stock / daily_avg_demand, 1)
    else:
        runway_days = 999.0

    # 3. Replenishment Target Formulas
    buffer_days = cfg.CATEGORY_BUFFER_DAYS.get(context.category_level1 or context.category, cfg.DEFAULT_BUFFER_DAYS)
    ltd = daily_avg_demand * lt_days
    safety_stock = daily_avg_demand * buffer_days
    rop = ltd + safety_stock
    target_max_stock = daily_avg_demand * (lt_days + review_period) + safety_stock

    # 4. Shelf-Life Guard (Capping target max stock for perishables)
    shelf_life = max(1, context.shelf_life_days)
    shelf_life_cap_limit = daily_avg_demand * shelf_life * cfg.SHELF_LIFE_GUARD_ALPHA
    shelf_life_cap = min(target_max_stock, shelf_life_cap_limit)

    # 5. Raw Order Quantity & Effective Inventory Position
    # Ghi chú kỹ thuật về biến `effective_stock`:
    # - Biến này đại diện cho Vị thế tồn kho hữu dụng (Effective Inventory Position) phục vụ tính toán
    #   lượng đặt bù đắp lên mức Order-Up-To Level (S_capped).
    # - Ý nghĩa công thức: `effective_stock = expected_stock_at_arrival + demand_supplied_during_lt`:
    #   + Trong điều kiện chuẩn (không có hàng hết hạn trong Lead Time, không có hàng chờ nhập phát sinh,
    #     và không có hàng giữ chỗ mới), đại lượng này tương đương với tồn kho khả dụng đầu kỳ (I_avail tại t0),
    #     vì (I_avail - demand) + demand = I_avail.
    #   + Khi có lô hàng hết hạn trong Lead Time (expired_lead_time > 0): I_arr bị trừ đi lượng hàng hỏng,
    #     làm effective_stock giảm tương ứng, qua đó tự động bù đắp thêm lượng đặt Q_raw.
    #   + Khi có hàng chờ nhập về đúng hạn (confirmed incoming): I_arr tăng lên, làm effective_stock tăng,
    #     qua đó giảm lượng đặt Q_raw để tránh đặt trùng hàng.
    #   + Giới hạn: Công thức cộng ngược này là một heuristic đại diện cho vị thế tồn kho chu kỳ POC;
    #     không khẳng định công thức luôn đúng tuyệt đối trong mọi tình huống dòng hàng phức tạp
    #     (như đơn hàng trễ hạn, hủy đơn đột xuất, hoặc dữ liệu tồn kho sai lệch).
    demand_supplied_during_lt = sum(demands_list[:lt_days]) - unmet_demand
    effective_stock = expected_stock_at_arrival + demand_supplied_during_lt

    if effective_stock >= shelf_life_cap:
        raw_order_qty = 0.0
    else:
        raw_order_qty = max(0.0, shelf_life_cap - effective_stock)

    # 6. MOQ & Pack Size Constraints
    recommended_order_qty = 0.0
    status = ReplenishmentStatus.RECOMMENDED
    moq_pack_warning = ""

    if raw_order_qty <= 0.0:
        # User constraint: If raw order quantity is 0, NEVER order MOQ!
        recommended_order_qty = 0.0
        status = ReplenishmentStatus.NO_ORDER_NEEDED
    else:
        pack_size = max(1, context.pack_size)
        moq = max(0.0, context.moq)

        # Round to PackSize
        qty_pack_rounded = math.ceil(raw_order_qty / pack_size) * pack_size

        # Enforce MOQ (round up to next pack multiple >= MOQ)
        if qty_pack_rounded < moq:
            candidate_qty = math.ceil(moq / pack_size) * pack_size
        else:
            candidate_qty = qty_pack_rounded

        # Check violation against Shelf-Life Guard
        if (candidate_qty + expected_stock_at_arrival) > (shelf_life_cap * 1.30):
            # Rounding to MOQ/PackSize creates severe overstock/expiry risk
            status = ReplenishmentStatus.REQUIRES_MANAGER_REVIEW
            moq_pack_warning = (
                f" Cảnh báo: Làm tròn theo MOQ ({moq:.0f}) và Quy cách đóng gói ({pack_size}) "
                f"làm số lượng đặt ({candidate_qty:.0f}) vượt ngưỡng hạn dùng an toàn ({shelf_life_cap:.0f} SP). "
                f"Cần quản lý xem xét phê duyệt."
            )
            recommended_order_qty = candidate_qty
        else:
            recommended_order_qty = candidate_qty

    # 7. Check if confirmed incoming shipments arrive in time and cover demand
    confirmed_incoming_total = sum(
        inc.quantity for inc in context.incoming_orders if inc.is_confirmed
    )
    if confirmed_incoming_total > 0 and expected_stock_at_arrival >= safety_stock:
        if raw_order_qty == 0.0 or recommended_order_qty == 0.0:
            status = ReplenishmentStatus.INCOMING_COVERS_DEMAND

    # 8. Mutually Exclusive Priority Classification (No overlap)
    incoming_arrives_before_stockout = False
    for inc in context.incoming_orders:
        if inc.is_confirmed and inc.expected_delivery_date <= (current_date + timedelta(days=lt_days)):
            incoming_arrives_before_stockout = True
            break

    # Priority 1: URGENT_REORDER
    # Stockout is imminent or already occurring before order arrives, and no shipment is arriving in time
    if stockout_before_arrival or (runway_days <= lt_days and not incoming_arrives_before_stockout):
        priority = ReplenishmentPriority.URGENT_REORDER
        priority_rank = 1
        stockout_msg = f"ở ngày thứ {stockout_day}" if stockout_day else "ngay tại thời điểm hiện tại"
        reason = (
            f"Nguy cơ đứt hàng khẩn cấp: Tồn kho dự kiến cạn kiệt {stockout_msg} "
            f"(Runway: {runway_days:.1f} ngày <= Lead Time: {lt_days} ngày). "
            f"Cần tạo yêu cầu đặt hàng gấp trong 24h.{moq_pack_warning}"
        )

    # Priority 2: REORDER_NOW
    # Stock is safe for lead time, but expected stock at arrival is <= safety stock (or below ROP)
    elif (
        (expected_stock_at_arrival <= safety_stock or initial_available_stock <= rop)
        and status != ReplenishmentStatus.INCOMING_COVERS_DEMAND
        and raw_order_qty > 0.0
    ):
        priority = ReplenishmentPriority.REORDER_NOW
        priority_rank = 2
        reason = (
            f"Điểm đặt hàng lại (ROP): Tồn kho dự kiến khi hàng về ({expected_stock_at_arrival:.0f} SP) "
            f"sẽ chạm hoặc thấp hơn mức tồn kho an toàn ({safety_stock:.0f} SP). "
            f"Cần đặt hàng ngay hôm nay để hàng về kịp gối đầu.{moq_pack_warning}"
        )

    # Priority 3: REORDER_SOON
    # Safe at arrival, but will reach ROP within the review period (Runway <= LT + ReviewPeriod)
    elif (
        (lt_days < runway_days <= (lt_days + review_period))
        or (expired_lead_time > 0 and (expected_stock_at_arrival - expired_lead_time) <= rop)
    ):
        priority = ReplenishmentPriority.REORDER_SOON
        priority_rank = 3
        reason = (
            f"Chuẩn bị đặt hàng đợt tới: Tồn kho dự kiến đủ an toàn khi hàng về ({expected_stock_at_arrival:.0f} SP), "
            f"nhưng sẽ chạm điểm ROP trong chu kỳ {review_period} ngày tới (Runway: {runway_days:.1f} ngày).{moq_pack_warning}"
        )

    # Priority 5: OVERSTOCK_RISK
    # Inventory runway exceeds maximum allowable supply threshold (30 days)
    elif runway_days > cfg.OVERSTOCK_RUNWAY_DAYS or (target_max_stock > 0 and initial_available_stock > target_max_stock * 1.5):
        priority = ReplenishmentPriority.OVERSTOCK_RISK
        priority_rank = 5
        priority_order = 0.0
        recommended_order_qty = 0.0
        status = ReplenishmentStatus.NO_ORDER_NEEDED
        reason = (
            f"Cảnh báo tồn kho quá mức: Số ngày tồn kho (Runway: {runway_days:.1f} ngày) vượt ngưỡng an toàn "
            f"{cfg.OVERSTOCK_RUNWAY_DAYS:.0f} ngày. Tạm dừng nhập để tránh ứ đọng vốn và nguy cơ cận hạn."
        )

    # Priority 4: NO_REORDER
    # Stock is healthy and well above safety thresholds
    else:
        priority = ReplenishmentPriority.NO_REORDER
        priority_rank = 4
        recommended_order_qty = 0.0
        if status != ReplenishmentStatus.INCOMING_COVERS_DEMAND:
            status = ReplenishmentStatus.NO_ORDER_NEEDED
        incoming_note = f" (Đã có hàng chờ nhập {confirmed_incoming_total:.0f} SP về đúng hạn)." if confirmed_incoming_total > 0 else ""
        reason = (
            f"Tồn kho an toàn: Đáp ứng đủ trên {runway_days:.1f} ngày (vượt LT + R = {lt_days + review_period} ngày). "
            f"Chưa cần đặt hàng bổ sung.{incoming_note}"
        )

    # Estimated order cost
    order_cost = recommended_order_qty * context.unit_cost

    # Dates
    order_date = current_date
    expected_delivery = current_date + timedelta(days=lt_days)

    return ReplenishmentRecommendation(
        sku=context.sku,
        sku_name=context.sku_name,
        category=context.category,
        priority=priority,
        status=status,
        priority_rank=priority_rank,
        current_physical_stock=context.current_physical_stock,
        current_available_stock=initial_available_stock,
        expected_stock_at_arrival=expected_stock_at_arrival,
        expired_qty_during_lead_time=expired_lead_time,
        runway_days=runway_days,
        lead_time_days=lt_days,
        lead_time_status=context.lead_time_status,
        daily_avg_demand=daily_avg_demand,
        lead_time_demand=ltd,
        safety_stock=safety_stock,
        reorder_point=rop,
        target_max_stock=target_max_stock,
        shelf_life_cap=shelf_life_cap,
        raw_order_qty=raw_order_qty,
        recommended_order_qty=recommended_order_qty,
        estimated_order_cost=order_cost,
        order_date=order_date,
        expected_delivery_date=expected_delivery,
        supplier_id=context.supplier.supplier_id if context.supplier else "UNKNOWN",
        supplier_name=context.supplier.supplier_name if context.supplier else "Chưa xác định",
        supplier_selection_reason=context.supplier.selection_reason if context.supplier else "Không có",
        reason=reason,
        data_provenance=cfg.DEMAND_PROVENANCE_TAG,
        date_provenance=date_tag,
        cost_provenance=cfg.COST_PROVENANCE_TAG,
        approval_status="CHO_PHE_DUYET",
        shelf_life_days=context.shelf_life_days,
        shelf_life_status=context.shelf_life_status,
        policy="BUFFER_DAYS",
        abc_xyz=context.abc_xyz,
        abc_xyz_source=context.abc_xyz_source,
        review_period_days=review_period,
        pack_size=max(1, int(context.pack_size)),
        moq=max(0.0, float(context.moq)),
        pack_source=context.pack_source,
        moq_source=context.moq_source,
        purchase_unit=context.purchase_unit,
        purchase_unit_factor=context.purchase_unit_factor or 1.0,
        purchase_qty=round(recommended_order_qty / (context.purchase_unit_factor or 1.0), 3),
    )
