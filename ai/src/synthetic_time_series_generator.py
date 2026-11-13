"""RETAILSMART — Synthetic SKU Daily Sales Time-Series Generator (Phase 1.2 Calibrated).

Generates a realistic, offline, research-grade synthetic sales dataset for 691 SKUs
from 2025-01-01 to 2026-08-31 (608 calendar days = 420,128 records) strictly on local disk.

Version: synthetic_mini_store_v2
Calibrated for standard Urban Mini Convenience Store (WinMart+ scale):
- Target daily store volume: ~900 - 1,350 units/day
- Target zero-sales ratio: ~45% - 55%
- Target daily store revenue: ~28 - 45 million VND/day
- Sublinear interaction capping: Prevents extreme multiplicative compounding spikes.

Strict Provenance:
- Provenance tag: SYNTHETIC_OFFLINE_FOR_STUDY
- Grounded in master catalog: 691 SKUs, 36 UOMs (16 continuous, 675 discrete), 15 categories.
- Grounded in exogenous sources: Da Nang daily weather (2025-2026) and Vietnam public holidays.
- Grounded in promotional calendar: 34 active promotional campaigns from MongoDB Chuoi_Ban_le.
- Statistical realism: Multi-velocity ABC demand, Negative Binomial count distributions,
  Zero-Inflated Poisson for intermittent slow movers, category-tailored weekend lifts,
  Tet holiday shopping waves, temperature/rainfall modulations, and rare demand surges.
- Zero database writes: Strictly operates in local memory and writes local files only.
"""

from datetime import date, datetime, timedelta
import hashlib
import json
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple
import numpy as np
import pandas as pd


# Default project directories
AI_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = AI_DIR / "data" / "processed"
DEFAULT_INVENTORY_SNAPSHOT = DATA_DIR / "inventory_snapshot.json"
DEFAULT_PROMOTIONS_SNAPSHOT = DATA_DIR / "promotions_snapshot.json"
DEFAULT_WEATHER_FILE = DATA_DIR / "danang_weather_cleaned.csv"
DEFAULT_HOLIDAYS_FILE = DATA_DIR / "vietnam_holidays.csv"
OUTPUT_DIR = DATA_DIR / "vietnam_retail"

# Strict constants & Versioning
DATASET_VERSION = "synthetic_mini_store_v2"
V1_REFERENCE_SHA256 = "313093fee010103ab0c96c6269cb17039672da5e38ed7bb53f89fd96a1fc5253"
PROVENANCE_TAG = "SYNTHETIC_OFFLINE_FOR_STUDY"
DEFAULT_START_DATE = "2025-01-01"
DEFAULT_END_DATE = "2026-08-31"
DEFAULT_RANDOM_SEED = 42


