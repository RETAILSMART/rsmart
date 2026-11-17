"""Đặc trưng dự báo nhu cầu AI-01 — bộ v4 (Phase 6 · S3, chủ dự án chốt 17/11/2026).

- Dự báo đa bước 1..21 ngày (AI-04 cần thời gian giao hàng + chu kỳ đặt).
- KHÔNG dùng mã hàng làm đặc trưng (v3 "nhớ" mức bán của từng mã trong dữ liệu mô phỏng → dự báo sai hẳn trên hóa đơn
  thật): mô hình học từ lịch sử bán gần đây của chính mặt hàng, nhóm hàng CẤP 1, đơn vị, tỷ lệ giá, lịch và KM.
- Ranh giới thông tin nghiêm (INV-10): tại gốc T chỉ dùng doanh số / thời tiết / giá ≤ T. Độ trễ cùng thứ của ngày mục
  tiêu T+h luôn ≤ T: y(T + h − 7·k), k = ⌈h/7⌉ (h ≤ 7 giống v3). Được dùng cho ngày tương lai: lịch, ngày lễ, âm lịch,
  ngày lương, KM ĐÃ LÊN LỊCH trước T (`promo_schedule`: chỉ KM tạo ≤ T).
- `verify_leakage_immunity` sửa doanh số / thời tiết / giá sau T thành giá trị cực đoan rồi kiểm tra đặc trưng không đổi.
"""

from __future__ import annotations

import math
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

import numpy as np
import pandas as pd

from vn_lunar import calendar_features

FEATURE_SET = "v4"
HORIZON_MAX = 21

FEATURE_COLUMNS = [
    # Lịch của ngày mục tiêu (biết trước)
    "horizon",
    "day_of_week",
    "is_weekend",
    "month",
    "day_of_month",
    "is_holiday",
    "on_promotion",
    "lunar_day",
    "lunar_month",
    "is_mung1_ram",
    "days_to_tet",
    "is_payday",
    # Cùng thứ các tuần trước (luôn ≤ T)
    "lag_same_dow_w1",
    "lag_same_dow_w2",
    "lag_same_dow_w3",
    "lag_same_dow_w4",
    # Thống kê trượt tại gốc T
    "sales_origin",
    "sales_mean_7d_origin",
    "sales_mean_14d_origin",
    "sales_mean_28d_origin",
    "sales_std_7d_origin",
    "sales_zero_ratio_14d_origin",
    # Thời tiết QUÁ KHỨ tại T (dự báo thời tiết: để sau — chủ dự án chốt 17/11/2026)
    "temp_mean_7d_origin",
    "rain_sum_7d_origin",
    # Danh mục (không có mã hàng)
    "cat_idx",
    "unit_idx",
    "price_ratio_28d",
]
CATEGORICAL_FEATURES = ["cat_idx", "unit_idx", "day_of_week", "month", "horizon"]

ENCODER_VERSION = 2
HOLIDAYS_CSV = Path(__file__).resolve().parent.parent / "data" / "processed" / "vietnam_holidays.csv"

# (ngày bắt đầu, ngày kết thúc, ngày tạo, tập mã hàng) — ngày nghiệp vụ giờ VN
PromoWindow = Tuple[date, date, date, frozenset]


def group_column(df: pd.DataFrame) -> str:
    """Nhóm hàng cấp 1 nếu khung dữ liệu có (rsmart_training_data / rsmart_sales_history thêm), ngược lại nhóm lá."""
    return "category_l1" if "category_l1" in df.columns else "category_id"


def build_sku_encoder(meta_df: pd.DataFrame) -> Dict[str, Any]:
    """Bảng mã nhóm hàng / đơn vị cố định lúc huấn luyện (lưu trong artifact). Nhóm / đơn vị lạ → chỉ số mới (LightGBM
    xếp vào nhánh "khác"); không còn bảng mã SKU nên thêm/bớt mặt hàng không ảnh hưởng mặt hàng khác (F-03)."""
    col = group_column(meta_df)
    return {
        "version": ENCODER_VERSION,
        "group_column": col,
        "cat_to_idx": {c: i for i, c in enumerate(sorted(meta_df[col].astype(str).unique()))},
        "unit_to_idx": {u: i for i, u in enumerate(sorted(meta_df["unit_id"].astype(str).unique()))},
    }


@lru_cache(maxsize=4)
def load_holiday_calendar(path: Path = HOLIDAYS_CSV) -> Dict[pd.Timestamp, int]:
    if not path.exists():
        return {}
    hol = pd.read_csv(path, usecols=["date", "is_holiday"])
    return dict(zip(pd.to_datetime(hol["date"]), hol["is_holiday"].astype(int)))


@lru_cache(maxsize=8192)
def _calendar(d: date) -> Tuple[int, int, int, int, int]:
    c = calendar_features(d)
    return c["lunar_day"], c["lunar_month"], c["is_mung1_ram"], c["days_to_tet"], c["is_payday"]


