"""Shared reader that turns the AI-01 envelope into daily demand maps for AI-02/03/04.

Date alignment rules:
1. If the requested date exists in the AI-01 forecast -> use it exactly.
2. Otherwise (forecast older than the evaluation date, or horizon > 7 days)
   -> use the AI-01 value for the same weekday (weekly profile). Such values
   are counted as "aligned by weekday" so callers can surface a warning.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Dict, Optional

from ai_output_contract import read_envelope

AI01_PROVENANCE_PREFIX = "AI01_LGBM"


class AI01ForecastReader:
    def __init__(self, envelope: Optional[dict] = None, output_dir: Optional[Path] = None):
        envelope = envelope if envelope is not None else read_envelope("AI-01", output_dir)
        if envelope is None:
            raise FileNotFoundError(
                "Chưa có output AI-01 (ai01_demand_forecast.json). "
                "Chạy: python ai/src/retailsmart_forecast_inference.py"
            )
        self.envelope = envelope
        self.model_version = envelope.get("modelVersion", "unknown")
        self._by_sku_date: Dict[str, Dict[date, float]] = defaultdict(dict)
        self._by_sku_weekday: Dict[str, Dict[int, float]] = defaultdict(dict)
        for rec in envelope["records"]:
            d = date.fromisoformat(rec["forecastDate"])
            val = float(rec["expectedUnits"])
            self._by_sku_date[rec["sku"]][d] = val
            self._by_sku_weekday[rec["sku"]][d.weekday()] = val
        self.weekday_aligned_days = 0

    @property
    def provenance(self) -> str:
        return f"{AI01_PROVENANCE_PREFIX}:{self.model_version}:{self.envelope.get('provenance', 'UNKNOWN')}"

    def has_sku(self, sku: str) -> bool:
        return sku in self._by_sku_date

    def daily_demands(self, sku: str, start_date: date, horizon_days: int = 7) -> Dict[date, float]:
        """Return {date: expected units} for start_date .. start_date + horizon_days - 1 (empty if SKU unknown)."""
        exact = self._by_sku_date.get(sku)
        weekly = self._by_sku_weekday.get(sku)
        if not exact or not weekly or len(weekly) < 7:
            return {}
        out: Dict[date, float] = {}
        for i in range(horizon_days):
            d = start_date + timedelta(days=i)
            if d in exact:
                out[d] = exact[d]
            else:
                out[d] = weekly[d.weekday()]
                self.weekday_aligned_days += 1
        return out
