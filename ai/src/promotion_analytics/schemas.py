"""Domain models, enums, and dataclasses for AI-05 Promotion Effectiveness Analysis."""

from dataclasses import dataclass, field
from datetime import date
from enum import Enum
from typing import List, Optional


class VolumeGrowthTier(str, Enum):
    """Volume growth tiers based on Sales Uplift percentage (POC configuration)."""
    STRONG_GROWTH = "STRONG_GROWTH"          # Uplift >= 20.0%
    TARGET_MET = "TARGET_MET"                # 15.0% <= Uplift < 20.0%
    LOW_GROWTH = "LOW_GROWTH"                # 5.0% <= Uplift < 15.0%
    NEGLIGIBLE_GROWTH = "NEGLIGIBLE_GROWTH"  # Uplift < 5.0% (or negative)
    UNDEFINED = "UNDEFINED"                  # When baseline is zero or missing


class FinancialSafetyStatus(str, Enum):
    """Financial capital protection status based on margins and discount caps."""
    SAFE = "SAFE"                                      # GM >= 5.0% and Discount <= 30.0% across lines
    MARGIN_VIOLATION = "MARGIN_VIOLATION"              # Program GM < 5.0%
    DISCOUNT_CAP_VIOLATION = "DISCOUNT_CAP_VIOLATION"  # Program Discount > 30.0%
    LINE_LEVEL_VIOLATION = "LINE_LEVEL_VIOLATION"      # At least one line violates 5% GM or 30% discount
    CRITICAL_DOUBLE_VIOLATION = "CRITICAL_DOUBLE_VIOLATION"  # Violates both margin and discount cap


class PromotionOutcomeStatus(str, Enum):
    """Exhaustive, mutually exclusive outcome classification status."""
    HIGHLY_EFFECTIVE = "HIGHLY_EFFECTIVE"
    MODERATELY_EFFECTIVE = "MODERATELY_EFFECTIVE"
    MARGIN_DILUTION_TRAP = "MARGIN_DILUTION_TRAP"
    VOLUME_GROWTH_NO_PROFIT_GAIN = "VOLUME_GROWTH_NO_PROFIT_GAIN"
    MIXED_RESULT = "MIXED_RESULT"
    LOW_EFFECTIVE = "LOW_EFFECTIVE"
    INEFFECTIVE = "INEFFECTIVE"
    NO_REVENUE = "NO_REVENUE"
    FINANCIAL_SAFETY_VIOLATION = "FINANCIAL_SAFETY_VIOLATION"
    CLEARANCE_SUCCESS = "CLEARANCE_SUCCESS"
    CLEARANCE_PARTIAL_OR_FAILED = "CLEARANCE_PARTIAL_OR_FAILED"
    CLEARANCE_NOT_APPLICABLE = "CLEARANCE_NOT_APPLICABLE"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
    INSUFFICIENT_BASELINE = "INSUFFICIENT_BASELINE"
    NOT_EVALUABLE = "NOT_EVALUABLE"
    INCONCLUSIVE = "INCONCLUSIVE"            # S5: khoảng tin cậy chứa 0 hoặc chưa đủ cửa sổ placebo


class PromotionScope(str, Enum):
    """Target scope of promotional rules."""
    DANH_MUC = "DANH_MUC"
    SAN_PHAM = "SAN_PHAM"
    GIAI_PHONG_CAN_HAN = "GIAI_PHONG_CAN_HAN"


class ClearanceStatus(str, Enum):
    """Evaluation status for near-expiry clearance promotions."""
    SUCCESS = "SUCCESS"                            # Clearance rate >= 70.0%
    PARTIAL_CLEARANCE = "PARTIAL_CLEARANCE"        # Clearance rate < 70.0%, some at-risk stock
    FAILED_HIGH_WASTE = "FAILED_HIGH_WASTE"        # Clearance rate < 30.0%, heavy remaining stock
    NOT_APPLICABLE = "NOT_APPLICABLE"              # No near-expiry stock existed initially


@dataclass
class VirtualBatch:
    """Virtual batch representation for historical inventory tracking."""
    batch_id: str
    sku_id: str
    import_date: date
    expiry_date: Optional[date]
    initial_quantity: float
    current_quantity: float
    unit_cost: float


@dataclass
class SalesLineItem:
    """Single sales line item transaction."""
    line_id: str
    invoice_id: str
    sale_date: date
    sku_id: str
    batch_id: Optional[str]
    quantity: float
    original_unit_price: float
    discount_unit_amount: float
    actual_unit_price: float
    unit_cost: float
    total_revenue: float
    total_cogs: float
    line_discount_cost: float
    is_promo_applied: bool
    line_margin_pct: float
    violation_flags: List[str] = field(default_factory=list)
    promo_ids: List[str] = field(default_factory=list)   # S5: KM ghi trên dòng (quà tặng / chi phí KM)
    is_gift: bool = False


