"""Feature Engineering module for RETAILSMART SKU Demand Forecasting.

Implements:
1. Matrix-accelerated, origin-based feature extraction.
2. Strict information boundary: At forecast origin T, features use ONLY data known at or before T.
3. No future-sales lookahead, no future-weather lookahead.
4. Weekly seasonal lags (T + h - 7, T + h - 14, T + h - 21, T + h - 28).
5. Pre-scheduled calendar and promotion features for target date T + h.
6. Formal Leakage Immunity verifier.
"""

from typing import List, Tuple, Dict, Any, Optional
import pandas as pd
import numpy as np


FEATURE_COLUMNS = [
    # Forecast Horizon & Target Calendar (Known future schedule)
    "horizon",
    "day_of_week",
    "is_weekend",
    "month",
    "day_of_month",
    "is_holiday",
    "on_promotion",

    # Same Weekday Historical Lags (strictly <= origin T)
    "lag_same_dow_w1",  # y(T + h - 7) <= y(T)
    "lag_same_dow_w2",  # y(T + h - 14) <= y(T - 7)
    "lag_same_dow_w3",  # y(T + h - 21)
    "lag_same_dow_w4",  # y(T + h - 28)

    # Rolling Sales Statistics known at Origin T
    "sales_origin",             # y(T)
    "sales_mean_7d_origin",     # mean(T-6 .. T)
    "sales_mean_14d_origin",    # mean(T-13 .. T)
    "sales_mean_28d_origin",    # mean(T-27 .. T)
    "sales_std_7d_origin",      # std(T-6 .. T)
    "sales_zero_ratio_14d_origin",  # zero ratio(T-13 .. T)

    # Historical Weather known at Origin T (Strictly no future weather leakage)
    "temp_mean_7d_origin",
    "rain_sum_7d_origin",

    # SKU Catalog Metadata
    "sku_idx",
    "cat_idx",
    "unit_idx",
    "price_vnd",
]


ENCODER_VERSION = 1


def build_sku_encoder(meta_df: pd.DataFrame) -> Dict[str, Any]:
    """Bảng mã cố định lúc huấn luyện (F-03): SKU/nhóm/đơn vị → chỉ số, kèm nhóm & đơn vị của từng SKU lúc học.

    Lưu trong artifact model. Inference dùng LẠI bảng này — thêm/bớt SKU không làm lệch chỉ số SKU khác;
    SKU chưa có trong bảng là cold-start (không được dự báo bằng chỉ số của SKU khác).
    """
    skus = sorted(meta_df.index.tolist())
    cats = sorted(meta_df["category_id"].unique().tolist())
    units = sorted(meta_df["unit_id"].unique().tolist())
    return {
        "version": ENCODER_VERSION,
        "sku_to_idx": {s: i for i, s in enumerate(skus)},
        "cat_to_idx": {c: i for i, c in enumerate(cats)},
        "unit_to_idx": {u: i for i, u in enumerate(units)},
        "sku_category": {s: str(meta_df.loc[s, "category_id"]) for s in skus},
        "sku_unit": {s: str(meta_df.loc[s, "unit_id"]) for s in skus},
    }


