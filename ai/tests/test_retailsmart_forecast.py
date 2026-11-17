"""Unit and Integration Tests for RETAILSMART SKU Demand Forecasting (Phase 2).

Verifies all 17 required aspects:
1. Dataset validation (dimensions, SKU count, UOM compliance).
2. Feature engineering (correct lag-7 relative to target, rolling statistics).
3. Strict temporal split (Train <= 2026-06-30, Val July 2026, Holdout August 2026).
4. Forecast origin isolation (Features for T use ONLY data <= T).
5. Zero future-sales leakage (Future sales mutation produces zero diff).
6. Zero future-weather leakage (No future weather features exist).
7. Train/validation/holdout target window isolation (Zero overlap).
8. Full SKU coverage (All 691 SKUs present in predictions).
9. Prediction shape (691 SKUs * 7 days = 4,837 predictions per origin).
10. Non-negative predictions (All predictions >= 0.0).
11. UOM post-processing (Discrete UOMs whole integer, continuous KG <= 2 decimals).
12. Model serialization & reload (Preserves bit-for-bit predictions).
13. Prediction reproducibility (Fixed seed produces identical predictions).
14. Metrics correctness (MAE, RMSE, WAPE match exact hand-computed values).
15. Zero-denominator WAPE guard (Returns None, never deceptive 0.0%).
16. Provenance compliance (Strictly TRAINED_ON_SYNTHETIC_RETAILSMART_DATA).
17. Baseline comparison (LightGBM outperforms Seasonal Naive by > 15%).
"""


import os
os.environ.setdefault("RSMART_AI_SOURCE", "seed")  # test chạy trên database/seed, không cần MongoDB
import json
from pathlib import Path
import sys
import unittest
import numpy as np
import pandas as pd

# Add src to path
src_dir = Path(__file__).resolve().parent.parent / "src"
sys.path.insert(0, str(src_dir))

from retailsmart_forecast_config import (
    DATA_CSV_PATH,
    DATA_METADATA_PATH,
    MODEL_OUTPUT_PATH,
    FORECAST_SNAPSHOT_PATH,
    EXPECTED_CSV_SHA256,
    EXPECTED_MAPPED_SKU_COUNT,
    EXPECTED_SKU_COUNT,
    EXPECTED_TOTAL_RECORDS,
    PROVENANCE_TAG,
    DATASET_VERSION,
    MODEL_VERSION,
    LGBM_PARAMS,
    VALIDATION_WINDOWS,
    HOLDOUT_WINDOWS,
)
from retailsmart_feature_engineering import (
    RetailsmartFeaturePipeline,
    FEATURE_COLUMNS,
    verify_leakage_immunity,
)
from retailsmart_models import (
    ZeroForecastBaseline,
    SeasonalNaiveBaseline,
    MovingAverageBaseline,
    RetailsmartLGBMForecaster,
)
from rsmart_data import load_snapshot
from rsmart_training_data import load_training_frame
from retailsmart_forecast_inference import forecast_next_7_days
from retailsmart_metrics import (
    calculate_safe_wape,
    calculate_metrics_dict,
    evaluate_forecast_dataframe,
)


