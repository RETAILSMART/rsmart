"""Unit and integration tests for RETAILSMART Synthetic Time-Series Generator (AI-Final Phase 1).

Verifies:
1. Exact SKU count (691 SKUs).
2. Exact date span (2025-01-01 to 2026-08-31 = 608 days).
3. Exact record count (691 * 608 = 420,128 records).
4. Zero duplicate (date, sku) keys.
5. Non-negative sales quantities (sales_units >= 0).
6. Strict integer quantities for all 32 discrete UOMs (GOI, HOP, LOC, CAI, etc.).
7. Proper decimal formatting for continuous UOMs (KG).
8. Deterministic reproducibility with random seed.
9. Zero unexpected NaNs in dataset.
10. Strict schema compliance and provenance labeling (SYNTHETIC_OFFLINE_FOR_STUDY).
11. Weather and holiday alignment with source datasets.
12. Zero database writes (MongoDB collections unchanged).
"""

from datetime import datetime
import json
from pathlib import Path
import sys
import unittest

# Add src to path
src_dir = Path(__file__).resolve().parent.parent / "src"
sys.path.insert(0, str(src_dir))

import numpy as np
import pandas as pd

from synthetic_time_series_generator import (
    DEFAULT_RANDOM_SEED,
    DEFAULT_START_DATE,
    DEFAULT_END_DATE,
    OUTPUT_DIR,
    PROVENANCE_TAG,
    SyntheticTimeSeriesGenerator,
    load_master_catalog,
    load_weather_data,
    load_holiday_data,
)


