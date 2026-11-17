"""Data schemas and data transfer objects for AI-02."""

from dataclasses import dataclass, field
from datetime import date
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple


class AlertLevel(str, Enum):
    """5 alert states with clear, non-overlapping priority."""
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"  # Dữ liệu thiếu/lỗi không thể tính toán
    OUT_OF_STOCK = "OUT_OF_STOCK"            # Đã hết hàng có thể bán ngay tại t=0
    STOCKOUT_RISK = "STOCKOUT_RISK"          # Nguy cơ hết hàng trong vòng 5 ngày tới
    LOW_STOCK = "LOW_STOCK"                  # Tồn kho thấp (hết ngày 6-7 hoặc trong Lead Time)
    NORMAL = "NORMAL"                        # Tồn kho an toàn đáp ứng >= 7 ngày


@dataclass
class BatchInfo:
    """Batch-level inventory tracking for FEFO simulation."""
    batch_id: str
    sku: str
    quantity: float
    expiry_date: date
    status: str = "HOAT_DONG"  # HOAT_DONG, HONG, DANG_KIEM_KE


@dataclass
class IncomingShipment:
    """Reliable incoming purchase orders."""
    quantity: float
    expected_date: date
    is_verified: bool = True
    source_tag: str = "VERIFIED_PO"


@dataclass
class LeadTimeInfo:
    """Supplier lead time with mandatory provenance label."""
    days: Optional[float] = None
    status: str = "UNKNOWN"  # KNOWN, ESTIMATED, UNKNOWN


@dataclass
class SKUInventory:
    """SKU-level inventory snapshot reconciled with batches."""
    sku: str
    sku_name: str
    category: str
    physical_stock: float
    reserved_stock: float = 0.0
    batches: List[BatchInfo] = field(default_factory=list)
    incoming_shipments: List[IncomingShipment] = field(default_factory=list)
    lead_time: LeadTimeInfo = field(default_factory=lambda: LeadTimeInfo(None, "UNKNOWN"))
    # S4: số ngày chưa bán được (None = chưa có lịch sử hóa đơn đủ dài để biết) — cảnh báo DEAD_STOCK
    days_since_last_sale: Optional[int] = None


@dataclass
class DemandForecast:
    """7-day multi-step demand forecast per SKU."""
    sku: str
    daily_demands: Dict[date, float]
    provenance: str = "MO_PHONG_KIEM_THU_AI02"
    # S4: (P50, P90) từng ngày từ AI-01 v4 — có thì cảnh báo theo XÁC SUẤT hết hàng, không có thì theo trung bình
    daily_quantiles: Dict[date, Tuple[Optional[float], Optional[float]]] = field(default_factory=dict)


@dataclass
class AlertResult:
    """Evaluation output per SKU."""
    sku: str
    sku_name: str
    category: str
    alert_level: AlertLevel
    priority_rank: int  # 1: OUT_OF_STOCK, 2: STOCKOUT_RISK, 3: LOW_STOCK, 4: NORMAL, 5: INSUFFICIENT_DATA
    current_available_stock: float
    stockout_day: Optional[int]  # 1..7 or None
    runway_days: float  # Estimated days remaining
    total_7d_demand: float
    expired_qty_7d: float
    incoming_qty_7d: float
    lead_time_status: str
    lead_time_days: Optional[float]
    risk_reason: str
    recommendation: str
    data_provenance: str
    # S4 (envelope 1.4)
    risk_method: str = "KHONG_AP_DUNG"                   # DETERMINISTIC_MEAN / PROBABILISTIC_AI01; hết hàng, thiếu dữ liệu: KHONG_AP_DUNG
    protection_days: Optional[int] = None                # cửa sổ "trước khi kịp nhập" (≥ lead time)
    stockout_probability: Optional[float] = None         # P(hết hàng trong cửa sổ trên)
    stockout_probability_cycle: Optional[float] = None   # P(hết hàng trong cửa sổ + chu kỳ đặt 7 ngày)
    secondary_alerts: List[Dict[str, Any]] = field(default_factory=list)  # NEAR_EXPIRY / DEAD_STOCK / LEDGER_MISMATCH
