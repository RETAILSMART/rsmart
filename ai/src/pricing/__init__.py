"""AI-03 Near-Expiry Discount System for RETAILSMART."""

from pricing.schemas import (
    DiscountRecommendation,
    DiscountStatus,
    NearExpiryBatch,
    PromotionInfo,
)
from pricing.discount_engine import (
    calculate_max_safe_discount,
    round_discounted_price_safely,
    allocate_sku_demand_fefo,
    analyze_batch_discount,
)
from pricing.promo_checker import evaluate_existing_promotion
from pricing.demand_provider import (
    NearExpiryDemandProvider,
    MockNearExpiryDemandProvider,
    AI01PricingAdapter,
)

__all__ = [
    "DiscountRecommendation",
    "DiscountStatus",
    "NearExpiryBatch",
    "PromotionInfo",
    "calculate_max_safe_discount",
    "round_discounted_price_safely",
    "allocate_sku_demand_fefo",
    "analyze_batch_discount",
    "evaluate_existing_promotion",
    "NearExpiryDemandProvider",
    "MockNearExpiryDemandProvider",
    "AI01PricingAdapter",
]
