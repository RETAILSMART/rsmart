"""Core FEFO inventory simulation and stockout risk analysis engine for AI-02.

Strictly implements:
- Inventory reconciliation between Ton_kho and Lo_hang.
- FEFO (First Expired, First Out) demand depletion.
- No double-deduction of expired or sold items.
- 5 non-overlapping alert levels with clear priority order:
  OUT_OF_STOCK > STOCKOUT_RISK > LOW_STOCK > NORMAL > INSUFFICIENT_DATA.
- S4 (CLAUDE.md §12 AI-02): có P50/P90 từ AI-01 v4 → STOCKOUT_RISK khi P(hết hàng trước khi kịp nhập) ≥ 30%,
  LOW_STOCK khi P(hết hàng trong cửa sổ + chu kỳ đặt) ≥ 30% (phân phối gamma của tổng nhu cầu — demand_distribution).
  Không có khoảng dự báo → quy tắc theo trung bình như trước. Cảnh báo phụ (không loại trừ mức chính): NEAR_EXPIRY,
  DEAD_STOCK, LEDGER_MISMATCH.
- Protection against division by zero when demand is zero.
- Provenance tracking and explicit labeling (ESTIMATED, UNKNOWN).
"""

from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple
import math

import inventory.config as cfg
from demand_distribution import prob_exceeds, window_moments
from inventory.schemas import (
    AlertLevel,
    AlertResult,
    BatchInfo,
    DemandForecast,
    IncomingShipment,
    LeadTimeInfo,
    SKUInventory,
)


def reconcile_inventory_data(sku_inv: SKUInventory) -> Tuple[bool, str]:
    """Verify inventory consistency between Ton_kho and Lo_hang.

    Returns (is_valid, error_reason).
    """
    if sku_inv.physical_stock < 0:
        return False, f"Tồn kho âm bất thường (< 0): {sku_inv.physical_stock}"

    for b in sku_inv.batches:
        if b.quantity < 0:
            return False, f"Lô hàng {b.batch_id} có số lượng âm (< 0): {b.quantity}"

    # If batches exist, their sum must match physical_stock
    if sku_inv.batches:
        total_batch_qty = sum(b.quantity for b in sku_inv.batches)
        if abs(total_batch_qty - sku_inv.physical_stock) > 0.01:
            return (
                False,
                f"Không khớp dữ liệu tồn kho: Ton_kho={sku_inv.physical_stock:.2f} vs tổng Lo_hang={total_batch_qty:.2f}",
            )

    return True, ""


def validate_demand_forecast(
    forecast: Optional[DemandForecast], current_date: date, horizon_days: int = 7
) -> Tuple[bool, str, List[float]]:
    """Validate completeness of 7-day demand forecast.

    Returns (is_valid, error_reason, list_of_7_daily_demands).
    """
    if forecast is None or not forecast.daily_demands:
        return False, "Thiếu dữ liệu dự báo nhu cầu (Forecast is None or empty)", []

    daily_values = []
    for d in range(horizon_days):
        target_date = current_date + timedelta(days=d)
        if target_date not in forecast.daily_demands:
            return (
                False,
                f"Không đủ 7 ngày dự báo nhu cầu: thiếu ngày {target_date.strftime('%Y-%m-%d')}",
                [],
            )
        val = forecast.daily_demands[target_date]
        if val is None or math.isnan(val) or val < 0:
            return (
                False,
                f"Dữ liệu dự báo không hợp lệ tại ngày {target_date.strftime('%Y-%m-%d')}: {val}",
                [],
            )
        daily_values.append(float(val))

    return True, "", daily_values


def _forecast_total(forecast: Optional[DemandForecast], current_date: date) -> float:
    """Tổng nhu cầu 7 ngày nếu có dự báo hợp lệ (chỉ để hiển thị ở mức OUT_OF_STOCK), ngược lại 0."""
    ok, _err, values = validate_demand_forecast(forecast, current_date=current_date, horizon_days=cfg.HORIZON_DAYS)
    return sum(values) if ok else 0.0


