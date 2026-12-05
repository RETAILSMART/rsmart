"""Bài chấm tiến AI-01 trên hóa đơn KiotViet 16–30/11/2026: ghép tên → mã, bỏ thuốc lá, chỉ ngày thật (không điền khoảng
trống), báo cáo sinh từ số liệu."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
sys.path.insert(0, str(SRC))

import kiotviet_data as kd  # noqa: E402
import kiotviet_forward_test as ft  # noqa: E402

G_DRINK = "Đồ uống>>Nước ngọt"
G_TOBACCO = "Tạp hóa>>Thuốc lá"


def _sept(rows):
    return pd.DataFrame(rows, columns=kd.USE_COLUMNS)


def _nov(rows):
    """Cột như file tháng 11: không có Mã hàng / Nhóm hàng."""
    return pd.DataFrame(rows, columns=["Mã hóa đơn", "Thời gian", "Tên hàng", "ĐVT", "Số lượng", "Thành tiền", "VAT hàng"])


SEPT = _sept([
    ["HD100", pd.Timestamp("2026-09-01 22:00"), G_DRINK, "A1", "Nước Ngọt Cam 330ml", "Lon", 2, 20000, 1600],
    ["HD101", pd.Timestamp("2026-09-01 22:05"), G_DRINK, "A1", "Nước ngọt cam 330ml", "Lon", 1, 10000, 800],
    ["HD102", pd.Timestamp("2026-09-01 22:10"), G_DRINK, "A9", "nuoc ngot cam 330ml", "Lon", 1, 10000, 800],
    ["HD103", pd.Timestamp("2026-09-01 22:15"), G_TOBACCO, "T1", "Thuốc Lá X", "Gói", 1, 30000, 0],
])


class NameMapTest(unittest.TestCase):
    def test_mode_code_and_group(self):
        nm = ft.name_map(SEPT)
        self.assertEqual(nm.loc["nuoc ngot cam 330ml", "Mã hàng"], "A1")  # 2 dòng A1 > 1 dòng A9
        self.assertEqual(nm.loc["nuoc ngot cam 330ml", "Nhóm hàng"], G_DRINK)

    def test_attach_drops_unmatched_and_counts(self):
        nov = _nov([
            ["HD200", pd.Timestamp("2026-11-16 23:00"), "NƯỚC NGỌT CAM 330ML", "Lon", 3, 30000, 2400],
            ["HD201", pd.Timestamp("2026-11-16 23:01"), "Hàng Mới Toanh", "Cái", 1, 10000, 0],
        ])
        out, st = ft.attach_codes(nov, ft.name_map(SEPT))
        self.assertEqual(list(out.columns), kd.USE_COLUMNS)
        self.assertEqual(out["Mã hàng"].tolist(), ["A1"])
        self.assertEqual((st["lines"], st["matched_lines"], st["unmatched_distinct_names"]), (2, 1, 1))
        self.assertAlmostEqual(st["matched_value_share"], 0.75)

    def test_tobacco_excluded_through_sept_group(self):
        nov = _nov([
            ["HD200", pd.Timestamp("2026-11-16 23:00"), "Thuốc lá X", "Gói", 2, 60000, 0],
            ["HD201", pd.Timestamp("2026-11-16 23:01"), "Nước ngọt cam 330ml", "Lon", 1, 10000, 800],
        ])
        matched, _ = ft.attach_codes(nov, ft.name_map(SEPT))
        res = kd.clean_lines(matched)
        self.assertEqual(res.dropped["thuoc_la_dong"], 1)
        self.assertEqual(res.lines["sku"].tolist(), [kd.SKU_PREFIX + "A1"])


class FrameTest(unittest.TestCase):
    def _daily(self, dates, skus, price):
        rows = [{"date": d, "sku": s, "sales_units": 1.0, "category_l1": "DM_DO_UONG", "unit_id": "LON",
                 "price_vnd": price} for d in dates for s in skus]
        return pd.DataFrame(rows)

    def test_real_days_only_no_gap_fill(self):
        sept = self._daily(["2026-09-29", "2026-09-30"], ["KV_A1", "KV_B2"], 10000)
        nov = self._daily(["2026-11-16"], ["KV_A1"], 12000)
        w = pd.DataFrame({"temperature": [27.0] * 3, "rainfall": [0.0] * 3},
                         index=["2026-09-29", "2026-09-30", "2026-11-16"])
        f = ft.build_frame(sept, nov, w, {})
        self.assertEqual(sorted(f["date"].unique()), ["2026-09-29", "2026-09-30", "2026-11-16"])
        self.assertEqual(set(f["data_provenance"]), {kd.REAL_PROVENANCE})
        self.assertEqual(list(f.columns), ft.COLUMNS)
        b_nov = f[(f["date"] == "2026-11-16") & (f["sku"] == "KV_B2")].iloc[0]
        self.assertEqual(b_nov["sales_units"], 0.0)          # không bán trong tháng 11 → 0, không bỏ dòng
        self.assertEqual(b_nov["price_vnd"], 10000)           # thiếu giá tháng 11 → giá tháng 9
        a_nov = f[(f["date"] == "2026-11-16") & (f["sku"] == "KV_A1")].iloc[0]
        self.assertEqual(a_nov["price_vnd"], 12000)
        self.assertTrue((f["on_promotion"] == 0).all())


class ReportTest(unittest.TestCase):
    def test_numbers_come_from_facts(self):
        m = {"day": {"wape": 100.0, "bias_pct": 5.0}, "week": {"wape": 60.0, "bias_pct": 4.0},
             "coverage_p90": 0.9, "store_ratio": 1.0}
        methods = {c: dict(m) for c in list(ft.METHOD_LABELS) + ft.EXTRA_COLS}
        methods["LGBM_V4"] = {**m, "day": {"wape": 90.0, "bias_pct": 1.0}}
        facts = {
            "generated_at": "x", "weather_source": "TEST", "nov_dropped": {"thuoc_la_dong": 1},
            "match": {"lines": 10, "matched_lines": 8, "matched_line_share": 0.8, "matched_value_share": 0.8,
                      "distinct_names": 5, "unmatched_distinct_names": 1},
            "eval": {"methods": methods, "by_origin": [], "rows": 1234, "fast_medium_rows": 5, "skus": 3,
                     "fast_medium_skus_first_origin": 2},
            "drift": {"nov_days": 15, "est_invoices_per_day": {"sept": 1, "nov": 1},
                      "sample_invoices_per_day": {"sept": 1, "nov": 1}, "scale_mean": {"sept": 9, "nov": 9},
                      "sample_value_per_invoice": {"sept": 1, "nov": 1}, "units_per_day_matched": {"sept": 1, "nov": 1},
                      "skus_sold_sept": 1, "skus_sold_nov": 1, "skus_sold_both": 1, "sku_level_ratio_skus": 1,
                      "sku_level_zero_in_nov": 0, "sku_level_ratio_median": 1.0, "sku_level_ratio_iqr": [1.0, 1.0],
                      "sept_mean_as_forecast_15d_wape": 50.0, "sept_mean_as_forecast_15d_bias_pct": 0.0},
        }
        rep = ft.build_report(facts)
        self.assertIn("1.234 dòng", rep)
        self.assertIn("tỷ lệ **0,90**", rep)
        self.assertIn("80,0% số dòng", rep)
        self.assertIn("v5 tốt hơn baseline mạnh nhất", rep)


@unittest.skipUnless(ft.NOV_RAW.exists() and kd.RAW_PATH.exists(), "Chưa có file hóa đơn KiotViet tháng 9 / 11 (ngoài git)")
class RealFileTest(unittest.TestCase):
    def test_match_share_and_days(self):
        sept_raw = pd.read_excel(kd.RAW_PATH, usecols=kd.USE_COLUMNS)
        nov = ft.load_nov(ft.NOV_RAW, sept_raw)
        self.assertGreaterEqual(nov["match"]["matched_line_share"], 0.7)
        self.assertEqual(sorted(nov["daily"]["date"].unique())[0], ft.NOV_START)
        self.assertEqual(sorted(nov["daily"]["date"].unique())[-1], ft.NOV_END)
        self.assertTrue(nov["daily"]["sku"].str.startswith(kd.SKU_PREFIX).all())
        v = nov["value_split"]
        self.assertGreater(v["matched_non_tobacco"], 0)
        self.assertGreaterEqual(v["unmatched"], 0)


if __name__ == "__main__":
    unittest.main()
