"""Phase 6 · S3 — AI-01 v4: âm lịch, đặc trưng 21 ngày (không mã hàng), phương pháp & phân loại cầu, khoảng dự báo,
bảng điểm trên hóa đơn, phương pháp do quản lý bật (chủ dự án chốt 17/11/2026). Không cần MongoDB."""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import copy
import sys
import unittest
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import rsmart_data  # noqa: E402
from forecast_methods import (  # noqa: E402
    IntervalTable,
    demand_classes,
    ma14,
    method_forecasts,
    tsb,
    weekday_index,
)
from forecast_scoreboard import score_methods  # noqa: E402
from retailsmart_feature_engineering import FEATURE_COLUMNS, RetailsmartFeaturePipeline  # noqa: E402
from retailsmart_forecast_config import MODEL_OUTPUT_PATH  # noqa: E402
from retailsmart_forecast_inference import build_ai01_envelope, forecast_next_7_days, promotion_schedule  # noqa: E402
from retailsmart_models import RetailsmartLGBMForecaster  # noqa: E402
from rsmart_data import RsmartSnapshot  # noqa: E402
from rsmart_sales_history import build_sales_history  # noqa: E402
from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot  # noqa: E402
from vn_lunar import calendar_features, days_to_tet, tet, to_lunar  # noqa: E402

MODEL = RetailsmartLGBMForecaster.load(str(MODEL_OUTPUT_PATH))
SAMPLE = sample_snapshot()


class TestVietnameseLunarCalendar(unittest.TestCase):
    def test_tet_dates_use_vietnam_timezone(self):
        # 1985 và 2007: Tết Việt Nam khác Trung Quốc (UTC+8) — CLAUDE.md §15.1
        self.assertEqual(tet(1985), date(1985, 1, 21))
        self.assertEqual(tet(2007), date(2007, 2, 17))
        self.assertEqual([tet(y) for y in (2024, 2025, 2026, 2027)],
                         [date(2024, 2, 10), date(2025, 1, 29), date(2026, 2, 17), date(2027, 2, 6)])

    def test_mid_autumn_and_leap_month(self):
        self.assertEqual(to_lunar(date(2026, 9, 25))[:2], (15, 8))  # Trung thu 2026
        self.assertEqual(to_lunar(date(2025, 10, 6))[:2], (15, 8))  # Trung thu 2025
        self.assertEqual(to_lunar(date(2025, 7, 25)), (1, 6, 2025, True))  # mùng 1 tháng 6 nhuận

    def test_calendar_features(self):
        self.assertEqual(days_to_tet(date(2026, 2, 17)), 0)
        self.assertEqual(days_to_tet(date(2026, 2, 1)), 16)
        c = calendar_features(date(2026, 9, 25))
        self.assertEqual((c["lunar_day"], c["is_mung1_ram"], c["is_payday"]), (15, 1, 1))
        self.assertEqual(calendar_features(date(2026, 6, 1))["days_to_tet"], 60)  # xa hơn 60 ngày coi như nhau


def toy_frame(days=140, skus=20, seed=7, weekend_factor=2.0, end="2026-03-31"):
    """Dữ liệu giả có mùa vụ theo thứ rõ rệt (để kiểm phương pháp có hệ số thứ)."""
    rng = np.random.default_rng(seed)
    dates = pd.date_range(end=end, periods=days)
    rows = []
    for i in range(skus):
        base = 1 + i % 5
        for d in dates:
            lam = base * (weekend_factor if d.dayofweek >= 5 else 1.0)
            rows.append((d.strftime("%Y-%m-%d"), f"SP9{i:05d}", "DM_X", "DM_X", "GOI", float(rng.poisson(lam)), 10000,
                         int(d.dayofweek >= 5), 0, 27.0, 0.0, 0, "TEST"))
    return pd.DataFrame(rows, columns=["date", "sku", "category_id", "category_l1", "unit_id", "sales_units", "price_vnd",
                                       "is_weekend", "is_holiday", "temperature", "rainfall", "on_promotion", "data_provenance"])