class RetailsmartFeaturePipeline:
    """Vectorized, origin-based feature engineering pipeline (SKU-level).

    `encoder=None`  → huấn luyện: dựng bảng mã từ dữ liệu (self.encoder, lưu vào model).
    `encoder=dict`  → inference: dùng bảng mã của model; SKU lạ bị loại khỏi ma trận và liệt kê ở `unknown_skus`.
    """

    def __init__(self, raw_df: pd.DataFrame, encoder: Optional[Dict[str, Any]] = None):
        self.df = raw_df.copy()
        self.df["date"] = pd.to_datetime(self.df["date"])

        meta_df = self.df.drop_duplicates("sku").set_index("sku")
        if encoder is None:
            encoder = build_sku_encoder(meta_df)
            self.unknown_skus: List[str] = []
        else:
            known = set(encoder["sku_to_idx"])
            self.unknown_skus = sorted(set(meta_df.index) - known)
            if self.unknown_skus:
                self.df = self.df[self.df["sku"].isin(known)]
                meta_df = meta_df.loc[sorted(set(meta_df.index) & known)]
        self.encoder = encoder

        # SKU order of the matrices (subset of the encoder, sorted); indices come from the encoder
        self.skus = sorted(meta_df.index.tolist())
        self.sku_to_idx = encoder["sku_to_idx"]
        self.cat_to_idx = encoder["cat_to_idx"]
        self.unit_to_idx = encoder["unit_to_idx"]
        self.categories = sorted(self.cat_to_idx, key=self.cat_to_idx.get)
        self.units = sorted(self.unit_to_idx, key=self.unit_to_idx.get)

        # Static vectors aligned by self.skus order — category/unit AS LEARNED (encoder), price from current data
        self.sku_indices = np.array([self.sku_to_idx[s] for s in self.skus], dtype=np.int32)
        self.cat_indices = np.array([self.cat_to_idx[encoder["sku_category"][s]] for s in self.skus], dtype=np.int32)
        self.unit_indices = np.array([self.unit_to_idx[encoder["sku_unit"][s]] for s in self.skus], dtype=np.int32)
        self.prices = np.array([meta_df.loc[s, "price_vnd"] for s in self.skus], dtype=np.float32)
        self.sku_metadata = meta_df[["category_id", "unit_id", "price_vnd"]].copy()

        # Build fast lookup matrices
        self._build_matrices()

    def _build_matrices(self):
        """Construct fast matrix representations indexed by date."""
        self.sales_pivot = self.df.pivot(index="date", columns="sku", values="sales_units")[self.skus]
        self.promo_pivot = self.df.pivot(index="date", columns="sku", values="on_promotion")[self.skus]

        date_group = self.df.drop_duplicates("date").set_index("date")
        self.holiday_series = date_group["is_holiday"]
        self.temp_series = date_group["temperature"]
        self.rain_series = date_group["rainfall"]

    def extract_features_for_origin(
        self,
        origin_date: pd.Timestamp,
        horizon_days: int = 7,
        include_target: bool = True
    ) -> pd.DataFrame:
        """Extract multi-horizon features strictly based on knowledge available at origin_date (T).

        Features for horizons h = 1..7:
        - Target date is T + h.
        - Historical sales features use ONLY dates <= T.
        - Future sales T+1..T+7 are NEVER touched.
        - Future weather is NEVER used.
        """
        origin_date = pd.Timestamp(origin_date)
        if origin_date not in self.sales_pivot.index:
            raise ValueError(f"Origin date {origin_date} not present in dataset.")

        n_skus = len(self.skus)

        # 1. Rolling statistics at Origin T (shape: n_skus)
        s_orig = self.sales_pivot.loc[origin_date].values.astype(np.float32)

        w7_start = origin_date - pd.Timedelta(days=6)
        w14_start = origin_date - pd.Timedelta(days=13)
        w28_start = origin_date - pd.Timedelta(days=27)

        m7 = self.sales_pivot.loc[w7_start:origin_date].mean(axis=0).values.astype(np.float32)
        m14 = self.sales_pivot.loc[w14_start:origin_date].mean(axis=0).values.astype(np.float32)
        m28 = self.sales_pivot.loc[w28_start:origin_date].mean(axis=0).values.astype(np.float32)
        std7 = self.sales_pivot.loc[w7_start:origin_date].std(axis=0).fillna(0).values.astype(np.float32)
        z14 = (self.sales_pivot.loc[w14_start:origin_date] == 0).mean(axis=0).values.astype(np.float32)

        # 2. Historical Weather at Origin T
        temp_m7 = float(self.temp_series.loc[w7_start:origin_date].mean())
        rain_s7 = float(self.rain_series.loc[w7_start:origin_date].sum())

        horizon_dfs = []
        for h in range(1, horizon_days + 1):
            target_date = origin_date + pd.Timedelta(days=h)

            # Target calendar features (pre-known schedule)
            dow = target_date.weekday()
            is_wknd = 1 if dow in [5, 6] else 0
            month = target_date.month
            day = target_date.day
            is_hol = int(self.holiday_series.loc[target_date]) if target_date in self.holiday_series.index else 0
            on_promo = self.promo_pivot.loc[target_date].values.astype(np.float32) if target_date in self.promo_pivot.index else np.zeros(n_skus, dtype=np.float32)

            # Weekly seasonal lags relative to target_date (strictly <= origin T)
            d_w1 = target_date - pd.Timedelta(days=7)
            d_w2 = target_date - pd.Timedelta(days=14)
            d_w3 = target_date - pd.Timedelta(days=21)
            d_w4 = target_date - pd.Timedelta(days=28)

            lag_w1 = self.sales_pivot.loc[d_w1].values.astype(np.float32) if d_w1 in self.sales_pivot.index else m7
            lag_w2 = self.sales_pivot.loc[d_w2].values.astype(np.float32) if d_w2 in self.sales_pivot.index else m14
            lag_w3 = self.sales_pivot.loc[d_w3].values.astype(np.float32) if d_w3 in self.sales_pivot.index else m28
            lag_w4 = self.sales_pivot.loc[d_w4].values.astype(np.float32) if d_w4 in self.sales_pivot.index else m28

            h_dict = {
                "origin_date": origin_date.strftime("%Y-%m-%d"),
                "target_date": target_date.strftime("%Y-%m-%d"),
                "sku": self.skus,
                "horizon": h,
                "day_of_week": dow,
                "is_weekend": is_wknd,
                "month": month,
                "day_of_month": day,
                "is_holiday": is_hol,
                "on_promotion": on_promo,
                "lag_same_dow_w1": lag_w1,
                "lag_same_dow_w2": lag_w2,
                "lag_same_dow_w3": lag_w3,
                "lag_same_dow_w4": lag_w4,
                "sales_origin": s_orig,
                "sales_mean_7d_origin": m7,
                "sales_mean_14d_origin": m14,
                "sales_mean_28d_origin": m28,
                "sales_std_7d_origin": std7,
                "sales_zero_ratio_14d_origin": z14,
                "temp_mean_7d_origin": temp_m7,
                "rain_sum_7d_origin": rain_s7,
                "sku_idx": self.sku_indices,
                "cat_idx": self.cat_indices,
                "unit_idx": self.unit_indices,
                "price_vnd": self.prices,
            }

            if include_target:
                if target_date in self.sales_pivot.index:
                    h_dict["target_sales"] = self.sales_pivot.loc[target_date].values.astype(np.float32)
                else:
                    h_dict["target_sales"] = np.full(n_skus, np.nan, dtype=np.float32)

            horizon_dfs.append(pd.DataFrame(h_dict))

        return pd.concat(horizon_dfs, ignore_index=True)

    def extract_features_for_multiple_origins(
        self,
        origins: List[pd.Timestamp],
        horizon_days: int = 7,
        include_target: bool = True
    ) -> pd.DataFrame:
        """Extract features across a list of forecast origins."""
        dfs = [self.extract_features_for_origin(orig, horizon_days, include_target) for orig in origins]
        return pd.concat(dfs, ignore_index=True)


