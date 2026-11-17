"""Demand Forecast Provider interface and implementations for AI-02.

Strictly follows:
- Explicit labeling: 'MO_PHONG_KIEM_THU_AI02' for simulated testing.
- No direct usage of Ecuador Favorita model predictions on RETAILSMART store inventory.
- Extensible interface 'DemandForecastProvider' supporting future Vietnam-trained AI-01 model.
"""

from abc import ABC, abstractmethod
from datetime import date, timedelta
from typing import Dict, List, Optional
import numpy as np

from inventory.schemas import DemandForecast


class DemandForecastProvider(ABC):
    """Abstract interface for 7-day SKU-level demand forecasting."""

    @abstractmethod
    def get_forecast(self, sku: str, current_date: date) -> Optional[DemandForecast]:
        """Return 7-day demand forecast for given SKU starting at current_date."""
        pass

    @abstractmethod
    def get_provenance(self) -> str:
        """Return data provenance label."""
        pass


class MockDemandProvider(DemandForecastProvider):
    """Simulated demand provider strictly for AI-02 testing and validation.

    Generates realistic daily retail demand patterns (incorporating weekend lifts)
    calibrated by product category.
    Strictly tagged with provenance 'MO_PHONG_KIEM_THU_AI02'.
    """

    PROVENANCE_TAG = "MO_PHONG_KIEM_THU_AI02"

    def __init__(self, seed: int = 42):
        self.seed = seed
        self.rng = np.random.default_rng(seed)
        # Base daily demand expectations by category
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
        return self.PROVENANCE_TAG

    def get_forecast(
        self,
        sku: str,
        current_date: date,
        category: Optional[str] = None,
        base_mean: Optional[float] = None,
    ) -> DemandForecast:
        """Generate labeled 7-day forecast with weekend demand lift."""
        if base_mean is None:
            base_mean = self.category_base_demands.get(category, 8.0)

        daily_dict = {}
        for d in range(7):
            target_date = current_date + timedelta(days=d)
            # Weekend lift (Saturday=5, Sunday=6)
            is_weekend = target_date.weekday() in [5, 6]
            multiplier = 1.35 if is_weekend else 0.95

            # Poisson/normal variation with deterministic seed per SKU and date
            sku_hash = sum(ord(c) for c in sku)
            day_rng = np.random.default_rng(self.seed + sku_hash + d * 13)
            val = max(0.0, round(day_rng.normal(base_mean * multiplier, base_mean * 0.15), 1))
            daily_dict[target_date] = float(val)

        return DemandForecast(
            sku=sku,
            daily_demands=daily_dict,
            provenance=self.PROVENANCE_TAG,
        )


class AI01DemandAdapter(DemandForecastProvider):
    """AI-02 adapter backed by the AI-01 LightGBM forecast envelope (ai01_demand_forecast.json)."""

    def __init__(self, reader=None, output_dir=None):
        from ai01_forecast_reader import AI01ForecastReader
        self.reader = reader or AI01ForecastReader(output_dir=output_dir)

    def get_provenance(self) -> str:
        return self.reader.provenance

    def unavailable_reason(self, sku: str, current_date: date) -> Optional[str]:
        """Lý do không có nhu cầu (dự báo cũ > 2 ngày — F-04, hàng mới…), None nếu có dự báo."""
        return self.reader.unavailable_reason(sku, current_date)

    def get_forecast(
        self, sku: str, current_date: date, category: Optional[str] = None, base_mean: Optional[float] = None
    ) -> Optional[DemandForecast]:
        import inventory.config as cfg
        daily = self.reader.daily_demands(sku, current_date, horizon_days=cfg.FORECAST_DAYS)
        if not daily:
            return None  # -> INSUFFICIENT_DATA in stockout_analyzer
        # S4: có P50/P90 (AI-01 v4) → AI-02 cảnh báo theo xác suất hết hàng
        quantiles = self.reader.daily_quantiles(sku, current_date, horizon_days=cfg.FORECAST_DAYS)
        return DemandForecast(sku=sku, daily_demands=daily, provenance=self.get_provenance(), daily_quantiles=quantiles)

