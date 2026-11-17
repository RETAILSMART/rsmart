"""Data models and schemas for AI-04 Smart Replenishment System."""

from dataclasses import dataclass, field
from datetime import date
from enum import Enum
from typing import Dict, List, Optional


class ReplenishmentPriority(str, Enum):
    """Mutually exclusive priority ranking for replenishment recommendations."""
    URGENT_REORDER = "URGENT_REORDER"           # Ưu tiên 1: Đứt hàng hoặc chắc chắn đứt hàng trước khi hàng về
    REORDER_NOW = "REORDER_NOW"                 # Ưu tiên 2: Tồn kho dự kiến tại ngày nhận <= SS (cần đặt ngay hôm nay)
    REORDER_SOON = "REORDER_SOON"               # Ưu tiên 3: Tồn kho an toàn hiện tại, chạm ROP trong chu kỳ 7 ngày tới
    NO_REORDER = "NO_REORDER"                   # Ưu tiên 4: Tồn kho dồi dào hoặc đã có hàng chờ nhập về đúng hạn
    OVERSTOCK_RISK = "OVERSTOCK_RISK"           # Ưu tiên 5: Tồn kho vượt mức tối đa hoặc runway > 30 ngày (ngưng đặt)
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"     # Ưu tiên 6: Sai lệch dữ liệu kho hoặc thiếu thông tin dự báo/nhà cung cấp


class ReplenishmentStatus(str, Enum):
    """Actionable decision status for the replenishment recommendation."""
    RECOMMENDED = "RECOMMENDED"                                 # Có số lượng đặt hàng khả thi và an toàn
    NO_ORDER_NEEDED = "NO_ORDER_NEEDED"                         # Tồn kho đủ, không cần đặt
    INCOMING_COVERS_DEMAND = "INCOMING_COVERS_DEMAND"           # Đã có hàng chờ về đủ bù đắp nhu cầu, tránh đặt trùng
    REQUIRES_MANAGER_REVIEW = "REQUIRES_MANAGER_REVIEW"         # Xung đột MOQ/PackSize vượt Shelf-Life Guard, cần quản lý duyệt
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"                     # Lỗi dữ liệu hoặc không đủ căn cứ xác minh


@dataclass
class SupplierCandidate:
    """Candidate supplier identified from active records and historical batch supply."""
    supplier_id: str
    supplier_name: str
    address: str = ""
    email: str = ""
    phone: str = ""
    is_active: bool = True
    verification_level: str = "CHUA_XAC_MINH"
    most_recent_batch_id: Optional[str] = None
    most_recent_import_date: Optional[date] = None
    selection_reason: str = "Nhà cung cấp của lô hàng nhập gần đây nhất"


@dataclass
class BatchStock:
    """Represents an active batch of an SKU."""
    batch_id: str
    sku: str
    quantity: float
    expiry_date: date
    status: str = "HOAT_DONG"
    unit_cost: float = 0.0


@dataclass
class IncomingOrder:
    """Pending incoming shipment from a verified supplier."""
    order_id: str
    sku: str
    quantity: float
    expected_delivery_date: date
    is_confirmed: bool = True


@dataclass
class SKUReplenishmentContext:
    """Consolidated input domain object for SKU replenishment evaluation."""
    sku: str
    sku_name: str
    category: str
    unit: str
    current_physical_stock: float
    reserved_stock: float
    batches: List[BatchStock]
    incoming_orders: List[IncomingOrder]
    supplier: Optional[SupplierCandidate]
    unit_cost: float
    selling_price: float
    lead_time_days: int
    lead_time_status: str
    shelf_life_days: int
    pack_size: int = 1
    moq: float = 0.0
    near_expiry_warning: Optional[str] = None
    category_level1: Optional[str] = None       # Nhóm cấp 1 của Danh_muc (tồn an toàn theo nhóm — category_config)
    shelf_life_status: str = "DEFAULT"          # catalog_facts: MEASURED_FROM_LOTS / CATEGORY_MEDIAN_FROM_LOTS / …
    # Phase 6 · S4 — ABC-XYZ, mức phục vụ, điều kiện mua của NCC (NCC_San_pham)
    abc_xyz: Optional[str] = None               # AX … CZ; None = chưa phân loại
    abc_xyz_source: str = "CHUA_PHAN_LOAI"      # RSMART_HOA_DON / FORECAST_AI01 / CHUA_PHAN_LOAI
    service_level: float = 0.95                 # α của chính sách nhập tới mức theo phân vị
    delivery_weekdays: Optional[List[int]] = None  # NCC_San_pham.lichGiao (1 = Thứ Hai … 7 = Chủ nhật)
    purchase_unit: Optional[str] = None         # đơn vị NCC thường giao (maDonViNhap)
    purchase_unit_factor: float = 1.0           # số đơn vị cơ bản / 1 đơn vị nhập
    pack_source: str = "CHUA_BIET"              # NCC_SAN_PHAM (quyCachDongGoi) / DON_VI_NHAP (hệ số đơn vị nhập) / CHUA_BIET
    moq_source: str = "CHUA_BIET"               # NCC_SAN_PHAM / CHUA_BIET


