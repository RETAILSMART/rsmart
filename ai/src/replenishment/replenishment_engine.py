"""Core mathematical calculations, FEFO lead-time simulation, and priority ranking for AI-04."""

import math
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import replenishment.config as cfg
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


def calculate_replenishment_recommendation(
    context: SKUReplenishmentContext,
    daily_demands: Dict[date, float],
    current_date: date,
    is_historical_sim: bool = False,
    has_data_error: bool = False,
    data_error_reason: str = "",
) -> ReplenishmentRecommendation:
    """Compute mathematical replenishment metrics and classify priority status."""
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
    )
