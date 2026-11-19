"""Phase 6 · S8 — KHỞI ĐỘNG AI khi cửa hàng chưa đủ 28 ngày hóa đơn thật (chủ dự án chốt 19/11/2026).

Kiểm: chỉ bật cho dữ liệu cửa hàng thật (MONGO / CACHE), seed / demo giữ nguyên; cửa sổ 90 ngày; chạy lại cùng kết quả;
đơn vị rời là số nguyên; mỗi ngày bán thật thay một ngày mô phỏng và phần thật giữ nguyên số hóa đơn; đủ 28 ngày thật →
chỉ hóa đơn; tắt bằng RSMART_AI_KHOI_DONG=off; đầu ra AI-01 mang nhãn mô phỏng, không có bảng điểm, có 28 ngày lịch sử
cho màn dự báo; AI-05 vẫn chỉ hóa đơn thật; module không ghi gì ra DB.
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import dataclasses
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import rsmart_data  # noqa: E402
import rsmart_warmstart as ws  # noqa: E402
from rsmart_sales_history import MIN_HISTORY_DAYS, WARM_START_PROVENANCE, build_sales_history  # noqa: E402
from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot  # noqa: E402

ON = {"RSMART_AI_KHOI_DONG": ""}
OPEN_DAY = date(2026, 11, 2)            # ngày đầu của bộ hóa đơn mẫu
PARTIAL_AS_OF = date(2026, 11, 12)       # → 10 ngày hóa đơn thật (02–11/11)
NO_SALES_AS_OF = date(2026, 11, 19)


def as_store(snap):
    """Cùng dữ liệu nhưng coi như đọc từ cửa hàng thật (bản cache của MongoDB)."""
    return dataclasses.replace(snap, source="CACHE")


SEED = rsmart_data.load_snapshot("seed")
SAMPLE = sample_snapshot()
STORE_EMPTY = as_store(SEED)
STORE_SAMPLE = as_store(SAMPLE)


def selling_skus(snap):
    return {
        p["maSKU"] for p in snap.coll("San_pham")
        if p.get("loaiHang", "HANG_HOA") == "HANG_HOA" and p.get("dangKinhDoanh", True)
    }


class TestWhenEnabled(unittest.TestCase):
    def test_only_store_data(self):
        with mock.patch.dict(os.environ, ON):
            self.assertFalse(ws.enabled(SEED))
            self.assertTrue(ws.enabled(STORE_EMPTY))
            self.assertTrue(ws.enabled(dataclasses.replace(SEED, source="MONGO")))
        for off in ("off", "0", "false", "OFF"):
            with mock.patch.dict(os.environ, {"RSMART_AI_KHOI_DONG": off}):
                self.assertFalse(ws.enabled(STORE_EMPTY))

    def test_seed_and_demo_unchanged(self):
        with mock.patch.dict(os.environ, ON):
            h = ws.build_ai_history(SEED, as_of=NO_SALES_AS_OF)
            self.assertFalse(h.warm_start)
            self.assertFalse(h.has_real_data)
            h2 = ws.build_ai_history(SAMPLE, as_of=PARTIAL_AS_OF)  # bộ mẫu (SEED) 10 ngày → vẫn chỉ hóa đơn
            self.assertFalse(h2.warm_start)

    def test_switch_off_returns_real_history(self):
        with mock.patch.dict(os.environ, {"RSMART_AI_KHOI_DONG": "off"}):
            h = ws.build_ai_history(STORE_SAMPLE, as_of=PARTIAL_AS_OF)
        self.assertFalse(h.warm_start)
        self.assertEqual(h.store_start, OPEN_DAY)


class TestNoInvoicesYet(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with mock.patch.dict(os.environ, ON):
            cls.h = ws.build_ai_history(STORE_EMPTY, as_of=NO_SALES_AS_OF)

    def test_window_90_days_before_evaluation_date(self):
        h = self.h
        self.assertTrue(h.warm_start)
        self.assertEqual(h.data_end, NO_SALES_AS_OF - timedelta(days=1))
        self.assertEqual(h.store_start, h.data_end - timedelta(days=ws.WINDOW_DAYS - 1))
        self.assertEqual(h.frame["date"].nunique(), ws.WINDOW_DAYS)
        self.assertEqual(set(h.frame["sku"]), selling_skus(STORE_EMPTY))
        self.assertEqual(len(h.frame), ws.WINDOW_DAYS * len(selling_skus(STORE_EMPTY)))
        self.assertEqual(set(h.frame["data_provenance"]), {WARM_START_PROVENANCE})
        self.assertLess(h.frame["date"].max(), NO_SALES_AS_OF.isoformat())  # không có ngày đánh giá / tương lai

    def test_summary_labels(self):
        s = self.h.summary()
        self.assertEqual(s["source"], WARM_START_PROVENANCE)
        self.assertEqual(s["realDays"], 0)
        self.assertIsNone(s["storeStart"])  # chưa mở bán thật
        w = self.h.stats["warmStart"]
        self.assertEqual((w["windowDays"], w["syntheticDays"], w["realDays"]), (90, 90, 0))
        self.assertEqual(w["tatKhiDuNgayThat"], MIN_HISTORY_DAYS)

    def test_quantities_valid(self):
        f = self.h.frame
        self.assertTrue((f["sales_units"] >= 0).all())
        units = {u["maDonVi"]: u for u in STORE_EMPTY.coll("Don_vi_tinh")}
        discrete = f[~f["unit_id"].map(lambda u: bool(units.get(u, {}).get("choPhepSoLe")))]
        self.assertTrue((discrete["sales_units"] == discrete["sales_units"].round()).all())
        self.assertGreater(f["sales_units"].sum(), 0)
        self.assertFalse(f["is_censored"].any())

    def test_deterministic(self):
        with mock.patch.dict(os.environ, ON):
            again = ws.build_ai_history(STORE_EMPTY, as_of=NO_SALES_AS_OF)
        pd.testing.assert_frame_equal(self.h.frame, again.frame)

    def test_overlapping_days_identical_when_window_moves(self):
        a = ws.generate(STORE_EMPTY, date(2026, 10, 1), date(2026, 10, 5))
        b = ws.generate(STORE_EMPTY, date(2026, 10, 3), date(2026, 10, 9))
        key = ["date", "sku"]
        m = a.merge(b, on=key, suffixes=("_a", "_b"))
        self.assertEqual(m["date"].nunique(), 3)
        self.assertTrue((m["sales_units_a"] == m["sales_units_b"]).all())

    def test_store_revenue_calibrated_to_reference(self):
        ref = ws.load_reference()
        price = {p["maSKU"]: int(p.get("giaBan") or 0) for p in STORE_EMPTY.coll("San_pham")}
        f = self.h.frame
        daily = (f["sales_units"] * f["sku"].map(price)).groupby(f["date"]).sum()
        ratio = float(daily.mean()) / float(ref["doanhThuMoiNgayVnd"])
        self.assertGreater(ratio, 0.85)  # hệ số ngày (lễ, lương, thời tiết) + nhiễu quanh mức hiệu chỉnh
        self.assertLess(ratio, 1.2)

    def test_recent_history_for_forecast_screen(self):
        r = ws.recent_history(self.h)
        self.assertEqual(r["soNgay"], 28)
        self.assertEqual(r["tuNgay"], (self.h.data_end - timedelta(days=27)).isoformat())
        self.assertEqual(set(r["sku"]), selling_skus(STORE_EMPTY))
        self.assertTrue(all(len(v) == 28 for v in r["sku"].values()))


class TestTransitionWithRealInvoices(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with mock.patch.dict(os.environ, ON):
            cls.real = build_sales_history(STORE_SAMPLE, as_of=PARTIAL_AS_OF)
            cls.h = ws.build_ai_history(STORE_SAMPLE, as_of=PARTIAL_AS_OF)

    def test_each_real_day_replaces_a_synthetic_day(self):
        h = self.h
        self.assertTrue(h.warm_start)
        self.assertEqual(h.data_end, date(2026, 11, 11))
        self.assertEqual(h.store_start, h.data_end - timedelta(days=89))
        f = h.frame
        syn = f[f["data_provenance"] == WARM_START_PROVENANCE]
        real = f[f["data_provenance"] != WARM_START_PROVENANCE]
        self.assertLess(syn["date"].max(), OPEN_DAY.isoformat())
        self.assertEqual(real["date"].min(), OPEN_DAY.isoformat())
        self.assertEqual(syn["date"].nunique() + real["date"].nunique(), 90)
        w = h.stats["warmStart"]
        self.assertEqual((w["syntheticDays"], w["realDays"]), (80, 10))
        s = h.summary()
        self.assertEqual(s["source"], f"{WARM_START_PROVENANCE}+RSMART_HOA_DON")
        self.assertEqual((s["storeStart"], s["realDays"]), ("2026-11-02", 10))

    def test_real_part_is_exactly_the_invoices(self):
        real = self.h.frame[self.h.frame["data_provenance"] != WARM_START_PROVENANCE].reset_index(drop=True)
        pd.testing.assert_frame_equal(real, self.real.frame.reset_index(drop=True))

    def test_switches_to_invoices_only_at_28_real_days(self):
        with mock.patch.dict(os.environ, ON):
            at27 = ws.build_ai_history(STORE_SAMPLE, as_of=OPEN_DAY + timedelta(days=MIN_HISTORY_DAYS - 1))
            at28 = ws.build_ai_history(STORE_SAMPLE, as_of=OPEN_DAY + timedelta(days=MIN_HISTORY_DAYS))
        self.assertTrue(at27.warm_start)
        self.assertEqual(at27.real_days, 27)
        self.assertFalse(at28.warm_start)
        self.assertEqual(at28.summary()["source"], "RSMART_HOA_DON")


class TestAI01AndChainInWarmStart(unittest.TestCase):
    """Chuỗi AI-01 → 02/03/04 → 05 trên dữ liệu cửa hàng có 10 ngày hóa đơn (bộ mẫu, coi như cửa hàng thật)."""

    @classmethod
    def setUpClass(cls):
        import export_ai_outputs
        from ai_output_contract import read_envelope

        cls.tmp = tempfile.TemporaryDirectory()
        cls.env_patch = mock.patch.dict(os.environ, {**ON, "RETAILSMART_AI_OUTPUT_DIR": cls.tmp.name})
        cls.env_patch.start()
        rsmart_data.install_snapshot(STORE_SAMPLE, "seed")
        try:
            cls.status = export_ai_outputs.export_all(PARTIAL_AS_OF, source="seed")
            cls.env = {m: read_envelope(m) for m in ("AI-01", "AI-02", "AI-03", "AI-04", "AI-05")}
        finally:
            rsmart_data.clear_memo()

    @classmethod
    def tearDownClass(cls):
        cls.env_patch.stop()
        cls.tmp.cleanup()

    def test_chain_ok(self):
        self.assertTrue(self.status["ok"], self.status)

    def test_ai01_labelled_synthetic_main_method_baseline(self):
        e = self.env["AI-01"]
        self.assertTrue(e["isSynthetic"])
        self.assertIn(WARM_START_PROVENANCE, e["provenance"])
        self.assertTrue(e["provenance"].startswith("BASELINE_MA14:"))
        self.assertEqual(e["dataAsOf"], "2026-11-11")
        self.assertEqual(e["summary"]["salesHistory"]["source"], f"{WARM_START_PROVENANCE}+RSMART_HOA_DON")
        self.assertIsNone(e["summary"].get("methodScoreboard"))  # chưa chấm điểm trên số mô phỏng
        self.assertTrue(any("KHỞI ĐỘNG" in w for w in e["warnings"]))
        self.assertTrue(any("CHẠY NGẦM" in w for w in e["warnings"]))
        r = e["summary"]["recentHistory"]
        self.assertEqual((r["tuNgay"], r["soNgay"]), ("2026-10-15", 28))
        self.assertEqual(e["summary"]["insufficientHistoryDays"], {})  # 90 ngày khởi động ≥ 28
        self.assertGreater(e["recordCount"], 0)

    def test_ai02_04_have_fresh_forecast_and_synthetic_label(self):
        for m in ("AI-02", "AI-04"):
            e = self.env[m]
            self.assertTrue(e["isSynthetic"], m)
            self.assertEqual(e["dataAsOf"], "2026-11-11", m)
            self.assertFalse(any("F-04" in w for w in e["warnings"]), m)
            levels = {r.get("alertLevel") or r.get("recommendationStatus") for r in e["records"]}
            self.assertNotEqual(levels, {"INSUFFICIENT_DATA"}, m)

    def test_ai05_still_uses_only_real_invoices(self):
        e = self.env["AI-05"]
        sh = e["summary"]["salesHistory"]
        self.assertEqual(sh["source"], "RSMART_HOA_DON")
        self.assertEqual(sh["realDays"], 10)
        self.assertTrue(all(r["outcomeStatus"] in ("INSUFFICIENT_BASELINE", "NOT_EVALUABLE") for r in e["records"]))


class TestNeverWritesDatabase(unittest.TestCase):
    def test_module_has_no_write_calls(self):
        text = (SRC / "rsmart_warmstart.py").read_text(encoding="utf-8")
        for bad in ("insert_one", "insert_many", "update_one", "update_many", "replace_one", "delete_", "bulk_write",
                    "MongoClient"):
            self.assertNotIn(bad, text)


if __name__ == "__main__":
    unittest.main()
