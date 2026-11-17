"""Đọc envelope AI-01 thành nhu cầu theo ngày cho AI-02/03/04 — LUẬT NGHIÊM về độ mới dữ liệu (sửa F-04).

Chủ dự án chốt 15/11/2026: không có chế độ demo dời ngày. Quy tắc:
1. Dự báo cũ: ngày bắt đầu đánh giá − dataAsOf (ngày bán cuối cùng AI-01 đã thấy) > MAX_FORECAST_GAP_DAYS (2)
   → KHÔNG trả nhu cầu; module gọi phải trả INSUFFICIENT_DATA kèm lý do (`unavailable_reason`).
   Trước đây dự báo tuần 01–07/09 được "ánh xạ theo thứ" để dùng cho tháng 11 mà không báo.
2. Dữ liệu đủ mới:
   - Ngày có trong dự báo → dùng đúng giá trị.
   - Ngày ngoài khoảng dự báo (AI-01 v4 dự báo 21 ngày từ ngày sau dataAsOf; ngày đánh giá trễ 1–2 ngày thì 1–2 ngày
     cuối của cửa sổ 21 ngày nằm ngoài) → mẫu hình tuần của chính lần dự báo đó, đếm vào `profile_extended_days`.
3. SKU không có trong dự báo (hàng mới, cold-start — F-03) → không có nhu cầu, lý do riêng.
4. Lịch sử bán thật chưa đủ 28 ngày (Phase 6 · S2, chủ dự án chốt 17/11/2026) → không có nhu cầu, nêu số ngày đã có.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Dict, Optional, Set, Tuple

from ai_output_contract import read_envelope

AI01_PROVENANCE_PREFIX = "AI01_LGBM"
MAX_FORECAST_GAP_DAYS = 2


class AI01ForecastReader:
    def __init__(self, envelope: Optional[dict] = None, output_dir: Optional[Path] = None,
                 max_gap_days: int = MAX_FORECAST_GAP_DAYS):
        envelope = envelope if envelope is not None else read_envelope("AI-01", output_dir)
        if envelope is None:
            raise FileNotFoundError(
                "Chưa có output AI-01 (ai01_demand_forecast.json). "
                "Chạy: python ai/src/retailsmart_forecast_inference.py"
            )
        self.envelope = envelope
        self.model_version = envelope.get("modelVersion", "unknown")
        self.max_gap_days = max_gap_days
        self.data_as_of: Optional[date] = (
            date.fromisoformat(envelope["dataAsOf"][:10]) if envelope.get("dataAsOf") else None
        )
        summary = envelope.get("summary") or {}
        self.cold_start_skus: Set[str] = set(summary.get("coldStartSkus") or [])
        self.insufficient_history: Dict[str, int] = dict(summary.get("insufficientHistoryDays") or {})
        self.min_history_days: int = int((summary.get("salesHistory") or {}).get("minHistoryDays") or 28)
        self.censored_history: Set[str] = set(summary.get("censoredHistorySkus") or [])
        self._by_sku_date: Dict[str, Dict[date, float]] = defaultdict(dict)
        self._by_sku_weekday: Dict[str, Dict[int, float]] = defaultdict(dict)
        self._q_by_sku_date: Dict[str, Dict[date, Tuple[Optional[float], Optional[float]]]] = defaultdict(dict)
        for rec in envelope["records"]:
            d = date.fromisoformat(rec["forecastDate"])
            val = float(rec["expectedUnits"])
            self._by_sku_date[rec["sku"]][d] = val
            self._by_sku_weekday[rec["sku"]][d.weekday()] = val
            if rec.get("p90") is not None:  # envelope ≥ 1.3 (S3): khoảng dự báo conformal
                self._q_by_sku_date[rec["sku"]][d] = (rec.get("p50"), rec.get("p90"))
        self.profile_extended_days = 0
        self.stale_requests = 0

    # Tương thích tên cũ (export_ai_outputs đọc để ghi cảnh báo)
    @property
    def weekday_aligned_days(self) -> int:
        return self.profile_extended_days

    @weekday_aligned_days.setter
    def weekday_aligned_days(self, value: int) -> None:
        self.profile_extended_days = value
        self.stale_requests = 0

    @property
    def provenance(self) -> str:
        return f"{AI01_PROVENANCE_PREFIX}:{self.model_version}:{self.envelope.get('provenance', 'UNKNOWN')}"

    def gap_days(self, start_date: date) -> Optional[int]:
        return None if self.data_as_of is None else (start_date - self.data_as_of).days

    def is_stale(self, start_date: date) -> bool:
        gap = self.gap_days(start_date)
        return gap is None or gap > self.max_gap_days

    def has_sku(self, sku: str) -> bool:
        return sku in self._by_sku_date

    def unavailable_reason(self, sku: str, start_date: date) -> Optional[str]:
        """Lý do không có nhu cầu cho SKU tại ngày đánh giá (None = có dự báo dùng được)."""
        if self.is_stale(start_date):
            asof = self.data_as_of.isoformat() if self.data_as_of else "không rõ"
            return (
                f"Dự báo AI-01 dựa trên dữ liệu bán tới {asof}, cũ {self.gap_days(start_date)} ngày so với ngày đánh giá "
                f"(tối đa {self.max_gap_days} ngày) — chưa đủ dữ liệu bán gần đây để tính (F-04)."
            )
        if sku in self.insufficient_history:
            return (
                f"Mới có {self.insufficient_history[sku]} ngày lịch sử bán thật (cần ≥ {self.min_history_days} ngày) — "
                "AI-01 chưa dự báo."
            )
        if sku in self.censored_history:
            return "Mặt hàng gần như hết hàng suốt 28 ngày qua — không đo được nhu cầu, AI-01 chưa dự báo."
        if sku in self.cold_start_skus:
            return "Hàng mới chưa có lịch sử bán (cold-start) — AI-01 chưa dự báo được."
        if not self.has_sku(sku):
            return "SKU không có trong dự báo AI-01."
        return None

    def daily_quantiles(
        self, sku: str, start_date: date, horizon_days: int = 7
    ) -> Dict[date, Tuple[Optional[float], Optional[float]]]:
        """{ngày: (P50, P90)} trong khoảng có dự báo (S4 — AI-02 / AI-04); rỗng nếu dự báo cũ / không có khoảng."""
        if self.is_stale(start_date):
            return {}
        q = self._q_by_sku_date.get(sku) or {}
        out = {}
        for i in range(horizon_days):
            d = start_date + timedelta(days=i)
            if d in q:
                out[d] = q[d]
        return out

    def daily_demands(self, sku: str, start_date: date, horizon_days: int = 7) -> Dict[date, float]:
        """{ngày: nhu cầu kỳ vọng} cho start_date .. start_date + horizon_days − 1; rỗng nếu dự báo cũ / không có SKU."""
        if self.is_stale(start_date):
            self.stale_requests += 1
            return {}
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
                self.profile_extended_days += 1
        return out