class TestFeaturesV4(unittest.TestCase):
    def test_no_sku_identity_or_absolute_price(self):
        self.assertNotIn("sku_idx", FEATURE_COLUMNS)
        self.assertNotIn("price_vnd", FEATURE_COLUMNS)
        self.assertEqual(MODEL.feature_names_, FEATURE_COLUMNS)

    def test_lags_beyond_one_week_never_look_past_origin(self):
        f = toy_frame()
        pipe = RetailsmartFeaturePipeline(f)
        origin = pd.Timestamp("2026-03-10")
        feats = pipe.extract_features_for_origin(origin, 21, include_target=False)
        sp = pipe.sales_pivot
        for h, k in ((5, 1), (12, 2), (15, 3), (21, 3)):
            row = feats[(feats["horizon"] == h) & (feats["sku"] == "SP900003")].iloc[0]
            target = origin + pd.Timedelta(days=h)
            d1 = target - pd.Timedelta(days=7 * k)
            self.assertLessEqual(d1, origin)
            self.assertEqual(row["lag_same_dow_w1"], sp.loc[d1, "SP900003"])
            self.assertEqual(row["lag_same_dow_w4"], sp.loc[target - pd.Timedelta(days=7 * (k + 3)), "SP900003"])

    def test_scheduled_promotion_only_if_created_before_origin(self):
        # KM_CH001_035 (giảm 10% trà xanh 23–27/11) tạo ngày 22/11: gốc 21/11 chưa biết, gốc 22/11 đã biết
        hist = build_sales_history(SAMPLE, as_of=SAMPLE_EVAL_DATE)
        pipe = RetailsmartFeaturePipeline(hist.forecast_frame(), encoder=MODEL.metadata_["feature_encoder"],
                                          promo_schedule=promotion_schedule(SAMPLE))
        flag = lambda origin: pipe.extract_features_for_origin(pd.Timestamp(origin), 7, include_target=False).query(  # noqa: E731
            "sku == 'SP000197' and target_date == '2026-11-24'")["on_promotion"].iloc[0]
        self.assertEqual((flag("2026-11-21"), flag("2026-11-22")), (0.0, 1.0))