def load_master_catalog(snapshot_path: Path = DEFAULT_INVENTORY_SNAPSHOT) -> Tuple[List[Dict], Dict[str, bool]]:
    """Load verified 691 SKUs and 36 UOM continuous/discrete configurations.

    Returns:
        Tuple of (products_list, uom_allow_decimal_dict)
    """
    if not snapshot_path.exists():
        raise FileNotFoundError(f"Master inventory snapshot not found at: {snapshot_path}")

    with open(snapshot_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    # Map UOM to allow_decimal (choPhepSoLe)
    uom_allow_decimal: Dict[str, bool] = {}
    for uom in data.get("donViTinh", []):
        uom_allow_decimal[uom["maDonVi"]] = bool(uom.get("choPhepSoLe", False))

    products: List[Dict] = []
    for sp in data.get("sanPham", []):
        sku = sp["maSKU"]
        category_id = sp.get("maDanhMuc", "DM_KHAC")
        unit_id = sp.get("maDonVi", "CAI")
        price = int(sp.get("giaBanHienTai", 20000))
        allow_decimal = uom_allow_decimal.get(unit_id, False)

        products.append({
            "sku": sku,
            "product_name": sp.get("tenSanPham", ""),
            "category_id": category_id,
            "unit_id": unit_id,
            "price_vnd": price,
            "allow_decimal": allow_decimal,
        })

    # Sort deterministically by SKU
    products.sort(key=lambda x: x["sku"])
    return products, uom_allow_decimal


def load_weather_data(weather_path: Path = DEFAULT_WEATHER_FILE) -> Dict[str, Tuple[float, float]]:
    """Load Da Nang daily weather (temperature_2m_mean, precipitation_sum).

    Returns:
        Dict mapping date_str -> (temperature, rainfall)
    """
    if not weather_path.exists():
        raise FileNotFoundError(f"Weather file not found at: {weather_path}")

    df = pd.read_csv(weather_path)
    weather_dict: Dict[str, Tuple[float, float]] = {}

    for _, row in df.iterrows():
        d_str = str(row["date"]).strip()
        temp = float(row["temperature_2m_mean"]) if pd.notna(row["temperature_2m_mean"]) else 26.0
        rain = float(row["precipitation_sum"]) if pd.notna(row["precipitation_sum"]) else 0.0
        weather_dict[d_str] = (round(temp, 1), round(rain, 1))

    return weather_dict


def load_holiday_data(holidays_path: Path = DEFAULT_HOLIDAYS_FILE) -> Dict[str, Tuple[int, int]]:
    """Load Vietnam holiday dates (is_holiday, is_tet_break).

    Returns:
        Dict mapping date_str -> (is_holiday, is_tet_break)
    """
    if not holidays_path.exists():
        raise FileNotFoundError(f"Holiday file not found at: {holidays_path}")

    df = pd.read_csv(holidays_path)
    holiday_dict: Dict[str, Tuple[int, int]] = {}

    for _, row in df.iterrows():
        d_str = str(row["date"]).strip()
        is_hol = int(row["is_holiday"]) if pd.notna(row["is_holiday"]) else 0
        is_tet = int(row["is_tet_break"]) if pd.notna(row["is_tet_break"]) else 0
        holiday_dict[d_str] = (is_hol, is_tet)

    return holiday_dict


def load_promotions_calendar(promotions_path: Path = DEFAULT_PROMOTIONS_SNAPSHOT) -> List[Dict]:
    """Load 34 promotional campaigns and prepare time-window boundaries."""
    if not promotions_path.exists():
        raise FileNotFoundError(f"Promotions snapshot not found at: {promotions_path}")

    with open(promotions_path, "r", encoding="utf-8") as f:
        promos_raw = json.load(f)

    # Normalize list if stored as dict
    promos_list = promos_raw if isinstance(promos_raw, list) else list(promos_raw.values())

    clean_promos = []
    for p in promos_list:
        start_date = str(p["ngayBatDau"])[:10]
        end_date = str(p["ngayKetThuc"])[:10]
        scope = p.get("phamViApDung", "DANH_MUC")
        categories = set(p.get("maDanhMucApDung", []))
        skus = set(p.get("maSKUApDung", []))

        clean_promos.append({
            "promo_id": p.get("maKhuyenMai", ""),
            "start_date": start_date,
            "end_date": end_date,
            "scope": scope,
            "categories": categories,
            "skus": skus,
        })

    return clean_promos


def build_promotions_lookup(
    promotions: List[Dict],
    dates: List[str],
) -> Tuple[Dict[str, Set[str]], Dict[str, Set[str]]]:
    """Build fast O(1) daily lookup maps for active categories and SKUs on promotion."""
    active_cats_by_date: Dict[str, Set[str]] = {d: set() for d in dates}
    active_skus_by_date: Dict[str, Set[str]] = {d: set() for d in dates}

    for promo in promotions:
        p_start = promo["start_date"]
        p_end = promo["end_date"]
        cats = promo["categories"]
        skus = promo["skus"]

        for d in dates:
            if p_start <= d <= p_end:
                if cats:
                    active_cats_by_date[d].update(cats)
                if skus:
                    active_skus_by_date[d].update(skus)

    return active_cats_by_date, active_skus_by_date


class SyntheticTimeSeriesGenerator:
    """Scientific Synthetic Retail Sales Generator calibrated for RETAILSMART Mini-Store.

    Generates realistic, reproducible daily retail sales time-series incorporating:
    - Calibrated ABC SKU velocity archetypes tailored to a mini-mart scale:
        * Fast Mover (~25% of SKUs): base mean 2.5 - 6.0 units/day (e.g. Fresh milk, Bread, Eggs)
        * Medium Mover (~45% of SKUs): base mean 0.6 - 2.0 units/day (e.g. Snacks, Drinks, Spices)
        * Slow Mover (~30% of SKUs): base mean 0.08 - 0.45 units/day, zero prob 65% - 85% (Household, Canned)
    - Statistical Negative Binomial & Zero-Inflated Poisson count sampling.
    - Category-tailored weekend lifts and weekday dips.
    - Tet shopping surges (2025 and 2026) followed by Tet dips.
    - Exogenous Da Nang weather temperature and rainfall modulations.
    - Sublinear interaction damping: Caps composite multipliers to prevent absurd multiplicative peaks.
    - Strict discrete integer vs continuous decimal enforcement per UOM config.
    """

    def __init__(
        self,
        seed: int = DEFAULT_RANDOM_SEED,
        start_date: str = DEFAULT_START_DATE,
        end_date: str = DEFAULT_END_DATE,
        inventory_snapshot_path: Path = DEFAULT_INVENTORY_SNAPSHOT,
        promotions_snapshot_path: Path = DEFAULT_PROMOTIONS_SNAPSHOT,
        weather_path: Path = DEFAULT_WEATHER_FILE,
        holidays_path: Path = DEFAULT_HOLIDAYS_FILE,
    ):
        self.seed = seed
        self.start_date_str = start_date
        self.end_date_str = end_date

        # Load master entities
        self.products, self.uom_allow_decimal = load_master_catalog(inventory_snapshot_path)
        self.weather_dict = load_weather_data(weather_path)
        self.holiday_dict = load_holiday_data(holidays_path)
        self.promotions = load_promotions_calendar(promotions_snapshot_path)

        # Build dates sequence
        self.dates = [
            (datetime.strptime(start_date, "%Y-%m-%d") + timedelta(days=i)).strftime("%Y-%m-%d")
            for i in range((datetime.strptime(end_date, "%Y-%m-%d") - datetime.strptime(start_date, "%Y-%m-%d")).days + 1)
        ]
        self.n_days = len(self.dates)
        self.n_skus = len(self.products)

        # Precompute active promotions lookup
        self.active_cats_by_date, self.active_skus_by_date = build_promotions_lookup(self.promotions, self.dates)

    def _get_sku_velocity_params(self, sku_dict: Dict) -> Tuple[str, float, float, float]:
        """Deterministically determine velocity tier and calibrated base parameters for an SKU.

        Returns:
            Tuple of (velocity_tier, base_mean, dispersion_r, zero_prob)
        """
        sku = sku_dict["sku"]
        category = sku_dict["category_id"]

        # Deterministic hash seed per SKU
        sku_int = int(hashlib.md5(f"{self.seed}_{sku}".encode()).hexdigest()[:8], 16)
        rng = np.random.default_rng(sku_int)

        # Velocity propensity by category
        if category in ["DM_SUA", "DM_THIT_HAI_SAN", "DM_RAU_CU_TRAI_CAY", "DM_MON_CHE_BIEN_SAN", "DM_MI_BUN_PHO"]:
            # High turnover perishables / daily staples
            tier_draw = rng.uniform(0, 1)
            if tier_draw < 0.60:
                tier = "FAST"
            elif tier_draw < 0.90:
                tier = "MEDIUM"
            else:
                tier = "SLOW"
        elif category in ["DM_BANH_KEO", "DM_DO_UONG", "DM_GIA_VI", "DM_GAO", "DM_THUC_PHAM_KHO"]:
            # Packaged foods / beverages
            tier_draw = rng.uniform(0, 1)
            if tier_draw < 0.35:
                tier = "FAST"
            elif tier_draw < 0.85:
                tier = "MEDIUM"
            else:
                tier = "SLOW"
        else:
            # Household, personal care, specialty canned
            tier_draw = rng.uniform(0, 1)
            if tier_draw < 0.10:
                tier = "FAST"
            elif tier_draw < 0.45:
                tier = "MEDIUM"
            else:
                tier = "SLOW"

        # Calibrated parameters according to Phase 1.2 Mini-Store specifications
        if tier == "FAST":
            base_mean = float(rng.uniform(2.5, 6.0))
            dispersion_r = float(rng.uniform(8.0, 18.0))
            zero_prob = float(rng.uniform(0.08, 0.18))
        elif tier == "MEDIUM":
            base_mean = float(rng.uniform(0.6, 2.0))
            dispersion_r = float(rng.uniform(2.5, 6.0))
            zero_prob = float(rng.uniform(0.25, 0.45))
        else:  # SLOW / INTERMITTENT
            base_mean = float(rng.uniform(0.08, 0.45))
            dispersion_r = float(rng.uniform(1.0, 2.5))
            zero_prob = float(rng.uniform(0.65, 0.85))

        return tier, base_mean, dispersion_r, zero_prob

    def _compute_daily_multiplier(
        self,
        date_str: str,
        category: str,
        sku: str,
        sku_rng: np.random.Generator,
    ) -> float:
        """Compute non-linear demand multiplier with sublinear interaction damping."""
        dt = datetime.strptime(date_str, "%Y-%m-%d")
        dow = dt.weekday()  # Monday=0, Sunday=6
        is_weekend = 1 if dow in [5, 6] else 0

        # 1. Day of week effect
        if is_weekend:
            if category in ["DM_DO_UONG", "DM_BANH_KEO", "DM_THIT_HAI_SAN", "DM_RAU_CU_TRAI_CAY"]:
                m_dow = float(sku_rng.uniform(1.25, 1.40))
            elif category in ["DM_GAO", "DM_GIA_VI", "DM_MI_BUN_PHO"]:
                m_dow = float(sku_rng.uniform(1.05, 1.15))
            else:
                m_dow = float(sku_rng.uniform(1.10, 1.25))
        elif dow == 4:  # Friday
            m_dow = float(sku_rng.uniform(1.04, 1.10))
        elif dow == 0:  # Monday
            m_dow = float(sku_rng.uniform(0.90, 0.96))
        else:  # Tue, Wed, Thu
            m_dow = float(sku_rng.uniform(0.95, 1.02))

        # 2. Holiday and Tet Seasonality
        is_hol, is_tet_break = self.holiday_dict.get(date_str, (0, 0))
        m_season = 1.0

        # Tet 2025: 2025-01-29. Tet 2026: 2026-02-17.
        tet_2025 = datetime(2025, 1, 29)
        tet_2026 = datetime(2026, 2, 17)
        delta_2025 = (dt - tet_2025).days
        delta_2026 = (dt - tet_2026).days

        # Check Tet 2025 window
        if -15 <= delta_2025 < 0:
            progress = (15 + delta_2025) / 15.0  # 0 to 1
            if category == "DM_BANH_KEO":
                m_season = 1.3 + 1.1 * progress  # Up to 2.4x
            elif category == "DM_DO_UONG":
                m_season = 1.2 + 0.8 * progress  # Up to 2.0x
            elif category in ["DM_GAO", "DM_GIA_VI"]:
                m_season = 1.1 + 0.4 * progress
            else:
                m_season = 1.1 + 0.15 * progress
        elif 0 <= delta_2025 <= 3:
            m_season = 0.15
        elif 4 <= delta_2025 <= 14:
            m_season = 0.70 if category in ["DM_BANH_KEO", "DM_DO_UONG"] else 0.88

        # Check Tet 2026 window
        if -15 <= delta_2026 < 0:
            progress = (15 + delta_2026) / 15.0
            if category == "DM_BANH_KEO":
                m_season = 1.3 + 1.1 * progress
            elif category == "DM_DO_UONG":
                m_season = 1.2 + 0.8 * progress
            elif category in ["DM_GAO", "DM_GIA_VI"]:
                m_season = 1.1 + 0.4 * progress
            else:
                m_season = 1.1 + 0.15 * progress
        elif 0 <= delta_2026 <= 3:
            m_season = 0.15
        elif 4 <= delta_2026 <= 14:
            m_season = 0.70 if category in ["DM_BANH_KEO", "DM_DO_UONG"] else 0.88

        # Other public holidays
        if is_hol and m_season == 1.0:
            if category in ["DM_DO_UONG", "DM_BANH_KEO", "DM_THIT_HAI_SAN"]:
                m_season = float(sku_rng.uniform(1.20, 1.45))
            else:
                m_season = float(sku_rng.uniform(1.05, 1.18))

        # 3. Weather Effect (Da Nang temperature and rainfall)
        temp, rain = self.weather_dict.get(date_str, (26.0, 0.0))
        m_weather = 1.0

        if temp >= 32.0:  # Hot summer day
            if category == "DM_DO_UONG":
                m_weather *= float(sku_rng.uniform(1.15, 1.30))
            elif category == "DM_SUA":
                m_weather *= float(sku_rng.uniform(1.05, 1.15))
            elif category in ["DM_THIT_HAI_SAN", "DM_RAU_CU_TRAI_CAY"]:
                m_weather *= float(sku_rng.uniform(0.92, 0.98))
        elif temp <= 20.0:  # Cold winter day
            if category == "DM_MI_BUN_PHO":
                m_weather *= float(sku_rng.uniform(1.10, 1.20))
            elif category == "DM_DO_UONG":
                m_weather *= float(sku_rng.uniform(0.85, 0.94))

        if rain >= 25.0:  # Heavy monsoon rain
            if category in ["DM_MI_BUN_PHO", "DM_DO_HOP"]:
                m_weather *= float(sku_rng.uniform(1.12, 1.22))
            else:
                m_weather *= float(sku_rng.uniform(0.80, 0.90))

        # 4. Organic Combined Multiplier with Cap
        organic_mult = m_dow * m_season * m_weather
        organic_capped = min(2.8, max(0.12, organic_mult))

        # 5. Promotion Effect with Diminishing Marginal Elasticity
        on_promo = 1 if (category in self.active_cats_by_date.get(date_str, set()) or sku in self.active_skus_by_date.get(date_str, set())) else 0
        if on_promo:
            m_promo_raw = float(sku_rng.uniform(1.20, 1.45))
            # Damper: when organic demand is already high, incremental promo elasticity is damped
            damper = 2.0 / max(2.0, organic_capped)
            m_promo_effective = 1.0 + (m_promo_raw - 1.0) * damper
        else:
            m_promo_effective = 1.0

        # 6. Outlier Demand Spike (0.3% chance, bounded amplitude for mini-store)
        is_spike = sku_rng.uniform(0, 1) < 0.003
        m_spike = float(sku_rng.uniform(1.8, 2.5)) if is_spike else 1.0

        # Composite total multiplier with hard physical capacity ceiling
        total_mult = min(3.8, organic_capped * m_promo_effective * m_spike)
        return max(0.05, total_mult)

    def generate_dataset(self) -> pd.DataFrame:
        """Execute full synthetic generation across all 691 SKUs and 608 days."""
        records: List[Dict] = []

        # Prepare date metadata lookup once
        date_meta = {}
        for d_str in self.dates:
            dt = datetime.strptime(d_str, "%Y-%m-%d")
            is_weekend = 1 if dt.weekday() in [5, 6] else 0
            is_holiday, _ = self.holiday_dict.get(d_str, (0, 0))
            temp, rain = self.weather_dict.get(d_str, (26.0, 0.0))
            date_meta[d_str] = {
                "is_weekend": is_weekend,
                "is_holiday": is_holiday,
                "temperature": temp,
                "rainfall": rain,
            }

        # Iterate deterministically through SKUs
        for sp_idx, sp in enumerate(self.products):
            sku = sp["sku"]
            cat_id = sp["category_id"]
            unit_id = sp["unit_id"]
            price_vnd = sp["price_vnd"]
            allow_decimal = sp["allow_decimal"]

            # Initialize SKU parameters and SKU-specific PRNG
            _, base_mean, dispersion_r, zero_prob = self._get_sku_velocity_params(sp)
            sku_seed = self.seed + sp_idx * 10007 + int(hashlib.md5(sku.encode()).hexdigest()[:6], 16)
            sku_rng = np.random.default_rng(sku_seed)

            for d_str in self.dates:
                dm = date_meta[d_str]
                on_promo = 1 if (cat_id in self.active_cats_by_date.get(d_str, set()) or sku in self.active_skus_by_date.get(d_str, set())) else 0

                # Compute day multiplier
                mult = self._compute_daily_multiplier(d_str, cat_id, sku, sku_rng)
                lambda_val = max(0.01, base_mean * mult)

                # Stochastic count sampling
                # Zero-inflation check
                if sku_rng.uniform(0, 1) < zero_prob:
                    sales_qty = 0.0
                else:
                    # Negative Binomial sampling: p = r / (r + lambda)
                    p_param = dispersion_r / (dispersion_r + lambda_val)
                    p_param = min(0.9999, max(0.0001, p_param))
                    raw_sample = float(sku_rng.negative_binomial(dispersion_r, p_param))

                    if allow_decimal:
                        # For KG: continuous decimal with 2 decimal places
                        continuous_noise = float(sku_rng.uniform(0.05, 0.95))
                        sales_qty = round(max(0.0, raw_sample + continuous_noise), 2)
                    else:
                        # For discrete UOMs: strict non-negative integer
                        sales_qty = float(int(round(max(0.0, raw_sample))))

                records.append({
                    "date": d_str,
                    "sku": sku,
                    "category_id": cat_id,
                    "unit_id": unit_id,
                    "sales_units": sales_qty,
                    "price_vnd": price_vnd,
                    "is_weekend": dm["is_weekend"],
                    "is_holiday": dm["is_holiday"],
                    "temperature": dm["temperature"],
                    "rainfall": dm["rainfall"],
                    "on_promotion": on_promo,
                    "data_provenance": PROVENANCE_TAG,
                })

        df = pd.DataFrame(records)
        # Ensure canonical column order
        cols = [
            "date", "sku", "category_id", "unit_id", "sales_units",
            "price_vnd", "is_weekend", "is_holiday", "temperature",
            "rainfall", "on_promotion", "data_provenance"
        ]
        return df[cols]


def compute_dataset_audit_metrics(df: pd.DataFrame, uom_allow_decimal: Dict[str, bool]) -> Dict:
    """Compute exhaustive audit statistics and distribution metrics on generated dataset."""
    total_records = len(df)
    unique_skus = df["sku"].nunique()
    unique_dates = df["date"].nunique()
    min_date = str(df["date"].min())
    max_date = str(df["date"].max())

    # Check duplicates on (date, sku)
    dup_count = int(df.duplicated(subset=["date", "sku"]).sum())

    # Check non-negative
    negative_count = int((df["sales_units"] < 0).sum())

    # Check discrete vs decimal integrity
    discrete_non_int_count = 0
    for _, row in df.iterrows():
        uom = row["unit_id"]
        qty = row["sales_units"]
        is_continuous = uom_allow_decimal.get(uom, False)
        if not is_continuous and not qty.is_integer():
            discrete_non_int_count += 1

    # Zero sales ratio
    zero_sales_count = int((df["sales_units"] == 0).sum())
    zero_sales_ratio = float(zero_sales_count / total_records)

    # Store-level daily totals
    df_store = df.groupby("date").agg(
        store_daily_units=("sales_units", "sum"),
        store_daily_revenue=("sales_units", lambda s: float((s * df.loc[s.index, "price_vnd"]).sum()))
    ).reset_index()

    # Category summaries
    cat_summary = (
        df.groupby("category_id")["sales_units"]
        .agg(["count", "mean", "std", "min", "max", lambda s: float((s == 0).mean())])
        .rename(columns={"<lambda_0>": "zero_ratio"})
        .round(2)
        .to_dict(orient="index")
    )

    # Promotion lift observation
    promo_mean = float(df[df["on_promotion"] == 1]["sales_units"].mean())
    non_promo_mean = float(df[df["on_promotion"] == 0]["sales_units"].mean())
    promo_lift_pct = float(((promo_mean - non_promo_mean) / non_promo_mean) * 100) if non_promo_mean > 0 else 0.0

    # Weekend lift observation
    weekend_mean = float(df[df["is_weekend"] == 1]["sales_units"].mean())
    weekday_mean = float(df[df["is_weekend"] == 0]["sales_units"].mean())
    weekend_lift_pct = float(((weekend_mean - weekday_mean) / weekday_mean) * 100) if weekday_mean > 0 else 0.0

    return {
        "version": DATASET_VERSION,
        "total_records": total_records,
        "unique_skus": unique_skus,
        "unique_dates": unique_dates,
        "min_date": min_date,
        "max_date": max_date,
        "duplicate_keys": dup_count,
        "negative_sales_count": negative_count,
        "discrete_violations": discrete_non_int_count,
        "zero_sales_count": zero_sales_count,
        "zero_sales_ratio_pct": round(zero_sales_ratio * 100, 2),
        "overall_mean_sales": round(float(df["sales_units"].mean()), 2),
        "overall_std_sales": round(float(df["sales_units"].std()), 2),
        "overall_max_sales": round(float(df["sales_units"].max()), 2),
        "store_daily_units_mean": round(float(df_store["store_daily_units"].mean()), 1),
        "store_daily_units_median": round(float(df_store["store_daily_units"].median()), 1),
        "store_daily_units_p90": round(float(df_store["store_daily_units"].quantile(0.90)), 1),
        "store_daily_units_p95": round(float(df_store["store_daily_units"].quantile(0.95)), 1),
        "store_daily_units_p99": round(float(df_store["store_daily_units"].quantile(0.99)), 1),
        "store_daily_units_min": round(float(df_store["store_daily_units"].min()), 1),
        "store_daily_units_max": round(float(df_store["store_daily_units"].max()), 1),
        "store_daily_revenue_mean_vnd": round(float(df_store["store_daily_revenue"].mean())),
        "store_daily_revenue_max_vnd": round(float(df_store["store_daily_revenue"].max())),
        "store_total_revenue_vnd": round(float(df_store["store_daily_revenue"].sum())),
        "promotional_lift_pct": round(promo_lift_pct, 2),
        "weekend_lift_pct": round(weekend_lift_pct, 2),
        "category_summary": cat_summary,
    }


def export_synthetic_dataset(
    df: pd.DataFrame,
    output_dir: Path = OUTPUT_DIR,
) -> Tuple[Path, Path, Path]:
    """Export generated dataset to CSV, CSV.gz, and metadata JSON in output_dir."""
    output_dir.mkdir(parents=True, exist_ok=True)
    csv_path = output_dir / "sku_daily_sales.csv"
    gz_path = output_dir / "sku_daily_sales.csv.gz"
    meta_path = output_dir / "dataset_metadata.json"

    # Export plain CSV
    df.to_csv(csv_path, index=False, encoding="utf-8")

    # Export compressed CSV.gz
    df.to_csv(gz_path, index=False, compression="gzip", encoding="utf-8")

    # Compute SHA256 of new CSV
    h = hashlib.sha256()
    with open(csv_path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    csv_sha256 = h.hexdigest()

    # Load catalog for metrics
    products, uom_allow_dec = load_master_catalog()
    audit_metrics = compute_dataset_audit_metrics(df, uom_allow_dec)

    # Save comprehensive dataset metadata
    metadata = {
        "dataset_version": DATASET_VERSION,
        "provenance_tag": PROVENANCE_TAG,
        "generation_timestamp": datetime.now().isoformat(),
        "random_seed": DEFAULT_RANDOM_SEED,
        "v1_reference_sha256": V1_REFERENCE_SHA256,
        "v2_csv_sha256": csv_sha256,
        "csv_filename": csv_path.name,
        "gz_filename": gz_path.name,
        "csv_size_bytes": csv_path.stat().st_size,
        "gz_size_bytes": gz_path.stat().st_size,
        "store_scale_calibration": {
            "scale_type": "URBAN_MINI_CONVENIENCE_STORE",
            "target_daily_volume_range": "900 - 1350 units/day",
            "target_zero_sales_ratio": "45% - 55%",
            "observed_daily_mean_units": audit_metrics["store_daily_units_mean"],
            "observed_zero_sales_ratio": f"{audit_metrics['zero_sales_ratio_pct']}%",
            "observed_daily_mean_revenue_vnd": audit_metrics["store_daily_revenue_mean_vnd"],
        },
        "leakage_guardrails_policy": {
            "future_actual_sales": "PROHIBITED_AT_FORECAST_ORIGIN",
            "future_realized_weather": "PROHIBITED_AT_FORECAST_ORIGIN_USE_LAGGED_OR_FORECAST_ONLY",
            "future_calendar_and_holidays": "PERMITTED_DETERMINISTIC_KNOWN",
            "future_planned_promotions": "PERMITTED_IF_PRE_SCHEDULED",
            "time_series_splitting": "TEMPORAL_ORDER_ONLY_NO_RANDOM_SHUFFLE",
            "test_set_snooping": "PROHIBITED_HOLDOUT_EVALUATED_ONCE",
        },
        "audit_metrics": audit_metrics,
    }

    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(metadata, f, ensure_ascii=False, indent=2)

    return csv_path, gz_path, meta_path


if __name__ == "__main__":
    print("=" * 70)
    print("RETAILSMART — SYNTHETIC SKU DAILY SALES GENERATOR (V2 CALIBRATED)")
    print("=" * 70)

    start_time = datetime.now()
    generator = SyntheticTimeSeriesGenerator()
    print(f"Loaded master catalog: {generator.n_skus} SKUs across {len(generator.dates)} days.")
    print(f"Generating calibrated time-series for {generator.start_date_str} to {generator.end_date_str}...")

    df_sales = generator.generate_dataset()
    duration = (datetime.now() - start_time).total_seconds()
    print(f"Generated {len(df_sales):,} records in {duration:.2f} seconds.")

    # Export
    csv_out, gz_out, meta_out = export_synthetic_dataset(df_sales)
    print(f"Saved CSV to:      {csv_out} ({csv_out.stat().st_size / (1024*1024):.2f} MB)")
    print(f"Saved GZ to:       {gz_out} ({gz_out.stat().st_size / (1024*1024):.2f} MB)")
    print(f"Saved Metadata to: {meta_out}")

    # Audit
    metrics = compute_dataset_audit_metrics(df_sales, generator.uom_allow_decimal)
    print("\nDataset V2 Audit Metrics:")
    print(f"  - Version:               {metrics['version']}")
    print(f"  - Total records:         {metrics['total_records']:,}")
    print(f"  - Unique SKUs:           {metrics['unique_skus']}")
    print(f"  - Unique Dates:          {metrics['unique_dates']} ({metrics['min_date']} to {metrics['max_date']})")
    print(f"  - Duplicates:            {metrics['duplicate_keys']}")
    print(f"  - Discrete Violations:   {metrics['discrete_violations']}")
    print(f"  - Negative Sales:        {metrics['negative_sales_count']}")
    print(f"  - Zero Sales Ratio:      {metrics['zero_sales_ratio_pct']}% (Target: 45% - 55%)")
    print(f"  - Store Daily Mean:      {metrics['store_daily_units_mean']} units/day (Target: 900 - 1350)")
    print(f"  - Store Daily Median:    {metrics['store_daily_units_median']} units/day")
    print(f"  - Store Daily P99:       {metrics['store_daily_units_p99']} units/day")
    print(f"  - Store Daily Max:       {metrics['store_daily_units_max']} units/day")
    print(f"  - SKU Daily Mean:        {metrics['overall_mean_sales']} units/SKU/day")
    print(f"  - SKU Max Daily Spike:   {metrics['overall_max_sales']} units (Capped, V1 was 671)")
    print(f"  - Store Daily Mean Rev:  {metrics['store_daily_revenue_mean_vnd']:,.0f} VND/day")
    print(f"  - Store Total Rev:       {metrics['store_total_revenue_vnd']:,.0f} VND (608 days)")
    print(f"  - Weekend Lift:          +{metrics['weekend_lift_pct']}%")
    print(f"  - Promotional Lift:      +{metrics['promotional_lift_pct']}%")
    print("=" * 70)