def secondary_alerts(sku_inv: SKUInventory, current_date: date) -> List[Dict]:
    """Cảnh báo phụ của một mặt hàng: lô sắp hết hạn (→ AI-03), hàng không bán được (DEAD_STOCK)."""
    out: List[Dict] = []
    near = [
        b for b in sku_inv.batches
        if b.status == "HOAT_DONG" and b.quantity > 0 and 1 <= (b.expiry_date - current_date).days <= cfg.NEAR_EXPIRY_DAYS
    ]
    if near:
        qty = sum(b.quantity for b in near)
        soonest = min(b.expiry_date for b in near)
        out.append({
            "type": "NEAR_EXPIRY",
            "detail": f"{len(near)} lô còn ≤ {cfg.NEAR_EXPIRY_DAYS} ngày hạn dùng ({qty:g} SP, sớm nhất {soonest.isoformat()}) — "
                      "xem đề xuất giảm giá (AI-03).",
            "lots": sorted(b.batch_id for b in near),
            "quantity": qty,
        })
    d = sku_inv.days_since_last_sale
    if d is not None and d >= cfg.DEAD_STOCK_DAYS and sku_inv.physical_stock > 0:
        out.append({
            "type": "DEAD_STOCK",
            "detail": f"Không bán được {d} ngày gần nhất, còn tồn {sku_inv.physical_stock:g} — cân nhắc giảm giá / ngừng nhập.",
            "days": d,
        })
    return out


def _expected_expiry(lots: List[Dict], means: Dict[date, float], incoming: List[IncomingShipment],
                     current_date: date, days: int) -> float:
    """Lượng hết hạn dự kiến trong `days` ngày khi bán FEFO theo nhu cầu trung bình."""
    lots = sorted((dict(l) for l in lots), key=lambda x: x["expiry_date"])
    expired = 0.0
    for i in range(days):
        day = current_date + timedelta(days=i)
        keep = []
        for l in lots:
            if l["expiry_date"] <= day:
                expired += l["quantity"]
            else:
                keep.append(l)
        lots = keep
        for s in incoming:
            if s.is_verified and s.expected_date == day:
                lots.append({"quantity": float(s.quantity), "expiry_date": day + timedelta(days=180)})
                lots.sort(key=lambda x: x["expiry_date"])
        need = max(0.0, float(means.get(day, 0.0)))
        for l in lots:
            take = min(l["quantity"], need)
            l["quantity"] -= take
            need -= take
        lots = [l for l in lots if l["quantity"] > 0]
    return expired