class TestMethodsAndIntervals(unittest.TestCase):
    def test_tsb_on_regular_intermittent_series(self):
        dates = pd.date_range("2026-01-01", periods=120)
        y = [4.0 if i % 4 == 0 else 0.0 for i in range(120)]
        pivot = pd.DataFrame({"A": y}, index=dates)
        # 4 đơn vị / 4 ngày: TSB dao động trong chu kỳ (xác suất giảm dần qua ngày không bán) — trung bình 1 chu kỳ ≈ 1
        cycle = [float(tsb(pivot, d)["A"]) for d in dates[-4:]]
        self.assertAlmostEqual(float(np.mean(cycle)), 1.0, delta=0.1)
        self.assertEqual(demand_classes(pivot, dates[-1])["A"], "INTERMITTENT")

    def test_demand_classes(self):
        dates = pd.date_range("2026-01-01", periods=91)
        rng = np.random.default_rng(1)
        pivot = pd.DataFrame({
            "smooth": rng.poisson(8, 91).astype(float) + 1,
            "lumpy": [(1.0 if (i // 6) % 2 else 60.0) if i % 6 == 0 else 0.0 for i in range(91)],  # CV² cao
            "none": np.zeros(91),
        }, index=dates)
        cls = demand_classes(pivot, dates[-1])
        self.assertEqual((cls["smooth"], cls["lumpy"], cls["none"]), ("SMOOTH", "LUMPY", "NO_DEMAND"))

    def test_ma14_skips_censored_days_and_falls_back_to_28(self):
        dates = pd.date_range("2026-01-01", periods=28)
        a = np.full(28, 2.0)
        a[-10:] = np.nan  # 10 ngày cuối hết hàng → chỉ 4/14 ngày quan sát → dùng 28 ngày
        pivot = pd.DataFrame({"A": a}, index=dates)
        self.assertEqual(float(ma14(pivot, dates[-1])["A"]), 2.0)

    def test_weekday_index_and_method_table(self):
        f = toy_frame()
        pivot = RetailsmartFeaturePipeline(f).sales_pivot
        origin = pivot.index[-1]
        idx = weekday_index(pivot, origin)
        self.assertGreater(idx[5], 1.3)  # thứ 7 bán gấp đôi
        self.assertLess(idx[1], 0.9)
        mf = method_forecasts(pivot, origin, ["SP900001"], 21)
        self.assertEqual(len(mf), 21)
        self.assertTrue(mf["LGBM_V4"].isna().all())  # không truyền dự báo mô hình

    def test_interval_table_roundtrip_and_monotone(self):
        rng = np.random.default_rng(3)
        yhat = rng.uniform(0, 10, 5000)
        y = rng.poisson(yhat)
        h = rng.integers(1, 22, 5000)
        t = IntervalTable.fit(y, yhat, h, source="TEST")
        t2 = IntervalTable.from_dict(t.to_dict())
        q = t2.quantiles(yhat, h)
        self.assertTrue(((q["p50"] <= q["p90"]) & (q["p90"] <= q["p95"]) & (q["p50"] >= 0)).all())
        self.assertAlmostEqual(float(np.mean(y <= q["p90"])), 0.9, delta=0.03)
        self.assertEqual(t2.source, "TEST")


class TestScoreboard(unittest.TestCase):
    def test_weekday_method_wins_on_strong_weekly_pattern(self):
        f = toy_frame()
        tables = {m: IntervalTable.from_dict(d) for m, d in MODEL.metadata_["intervals"].items()}
        sb = score_methods(f, f["date"].max(), MODEL, MODEL.metadata_["feature_encoder"], None, tables)
        self.assertGreaterEqual(sb["weeks"], 8)
        wd = sb["methods"]["MA14_THEO_THU"]
        self.assertLess(wd["ratioToBaseline"], 0.95)
        self.assertNotIn("mới có", " ".join(wd["reasons"]))
        self.assertFalse(sb["methods"]["BASELINE_MA14"]["eligible"])  # phương pháp đang dùng không "đạt" chính nó
        self.assertIn("_tables", sb)


def with_method(method):
    snap = copy.deepcopy(SAMPLE)
    snap.collections["Cau_hinh"][0]["ai"] = {"soGioCanhBaoDuLieuCu": 36, "phuongPhapDuBao": method,
                                             "ngayDoiPhuongPhap": "2026-12-01T03:00:00.000Z", "nguoiDoiPhuongPhap": "ND001"}
    return snap


class TestConfiguredMethod(unittest.TestCase):
    def test_default_is_baseline_with_21_days_and_quantiles(self):
        df, info = forecast_next_7_days(snapshot=SAMPLE, as_of=SAMPLE_EVAL_DATE)
        self.assertEqual(info["forecastMethod"], "BASELINE_MA14")
        self.assertEqual(sorted(df["horizon"].unique()), list(range(1, 22)))
        self.assertTrue(set(df["demandClass"]) <= {"SMOOTH", "ERRATIC", "INTERMITTENT", "LUMPY", "NO_DEMAND"})
        self.assertTrue(((df["p50"] <= df["p90"]) & (df["p90"] <= df["p95"])).all())

    def test_manager_enabled_method_is_used_and_warned_when_not_eligible(self):
        df, info = forecast_next_7_days(snapshot=with_method("TSB"), as_of=SAMPLE_EVAL_DATE)
        env = build_ai01_envelope(df, info, SAMPLE_EVAL_DATE)
        self.assertEqual(set(df["forecastMethod"]), {"TSB"})
        self.assertFalse(env["isSynthetic"])  # TSB tính hoàn toàn từ hóa đơn
        self.assertTrue(any("KHÔNG còn đạt điều kiện" in w for w in env["warnings"]))
        self.assertEqual(env["summary"]["configuredMethod"]["phuongPhapDuBao"], "TSB")

    def test_model_method_keeps_synthetic_label(self):
        df, info = forecast_next_7_days(snapshot=with_method("LGBM_V4"), as_of=SAMPLE_EVAL_DATE)
        env = build_ai01_envelope(df, info, SAMPLE_EVAL_DATE)
        self.assertTrue(env["isSynthetic"])  # INV-11: mô hình học trên dữ liệu mô phỏng
        self.assertIn("MODEL:TRAINED_ON_SYNTHETIC_RETAILSMART_DATA", env["provenance"])
        np.testing.assert_allclose(df["expectedUnits"], df["modelExpectedUnits"], atol=1e-3)

    def test_unknown_method_falls_back_to_baseline(self):
        _, info = forecast_next_7_days(snapshot=with_method("KHONG_CO"), as_of=SAMPLE_EVAL_DATE)
        self.assertEqual(info["forecastMethod"], "BASELINE_MA14")


if __name__ == "__main__":
    unittest.main()