class RetailsmartFeaturePipeline:
    """Trích đặc trưng theo gốc T, vector hóa theo mặt hàng.

    `encoder=None` → huấn luyện (dựng bảng mã). `encoder=dict` → dự báo (dùng bảng mã của model).
    `promo_schedule` (lịch KM của DB) → cờ KM ngày mục tiêu = có KM tạo ≤ T phủ ngày đó; không có → dùng cột
    `on_promotion` của dữ liệu (bộ mô phỏng: KM coi như đã lên lịch trước), ngoài phạm vi dữ liệu = 0.
    """

    def __init__(
        self,
        raw_df: pd.DataFrame,
        encoder: Optional[Dict[str, Any]] = None,
        holidays: Optional[Dict[pd.Timestamp, int]] = None,
        promo_schedule: Optional[Sequence[PromoWindow]] = None,
    ):
        self.df = raw_df.copy()
        self.df["date"] = pd.to_datetime(self.df["date"])
        col = group_column(self.df)
        meta_df = self.df.sort_values("date").drop_duplicates("sku", keep="last").set_index("sku")
        if encoder is None:
            encoder = build_sku_encoder(meta_df)
        if encoder.get("version") != ENCODER_VERSION:
            raise RuntimeError(
                "Model không có bảng mã nhóm hàng / đơn vị của bộ đặc trưng v4 — huấn luyện lại: python ai/src/retailsmart_train.py"
            )
        self.encoder = encoder
        self.unknown_skus: List[str] = []  # v4 không còn mã hàng "lạ" với mô hình
        self.skus = sorted(meta_df.index.tolist())
        cat_map, unit_map = encoder["cat_to_idx"], encoder["unit_to_idx"]
        self.cat_indices = np.array([cat_map.get(str(meta_df.loc[s, col]), len(cat_map)) for s in self.skus], dtype=np.int32)
        self.unit_indices = np.array([unit_map.get(str(meta_df.loc[s, "unit_id"]), len(unit_map)) for s in self.skus], dtype=np.int32)
        self.sku_metadata = meta_df[["category_id", "unit_id", "price_vnd"]].copy()
        self.holidays = holidays if holidays is not None else load_holiday_calendar()
        self.promo_schedule = list(promo_schedule) if promo_schedule is not None else None
        self._build_matrices()

    def _build_matrices(self) -> None:
        self.sales_pivot = self.df.pivot(index="date", columns="sku", values="sales_units").reindex(columns=self.skus)
        self.promo_pivot = self.df.pivot(index="date", columns="sku", values="on_promotion").reindex(columns=self.skus)
        self.price_pivot = (
            self.df.pivot(index="date", columns="sku", values="price_vnd").reindex(columns=self.skus).astype(float)
        )
        date_group = self.df.drop_duplicates("date").set_index("date").sort_index()
        self.holiday_series = date_group["is_holiday"]
        self.temp_series = date_group["temperature"]
        self.rain_series = date_group["rainfall"]
        self._sku_pos = {s: i for i, s in enumerate(self.skus)}

    def _promo_for(self, target: pd.Timestamp, origin: pd.Timestamp) -> np.ndarray:
        n = len(self.skus)
        if self.promo_schedule is not None:
            out = np.zeros(n, dtype=np.float32)
            t, o = target.date(), origin.date()
            for start, end, created, skus in self.promo_schedule:
                if start <= t <= end and created <= o:
                    for s in skus:
                        i = self._sku_pos.get(s)
                        if i is not None:
                            out[i] = 1.0
            return out
        if target in self.promo_pivot.index:
            return np.nan_to_num(self.promo_pivot.loc[target].values.astype(np.float32))
        return np.zeros(n, dtype=np.float32)

    def extract_features_for_origin(
        self,
        origin_date: pd.Timestamp,
        horizon_days: int = HORIZON_MAX,
        include_target: bool = True,
    ) -> pd.DataFrame:
        """Đặc trưng cho h = 1..horizon_days tại gốc T — chỉ dữ liệu bán / thời tiết / giá ≤ T."""
        origin = pd.Timestamp(origin_date)
        if origin not in self.sales_pivot.index:
            raise ValueError(f"Origin date {origin} not present in dataset.")
        n = len(self.skus)
        sp = self.sales_pivot
        s_orig = sp.loc[origin].values.astype(np.float32)
        w7, w14, w28 = (sp.loc[origin - pd.Timedelta(days=d - 1):origin] for d in (7, 14, 28))
        m7 = w7.mean(axis=0).values.astype(np.float32)
        m14 = w14.mean(axis=0).values.astype(np.float32)
        m28 = w28.mean(axis=0).values.astype(np.float32)
        std7 = w7.std(axis=0).fillna(0).values.astype(np.float32)
        z14 = ((w14 == 0).sum(axis=0) / w14.count(axis=0).replace(0, np.nan)).values.astype(np.float32)
        pp = self.price_pivot
        p28 = pp.loc[origin - pd.Timedelta(days=27):origin].mean(axis=0)
        ratio = (pp.loc[origin] / p28).replace([np.inf, -np.inf], np.nan).fillna(1.0).values.astype(np.float32)
        w7_start = origin - pd.Timedelta(days=6)
        temp_m7 = float(self.temp_series.loc[w7_start:origin].mean())
        rain_s7 = float(self.rain_series.loc[w7_start:origin].sum(min_count=1))

        frames = []
        for h in range(1, horizon_days + 1):
            target = origin + pd.Timedelta(days=h)
            dow = target.weekday()
            k = math.ceil(h / 7)
            lags = []
            for j, fallback in zip(range(4), (m7, m14, m28, m28)):
                d = target - pd.Timedelta(days=7 * (k + j))
                lags.append(sp.loc[d].values.astype(np.float32) if d in sp.index else fallback)
            if target in self.holiday_series.index:
                is_hol = int(self.holiday_series.loc[target])
            else:
                is_hol = int(self.holidays.get(target, 0))
            lunar_day, lunar_month, mung1_ram, to_tet, payday = _calendar(target.date())
            row: Dict[str, Any] = {
                "origin_date": origin.strftime("%Y-%m-%d"),
                "target_date": target.strftime("%Y-%m-%d"),
                "sku": self.skus,
                "horizon": h,
                "day_of_week": dow,
                "is_weekend": int(dow >= 5),
                "month": target.month,
                "day_of_month": target.day,
                "is_holiday": is_hol,
                "on_promotion": self._promo_for(target, origin),
                "lunar_day": lunar_day,
                "lunar_month": lunar_month,
                "is_mung1_ram": mung1_ram,
                "days_to_tet": to_tet,
                "is_payday": payday,
                "lag_same_dow_w1": lags[0],
                "lag_same_dow_w2": lags[1],
                "lag_same_dow_w3": lags[2],
                "lag_same_dow_w4": lags[3],
                "sales_origin": s_orig,
                "sales_mean_7d_origin": m7,
                "sales_mean_14d_origin": m14,
                "sales_mean_28d_origin": m28,
                "sales_std_7d_origin": std7,
                "sales_zero_ratio_14d_origin": z14,
                "temp_mean_7d_origin": temp_m7,
                "rain_sum_7d_origin": rain_s7,
                "cat_idx": self.cat_indices,
                "unit_idx": self.unit_indices,
                "price_ratio_28d": ratio,
            }
            if include_target:
                row["target_sales"] = (
                    sp.loc[target].values.astype(np.float32) if target in sp.index else np.full(n, np.nan, dtype=np.float32)
                )
            frames.append(pd.DataFrame(row))
        return pd.concat(frames, ignore_index=True)

    def extract_features_for_multiple_origins(
        self, origins: List[pd.Timestamp], horizon_days: int = HORIZON_MAX, include_target: bool = True
    ) -> pd.DataFrame:
        return pd.concat(
            [self.extract_features_for_origin(o, horizon_days, include_target) for o in origins], ignore_index=True
        )


