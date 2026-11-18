"""Demand forecast providers for AI-03 Near-Expiry Discount System.

Strictly follows:
- Explicit labeling: 'MO_PHONG_KIEM_THU_AI03' for simulated test demands.
- Zero reliance on Ecuador Favorita model predictions.
- Supports deterministic reproducible testing via fixed random seed.
"""

from abc import ABC, abstractmethod
from datetime import date, timedelta
from typing import Dict, Optional
import numpy as np

import pricing.config as cfg


class NearExpiryDemandProvider(ABC):
    """Abstract interface for daily SKU demand forecasting in pricing analysis."""

    @abstractmethod
    def get_7d_forecast(
        self, sku: str, current_date: date, category: Optional[str] = None
    ) -> Dict[date, float]:
        """Return mapping of date -> daily expected demand for the next 7 days."""
        pass

    @abstractmethod
    def get_provenance(self) -> str:
        """Return data provenance label."""
        pass


class MockNearExpiryDemandProvider(NearExpiryDemandProvider):
    """Simulated demand provider strictly for AI-03 POC testing.

    Generates realistic daily retail demand patterns incorporating weekend lifts
    and category base rates. Tagged strictly with 'MO_PHONG_KIEM_THU_AI03'.
    """

    def __init__(self, seed: int = 42):
        self.seed = seed
        self.category_base_demands = {
            "DM_BANH_KEO": 12.0,
            "DM_DO_UONG": 20.0,
            "DM_SUA": 15.0,
            "DM_BANH_MI": 18.0,
            "DM_THUC_PHAM": 10.0,
            "DM_DAU_AN": 4.0,
            "DM_GIA_VI": 5.0,
            "DM_GIA_DUNG": 2.0,
            "DM_GAO": 6.0,
        }

    def get_provenance(self) -> str:
        return cfg.DEMAND_PROVENANCE_TAG

    def get_7d_forecast(
        self, sku: str, current_date: date, category: Optional[str] = None
    ) -> Dict[date, float]:
        """Generate 7-day expected demand forecast."""
        base_mean = self.category_base_demands.get(category, 8.0)
        daily_dict: Dict[date, float] = {}

        for d in range(7):
            target_date = current_date + timedelta(days=d)
            is_weekend = target_date.weekday() in [5, 6]
            multiplier = 1.35 if is_weekend else 0.95

            sku_hash = sum(ord(c) for c in sku)
            day_rng = np.random.default_rng(self.seed + sku_hash + d * 17)
            val = max(0.0, round(float(day_rng.normal(base_mean * multiplier, base_mean * 0.15)), 1))
            daily_dict[target_date] = val

        return daily_dict


class AI01PricingAdapter(NearExpiryDemandProvider):
    """AI-03 adapter backed by the AI-01 LightGBM forecast envelope (ai01_demand_forecast.json)."""

    def __init__(self, reader=None, output_dir=None):
        from ai01_forecast_reader import AI01ForecastReader
        self.reader = reader or AI01ForecastReader(output_dir=output_dir)

    def get_provenance(self) -> str:
        return self.reader.provenance

    def unavailable_reason(self, sku: str, current_date: date) -> Optional[str]:
        """Lý do không có nhu cầu (dự báo cũ > 2 ngày — F-04, hàng mới…), None nếu có dự báo."""
        return self.reader.unavailable_reason(sku, current_date)

    def get_7d_forecast(
        self, sku: str, current_date: date, category: Optional[str] = None
    ) -> Dict[date, float]:
        return self.reader.daily_demands(sku, current_date, horizon_days=7)

    def get_forecast(self, sku: str, start_date: date, horizon_days: int = 21) -> Dict[date, float]:
        """S5: nhu cầu kỳ vọng tới 21 ngày (tồn chậm cần trung bình dài hơn 7 ngày)."""
        return self.reader.daily_demands(sku, start_date, horizon_days=horizon_days)

    def get_quantiles(self, sku: str, start_date: date, horizon_days: int = 21):
        """{ngày: (P50, P90)} — rỗng nếu AI-01 không có khoảng dự báo."""
        return self.reader.daily_quantiles(sku, start_date, horizon_days=horizon_days)