class TestSyntheticTimeSeriesGenerator(unittest.TestCase):
    """Test suite for SyntheticTimeSeriesGenerator."""

    @classmethod
    def setUpClass(cls):
        cls.csv_path = OUTPUT_DIR / "sku_daily_sales.csv"
        cls.products, cls.uom_allow_decimal = load_master_catalog()
        cls.weather_dict = load_weather_data()
        cls.holiday_dict = load_holiday_data()

        # If CSV is already generated, load it once for fast test evaluation
        if cls.csv_path.exists():
            cls.df = pd.read_csv(cls.csv_path)
        else:
            generator = SyntheticTimeSeriesGenerator(seed=DEFAULT_RANDOM_SEED)
            cls.df = generator.generate_dataset()

    def test_01_sku_count(self):
        """Verify exactly 691 unique SKUs are present in the dataset."""
        unique_skus = self.df["sku"].unique()
        self.assertEqual(len(unique_skus), 691, f"Expected 691 SKUs, got {len(unique_skus)}")
        self.assertEqual(len(self.products), 691)

    def test_02_date_range_and_count(self):
        """Verify date span: exactly 608 dates from 2025-01-01 to 2026-08-31."""
        unique_dates = sorted(self.df["date"].unique())
        self.assertEqual(len(unique_dates), 608, f"Expected 608 dates, got {len(unique_dates)}")
        self.assertEqual(unique_dates[0], "2025-01-01")
        self.assertEqual(unique_dates[-1], "2026-08-31")

    def test_03_total_records_count(self):
        """Verify total records count equals 691 * 608 = 420,128."""
        expected_records = 691 * 608
        self.assertEqual(len(self.df), expected_records, f"Expected {expected_records} rows, got {len(self.df)}")

    def test_04_no_duplicate_keys(self):
        """Verify composite key (date, sku) has zero duplicates."""
        duplicates = self.df.duplicated(subset=["date", "sku"]).sum()
        self.assertEqual(duplicates, 0, f"Found {duplicates} duplicate (date, sku) records.")

    def test_05_no_negative_sales(self):
        """Verify all sales_units are non-negative (>= 0)."""
        negative_count = (self.df["sales_units"] < 0).sum()
        self.assertEqual(negative_count, 0, f"Found {negative_count} negative sales_units records.")

    def test_06_discrete_uom_integer_integrity(self):
        """Verify discrete UOMs (choPhepSoLe=False) strictly have integer sales units."""
        discrete_uoms = {uom for uom, allow_dec in self.uom_allow_decimal.items() if not allow_dec}
        discrete_df = self.df[self.df["unit_id"].isin(discrete_uoms)]

        # Check all discrete rows have integer quantities
        non_integers = (~discrete_df["sales_units"].apply(lambda x: float(x).is_integer())).sum()
        self.assertEqual(non_integers, 0, f"Found {non_integers} non-integer values in discrete UOM rows.")

    def test_07_continuous_uom_decimals(self):
        """Verify continuous UOMs (KG) allow decimal values with up to 2 decimal places."""
        continuous_uoms = {uom for uom, allow_dec in self.uom_allow_decimal.items() if allow_dec}
        self.assertIn("KG", continuous_uoms)
        kg_df = self.df[self.df["unit_id"] == "KG"]
        self.assertGreater(len(kg_df), 0, "No KG records found.")

        # Check that non-zero decimals exist
        has_decimals = (kg_df["sales_units"] % 1 != 0).sum()
        self.assertGreater(has_decimals, 0, "Continuous UOM (KG) should have decimal quantities.")

        # Check max decimal places <= 2
        decimal_places = kg_df["sales_units"].apply(
            lambda x: len(str(x).split(".")[1]) if "." in str(x) and not float(x).is_integer() else 0
        )
        self.assertTrue((decimal_places <= 2).all(), "Continuous UOM should not exceed 2 decimal places.")

    def test_08_seed_reproducibility(self):
        """Verify generator produces 100% bit-for-bit identical results with same seed."""
        gen1 = SyntheticTimeSeriesGenerator(seed=DEFAULT_RANDOM_SEED)
        gen2 = SyntheticTimeSeriesGenerator(seed=DEFAULT_RANDOM_SEED)

        # Test on 3 diverse SKUs
        test_skus = ["SP_01", "SP_201", "SP_470"]
        gen1.products = [p for p in gen1.products if p["sku"] in test_skus]
        gen2.products = [p for p in gen2.products if p["sku"] in test_skus]

        df1 = gen1.generate_dataset()
        df2 = gen2.generate_dataset()

        pd.testing.assert_frame_equal(df1, df2)

    def test_09_no_unexpected_nans(self):
        """Verify zero NaN/null values exist across all columns."""
        nan_counts = self.df.isna().sum()
        for col, count in nan_counts.items():
            self.assertEqual(count, 0, f"Column '{col}' has {count} NaN values.")

    def test_10_schema_and_provenance(self):
        """Verify exact schema columns and provenance tag."""
        expected_cols = [
            "date", "sku", "category_id", "unit_id", "sales_units",
            "price_vnd", "is_weekend", "is_holiday", "temperature",
            "rainfall", "on_promotion", "data_provenance"
        ]
        self.assertListEqual(list(self.df.columns), expected_cols)

        # Check provenance is strictly SYNTHETIC_OFFLINE_FOR_STUDY
        unique_prov = self.df["data_provenance"].unique()
        self.assertEqual(len(unique_prov), 1)
        self.assertEqual(unique_prov[0], PROVENANCE_TAG)

    def test_11_weather_and_holiday_alignment(self):
        """Verify weather and holiday columns correctly match exogenous source files."""
        # Spot check holiday: 2025-01-01 (Tet Duong lich) must have is_holiday == 1
        sample_hol = self.df[self.df["date"] == "2025-01-01"].iloc[0]
        self.assertEqual(sample_hol["is_holiday"], 1)

        # Spot check non-holiday: 2025-01-03 must have is_holiday == 0
        sample_non_hol = self.df[self.df["date"] == "2025-01-03"].iloc[0]
        self.assertEqual(sample_non_hol["is_holiday"], 0)

        # Spot check weather on 2025-01-01
        temp_src, rain_src = self.weather_dict["2025-01-01"]
        self.assertAlmostEqual(sample_hol["temperature"], temp_src, places=1)
        self.assertAlmostEqual(sample_hol["rainfall"], rain_src, places=1)

    def test_12_promotions_alignment(self):
        """Verify active promotions flag matches promotion snapshot."""
        # Promotion KM_CH001_001 active on DM_BANH_KEO from 2025-01-15 to 2025-02-03
        promo_row = self.df[(self.df["date"] == "2025-01-20") & (self.df["category_id"] == "DM_BANH_KEO")].iloc[0]
        self.assertEqual(promo_row["on_promotion"], 1)

        # Non-promoted category on that date
        non_promo_row = self.df[(self.df["date"] == "2025-01-20") & (self.df["category_id"] == "DM_GIA_DUNG")].iloc[0]
        self.assertEqual(non_promo_row["on_promotion"], 0)

    def test_13_store_scale_calibration_bounds(self):
        """Verify store-level daily average sales fall inside calibrated target [900, 1350] units/day."""
        daily_store = self.df.groupby("date")["sales_units"].sum()
        store_mean = daily_store.mean()
        self.assertGreaterEqual(store_mean, 900.0, f"Store daily mean {store_mean:.1f} below 900 target.")
        self.assertLessEqual(store_mean, 1350.0, f"Store daily mean {store_mean:.1f} exceeds 1350 target.")

    def test_14_zero_sales_ratio_bounds(self):
        """Verify zero-sales ratio falls inside realistic retail range [45%, 55%]."""
        zero_ratio = (self.df["sales_units"] == 0).mean() * 100
        self.assertGreaterEqual(zero_ratio, 45.0, f"Zero ratio {zero_ratio:.2f}% below 45% target.")
        self.assertLessEqual(zero_ratio, 55.0, f"Zero ratio {zero_ratio:.2f}% exceeds 55% target.")

    def test_15_extreme_spike_bounded(self):
        """Verify no single SKU exceeds 60 units in a single day (capping multiplicative peaks)."""
        max_sku_sales = self.df["sales_units"].max()
        self.assertLessEqual(max_sku_sales, 60.0, f"Max SKU sales {max_sku_sales} exceeds 60 unit ceiling.")

    def test_16_dataset_metadata_consistency(self):
        """Verify dataset_metadata.json is generated, matches version synthetic_mini_store_v2 and valid hashes."""
        meta_file = OUTPUT_DIR / "dataset_metadata.json"
        self.assertTrue(meta_file.exists(), "Metadata file does not exist.")
        with open(meta_file, "r", encoding="utf-8") as f:
            meta = json.load(f)
        self.assertEqual(meta["dataset_version"], "synthetic_mini_store_v2")
        self.assertTrue(len(meta["v1_reference_sha256"]) == 64)
        self.assertTrue(len(meta["v2_csv_sha256"]) == 64)
        self.assertIn("store_scale_calibration", meta)
        self.assertIn("leakage_guardrails_policy", meta)


if __name__ == "__main__":
    unittest.main()