def verify_leakage_immunity(raw_df: pd.DataFrame, origin_date: str = "2026-06-30") -> Tuple[bool, str]:
    """Audit test that mutating future realized observations (sales, temperature, rainfall) has ZERO impact on features extracted at origin T."""
    origin_ts = pd.Timestamp(origin_date)
    pipeline_clean = RetailsmartFeaturePipeline(raw_df)
    clean_features = pipeline_clean.extract_features_for_origin(origin_ts, include_target=False)

    # Mutate future realized observation records (sales and weather after T)
    corrupted_df = raw_df.copy()
    future_mask = pd.to_datetime(corrupted_df["date"]) > origin_ts
    corrupted_df.loc[future_mask, "sales_units"] = 99999.0
    corrupted_df.loc[future_mask, "temperature"] = -50.0
    corrupted_df.loc[future_mask, "rainfall"] = 1000.0

    pipeline_corrupted = RetailsmartFeaturePipeline(corrupted_df)
    corrupted_features = pipeline_corrupted.extract_features_for_origin(origin_ts, include_target=False)

    # Compare all feature columns
    for col in FEATURE_COLUMNS:
        diff = np.abs(clean_features[col].values - corrupted_features[col].values)
        max_diff = float(np.max(diff))
        if max_diff > 1e-6:
            return False, f"LEAKAGE DETECTED in column '{col}': max diff = {max_diff}"

    return True, "ZERO LEAKAGE VERIFIED: Future sales and weather mutations have zero impact on features at origin T."
