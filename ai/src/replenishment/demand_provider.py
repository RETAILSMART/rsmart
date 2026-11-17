"""Demand forecasting provider interface and mock implementation for AI-04.

Strictly follows:
- Explicit labeling: 'MO_PHONG_KIEM_THU_AI04' for simulated replenishment demands.
- Zero reliance on Ecuador Favorita model predictions.
- Supports deterministic reproducible testing via fixed random seed.
"""

from abc import ABC, abstractmethod
from datetime import date, timedelta
from typing import Dict, Optional
import numpy as np

import replenishment.config as cfg


class ReplenishmentDemandProvider(ABC):
    """Abstract interface for daily SKU demand forecasting in replenishment planning."""

    @abstractmethod
    def get_forecast(
        self,
        sku: str,
        start_date: date,
        horizon_days: int = cfg.MAX_SIMULATION_DAYS,
        category: Optional[str] = None,
    ) -> Dict[date, float]:
        """Return mapping of date -> expected daily demand for given horizon."""
        pass

    @abstractmethod
    def get_provenance(self) -> str:
        """Return data provenance label."""
        pass


class MockReplenishmentDemandProvider(ReplenishmentDemandProvider):
    """Simulated demand provider strictly for AI-04 POC replenishment testing.

    Generates realistic daily retail demand patterns incorporating weekend lifts
    and category base rates. Tagged strictly with 'MO_PHONG_KIEM_THU_AI04'.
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
            "DM_HOA_PHAM": 5.0,
        }

    def get_provenance(self) -> str:
        return cfg.DEMAND_PROVENANCE_TAG

    def get_forecast(
        self,
        sku: str,
        start_date: date,
        horizon_days: int = cfg.MAX_SIMULATION_DAYS,
        category: Optional[str] = None,
    ) -> Dict[date, float]:
        """Generate expected daily demands for up to horizon_days."""
        base_mean = self.category_base_demands.get(category, 8.0)
        daily_dict: Dict[date, float] = {}

        for d in range(horizon_days):
            target_date = start_date + timedelta(days=d)
            is_weekend = target_date.weekday() in [5, 6]
            multiplier = 1.35 if is_weekend else 0.95

            sku_hash = sum(ord(c) for c in sku)
            day_rng = np.random.default_rng(self.seed + sku_hash + d * 19)
            val = max(0.0, round(float(day_rng.normal(base_mean * multiplier, base_mean * 0.15)), 1))
            daily_dict[target_date] = val

        return daily_dict


class AI01ReplenishmentAdapter(ReplenishmentDemandProvider):
    """AI-04 adapter backed by the AI-01 forecast envelope (v4: 21 ngày + P50/P90 → chính sách phân vị, S4).

    Ngày ngoài khoảng dự báo dùng mẫu hình tuần của lần dự báo đó (đếm ở reader.profile_extended_days).
    """

    def __init__(self, reader=None, output_dir=None):
        from ai01_forecast_reader import AI01ForecastReader
        self.reader = reader or AI01ForecastReader(output_dir=output_dir)

    def get_provenance(self) -> str:
        return self.reader.provenance

    def unavailable_reason(self, sku: str, current_date: date) -> Optional[str]:
        """Lý do không có nhu cầu (dự báo cũ > 2 ngày — F-04, hàng mới…), None nếu có dự báo."""
        return self.reader.unavailable_reason(sku, current_date)

    def get_forecast(
        self,
        sku: str,
        start_date: date,
        horizon_days: int = cfg.MAX_SIMULATION_DAYS,
        category: Optional[str] = None,
    ) -> Dict[date, float]:
        return self.reader.daily_demands(sku, start_date, horizon_days=horizon_days)

    def get_quantiles(self, sku: str, start_date: date, horizon_days: int = cfg.MAX_SIMULATION_DAYS):
        """{ngày: (P50, P90)} — rỗng nếu AI-01 không có khoảng dự báo (khi đó AI-04 dùng chính sách cũ)."""
        return self.reader.daily_quantiles(sku, start_date, horizon_days=horizon_days)