def verify_leakage_immunity(
    raw_df: pd.DataFrame, origin_date: str = "2026-06-30", horizon_days: int = HORIZON_MAX
) -> Tuple[bool, str]:
    """Sửa doanh số, thời tiết, giá SAU gốc T thành giá trị cực đoan → mọi đặc trưng tại T phải giữ nguyên.

    (Cờ KM ngày mục tiêu là thông tin đã lên lịch — được phép, không nằm trong phép thử.)
    """
    origin = pd.Timestamp(origin_date)
    base = RetailsmartFeaturePipeline(raw_df)
    mutated = raw_df.copy()
    mutated["date"] = pd.to_datetime(mutated["date"])
    future = mutated["date"] > origin
    mutated.loc[future, "sales_units"] = 99_999.0
    mutated.loc[future, "temperature"] = -50.0
    mutated.loc[future, "rainfall"] = 1_000.0
    mutated.loc[future, "price_vnd"] = 1
    after = RetailsmartFeaturePipeline(mutated, encoder=base.encoder)
    f1 = base.extract_features_for_origin(origin, horizon_days, include_target=False)
    f2 = after.extract_features_for_origin(origin, horizon_days, include_target=False)
    cols = [c for c in FEATURE_COLUMNS if c != "on_promotion"]
    a, b = f1[cols].to_numpy(dtype=float), f2[cols].to_numpy(dtype=float)
    same = np.allclose(np.nan_to_num(a, nan=-7.0), np.nan_to_num(b, nan=-7.0), atol=1e-6)
    if not same:
        diff = [c for c in cols if not np.allclose(np.nan_to_num(f1[c].to_numpy(float), nan=-7.0),
                                                   np.nan_to_num(f2[c].to_numpy(float), nan=-7.0), atol=1e-6)]
        return False, f"Rò rỉ dữ liệu tương lai ở đặc trưng: {diff}"
    return True, f"Không rò rỉ: {len(cols)} đặc trưng × {horizon_days} bước giữ nguyên khi đổi dữ liệu sau {origin.date()}."
