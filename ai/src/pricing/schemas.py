"""Data models and schemas for AI-03 Near-Expiry Discount System."""

from dataclasses import dataclass, field
from datetime import date
from enum import Enum
from typing import Dict, List, Optional


class DiscountStatus(str, Enum):
    """Execution status and classification for near-expiry discount evaluation."""
    SUGGESTED = "SUGGESTED"                                 # Mức giảm hợp lệ được đề xuất
    NO_DISCOUNT_NEEDED = "NO_DISCOUNT_NEEDED"               # Nhu cầu tự nhiên đủ hấp thụ (0% discount)
    NO_SAFE_DISCOUNT = "NO_SAFE_DISCOUNT"                   # Biên gộp ban đầu <= 5%, không có mức giảm an toàn
    PROMOTION_ALREADY_ACTIVE = "PROMOTION_ALREADY_ACTIVE"   # Đang có khuyến mãi bao phủ mức đề xuất
    PROMOTION_CONFLICT = "PROMOTION_CONFLICT"               # Xung đột khuyến mãi hoặc KM vi phạm an toàn
    EXPIRED_EXCLUDED = "EXPIRED_EXCLUDED"                   # Lô hàng đã hết hạn
    DAMAGED_EXCLUDED = "DAMAGED_EXCLUDED"                   # Lô hàng bị hỏng
    OUT_OF_RANGE_EXCLUDED = "OUT_OF_RANGE_EXCLUDED"         # HSD ngoài khoảng 1-7 ngày
    DISCONTINUED_PRODUCT = "DISCONTINUED_PRODUCT"           # Sản phẩm đã ngừng kinh doanh
    ZERO_STOCK_EXCLUDED = "ZERO_STOCK_EXCLUDED"             # Số lượng tồn của lô <= 0
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"                 # Dữ liệu giá/chi phí/dự báo không hợp lệ hoặc thiếu


@dataclass
class NearExpiryBatch:
    """Represents a specific batch candidate for near-expiry discount analysis."""
    batch_id: str
    sku: str
    sku_name: str
    category: str
    expiry_date: date
    days_until_expiry: int
    quantity: float
    unit_cost: float
    original_price: float
    status: str = "HOAT_DONG"
    is_active_product: bool = True
    reserved_quantity: float = 0.0


@dataclass
class PromotionInfo:
    """Information regarding an active promotion affecting a SKU/Category."""
    promo_id: str
    promo_name: str
    promo_type: str                         # GIAM_PHAN_TRAM_THEO_DONG_HANG, GIAM_TIEN_CO_DINH_THEO_DONG_HANG
    scope: str                              # DANH_MUC, SAN_PHAM
    discount_rate: float                    # Discount as float 0.0 - 1.0
    discount_amount: Optional[float] = None # Fixed discount amount in VND
    allows_stacking: bool = False           # choPhepCongDon
    priority: int = 0                       # uuTienApDung
    is_active: bool = True


@dataclass
class DiscountRecommendation:
    """Detailed recommendation outcome for a specific SKU x Batch."""
    sku: str
    batch_id: str
    sku_name: str
    category: str
    expiry_date: date
    days_until_expiry: int
    available_quantity: float
    allocated_demand: float
    inventory_pressure_ratio: float
    original_price: float
    unit_cost: float
    max_safe_discount: float                # Trần giảm giá an toàn vốn (GM >= 5%)
    proposed_discount: float                # Mức giảm đề xuất heuristic
    discounted_price: float                 # Giá bán sau giảm (đã làm tròn an toàn)
    effective_gross_margin: float           # Biên lợi nhuận gộp sau khi làm tròn
    risk_level: str                         # LOW, MEDIUM, HIGH, CRITICAL
    status: DiscountStatus
    approval_status: str = "CHO_PHE_DUYET"  # Trạng thái phê duyệt (chờ duyệt)
    reason: str = ""
    active_promotion_info: str = "KHONG_CO"
    data_provenance: str = "MO_PHONG_KIEM_THU_AI03"
    date_provenance: str = "DANH_GIA_HIEN_TAI"
    pricing_provenance: str = "MO_PHONG_TU_FILE_GOC"
    cost_provenance: str = "GIA_VON_THAM_KHAO_TU_SAN_PHAM"
    # Phase 6 · S5 (envelope 1.5)
    record_type: str = "NEAR_EXPIRY"            # NEAR_EXPIRY (lô 1–7 ngày) / GOLDEN_HOUR (giờ vàng) / SLOW_MOVING (tồn chậm)
    record_key: str = ""                        # khóa duyệt: mã lô (lô) hoặc mã hàng (tồn chậm)
    method: str = "HEURISTIC_IPR"               # EXPECTED_VALUE (tối ưu theo độ co giãn) / HEURISTIC_IPR / TARGET_RUNWAY / TRIAL
    elasticity_used: Optional[float] = None
    elasticity_source: Optional[str] = None
    elasticity_weight: Optional[float] = None
    expected_sell_through: Optional[float] = None             # lượng bán kỳ vọng ở mức đề xuất
    expected_sell_through_no_discount: Optional[float] = None
    expected_waste_units: Optional[float] = None              # còn lại khi hết hạn (lô) ở mức đề xuất
    expected_waste_units_no_discount: Optional[float] = None
    expected_gross_profit_impact: Optional[float] = None      # VND so với không giảm (đã trừ ăn mòn lô mới)
    cannibalization_cost: Optional[float] = None
    freed_capital_vnd: Optional[float] = None                 # tồn chậm: vốn giải phóng thêm (giá vốn × lượng bán thêm)
    runway_days_before: Optional[float] = None
    runway_days_after: Optional[float] = None
    promo_start: Optional[date] = None
    promo_end: Optional[date] = None
    time_window_from: Optional[str] = None                    # giờ vàng
    time_window_to: Optional[str] = None
    demand_share_source: Optional[str] = None                 # giờ vàng: MEASURED_FROM_INVOICES / CONFIGURED
    confidence: str = "LOW"                                   # LOW (số tham khảo) / MEDIUM / HIGH (đo trên hóa đơn)
    discount_ladder: List[Dict] = field(default_factory=list)