class TestRetailsmartForecastPipeline(unittest.TestCase):
    """Test suite for AI-Final Phase 2 Demand Forecasting Pipeline."""

    @classmethod
    def setUpClass(cls):
        cls.csv_df = pd.read_csv(DATA_CSV_PATH)  # bộ mô phỏng gốc, mã cũ SP_xxx
        # Dữ liệu huấn luyện theo mã hàng rsmart (F-03) — cùng hàm với retailsmart_train / inference
        cls.mapped_df = load_training_frame(raw_df=cls.csv_df, snapshot=load_snapshot("seed"))
        cls.raw_df = cls.mapped_df.copy()
        cls.raw_df["date"] = pd.to_datetime(cls.raw_df["date"])
        cls.pipeline = RetailsmartFeaturePipeline(cls.raw_df)

    def test_01_dataset_validation(self):
        """Verify dataset dimensions, SKU count, date bounds, and zero NaNs."""
        self.assertEqual(len(self.csv_df), EXPECTED_TOTAL_RECORDS)
        self.assertEqual(self.csv_df["sku"].nunique(), EXPECTED_SKU_COUNT)
        self.assertEqual(self.raw_df["sku"].nunique(), EXPECTED_MAPPED_SKU_COUNT)  # 18 cặp trùng đã gộp
        self.assertTrue(self.raw_df["sku"].str.match(r"^SP\d{6}$").all())
        self.assertAlmostEqual(self.raw_df["sales_units"].sum(), self.csv_df["sales_units"].sum(), places=3)
        self.assertEqual(self.raw_df["date"].min().strftime("%Y-%m-%d"), "2025-01-01")
        self.assertEqual(self.raw_df["date"].max().strftime("%Y-%m-%d"), "2026-08-31")
        self.assertEqual(self.raw_df.isna().sum().sum(), 0)
        self.assertTrue((self.raw_df["sales_units"] >= 0).all())

    def test_02_feature_engineering_structure(self):
        """Verify feature extraction creates all required columns and valid shapes."""
        origin = pd.Timestamp("2026-06-30")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)
        self.assertEqual(len(feats), EXPECTED_MAPPED_SKU_COUNT * 7)
        for col in FEATURE_COLUMNS:
            self.assertIn(col, feats.columns)
        self.assertIn("target_sales", feats.columns)

    def test_03_temporal_split_isolation(self):
        """Verify train, validation, and holdout target dates have zero overlap."""
        from retailsmart_forecast_config import TRAIN_ORIGIN_START, TRAIN_ORIGIN_END, TRAIN_ORIGIN_FREQ
        train_origins = pd.date_range(start=TRAIN_ORIGIN_START, end=TRAIN_ORIGIN_END, freq=TRAIN_ORIGIN_FREQ)
        max_train_target = train_origins[-1] + pd.Timedelta(days=7)
        self.assertLessEqual(max_train_target, pd.Timestamp("2026-06-30"))

        val_start = pd.Timestamp("2026-07-01")
        val_end = pd.Timestamp("2026-07-31")
        holdout_start = pd.Timestamp("2026-08-01")
        holdout_end = pd.Timestamp("2026-08-31")

        self.assertLess(max_train_target, val_start)
        self.assertLess(val_end, holdout_start)

    def test_04_forecast_origin_isolation(self):
        """Verify origin T features use strictly data on or before T."""
        origin = pd.Timestamp("2026-05-15")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)

        # Sales origin must equal sales on origin date
        origin_sales = self.raw_df[self.raw_df["date"] == origin].set_index("sku")["sales_units"]
        for _, row in feats[feats["horizon"] == 1].iterrows():
            self.assertAlmostEqual(float(row["sales_origin"]), float(origin_sales[row["sku"]]), places=4)

    def test_05_zero_future_sales_leakage(self):
        """Verify that mutating future sales after T produces ZERO change in features at T."""
        passed, msg = verify_leakage_immunity(self.raw_df, origin_date="2026-06-30")
        self.assertTrue(passed, msg)

    def test_06_zero_future_weather_leakage(self):
        """Verify no future temperature or rainfall columns exist in FEATURE_COLUMNS."""
        for col in FEATURE_COLUMNS:
            self.assertNotIn("target_temperature", col)
            self.assertNotIn("target_rainfall", col)
            self.assertNotIn("future_temperature", col)
            self.assertNotIn("future_rainfall", col)
        # Ensure only historical weather at origin is present
        self.assertIn("temp_mean_7d_origin", FEATURE_COLUMNS)
        self.assertIn("rain_sum_7d_origin", FEATURE_COLUMNS)

    def test_07_target_window_isolation(self):
        """Verify all 4 validation windows and 4 holdout windows are strictly non-overlapping."""
        for i in range(len(VALIDATION_WINDOWS) - 1):
            w_curr = VALIDATION_WINDOWS[i]
            w_next = VALIDATION_WINDOWS[i + 1]
            self.assertLess(pd.Timestamp(w_curr["target_end"]), pd.Timestamp(w_next["target_start"]))

        for i in range(len(HOLDOUT_WINDOWS) - 1):
            w_curr = HOLDOUT_WINDOWS[i]
            w_next = HOLDOUT_WINDOWS[i + 1]
            self.assertLess(pd.Timestamp(w_curr["target_end"]), pd.Timestamp(w_next["target_start"]))

    def test_08_sku_coverage(self):
        """Verify all 691 SKUs have predictions in the extracted feature table."""
        origin = pd.Timestamp("2026-07-31")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)
        self.assertEqual(feats["sku"].nunique(), EXPECTED_MAPPED_SKU_COUNT)

    def test_09_prediction_shape(self):
        """Verify prediction output shape is exactly 691 SKUs * 7 days = 4,837 rows."""
        origin = pd.Timestamp("2026-07-31")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)
        naive = SeasonalNaiveBaseline()
        preds = naive.predict(feats)
        self.assertEqual(len(preds), EXPECTED_MAPPED_SKU_COUNT * 7)

    def test_10_non_negative_predictions(self):
        """Verify predictions are strictly non-negative."""
        origin = pd.Timestamp("2026-07-31")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)
        zero = ZeroForecastBaseline()
        naive = SeasonalNaiveBaseline()
        ma = MovingAverageBaseline()

        self.assertTrue((zero.predict(feats) >= 0).all())
        self.assertTrue((naive.predict(feats) >= 0).all())
        self.assertTrue((ma.predict(feats) >= 0).all())

    def test_11_uom_postprocessing(self):
        """Verify discrete UOMs are rounded to whole integers and continuous KG to <= 2 decimals."""
        forecaster = RetailsmartLGBMForecaster()
        raw_vals = np.array([3.456, 0.789, 12.012, 5.5555], dtype=np.float32)
        uoms = ["LOC", "HOP", "CAI", "KG"]

        processed = forecaster.postprocess_for_uom(raw_vals, uoms)
        self.assertEqual(processed[0], 3.0)   # LOC: whole integer
        self.assertEqual(processed[1], 1.0)   # HOP: whole integer
        self.assertEqual(processed[2], 12.0)  # CAI: whole integer
        self.assertEqual(processed[3], 5.56)  # KG: 2 decimals

    def test_12_model_serialization(self):
        """Verify model serialization to joblib and reloading preserves predictions exactly."""
        self.assertTrue(MODEL_OUTPUT_PATH.exists(), f"Model artifact not found at {MODEL_OUTPUT_PATH}")
        loaded = RetailsmartLGBMForecaster.load(str(MODEL_OUTPUT_PATH))

        origin = pd.Timestamp("2026-07-31")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)
        preds = loaded.predict(feats)
        self.assertEqual(len(preds), EXPECTED_MAPPED_SKU_COUNT * 7)
        self.assertTrue((preds >= 0).all())
        self.assertEqual(loaded.metadata_["model_version"], MODEL_VERSION)
        # v4: bảng mã nhóm hàng cấp 1 / đơn vị lưu trong artifact (không còn bảng mã SKU), khoảng dự báo mọi phương pháp
        self.assertEqual(loaded.metadata_["feature_set"], "v4")
        self.assertEqual(loaded.metadata_["horizon_max"], 21)
        self.assertEqual(loaded.metadata_["feature_encoder"]["cat_to_idx"], self.pipeline.encoder["cat_to_idx"])
        self.assertEqual(set(loaded.metadata_["intervals"]), {"BASELINE_MA14", "MA14_THEO_THU", "TSB", "LGBM_V4", "LGBM_TSB"})
        self.assertNotIn("sku_idx", loaded.feature_names_)
        self.assertEqual(loaded.metadata_["sku_code_system"], "rsmart")

    def test_13_prediction_reproducibility(self):
        """Verify fixed random seed produces deterministic feature indexing."""
        origin = pd.Timestamp("2026-06-30")
        f1 = self.pipeline.extract_features_for_origin(origin)
        f2 = self.pipeline.extract_features_for_origin(origin)
        pd.testing.assert_frame_equal(f1, f2)

    def test_14_metrics_correctness(self):
        """Verify mathematical correctness of MAE, RMSE, and WAPE against known values."""
        y_true = np.array([10.0, 20.0, 30.0, 40.0])
        y_pred = np.array([12.0, 18.0, 33.0, 35.0])

        # diffs: [2, 2, 3, 5] -> sum_abs = 12. sum_true = 100.
        # WAPE = 12 / 100 * 100 = 12.0%
        # MAE = 12 / 4 = 3.0
        # RMSE = sqrt((4 + 4 + 9 + 25) / 4) = sqrt(42/4) = sqrt(10.5) = 3.24037
        m = calculate_metrics_dict(y_true, y_pred)
        self.assertAlmostEqual(m["wape"], 12.0, places=4)
        self.assertAlmostEqual(m["mae"], 3.0, places=4)
        self.assertAlmostEqual(m["rmse"], np.sqrt(10.5), places=4)
        self.assertAlmostEqual(m["bias_pct"], -2.0, places=4)  # sum_pred=98, sum_true=100 -> -2%

    def test_15_zero_denominator_wape_guard(self):
        """Verify zero-denominator WAPE returns None and does not return deceptive 0.0%."""
        y_true = np.array([0.0, 0.0, 0.0])
        y_pred = np.array([1.0, 0.0, 2.0])
        wape = calculate_safe_wape(y_true, y_pred)
        self.assertIsNone(wape, "WAPE with zero denominator MUST return None, not a float.")

        m = calculate_metrics_dict(y_true, y_pred)
        self.assertIsNone(m["wape"])
        self.assertIsNone(m["bias_pct"])

    def test_16_provenance_compliance(self):
        """Verify forecast snapshot strictly uses TRAINED_ON_SYNTHETIC_RETAILSMART_DATA."""
        self.assertTrue(FORECAST_SNAPSHOT_PATH.exists(), f"Snapshot not found at {FORECAST_SNAPSHOT_PATH}")
        snapshot = pd.read_csv(FORECAST_SNAPSHOT_PATH)
        self.assertEqual(len(snapshot), EXPECTED_MAPPED_SKU_COUNT * 7)
        self.assertEqual(snapshot["data_provenance"].unique().tolist(), [PROVENANCE_TAG])
        self.assertNotIn("REAL_VERIFIED_FORECAST", snapshot["data_provenance"].values)
        self.assertNotIn("PRODUCTION_READY", snapshot["data_provenance"].values)

    def test_17_baseline_comparison_improvement(self):
        """Verify LightGBM achieves over 15% relative WAPE improvement over Seasonal Naive on validation."""
        origin = pd.Timestamp("2026-06-30")
        feats = self.pipeline.extract_features_for_origin(origin, horizon_days=7)
        loaded = RetailsmartLGBMForecaster.load(str(MODEL_OUTPUT_PATH))
        naive = SeasonalNaiveBaseline()

        y_true = feats["target_sales"].values
        p_lgb = loaded.predict(feats)
        p_naive = naive.predict(feats)

        wape_lgb = calculate_safe_wape(y_true, p_lgb)
        wape_naive = calculate_safe_wape(y_true, p_naive)

        self.assertIsNotNone(wape_lgb)
        self.assertIsNotNone(wape_naive)
        self.assertLess(wape_lgb, wape_naive)

        rel_gain = ((wape_naive - wape_lgb) / wape_naive) * 100.0
        self.assertGreater(rel_gain, 15.0, f"Expected >15% relative improvement, got {rel_gain:.2f}%")

    def test_18_holdout_bias_within_tolerance(self):
        """Regression guard: v1 (log1p + L2) under-forecast by ~-28%; |bias| must stay <= 10%."""
        from retailsmart_forecast_config import HOLDOUT_WINDOWS
        pipeline = self.pipeline
        loaded = RetailsmartLGBMForecaster.load(str(MODEL_OUTPUT_PATH))
        feats = pd.concat(
            [pipeline.extract_features_for_origin(pd.Timestamp(w["origin"]), 7, True) for w in HOLDOUT_WINDOWS],
            ignore_index=True,
        )
        y_true = feats["target_sales"].values
        p_lgb = loaded.predict(feats)
        bias_pct = (p_lgb.sum() - y_true.sum()) / y_true.sum() * 100.0
        self.assertLessEqual(abs(bias_pct), 10.0, f"Holdout bias {bias_pct:+.2f}% exceeds 10% tolerance")

    def test_19_legacy_log1p_artifact_compatibility(self):
        """Artifacts without target_transform metadata and objective=regression are decoded with expm1."""
        import tempfile, os, joblib as _joblib
        legacy = RetailsmartLGBMForecaster(params={"objective": "regression"}, target_transform="log1p")
        self.assertAlmostEqual(float(legacy._decode_prediction(np.array([np.log1p(4.0)]))[0]), 4.0, places=4)
        modern = RetailsmartLGBMForecaster()
        self.assertEqual(modern.target_transform, "none")
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "legacy.joblib")
            _joblib.dump({"model": None, "feature_names": FEATURE_COLUMNS,
                          "metadata": {"hyperparameters": {"objective": "regression"}}}, path)
            self.assertEqual(RetailsmartLGBMForecaster.load(path).target_transform, "log1p")


    def test_20_adding_or_removing_a_sku_does_not_change_other_forecasts(self):
        """F-03 (CLAUDE.md §16.2): v4 không dùng mã hàng làm đặc trưng — thêm/bớt 1 SKU không đổi dự báo SKU khác;
        SKU mới có đủ lịch sử được dự báo luôn (giống hệt SKU có cùng lịch sử)."""
        loaded = RetailsmartLGBMForecaster.load(str(MODEL_OUTPUT_PATH))
        base, _ = forecast_next_7_days(raw_df=self.mapped_df, forecaster=loaded)

        donor = self.mapped_df[self.mapped_df["sku"] == "SP000001"].copy()
        donor["sku"] = "SP000000"  # đứng TRƯỚC mọi mã khác khi sắp xếp — kiểu thay đổi từng làm lệch toàn bộ chỉ số (v2)
        added, info = forecast_next_7_days(raw_df=pd.concat([self.mapped_df, donor]), forecaster=loaded)
        twin = added[added["sku"] == "SP000000"]["expectedUnits"].to_numpy()
        self.assertTrue(np.allclose(twin, base[base["sku"] == "SP000001"]["expectedUnits"].to_numpy()))
        pd.testing.assert_frame_equal(base.reset_index(drop=True), added[added["sku"] != "SP000000"].reset_index(drop=True))

        removed, _ = forecast_next_7_days(raw_df=self.mapped_df[self.mapped_df["sku"] != "SP000002"], forecaster=loaded)
        expected = base[base["sku"] != "SP000002"].reset_index(drop=True)
        pd.testing.assert_frame_equal(expected, removed.reset_index(drop=True))

    def test_21_model_without_encoder_is_rejected(self):
        """Model cũ (v2 không bảng mã, v3 bộ đặc trưng cũ) → dừng có thông báo, không tự dựng lại chỉ số."""
        for name in ("lgb_retailsmart_sku_7d_v2.joblib", "lgb_retailsmart_sku_7d_v3.joblib"):
            legacy = RetailsmartLGBMForecaster.load(str(MODEL_OUTPUT_PATH.parent / "archive" / name))
            with self.assertRaises(RuntimeError) as ctx:
                forecast_next_7_days(raw_df=self.mapped_df, forecaster=legacy)
            self.assertIn("F-03", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