@dataclass
class ReplenishmentRecommendation:
    """Complete actionable replenishment recommendation output."""
    sku: str
    sku_name: str
    category: str
    priority: ReplenishmentPriority
    status: ReplenishmentStatus
    priority_rank: int                          # 1 (URGENT) to 6 (INSUFFICIENT)
    current_physical_stock: float
    current_available_stock: float              # Excluding expired & reserved at t0
    expected_stock_at_arrival: float            # Projected remaining stock at t0 + LT via FEFO
    expired_qty_during_lead_time: float         # Stock expiring between t0 and t0 + LT
    runway_days: float                          # Days of supply at current demand
    lead_time_days: int
    lead_time_status: str                       # ESTIMATED / CONTRACTED / UNKNOWN
    daily_avg_demand: float                     # Average daily demand
    lead_time_demand: float                     # LTD = daily_avg_demand * LT
    safety_stock: float                         # SS = daily_avg_demand * buffer_days
    reorder_point: float                        # ROP = LTD + SS
    target_max_stock: float                     # S = d_avg * (LT + R) + SS
    shelf_life_cap: float                       # S_capped = min(S, d_avg * SL * 0.75)
    raw_order_qty: float                        # Q_raw = max(0, S_capped - expected_stock_at_arrival)
    recommended_order_qty: float                # Q_order adjusted for PackSize & MOQ
    estimated_order_cost: float                 # Q_order * unit_cost (VND)
    order_date: date                            # Recommended date to issue order
    expected_delivery_date: date                # Projected arrival date (order_date + LT)
    supplier_id: str
    supplier_name: str
    supplier_selection_reason: str
    reason: str
    data_provenance: str = "MO_PHONG_KIEM_THU_AI04"
    shelf_life_days: Optional[int] = None       # HSD còn lại khi nhận dùng cho chốt chặn (F-02) — envelope 1.1
    shelf_life_status: Optional[str] = None     # nguồn của shelf_life_days
    date_provenance: str = "DANH_GIA_HIEN_TAI"
    cost_provenance: str = "GIA_VON_THAM_KHAO_TU_SAN_PHAM"
    approval_status: str = "CHO_PHE_DUYET"
    # Phase 6 · S4 (envelope 1.4)
    policy: str = "BUFFER_DAYS"                 # QUANTILE_ORDER_UP_TO / NEWSVENDOR / BUFFER_DAYS (không có P50/P90)
    abc_xyz: Optional[str] = None
    abc_xyz_source: str = "CHUA_PHAN_LOAI"
    service_level: Optional[float] = None       # α (nhập tới mức) hoặc tỷ lệ tới hạn CR (newsvendor)
    critical_ratio: Optional[float] = None      # CR = (p − c) / (p − s), s = 0 (hàng tươi thừa coi như hủy)
    review_period_days: int = 7                 # R: 7 ngày hoặc khoảng giữa 2 ngày giao theo lịch NCC
    demand_quantile: Optional[float] = None     # Q_α của nhu cầu trong LT + R (hoặc trong thời gian bán được của lô mới)
    expected_expiry_in_window: Optional[float] = None
    stockout_probability_before_arrival: Optional[float] = None
    expected_shortage_units: Optional[float] = None   # thiếu kỳ vọng trong LT + R nếu KHÔNG nhập
    priority_score_vnd: float = 0.0             # lãi gộp có thể mất nếu không nhập = thiếu kỳ vọng × (giá bán − giá vốn)
    pack_size: int = 1
    moq: float = 0.0
    pack_source: str = "CHUA_BIET"
    moq_source: str = "CHUA_BIET"
    purchase_unit: Optional[str] = None
    purchase_unit_factor: float = 1.0
    purchase_qty: Optional[float] = None        # số lượng theo đơn vị nhập (= recommended_order_qty / hệ số)