@dataclass
class InvoiceHeader:
    """Aggregated invoice header matching line items."""
    invoice_id: str
    sale_date: date
    total_items: float
    total_revenue: float
    total_discount: float
    total_cogs: float
    gross_profit: float
    line_count: int
    lines: List[SalesLineItem] = field(default_factory=list)


@dataclass
class DailyObservation:
    """Summary of observed transactions on a single calendar date."""
    sale_date: date
    is_observed: bool
    has_sales: bool
    units_sold: float
    net_revenue: float
    cogs: float
    gross_profit: float


@dataclass
class WindowPerformanceMetrics:
    """Aggregated financial and volume metrics for a specific time window."""
    window_name: str
    total_days: int
    observed_days: int
    units_sold: float
    net_revenue: float
    total_cogs: float
    gross_profit: float
    gross_margin_pct: float
    average_selling_price: float
    total_discount_cost: float
    daily_avg_units: float


@dataclass
class BaselineMetrics:
    """Matched-period day-of-week normalized counterfactual baseline metrics."""
    window_name: str
    total_days: int
    units_sold: float
    net_revenue: float
    total_cogs: float
    gross_profit: float
    gross_margin_pct: float
    is_zero_baseline: bool
    fallback_used: bool
    missing_days_count: int


@dataclass
class NearExpiryClearanceMetrics:
    """Metrics tracking resolution of near-expiry inventory batches (AI-03)."""
    target_batch_id: str
    initial_near_expiry_units: float
    units_cleared_before_expiry: float
    units_remaining_at_expiry: float
    clearance_rate_pct: Optional[float]
    estimated_at_risk_value: float
    clearance_status: ClearanceStatus


@dataclass
class PromotionEvaluationResult:
    """Complete evaluation report for a single promotion program."""
    promotion_id: str
    promotion_name: str
    scope: PromotionScope
    target_ids: List[str]
    start_date: date
    end_date: date
    duration_days: int

    # Time-window Performance
    before_metrics: WindowPerformanceMetrics
    during_metrics: WindowPerformanceMetrics
    after_metrics: WindowPerformanceMetrics
    baseline_metrics: BaselineMetrics

    # Core Comparison Metrics
    sales_uplift_pct: Optional[float]         # None if baseline is zero
    gp_uplift_pct: Optional[float]            # None if baseline GP is zero
    incremental_sales_units: float           # Q_during - Q_base
    incremental_gross_profit: float          # GP_during - GP_base (VND)
    sell_through_rate: float
    post_promo_dip_pct: Optional[float]

    # Clearance Tracking (if applicable)
    clearance_metrics: Optional[NearExpiryClearanceMetrics]

    # Classifications
    growth_tier: VolumeGrowthTier
    financial_safety: FinancialSafetyStatus
    outcome_status: PromotionOutcomeStatus

    # Provenance & Audit
    provenance_tag: str
    confidence_level: str
    approval_status: str
    scenario_type: str = "MONGODB_PROMOTION_SIMULATION"
    audit_flags: List[str] = field(default_factory=list)
    evaluation_notes: List[str] = field(default_factory=list)
    # Phase 6 · S5 (envelope 1.5): số liệu nền phản thực + ăn mòn + kéo cầu sớm + khoảng tin cậy (placebo)
    baseline_method: Optional[str] = None                  # phương pháp dự báo AI-01 dùng làm số liệu nền (as-of trước KM)
    counterfactual_units: Optional[float] = None
    counterfactual_gross_profit: Optional[float] = None
    incremental_units_cf: Optional[float] = None           # thực tế − phản thực (mặt hàng KM)
    incremental_gross_profit_cf: Optional[float] = None
    cannibalization_units: Optional[float] = None          # Σ(phản thực − thực tế) hàng cùng nhóm không KM (+ ăn mòn, − lan tỏa)
    cannibalization_gross_profit: Optional[float] = None
    pull_forward_units: Optional[float] = None             # thiếu hụt 14 ngày sau KM so với phản thực (+ kéo cầu sớm)
    pull_forward_gross_profit: Optional[float] = None
    pull_forward_days: Optional[int] = None
    gift_cost: Optional[float] = None                      # giá vốn hàng tặng (dòng quà tặng ghi mã KM) ngoài nhóm hàng KM
    net_incremental_gross_profit: Optional[float] = None   # = lãi tăng thêm − ăn mòn − kéo cầu sớm − hàng tặng
    net_ci_low: Optional[float] = None                     # khoảng tin cậy 95% của lãi ròng tăng thêm (VND)
    net_ci_high: Optional[float] = None
    placebo_windows: int = 0                               # số cửa sổ không KM dùng ước lượng sai số
    conclusion_basis: Optional[str] = None                 # CI95_PLACEBO / KHONG_DU_CUA_SO_PLACEBO / KHONG_AP_DUNG