def analyze_sku_stockout(
    sku_inv: SKUInventory,
    forecast: Optional[DemandForecast],
    current_date: Optional[date] = None,
    forecast_unavailable_reason: Optional[str] = None,
) -> AlertResult:
    """Analyze stockout risk and classify alert level for a single SKU.

    Uses FEFO simulation over the 7-day forecast horizon.
    """
    current_date = current_date or date.today()
    provenance = forecast.provenance if forecast else "UNKNOWN"
    secondary = secondary_alerts(sku_inv, current_date)

    # Step 1: Validate data consistency
    is_reconciled, recon_err = reconcile_inventory_data(sku_inv)
    if not is_reconciled:
        return AlertResult(
            sku=sku_inv.sku,
            sku_name=sku_inv.sku_name,
            category=sku_inv.category,
            alert_level=AlertLevel.INSUFFICIENT_DATA,
            priority_rank=5,
            current_available_stock=max(0.0, sku_inv.physical_stock),
            stockout_day=None,
            runway_days=0.0,
            total_7d_demand=0.0,
            expired_qty_7d=0.0,
            incoming_qty_7d=0.0,
            lead_time_status=sku_inv.lead_time.status,
            lead_time_days=sku_inv.lead_time.days,
            risk_reason=f"Lỗi dữ liệu: {recon_err}",
            recommendation="Kiểm tra đối chiếu lại dữ liệu Ton_kho và Lo_hang trong cơ sở dữ liệu.",
            data_provenance=provenance,
            secondary_alerts=[{"type": "LEDGER_MISMATCH", "detail": recon_err}] + secondary,
        )

    # Step 3: Check initial sellable stock at t = 0
    # Create working copy of active batches
    active_batches: List[Dict] = []
    already_expired_qty_t0 = 0.0

    for b in sku_inv.batches:
        if b.expiry_date <= current_date:
            # Already expired at t = 0: strictly excluded from sellable pool
            already_expired_qty_t0 += b.quantity
        elif b.status != "HOAT_DONG":
            # Damaged / under inspection: excluded
            pass
        else:
            active_batches.append({
                "batch_id": b.batch_id,
                "quantity": float(b.quantity),
                "expiry_date": b.expiry_date,
            })

    total_active_stock = sum(ab["quantity"] for ab in active_batches)
    initial_available_stock = max(0.0, total_active_stock - sku_inv.reserved_stock)

    total_incoming_qty = sum(
        s.quantity for s in sku_inv.incoming_shipments if s.is_verified
    )

    # Priority 1: OUT_OF_STOCK
    if initial_available_stock <= 0.0:
        incoming_note = ""
        if sku_inv.incoming_shipments:
            earliest_inc = min(s.expected_date for s in sku_inv.incoming_shipments if s.is_verified)
            incoming_note = f" Đang chờ nhập {total_incoming_qty:.0f} SP dự kiến về ngày {earliest_inc.strftime('%Y-%m-%d')}."
        return AlertResult(
            sku=sku_inv.sku,
            sku_name=sku_inv.sku_name,
            category=sku_inv.category,
            alert_level=AlertLevel.OUT_OF_STOCK,
            priority_rank=1,
            current_available_stock=0.0,
            stockout_day=None,
            runway_days=0.0,
            total_7d_demand=_forecast_total(forecast, current_date),
            expired_qty_7d=already_expired_qty_t0,
            incoming_qty_7d=total_incoming_qty,
            lead_time_status=sku_inv.lead_time.status,
            lead_time_days=sku_inv.lead_time.days,
            risk_reason=f"Đã hết hàng có thể bán ngay tại thời điểm hiện tại.{incoming_note}",
            recommendation="Cần ưu tiên kiểm tra kho và đặt hàng ngay lập tức.",
            data_provenance=provenance,
            secondary_alerts=secondary,
        )

    # Step 2 (sau OUT_OF_STOCK — F-04): hết hàng xác định được từ tồn kho, không cần dự báo;
    # các mức còn lại cần đủ 7 ngày dự báo còn hiệu lực, nếu không → INSUFFICIENT_DATA kèm lý do.
    is_valid_forecast, fc_err, daily_demands = validate_demand_forecast(
        forecast, current_date=current_date, horizon_days=cfg.HORIZON_DAYS
    )
    if not is_valid_forecast:
        return AlertResult(
            sku=sku_inv.sku,
            sku_name=sku_inv.sku_name,
            category=sku_inv.category,
            alert_level=AlertLevel.INSUFFICIENT_DATA,
            priority_rank=5,
            current_available_stock=max(0.0, sku_inv.physical_stock),
            stockout_day=None,
            runway_days=0.0,
            total_7d_demand=0.0,
            expired_qty_7d=0.0,
            incoming_qty_7d=0.0,
            lead_time_status=sku_inv.lead_time.status,
            lead_time_days=sku_inv.lead_time.days,
            risk_reason=f"Chưa đủ dữ liệu dự báo: {forecast_unavailable_reason or fc_err}",
            recommendation="Cần nạp dữ liệu dự báo nhu cầu bán hàng đầy đủ 7 ngày trước khi tính toán cảnh báo.",
            data_provenance=provenance,
            secondary_alerts=secondary,
        )

    # Step 4: Day-by-Day FEFO Simulation (Days 1 to 7)
    stockout_day: Optional[int] = None
    stockout_occurred = False
    runway_days: float = 7.0
    expired_qty_7d = 0.0
    incoming_qty_7d = 0.0
    unmet_demand_at_stockout = 0.0

    # Sort initial active batches by expiry_date ASCENDING (FEFO)
    active_batches.sort(key=lambda x: x["expiry_date"])
    initial_lots = [dict(ab) for ab in active_batches]  # cho tính xác suất (S4)

    for d_idx in range(cfg.HORIZON_DAYS):
        day_num = d_idx + 1
        day_date = current_date + timedelta(days=d_idx)
        demand_today = daily_demands[d_idx]

        # A) Expiry at start of day:
        # Batches whose expiry_date <= day_date expire and CANNOT be sold today
        remaining_batches = []
        for ab in active_batches:
            if ab["expiry_date"] <= day_date:
                # Expired today
                if ab["quantity"] > 0:
                    expired_qty_7d += ab["quantity"]
            else:
                remaining_batches.append(ab)
        active_batches = remaining_batches

        # B) Incoming shipments arriving today:
        for s in sku_inv.incoming_shipments:
            if s.is_verified and s.expected_date == day_date:
                incoming_qty_7d += s.quantity
                # Add as fresh batch with long expiry
                active_batches.append({
                    "batch_id": f"INC_{s.expected_date.strftime('%m%d')}",
                    "quantity": float(s.quantity),
                    "expiry_date": day_date + timedelta(days=180),
                })
                # Re-sort for FEFO
                active_batches.sort(key=lambda x: x["expiry_date"])

        # Available stock before sales
        stock_before_sales = sum(ab["quantity"] for ab in active_batches)

        # C) Sales depletion via FEFO:
        needed_demand = demand_today
        if stock_before_sales < needed_demand:
            # Stockout occurs today!
            if not stockout_occurred:
                stockout_occurred = True
                stockout_day = day_num
                unmet_demand_at_stockout = needed_demand - stock_before_sales
                # Fractional runway
                frac = (stock_before_sales / needed_demand) if needed_demand > 0 else 0.0
                runway_days = round((day_num - 1) + frac, 2)
            # Deplete everything available
            active_batches = []
        else:
            # Deplete sequentially using FEFO
            for ab in active_batches:
                if needed_demand <= 0:
                    break
                take = min(ab["quantity"], needed_demand)
                ab["quantity"] -= take
                needed_demand -= take
            # Remove empty batches
            active_batches = [ab for ab in active_batches if ab["quantity"] > 0]

    # Calculate final remaining stock and runway beyond 7 days
    final_remaining_stock = sum(ab["quantity"] for ab in active_batches)
    total_7d_demand = sum(daily_demands)
    avg_daily_demand = total_7d_demand / cfg.HORIZON_DAYS

    if not stockout_occurred:
        if avg_daily_demand > 0:
            extra_days = final_remaining_stock / avg_daily_demand
            runway_days = round(7.0 + extra_days, 1)
        else:
            # Demand is 0: zero division protected, runway is practically infinite
            runway_days = 999.0

    # Step 5: Classify Alert Level (Strict Non-Overlapping Priority)
    lead_time_days = sku_inv.lead_time.days

    # Check incoming shipment timing relative to stockout
    incoming_late_note = ""
    if stockout_occurred and sku_inv.incoming_shipments:
        for s in sku_inv.incoming_shipments:
            if s.is_verified:
                s_day = (s.expected_date - current_date).days + 1
                if s_day > stockout_day:
                    incoming_late_note = f" (Hàng chờ nhập {s.quantity:.0f} SP về ngày {s_day}, về muộn sau khi đã đứt hàng ngày {stockout_day})."

    # Priority 2: STOCKOUT_RISK (stockout within 5 days)
    if stockout_occurred and stockout_day <= cfg.STOCKOUT_WARNING_DAYS:
        alert_level = AlertLevel.STOCKOUT_RISK
        priority_rank = 2
        risk_reason = (
            f"Dự kiến hết hàng ở ngày thứ {stockout_day} (Runway: {runway_days} ngày). "
            f"Nhu cầu 7 ngày: {total_7d_demand:.0f} SP vượt tồn khả dụng.{incoming_late_note}"
        )
        if expired_qty_7d > 0:
            risk_reason += f" Có {expired_qty_7d:.0f} SP bị loại bỏ do hết hạn."
        if lead_time_days is not None and lead_time_days > runway_days:
            risk_reason += f" Cảnh báo: Lead Time ({lead_time_days:.0f} ngày) > Runway ({runway_days} ngày), không kịp nhận hàng nếu đặt muộn."
        recommendation = "Cần tạo yêu cầu đặt hàng bổ sung khẩn cấp trong vòng 24h."

    # Priority 3: LOW_STOCK
    # Cases: stockout on day 6 or 7, OR runway is tight relative to supplier lead time
    elif (
        (stockout_occurred and stockout_day in [6, 7])
        or (lead_time_days is not None and runway_days <= (lead_time_days + 1.0))
    ):
        alert_level = AlertLevel.LOW_STOCK
        priority_rank = 3
        if stockout_occurred:
            risk_reason = f"Dự kiến hết hàng ở ngày thứ {stockout_day} (Runway: {runway_days} ngày).{incoming_late_note}"
        elif lead_time_days is not None and runway_days <= (lead_time_days + 1.0):
            risk_reason = f"Tồn kho thấp: Runway ({runway_days:.1f} ngày) gần sát hoặc thấp hơn thời gian giao hàng Lead Time ({lead_time_days:.0f} ngày)."
        else:
            risk_reason = f"Tồn kho thấp: Cần theo dõi sát trong chu kỳ 7 ngày."
        recommendation = "Cần theo dõi sát và chuẩn bị kế hoạch đặt hàng định kỳ."

    # Priority 4: NORMAL
    else:
        alert_level = AlertLevel.NORMAL
        priority_rank = 4
        if avg_daily_demand == 0:
            risk_reason = "Nhu cầu dự báo bằng 0 trong suốt 7 ngày. Tồn kho không bị suy giảm."
        else:
            risk_reason = f"Tồn kho an toàn: Đáp ứng đủ trên 7 ngày (Runway: {runway_days:.1f} ngày)."
        recommendation = "Duy trì theo dõi định kỳ, chưa cần đặt hàng bổ sung."

    # S4: có khoảng dự báo (P50/P90) → phân mức theo XÁC SUẤT hết hàng (thay quy tắc theo trung bình ở trên)
    risk_method = "DETERMINISTIC_MEAN"
    protection_days = p_window = p_cycle = None
    if forecast is not None and forecast.daily_quantiles:
        risk_method = "PROBABILISTIC_AI01"
        lt = sku_inv.lead_time.days
        protection_days = max(cfg.MIN_PROTECTION_DAYS, int(math.ceil(lt)) if lt is not None else 0)
        cycle_days = protection_days + cfg.REVIEW_PERIOD_DAYS

        def position(days: int) -> float:
            inc = sum(s.quantity for s in sku_inv.incoming_shipments
                      if s.is_verified and 0 <= (s.expected_date - current_date).days < days)
            exp = _expected_expiry(initial_lots, forecast.daily_demands, sku_inv.incoming_shipments, current_date, days)
            return initial_available_stock + inc - exp

        mu1, var1 = window_moments(forecast.daily_demands, forecast.daily_quantiles, current_date, protection_days)
        mu2, var2 = window_moments(forecast.daily_demands, forecast.daily_quantiles, current_date, cycle_days)
        p_window = round(prob_exceeds(mu1, var1, position(protection_days)), 4)
        p_cycle = round(prob_exceeds(mu2, var2, position(cycle_days)), 4)
        threshold = cfg.STOCKOUT_RISK_PROBABILITY
        mean_note = f" Theo trung bình: hết hàng ngày thứ {stockout_day}." if stockout_occurred else ""
        if p_window >= threshold:
            alert_level, priority_rank = AlertLevel.STOCKOUT_RISK, 2
            risk_reason = (
                f"Xác suất hết hàng trước khi kịp nhập (~{protection_days} ngày, gồm thời gian giao hàng): {p_window:.0%} "
                f"(ngưỡng {threshold:.0%}). Tồn khả dụng {initial_available_stock:g}, nhu cầu kỳ vọng {mu1:.1f}.{mean_note}"
                f"{incoming_late_note}"
            )
            recommendation = "Cần tạo yêu cầu đặt hàng bổ sung khẩn cấp trong vòng 24h."
        elif p_cycle >= threshold:
            alert_level, priority_rank = AlertLevel.LOW_STOCK, 3
            risk_reason = (
                f"Xác suất hết hàng trong {cycle_days} ngày (giao hàng + chu kỳ đặt {cfg.REVIEW_PERIOD_DAYS} ngày): "
                f"{p_cycle:.0%} (ngưỡng {threshold:.0%}) — cần đặt hàng trong chu kỳ này.{mean_note}"
            )
            recommendation = "Đưa vào đơn đặt hàng của chu kỳ này."
        else:
            alert_level, priority_rank = AlertLevel.NORMAL, 4
            risk_reason = (
                f"Tồn kho an toàn: xác suất hết hàng trong {cycle_days} ngày {p_cycle:.0%} "
                f"(dưới ngưỡng {threshold:.0%}; runway theo trung bình {runway_days:.1f} ngày)."
            )
            recommendation = "Duy trì theo dõi định kỳ, chưa cần đặt hàng bổ sung."

    return AlertResult(
        sku=sku_inv.sku,
        sku_name=sku_inv.sku_name,
        category=sku_inv.category,
        alert_level=alert_level,
        priority_rank=priority_rank,
        current_available_stock=initial_available_stock,
        stockout_day=stockout_day,
        runway_days=runway_days,
        total_7d_demand=total_7d_demand,
        expired_qty_7d=expired_qty_7d,
        incoming_qty_7d=incoming_qty_7d,
        lead_time_status=sku_inv.lead_time.status,
        lead_time_days=sku_inv.lead_time.days,
        risk_reason=risk_reason,
        recommendation=recommendation,
        data_provenance=provenance,
        risk_method=risk_method,
        protection_days=protection_days,
        stockout_probability=p_window,
        stockout_probability_cycle=p_cycle,
        secondary_alerts=secondary,
    )
