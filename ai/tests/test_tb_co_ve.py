"""AI-01 · phương pháp TB_CO_VE (06/12/2026): trung bình 14 ngày co về trung bình 91 ngày; khoảng dự báo mượn có ghi
nguồn; hệ số mùa vụ theo cửa sổ gốc trộn; AI-05 dùng được làm số liệu nền; hiệu chỉnh khởi động 2 tháng."""

from __future__ import annotations

import json
import sys
import unittest
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import forecast_methods as fm  # noqa: E402
from promotion_analytics.causal import baseline_method  # noqa: E402


def _pivot(values_by_day, start="2026-08-01"):
    idx = pd.date_range(start, periods=len(values_by_day))
    return pd.DataFrame({"A": values_by_day}, index=idx, dtype=float)


class TbCoVeFormulaTest(unittest.TestCase):
    def test_full_history_is_one_third_recent_two_thirds_long(self):
        vals = [1.0] * 77 + [10.0] * 14  # 91 ngày: TB14 = 10, TB91 = (77 + 140) / 91
        p = _pivot(vals)
        o = p.index[-1]
        m91 = sum(vals) / 91
        expect = (14 * 10.0 + fm.SHRINK_K_LONG * m91) / (14 + fm.SHRINK_K_LONG)
        self.assertAlmostEqual(float(fm.tb_co_ve(p, o)["A"]), expect, places=9)

    def test_censored_recent_days_lean_on_long_level(self):
        vals = [2.0] * 77 + [np.nan] * 12 + [20.0, 20.0]  # chỉ 2 ngày quan sát được trong 14 ngày
        p = _pivot(vals)
        o = p.index[-1]
        m91 = np.nanmean(vals)
        expect = (2 * 20.0 + fm.SHRINK_K_LONG * m91) / (2 + fm.SHRINK_K_LONG)
        self.assertAlmostEqual(float(fm.tb_co_ve(p, o)["A"]), expect, places=9)

    def test_no_recent_obs_uses_long_and_nothing_is_nan(self):
        p = _pivot([3.0] * 60 + [np.nan] * 31)
        self.assertAlmostEqual(float(fm.tb_co_ve(p, p.index[-1])["A"]), 3.0)
        q = _pivot([np.nan] * 91)
        self.assertTrue(np.isnan(fm.tb_co_ve(q, q.index[-1])["A"]))

    def test_short_history_equals_ma14(self):
        p = _pivot([5.0, 0.0, 3.0, 4.0, 1.0, 2.0, 6.0, 0.0])
        o = p.index[-1]
        self.assertAlmostEqual(float(fm.tb_co_ve(p, o)["A"]), float(fm.ma14(p, o)["A"]))

    def test_only_data_up_to_origin(self):
        p = _pivot([1.0] * 91 + [1000.0] * 7)
        o = p.index[90]
        self.assertAlmostEqual(float(fm.tb_co_ve(p, o)["A"]), 1.0)

    def test_method_table_has_column(self):
        p = _pivot([1.0] * 91)
        mf = fm.method_forecasts(p, p.index[-1], ["A"], 3)
        self.assertIn("TB_CO_VE", mf.columns)
        self.assertIn("TB_CO_VE", fm.METHODS)
        self.assertTrue(np.allclose(mf["TB_CO_VE"], 1.0))


class BorrowedIntervalsTest(unittest.TestCase):
    def test_borrow_with_source_and_keep_existing(self):
        base = fm.IntervalTable({"all": {"q50": 0.0, "q90": 2.0, "q95": 3.0, "n": 500}}, source="X")
        out = fm.complete_tables({"BASELINE_MA14": base})
        self.assertTrue(out["TB_CO_VE"].source.startswith("MUON_BASELINE_MA14:"))
        q = out["TB_CO_VE"].quantiles(np.array([1.0]), np.array([1]))
        self.assertAlmostEqual(float(q["p90"][0]), 3.0)
        own = fm.IntervalTable({"all": {"q50": 0.0, "q90": 1.0, "q95": 1.0, "n": 500}}, source="REAL")
        self.assertIs(fm.complete_tables({"BASELINE_MA14": base, "TB_CO_VE": own})["TB_CO_VE"], own)


class IntegrationTest(unittest.TestCase):
    def test_ai05_accepts_method(self):
        self.assertEqual(baseline_method("TB_CO_VE"), "TB_CO_VE")

    def test_seasonal_base_mix_single_window_matches_default(self):
        from seasonality import SeasonalModel, load_defaults
        sm = SeasonalModel(load_defaults(), {}, {})
        o, t = date(2026, 12, 20), date(2027, 1, 5)
        cat = "DM_DO_UONG"
        self.assertAlmostEqual(sm.relative_factor(cat, t, o), sm.relative_factor(cat, t, o, base_mix=((14, 1.0),)))
        mixed = sm.relative_factor(cat, t, o, base_mix=((14, 14.0), (91, 28.0)))
        self.assertGreater(mixed, 0)

    def test_inference_with_configured_tb_co_ve(self):
        import copy

        from retailsmart_forecast_inference import build_ai01_envelope, forecast_next_7_days
        from sample_invoices import FIXTURE, SAMPLE_EVAL_DATE, sample_snapshot
        if not FIXTURE.exists():
            self.skipTest("Thiếu bộ hóa đơn mẫu")
        snap = copy.deepcopy(sample_snapshot())
        snap.collections["Cau_hinh"][0]["ai"] = {"soGioCanhBaoDuLieuCu": 36, "phuongPhapDuBao": "TB_CO_VE"}
        df, info = forecast_next_7_days(snapshot=snap, as_of=SAMPLE_EVAL_DATE)
        env = build_ai01_envelope(df, info, SAMPLE_EVAL_DATE)
        self.assertEqual(set(df["forecastMethod"]), {"TB_CO_VE"})
        self.assertFalse(env["isSynthetic"])
        self.assertTrue(df["p90"].notna().all())  # khoảng dự báo mượn → AI-02/04 vẫn có phân vị
        self.assertTrue(((df["p50"] <= df["p90"]) & (df["p90"] <= df["p95"])).all())
        self.assertIn("TB_CO_VE", env["summary"]["methodLabels"])


class WarmstartReferenceTest(unittest.TestCase):
    def test_reference_months_consistent(self):
        import rsmart_warmstart as ws
        ref = json.loads(ws.REFERENCE_JSON.read_text(encoding="utf-8"))
        months = ref.get("theoThang") or []
        self.assertGreaterEqual(len(months), 1)
        self.assertEqual(ref["soNgay"], sum(m["soNgay"] for m in months))
        avg = sum(m["doanhThuMoiNgayVnd"] * m["soNgay"] for m in months) / ref["soNgay"]
        self.assertLessEqual(abs(avg - ref["doanhThuMoiNgayVnd"]), 1000)
        self.assertAlmostEqual(sum(ref["nhipTheoThu"].values()) / 7, 1.0, places=2)
        self.assertNotIn("Người tạo", json.dumps(ref, ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
