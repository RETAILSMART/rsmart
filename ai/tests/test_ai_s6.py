"""Phase 6 · S6 — vận hành AI (CLAUDE.md §14 S6, §16.3, §17).

Quyết định chủ dự án 18/11/2026 được kiểm ở đây: đề xuất chạy ngầm và được so với thực tế (lịch sử đầu ra + chấm điểm);
chấm điểm hằng tuần + theo dõi lệch dữ liệu; huấn luyện lại chỉ khi đủ 90 ngày hóa đơn, mô hình mới chỉ dùng khi tốt hơn
≥ 8 tuần SAU khi huấn luyện; không ghi DB (chỉ ghi file đầu ra / thư mục mô hình ứng viên).
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import json
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import ops_monitoring as om  # noqa: E402
import retrain_real as rr  # noqa: E402
import rsmart_data  # noqa: E402
from rsmart_sales_history import FRAME_COLUMNS, SalesHistory  # noqa: E402

D0 = date(2026, 12, 1)


def history(days: int, shift_after: int = None, seed: int = 0, n_skus: int = 3, end: date = D0):
    rng = np.random.default_rng(seed)
    skus = [f"SP{i + 1:06d}" for i in range(n_skus)]
    start = end - timedelta(days=days - 1)
    rows = []
    for i in range(days):
        d = start + timedelta(days=i)
        for k, sku in enumerate(skus):
            lam = 6.0 + 2 * (k % 3)
            if shift_after is not None and i >= shift_after:
                lam *= 4
            rows.append({
                "date": d.isoformat(), "sku": sku, "category_id": "DM_BANH_KEO_KHAC" if k else "DM_SUA_TUOI",
                "unit_id": "GOI", "sales_units": float(rng.poisson(lam)), "price_vnd": 20000,
                "is_weekend": int(d.weekday() >= 5), "is_holiday": 0, "temperature": 28.0, "rainfall": 0.0,
                "on_promotion": int(shift_after is not None and i >= shift_after and k == 0),
                "data_provenance": "RSMART_HOA_DON", "category_l1": "DM_BANH_KEO" if k else "DM_SUA",
                "is_censored": False,
            })
    frame = pd.DataFrame(rows)[FRAME_COLUMNS]
    return SalesHistory(frame, start, end, {s: start for s in skus})


class TestArchive(unittest.TestCase):
    def test_archive_and_prune(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            (out / om.ARCHIVED_FILES["AI-02"]).write_text(json.dumps({"records": []}), encoding="utf-8")
            old = out / om.HISTORY_DIR / (D0 - timedelta(days=om.HISTORY_KEEP_DAYS + 1)).isoformat()
            old.mkdir(parents=True)
            self.assertEqual(om.archive_outputs(D0, ["AI-02", "AI-03"], out), ["AI-02"])  # AI-03 chưa có file
            self.assertTrue((out / om.HISTORY_DIR / D0.isoformat() / om.ARCHIVED_FILES["AI-02"]).exists())
            self.assertFalse(old.exists())
            self.assertEqual([d for d, _ in om.load_archives("AI-02", out)], [D0])


class TestShadowScores(unittest.TestCase):
    def test_ai02_recall_precision(self):
        archives = [(D0, {"records": [
            {"sku": "A", "alertLevel": "STOCKOUT_RISK", "protectionDays": 3},   # hết thật → đúng
            {"sku": "B", "alertLevel": "STOCKOUT_RISK", "protectionDays": 3},   # không hết → báo nhầm
            {"sku": "C", "alertLevel": "NORMAL", "protectionDays": 3},          # hết mà không báo → bỏ sót
            {"sku": "D", "alertLevel": "OUT_OF_STOCK"},                         # đã hết lúc chạy → không tính
        ]})]
        starts = {"A": [D0 + timedelta(days=1)], "C": [D0 + timedelta(days=2)], "D": [D0]}
        r = om.shadow_ai02(archives, starts, D0 + timedelta(days=5))
        self.assertEqual((r["truePositive"], r["falsePositive"], r["falseNegative"]), (1, 1, 1))
        self.assertEqual((r["recall"], r["precision"]), (0.5, 0.5))
        self.assertFalse(r["gatePassed"])
        self.assertEqual(om.shadow_ai02(archives, starts, D0)["daysEvaluated"], 0)  # cửa sổ chưa qua → không chấm

    def test_ai04_urgent_rate(self):
        archives = [(D0, {"records": [
            {"sku": "A", "priority": "URGENT_REORDER", "leadTimeDays": 2, "status": "RECOMMENDED", "estimatedOrderCost": 100},
            {"sku": "B", "priority": "URGENT_REORDER", "leadTimeDays": 2, "status": "RECOMMENDED", "estimatedOrderCost": 50},
        ]})]
        r = om.shadow_ai04(archives, {"A": [D0 + timedelta(days=1)]}, D0 + timedelta(days=3))
        self.assertEqual((r["urgentEvaluated"], r["urgentStockoutRate"]), (2, 0.5))
        self.assertEqual(sum(r["weeklyOrderCostVnd"].values()), 150)

    def test_ai03_expected_vs_actual_lot_sales(self):
        snap = rsmart_data.RsmartSnapshot("SEED", "2026-12-10T00:00:00Z", "rsmart", {
            "Hoa_don": [{"maHoaDon": "HD1", "trangThai": "HOAN_THANH", "ngayNghiepVu": (D0 + timedelta(days=1)).isoformat(),
                         "chiTiet": [{"lo": [{"maLoHang": "LH1", "soLuongQuyDoi": "6"}]}]}],
            "Khuyen_mai": [],
        })
        archives = [(D0, {"records": [{"batchId": "LH1", "expiryDate": (D0 + timedelta(days=4)).isoformat(),
                                       "expectedSellThroughNoDiscount": 8.0, "recordType": "NEAR_EXPIRY"}]})]
        r = om.shadow_ai03(archives, snap, D0 + timedelta(days=5))
        self.assertEqual((r["lotsEvaluated"], r["maeUnits"]), (1, 2.0))
        self.assertAlmostEqual(r["biasPct"], 33.33, places=2)

    def test_forecast_weekly_wape(self):
        h = history(40)
        f = h.frame
        recs = [{"sku": s, "forecastDate": d, "horizon": 1, "expectedUnits": u + 1}
                for s, d, u in zip(f["sku"], f["date"], f["sales_units"]) if d >= (D0 - timedelta(days=6)).isoformat()]
        w = om.forecast_weekly_wape([(D0 - timedelta(days=7), {"records": recs})], h)
        self.assertEqual(len(w), 1)
        self.assertGreater(w[0]["wape"], 0)


class TestDrift(unittest.TestCase):
    def test_psi(self):
        self.assertAlmostEqual(om.psi(np.array([10.0, 10.0]), np.array([10.0, 10.0])), 0.0)
        self.assertGreater(om.psi(np.array([90.0, 10.0]), np.array([10.0, 90.0])), om.PSI_HIGH)

    def test_needs_84_days(self):
        self.assertEqual(om.drift(history(60))["status"], "CHUA_DU_DU_LIEU")

    def test_stable_vs_shifted(self):
        stable = om.drift(history(90, n_skus=20))
        self.assertTrue(all(v["level"] == "ON_DINH" for v in stable["features"].values()))
        shifted = om.drift(history(90, shift_after=70, n_skus=20))
        self.assertEqual(shifted["features"]["luongBanNgayMatHang"]["level"], "LON")

    def test_monitoring_alerts_on_drift(self):
        snap = rsmart_data.load_snapshot("seed")
        with tempfile.TemporaryDirectory() as tmp:
            m = om.build_monitoring(snap, history(90, shift_after=70), D0 + timedelta(days=1), Path(tmp))
        self.assertIn("AI_DATA_DRIFT", [a["code"] for a in m["alerts"]])
        self.assertFalse(m["isSynthetic"])
        self.assertEqual(m["retrain"]["realDays"], 90)
        self.assertTrue(m["retrain"]["due"])


class TestRetrain(unittest.TestCase):
    def test_status_without_real_data(self):
        s = rr.retrain_status(None)
        self.assertEqual((s["realDays"], s["due"], s["minDays"]), (0, False, 90))
        self.assertEqual(s["activeModel"], rr.MODEL_OUTPUT_PATH.name)

    def test_active_model_falls_back_when_file_missing(self):
        snap = rsmart_data.RsmartSnapshot("SEED", "x", "rsmart", {"Cau_hinh": [
            {"ai": {"moHinhDuBao": "lgb_retailsmart_sku_21d_v6_hd20990101.joblib"}}]})
        self.assertEqual(rr.active_model_path(snap), rr.MODEL_OUTPUT_PATH)

    def test_not_due_does_not_train(self):
        out = rr.train_candidate(history(60))
        self.assertFalse(out["trained"])
        self.assertIn("90", out["reason"])

    def test_train_candidate_and_compare_only_after_training(self):
        h = history(100, seed=3)
        with tempfile.TemporaryDirectory() as tmp:
            out = rr.train_candidate(h, None, n_estimators=20, out_dir=Path(tmp))
            self.assertTrue(out["trained"])
            path = Path(tmp) / out["file"]
            self.assertTrue(path.exists())
            self.assertTrue(out["file"].startswith("lgb_retailsmart_sku_21d_v6_hd"))
            self.assertTrue(rr.MODEL_OUTPUT_PATH.exists())  # không ghi đè mô hình đang dùng (INV-12)
            cmp = rr.compare_candidate(h, path, path)
            self.assertEqual(cmp["weeks"], 0)  # chưa có tuần nào sau ngày dữ liệu cuối lúc huấn luyện
            self.assertFalse(cmp["eligible"])
            longer = history(130, seed=3, end=D0 + timedelta(days=30))  # thêm 30 ngày sau huấn luyện → 4 tuần, < 8
            cmp2 = rr.compare_candidate(longer, path, path)
            self.assertEqual(cmp2["weeks"], 4)
            self.assertFalse(cmp2["eligible"])


class TestExportWritesMonitoring(unittest.TestCase):
    def test_export_archives_and_monitoring(self):
        import export_ai_outputs
        from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot
        with tempfile.TemporaryDirectory() as tmp:
            old = os.environ.get("RETAILSMART_AI_OUTPUT_DIR")
            os.environ["RETAILSMART_AI_OUTPUT_DIR"] = tmp
            rsmart_data.install_snapshot(sample_snapshot(), "seed")
            try:
                st = export_ai_outputs.export_all(SAMPLE_EVAL_DATE, source="seed", only=["AI-01", "AI-02"])
            finally:
                rsmart_data.clear_memo()
                if old is None:
                    os.environ.pop("RETAILSMART_AI_OUTPUT_DIR", None)
                else:
                    os.environ["RETAILSMART_AI_OUTPUT_DIR"] = old
            self.assertEqual(st["monitoring"], {"ok": True})
            m = json.loads((Path(tmp) / om.MONITORING_FILE).read_text(encoding="utf-8"))
            self.assertEqual(m["archivedDays"]["AI-02"], 1)
            self.assertEqual(m["retrain"]["realDays"], 35)
            self.assertFalse(m["retrain"]["due"])
            self.assertTrue((Path(tmp) / om.HISTORY_DIR / SAMPLE_EVAL_DATE.isoformat()).exists())


if __name__ == "__main__":
    unittest.main()
