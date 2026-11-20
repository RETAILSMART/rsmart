"""Phase 6 · S2 — lịch sử bán từ HÓA ĐƠN THẬT (sửa F-01) và các module AI chạy trên đó.

Dữ liệu: database/seed + bộ hóa đơn MẪU 35 ngày (ai/tests/fixtures/rsmart_hoa_don_mau.json.gz) sinh qua đúng API của POS
(frontend/src/test/aiHoaDonMau.ts — test web kiểm file luôn khớp nghiệp vụ hiện tại). Không cần MongoDB.

Quyết định chủ dự án 17/11/2026 được kiểm ở đây: mỗi mặt hàng cần ≥ 28 ngày lịch sử; dự báo chính = baseline MA14 (mô
hình chạy song song); AI-05 không còn doanh số mô phỏng.
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import copy
import gzip
import json
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import rsmart_data  # noqa: E402
from rsmart_data import RsmartSnapshot  # noqa: E402
from rsmart_sales_history import CENSOR_MIN_HOURS, MIN_HISTORY_DAYS, build_sales_history  # noqa: E402
from sample_invoices import SAMPLE_EVAL_DATE, raw_collections, sample_snapshot  # noqa: E402

EVAL = SAMPLE_EVAL_DATE  # ngày đánh giá: dữ liệu bán tới 06/12


SNAP = sample_snapshot()
RAW = raw_collections()
HIST = build_sales_history(SNAP, as_of=EVAL)


def sales(sku: str, day: str) -> float:
    row = HIST.frame[(HIST.frame["sku"] == sku) & (HIST.frame["date"] == day)]
    return float(row["sales_units"].iloc[0])


def invoice_units(sku: str, day: str, status: str = "HOAN_THANH") -> float:
    return sum(
        float(l["soLuongQuyDoi"])
        for h in RAW["Hoa_don"] if h["ngayNghiepVu"] == day and h["trangThai"] == status
        for l in h["chiTiet"] if l["maSKU"] == sku
    )


class TestReaderPrivacy(unittest.TestCase):
    def test_invoices_read_without_customer_or_staff(self):
        for name in ("Hoa_don", "Tra_hang"):
            proj = rsmart_data.COLLECTIONS[name]
            self.assertNotIn("maKhachHang", proj)
            self.assertNotIn("maNguoiBan", proj)
            self.assertTrue(all("maKhachHang" not in d and "nguoiTao" not in d for d in SNAP.coll(name)))
        self.assertEqual(rsmart_data.WINDOWED["Hoa_don"], "ngayNghiepVu")

    def test_seed_has_no_invoices(self):
        hist = build_sales_history(rsmart_data.load_snapshot("seed"), as_of=EVAL)
        self.assertFalse(hist.has_real_data)
        self.assertEqual(hist.frame.shape[0], 0)


def _vn(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(rsmart_data.VN_TZ)


class TestSalesHistoryFromInvoices(unittest.TestCase):
    def test_summary(self):
        s = HIST.summary()
        done = [h for h in RAW["Hoa_don"] if h["trangThai"] == "HOAN_THANH"]
        self.assertEqual((s["storeStart"], s["dataEnd"], s["realDays"]), ("2026-11-02", "2026-12-06", 35))
        self.assertEqual(s["invoiceCount"], len(done))
        self.assertEqual((s["cancelledInvoiceCount"], s["offlineInvoiceCount"]), (1, 1))
        self.assertEqual((s["returnsApplied"], s["returnsIgnored"]), (1, 1))
        self.assertEqual(s["minHistoryDays"], MIN_HISTORY_DAYS)

    def test_cancelled_invoice_excluded(self):
        huy = next(h for h in RAW["Hoa_don"] if h["trangThai"] == "DA_HUY")
        day, sku = huy["ngayNghiepVu"], huy["chiTiet"][0]["maSKU"]
        self.assertGreater(invoice_units(sku, day, "DA_HUY"), 0)
        self.assertEqual(sales(sku, day), invoice_units(sku, day))

    def test_case_unit_converted_to_base_units(self):
        # 1 thùng nước ngọt = 24 lon (soLuongQuyDoi)
        h, l = next((h, l) for h in RAW["Hoa_don"] for l in h["chiTiet"] if l["maDonVi"] == "THUNG")
        self.assertEqual((l["soLuong"], l["soLuongQuyDoi"]), ("1", "24"))
        self.assertEqual(sales(l["maSKU"], h["ngayNghiepVu"]), invoice_units(l["maSKU"], h["ngayNghiepVu"]))
        self.assertGreaterEqual(sales(l["maSKU"], h["ngayNghiepVu"]), 24)

    def test_business_date_is_vietnam_date(self):
        # Hóa đơn 17:10Z ngày 05/11 = 00:10 ngày 06/11 giờ VN → tính vào 06/11, không phải 05/11
        hd = next(h for h in RAW["Hoa_don"] if h["thoiDiemBan"] == "2026-11-05T17:10:00.000Z")
        self.assertEqual(hd["ngayNghiepVu"], "2026-11-06")
        sku = hd["chiTiet"][0]["maSKU"]
        self.assertEqual(sales(sku, "2026-11-06"), invoice_units(sku, "2026-11-06"))
        self.assertEqual(sales(sku, "2026-11-05"), invoice_units(sku, "2026-11-05"))

    def test_returns_within_7_days_go_to_original_sale_day(self):
        # Trả sau 2 ngày → trừ vào ngày bán gốc; trả sau 10 ngày → bỏ qua (CLAUDE.md §8.3)
        by_code = {h["maHoaDon"]: h for h in RAW["Hoa_don"]}
        seen = []
        for t in RAW["Tra_hang"]:
            goc = by_code[t["maHoaDonGoc"]]
            day, sku = goc["ngayNghiepVu"], t["chiTiet"][0]["maSKU"]
            gap = (date.fromisoformat(t["ngayNghiepVu"]) - date.fromisoformat(day)).days
            seen.append(gap)
            expected = invoice_units(sku, day) - (float(t["chiTiet"][0]["soLuongQuyDoi"]) if gap <= 7 else 0)
            self.assertEqual(sales(sku, day), expected)
        self.assertEqual(sorted(seen), [2, 10])

    def test_offline_invoice_counted_on_sale_day(self):
        hd = next(h for h in RAW["Hoa_don"] if h["banOffline"])
        self.assertEqual(hd["ngayNghiepVu"], "2026-12-02")
        sku = hd["chiTiet"][1]["maSKU"]
        self.assertEqual(sales(sku, "2026-12-02"), invoice_units(sku, "2026-12-02"))

    def test_zero_filled_days_and_start_of_sale(self):
        f = HIST.frame
        self.assertEqual(len(f[f["sku"] == "SP000001"]), 35)  # có lô còn hạn từ đầu → mọi ngày, ngày không bán = 0
        # SP000015: lô cũ hết hạn trước khi mở POS → mở bán khi nhập lô mới 21/11 → 16 ngày, chưa đủ 28
        self.assertEqual(HIST.sku_start["SP000015"], date(2026, 11, 21))
        self.assertEqual(HIST.insufficient, {"SP000015": 16})
        self.assertNotIn("SP000015", HIST.forecast_frame()["sku"].unique())

    def test_stockout_days_are_censored(self):
        # Kỳ vọng tính độc lập từ sự kiện hết hàng: ngày VN có ≥ 2 giờ hết hàng (sự kiện còn mở → tới hết 06/12)
        expected = []
        for e in RAW["Su_kien_het_hang"]:
            if e["maSKU"] != "SP000067":
                continue
            b = _vn(e["batDau"])
            k = _vn(e["ketThuc"]) if e["ketThuc"] else datetime(2026, 12, 7, tzinfo=rsmart_data.VN_TZ)
            d = b.date()
            while d < k.date() or (d == k.date() and k.hour >= CENSOR_MIN_HOURS):
                start = max(b, datetime(d.year, d.month, d.day, tzinfo=rsmart_data.VN_TZ))
                end = min(k, datetime(d.year, d.month, d.day, tzinfo=rsmart_data.VN_TZ) + timedelta(days=1))
                if (end - start).total_seconds() >= CENSOR_MIN_HOURS * 3600:
                    expected.append(d.isoformat())
                d += timedelta(days=1)
        self.assertGreaterEqual(len(expected), 8)  # 2 đợt hết hàng trong kịch bản
        f = HIST.frame
        got = sorted(f[(f["sku"] == "SP000067") & f["is_censored"]]["date"])
        self.assertEqual(got, sorted(expected))
        ff = HIST.forecast_frame()
        self.assertTrue(ff[(ff["sku"] == "SP000067") & ff["date"].isin(expected)]["sales_units"].isna().all())

    def test_price_follows_price_history(self):
        self.assertEqual(int(HIST.frame[(HIST.frame["sku"] == "SP000013") & (HIST.frame["date"] == "2026-11-20")]["price_vnd"].iloc[0]), 48_000)
        self.assertEqual(int(HIST.frame[(HIST.frame["sku"] == "SP000013") & (HIST.frame["date"] == "2026-11-21")]["price_vnd"].iloc[0]), 49_000)

    def test_no_future_information(self):
        # Đánh giá 20/11: dữ liệu tới 19/11; phiếu trả 26/11 và hóa đơn sau 19/11 không được dùng (INV-10)
        h = build_sales_history(SNAP, as_of=date(2026, 11, 20))
        self.assertEqual(h.data_end, date(2026, 11, 19))
        self.assertEqual(h.frame["date"].max(), "2026-11-19")
        self.assertNotIn("SP000015", h.sku_start)  # chưa mở bán
        self.assertEqual(h.stats["returnsApplied"], 1)  # chỉ phiếu trả 11/11


def tiny_snapshot(invoices, lots, events=(), returns=()):
    seed = rsmart_data.load_snapshot("seed")
    cols = {k: v for k, v in seed.collections.items()}
    cols.update({"Hoa_don": list(invoices), "Lo_hang": list(lots), "Su_kien_het_hang": list(events),
                 "Tra_hang": list(returns), "Lich_su_gia": []})
    return RsmartSnapshot("SEED", "2026-03-31T00:00:00.000Z", "tiny", cols)


def inv(code, when_vn, sku="SP000001", qty="2", status="HOAN_THANH"):
    t = datetime.fromisoformat(when_vn + "+07:00")
    return {"maHoaDon": code, "trangThai": status, "thoiDiemBan": t.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
            "ngayNghiepVu": t.date().isoformat(), "banOffline": False,
            "chiTiet": [{"dong": 1, "maSKU": sku, "maDonVi": "GOI", "heSoQuyDoi": "1", "soLuong": qty, "soLuongQuyDoi": qty,
                         "donGia": 22000, "giamGiaDong": 0, "khuyenMai": [], "laHangTang": False,
                         "giamGiaHoaDonPhanBo": 0, "thanhTien": 22000 * int(qty), "giaVonDonVi": 15000, "lo": []}]}


def lot(sku, nhap, hsd=None):
    return {"maLoHang": f"L-{sku}-{nhap}", "maSKU": sku, "ngayNhap": f"{nhap}T03:00:00.000Z", "hanSuDung": hsd,
            "soLuongNhap": "100", "soLuongTon": "50", "trangThai": "HOAT_DONG"}


def utc(vn):
    return datetime.fromisoformat(vn + "+07:00").astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


class TestSalesHistoryRules(unittest.TestCase):
    def test_censor_threshold_two_hours(self):
        snap = tiny_snapshot(
            [inv("HD1", "2026-03-01T09:00:00"), inv("HD2", "2026-03-10T09:00:00")],
            [lot("SP000001", "2026-02-01")],
            events=[
                {"maSKU": "SP000001", "batDau": utc("2026-03-03T22:01:00"), "ketThuc": utc("2026-03-04T00:00:00")},  # 1h59
                {"maSKU": "SP000001", "batDau": utc("2026-03-05T22:00:00"), "ketThuc": utc("2026-03-06T01:00:00")},  # 2h + 1h
            ],
        )
        h = build_sales_history(snap, as_of=date(2026, 3, 11))
        censored = sorted(h.frame[h.frame["is_censored"]]["date"])
        self.assertEqual(censored, ["2026-03-05"])  # 03/03: 1h59 < 2h; 05/03: 2h; 06/03: 1h
        self.assertEqual(CENSOR_MIN_HOURS, 2.0)

    def test_return_exactly_7_days_applied_8_days_ignored(self):
        invoices = [inv("HD1", "2026-03-01T09:00:00", qty="3"), inv("HD2", "2026-03-02T09:00:00", qty="3"),
                    inv("HD3", "2026-03-20T09:00:00")]
        ret = lambda code, goc, day: {  # noqa: E731
            "maTraHang": code, "maHoaDonGoc": goc, "trangThai": "HOAN_THANH", "thoiDiem": utc(day + "T10:00:00"),
            "ngayNghiepVu": day, "chiTiet": [{"maSKU": "SP000001", "soLuongQuyDoi": "1", "dongHoaDonGoc": 1, "thanhTienHoan": 22000}]}
        snap = tiny_snapshot(invoices, [lot("SP000001", "2026-02-01")],
                             returns=[ret("TH1", "HD1", "2026-03-08"), ret("TH2", "HD2", "2026-03-10")])
        h = build_sales_history(snap, as_of=date(2026, 3, 21))
        f = h.frame.set_index("date")["sales_units"]
        self.assertEqual((f["2026-03-01"], f["2026-03-02"]), (2.0, 3.0))  # 7 ngày: trừ; 8 ngày: bỏ qua
        self.assertEqual((h.stats["returnsApplied"], h.stats["returnsIgnored"]), (1, 1))

    def test_not_yet_on_sale_vs_no_sales(self):
        snap = tiny_snapshot(
            [inv("HD1", "2026-03-01T09:00:00", sku="SP000001"), inv("HD2", "2026-03-20T09:00:00", sku="SP000001")],
            [lot("SP000001", "2026-02-01"), lot("SP000013", "2026-03-15"), lot("SP000041", "2026-01-01", "2026-02-10")],
        )
        h = build_sales_history(snap, as_of=date(2026, 3, 21))
        self.assertEqual(h.sku_start["SP000001"], date(2026, 3, 1))  # có hàng từ trước khi mở POS
        self.assertEqual(h.sku_start["SP000013"], date(2026, 3, 15))  # nhập lô đầu tiên giữa kỳ, chưa bán → vẫn đếm 0
        self.assertNotIn("SP000041", h.sku_start)  # lô hết hạn trước khi mở POS, chưa từng bán
        self.assertEqual(h.frame[h.frame["sku"] == "SP000013"]["sales_units"].sum(), 0)

    def test_combo_line_counts_component_demand(self):
        """DMC-27: dòng combo → nhu cầu của từng thành phần (combo không có tồn / dự báo riêng); trả combo trừ thành phần."""
        combo = inv("HD1", "2026-03-01T09:00:00", sku="SP999999", qty="2")
        combo["chiTiet"][0]["lo"] = []
        combo["chiTiet"][0]["thanhPhan"] = [
            {"maSKU": "SP000001", "soLuongQuyDoi": "4", "dinhMuc": "2", "lo": []},
            {"maSKU": "SP000013", "soLuongQuyDoi": "2", "dinhMuc": "1", "lo": []},
        ]
        ret = {"maTraHang": "TH1", "maHoaDonGoc": "HD1", "trangThai": "HOAN_THANH", "thoiDiem": utc("2026-03-02T10:00:00"),
               "ngayNghiepVu": "2026-03-02",
               "chiTiet": [{"maSKU": "SP999999", "soLuongQuyDoi": "1", "dongHoaDonGoc": 1, "thanhTienHoan": 45000,
                            "thanhPhan": [{"maSKU": "SP000001", "soLuongQuyDoi": "2"}, {"maSKU": "SP000013", "soLuongQuyDoi": "1"}]}]}
        snap = tiny_snapshot([combo, inv("HD2", "2026-03-10T09:00:00")],
                             [lot("SP000001", "2026-02-01"), lot("SP000013", "2026-02-01")], returns=[ret])
        h = build_sales_history(snap, as_of=date(2026, 3, 11))
        f = h.frame.set_index(["date", "sku"])["sales_units"]
        self.assertEqual(f[("2026-03-01", "SP000001")], 2.0)  # 4 bán qua combo − 2 trả
        self.assertEqual(f[("2026-03-01", "SP000013")], 1.0)
        self.assertNotIn("SP999999", set(h.frame["sku"]))
        self.assertEqual(h.stats["outsideCatalog"] if "outsideCatalog" in h.stats else 0, 0)

    def test_today_is_never_in_history(self):
        snap = tiny_snapshot([inv("HD1", "2026-03-01T09:00:00"), inv("HD2", "2026-03-21T01:00:00")],
                             [lot("SP000001", "2026-02-01")])
        h = build_sales_history(snap, as_of=date(2026, 3, 21))
        self.assertEqual(h.data_end, date(2026, 3, 20))  # 21/03 đang bán dở


class TestAI01OnInvoices(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from retailsmart_forecast_inference import build_ai01_envelope, forecast_next_7_days
        cls.df, cls.info = forecast_next_7_days(snapshot=SNAP, as_of=EVAL)
        cls.env = build_ai01_envelope(cls.df, cls.info, EVAL)

    def test_baseline_is_the_main_forecast_model_runs_alongside(self):
        self.assertEqual(self.info["forecastMethod"], "BASELINE_MA14")
        self.assertEqual(set(self.df["forecastMethod"]), {"BASELINE_MA14"})
        self.assertEqual(self.env["dataAsOf"], "2026-12-06")
        self.assertFalse(self.env["isSynthetic"])  # dự báo chính tính hoàn toàn từ hóa đơn
        self.assertIn("RSMART_HOA_DON", self.env["provenance"])
        self.assertIn("SHADOW:TRAINED_ON_SYNTHETIC_RETAILSMART_DATA", self.env["provenance"])
        self.assertEqual(self.env["contractVersion"], "1.7")
        board = self.env["summary"]["methodScoreboard"]
        self.assertEqual(board["gate"]["minWeeks"], 8)
        self.assertEqual(board["eligibleMethods"], [])  # 35 ngày hóa đơn → mới chấm được 1 tuần
        self.assertTrue(all("mới có 1/8 tuần" in m["reasons"][0] for k, m in board["methods"].items() if k != "BASELINE_MA14"))

    def test_baseline_value_is_14_day_mean_without_stockout_days(self):
        ff = HIST.forecast_frame()
        branches = set()
        for sku in ("SP000196", "SP000067", "SP000001"):
            last14 = ff[(ff["sku"] == sku) & (ff["date"] >= "2026-11-23")]["sales_units"].dropna()
            last28 = ff[(ff["sku"] == sku) & (ff["date"] >= "2026-11-09")]["sales_units"].dropna()
            # < 7 ngày còn hàng trong 14 ngày (SP000067 hết hàng từ 29/11) → trung bình 28 ngày
            use = last14 if len(last14) >= 7 else last28
            branches.add(len(last14) >= 7)
            rows = self.df[self.df["sku"] == sku]
            got = rows["baseExpectedUnits"]  # S9: số trước hệ số mùa vụ = trung bình 14 ngày, phẳng
            self.assertEqual(len(got), 21)
            self.assertAlmostEqual(float(got.iloc[0]), round(float(use.mean()), 4), places=4)
            self.assertTrue((got == got.iloc[0]).all())
            prod = rows["baseExpectedUnits"] * rows["seasonalFactor"]
            self.assertTrue(((rows["expectedUnits"] - prod).abs() < 1e-3).all())
        self.assertEqual(branches, {True, False})  # kiểm cả hai nhánh

    def test_model_runs_alongside_for_every_sku(self):
        # v4 không có mã hàng "lạ" với mô hình: mọi mặt hàng đủ 28 ngày đều có số của mô hình để so
        self.assertTrue(self.df["modelExpectedUnits"].notna().all())
        self.assertTrue((self.df["modelExpectedUnits"] >= 0).all())
        self.assertTrue(((self.df["p50"] <= self.df["p90"]) & (self.df["p90"] <= self.df["p95"])).all())

    def test_insufficient_history_listed_separately(self):
        self.assertEqual(self.env["summary"]["insufficientHistoryDays"], {"SP000015": 16})
        self.assertNotIn("SP000015", self.env["summary"]["coldStartSkus"])
        self.assertNotIn("SP000015", set(self.df["sku"]))
        from ai01_forecast_reader import AI01ForecastReader
        reader = AI01ForecastReader(envelope=self.env)
        self.assertIsNone(reader.unavailable_reason("SP000196", EVAL))
        self.assertIn("Mới có 16 ngày lịch sử bán thật (cần ≥ 28 ngày)", reader.unavailable_reason("SP000015", EVAL))
        self.assertEqual(len(reader.daily_demands("SP000196", EVAL, 7)), 7)
        self.assertEqual(reader.daily_demands("SP000196", EVAL + timedelta(days=3), 7), {})  # dữ liệu cũ > 2 ngày


class TestExportOnInvoices(unittest.TestCase):
    """Chuỗi AI-01 → 02/03/04 → 05 trên hóa đơn mẫu, ngày đánh giá 07/12/2026."""

    @classmethod
    def setUpClass(cls):
        import export_ai_outputs
        from ai_output_contract import read_envelope

        cls.tmp = tempfile.TemporaryDirectory()
        cls.old_out = os.environ.get("RETAILSMART_AI_OUTPUT_DIR")
        os.environ["RETAILSMART_AI_OUTPUT_DIR"] = cls.tmp.name
        rsmart_data.install_snapshot(SNAP, "seed")
        try:
            cls.status = export_ai_outputs.export_all(EVAL, source="seed")
            cls.env = {m: read_envelope(m) for m in ("AI-01", "AI-02", "AI-03", "AI-04", "AI-05")}
        finally:
            rsmart_data.clear_memo()

    @classmethod
    def tearDownClass(cls):
        if cls.old_out is None:
            os.environ.pop("RETAILSMART_AI_OUTPUT_DIR", None)
        else:
            os.environ["RETAILSMART_AI_OUTPUT_DIR"] = cls.old_out
        cls.tmp.cleanup()

    def test_all_modules_ok(self):
        self.assertTrue(self.status["ok"], self.status)

    def test_ai02_uses_fresh_forecast(self):
        recs = {r["sku"]: r for r in self.env["AI-02"]["records"]}
        self.assertNotEqual(recs["SP000196"]["alertLevel"], "INSUFFICIENT_DATA")
        self.assertEqual(recs["SP000015"]["alertLevel"], "INSUFFICIENT_DATA")
        self.assertTrue(self.env["AI-02"]["isSynthetic"])  # tồn kho còn lô mô phỏng chưa kiểm kê
        self.assertFalse(any("cũ" in w and "F-04" in w for w in self.env["AI-02"]["warnings"]))

    def test_ai05_evaluates_promotion_with_real_invoices_only(self):
        recs = {r["promotionId"]: r for r in self.env["AI-05"]["records"]}
        km = recs["KM_CH001_035"]  # giảm 10% trà xanh 23–27/11, có đủ 14 ngày hóa đơn trước KM
        self.assertNotIn(km["outcomeStatus"], ("INSUFFICIENT_BASELINE", "NOT_EVALUABLE", "INSUFFICIENT_DATA"))
        self.assertGreater(km["salesUpliftPct"], 0)  # kịch bản POS bán trà xanh nhiều hơn trong thời gian KM
        self.assertGreater(km["duringMetrics"]["unitsSold"], 0)
        self.assertGreater(km["baselineMetrics"]["unitsSold"], 0)
        self.assertEqual(km["provenanceTag"], "RSMART_HOA_DON")
        old = [r for k, r in recs.items() if k != "KM_CH001_035"]
        self.assertEqual(len(old), 34)
        self.assertTrue(all(r["outcomeStatus"] == "INSUFFICIENT_BASELINE" for r in old))
        self.assertEqual(self.env["AI-05"]["dataAsOf"], "2026-12-06")


if __name__ == "__main__":
    unittest.main()
