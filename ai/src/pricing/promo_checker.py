"""Promotion checking and conflict resolution module for AI-03."""

from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

import pricing.config as cfg
from pricing.schemas import PromotionInfo


def parse_date_safely(val) -> Optional[date]:
    """Parse string or BSON date to date object."""
    if val is None:
        return None
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, str):
        try:
            return datetime.fromisoformat(val.replace("Z", "+00:00")).date()
        except Exception:
            return None
    return None


def find_active_promotions_for_sku(
    sku: str,
    category: str,
    current_date: date,
    promotions_data: List[Dict],
) -> List[Dict]:
    """Find all promotions applicable to SKU or its Category active at current_date."""
    applicable: List[Dict] = []

    for km in promotions_data:
        # Check active status
        if km.get("dangKinhDoanh") is False:
            continue

        start_date = parse_date_safely(km.get("ngayBatDau"))
        end_date = parse_date_safely(km.get("ngayKetThuc"))

        if not start_date or not end_date:
            continue
        if not (start_date <= current_date <= end_date):
            continue

        # Check scope
        scope = km.get("phamViApDung", "")
        sku_list = km.get("maSKUApDung", []) or []
        cat_list = km.get("maDanhMucApDung", []) or []

        if scope == "SAN_PHAM" and sku in sku_list:
            applicable.append(km)
        elif scope == "DANH_MUC" and category in cat_list:
            applicable.append(km)

    return applicable


def evaluate_existing_promotion(
    sku: str,
    category: str,
    current_date: date,
    original_price: float,
    unit_cost: float,
    promotions_data: List[Dict],
) -> Tuple[Optional[PromotionInfo], Optional[str]]:
    """Evaluate active promotions for conflicts and safety limits.

    Returns:
        (promotion_info, conflict_error_message)
        If conflict_error_message is not None, a PROMOTION_CONFLICT condition exists.
    """
    applicable = find_active_promotions_for_sku(
        sku=sku,
        category=category,
        current_date=current_date,
        promotions_data=promotions_data,
    )

    if not applicable:
        return None, None

    # Handle multiple promotions
    if len(applicable) > 1:
        # Sort by uuTienApDung descending
        priorities = [int(p.get("uuTienApDung", 0) or 0) for p in applicable]
        max_prio = max(priorities)
        top_promos = [p for p in applicable if int(p.get("uuTienApDung", 0) or 0) == max_prio]

        if len(top_promos) > 1:
            # Ambiguity: multiple matching promotions with equal top priority
            promo_ids = ", ".join(p.get("maKhuyenMai", "") for p in top_promos)
            return None, (
                f"Xung đột khuyến mãi: Có {len(top_promos)} chương trình cùng áp dụng ({promo_ids}) "
                f"với mức ưu tiên bằng nhau ({max_prio}) mà không đủ căn cứ xác định ưu tiên."
            )

        selected_km = top_promos[0]
    else:
        selected_km = applicable[0]

    # Parse discount rate
    promo_type = selected_km.get("loaiKhuyenMai", "")
    discount_rate = 0.0
    discount_amount = None

    if promo_type == "GIAM_PHAN_TRAM_THEO_DONG_HANG":
        pct = float(selected_km.get("phanTramGiam", 0.0) or 0.0)
        discount_rate = pct / 100.0
    elif promo_type == "GIAM_TIEN_CO_DINH_THEO_DONG_HANG":
        fixed_amt = float(selected_km.get("soTienGiamCoDinh", 0.0) or 0.0)
        discount_amount = fixed_amt
        if original_price > 0:
            discount_rate = fixed_amt / original_price
        else:
            return None, "Giá bán hiện tại không hợp lệ (<= 0) khi áp dụng khuyến mãi giảm tiền cố định."
    else:
        # Unknown promotion calculation rule
        return None, f"Chưa hỗ trợ định dạng khuyến mãi loại '{promo_type}'."

    allows_stacking = bool(selected_km.get("choPhepCongDon", False))
    priority = int(selected_km.get("uuTienApDung", 0) or 0)

    promo_info = PromotionInfo(
        promo_id=selected_km.get("maKhuyenMai", "UNKNOWN"),
        promo_name=selected_km.get("tenKhuyenMai", "Khuyến mãi"),
        promo_type=promo_type,
        scope=selected_km.get("phamViApDung", ""),
        discount_rate=discount_rate,
        discount_amount=discount_amount,
        allows_stacking=allows_stacking,
        priority=priority,
    )

    # Safety checks on existing promotion:
    # 1. Does it exceed the manager-configured maximum discount (R10-11)?
    if discount_rate > cfg.MAX_DISCOUNT_RATE:
        return promo_info, (
            f"Khuyến mãi hiện hành '{promo_info.promo_id}' ({promo_info.promo_name}) "
            f"có tỷ lệ giảm {discount_rate*100:.1f}% vượt quá mức trần cấu hình {cfg.MAX_DISCOUNT_RATE*100:.0f}%."
        )

    # 2. Does it cause gross margin to drop below minimum 5%?
    promo_price = original_price * (1.0 - discount_rate)
    if promo_price <= 0:
        return promo_info, (
            f"Khuyến mãi hiện hành '{promo_info.promo_id}' làm giá bán nhỏ hơn hoặc bằng 0."
        )

    promo_margin = (promo_price - unit_cost) / promo_price
    if promo_margin < cfg.MIN_GROSS_MARGIN:
        return promo_info, (
            f"Khuyến mãi hiện hành '{promo_info.promo_id}' ({promo_info.promo_name}) "
            f"khiến biên lợi nhuận gộp tụt xuống {promo_margin*100:.2f}% (< {cfg.MIN_GROSS_MARGIN*100:.0f}%)."
        )

    return promo_info, None
