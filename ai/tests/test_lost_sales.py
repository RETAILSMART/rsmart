"""Khách hỏi mà hết hàng (Nhu_cau_bi_mat — chủ dự án chốt 18/11/2026) trong lớp AI.

- AI đọc chỉ mã hàng / mô tả / số lượng / thời điểm (không đọc người ghi, ca), cửa sổ theo ngày nghiệp vụ.
- Lịch sử bán: ngày có khách hỏi mà hết → ngày bị kiểm duyệt; KHÔNG cộng số lượng khách nói vào cầu; hàng chưa kinh doanh,
  ngày sau dữ liệu cuối, ngày trước khi mở bán bị bỏ qua.
- AI-02 / AI-04: `lostSalesCount7d` + câu "Khách hỏi mà hết hàng N lần trong 7 ngày qua" trong lý do; summary lostSales.
Dữ liệu: database/seed + bộ hóa đơn mẫu 35 ngày (không cần MongoDB).
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import copy
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import rsmart_data  # noqa: E402
from rsmart_sales_history import build_sales_history, lost_sales_counts  # noqa: E402
from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot  # noqa: E402

EVAL = SAMPLE_EVAL_DATE
BASE = sample_snapshot()
BASE_HIST = build_sales_history(BASE, as_of=EVAL)
SKU = BASE_HIST.eligible_skus[0]
SKU2 = BASE_HIST.eligible_skus[1]


def lost(sku, day, qty=None, mo_ta=None):
    return {"maSKU": sku, "moTaHangHoa": mo_ta, "soLuongUocTinh": qty, "ngayNghiepVu": day.isoformat(),
            "thoiDiem": f"{day.isoformat()}T05:00:00.000Z"}


def with_lost(records):
    snap = copy.copy(BASE)
    snap.collections = {**BASE.collections, "Nhu_cau_bi_mat": list(records)}
    return snap


def row(hist, sku, day):
    f = hist.frame
    return f[(f["sku"] == sku) & (f["date"] == day.isoformat())].iloc[0]


class TestReader(unittest.TestCase):
    def test_projection_without_staff_and_windowed(self):
        proj = rsmart_data.COLLECTIONS["Nhu_cau_bi_mat"]
        self.assertEqual(set(proj), {"maSKU", "moTaHangHoa", "soLuongUocTinh", "thoiDiem", "ngayNghiepVu"})
        self.assertNotIn("maNguoiDung", proj)
        self.assertNotIn("maCa", proj)
        self.assertEqual(rsmart_data.WINDOWED["Nhu_cau_bi_mat"], "ngayNghiepVu")

    def test_seed_reads_empty(self):
        self.assertEqual(rsmart_data.load_snapshot("seed").collections.get("Nhu_cau_bi_mat"), [])


class TestCensoring(unittest.TestCase):
    def test_lost_sale_day_is_censored_without_adding_quantity(self):
        end = BASE_HIST.data_end
        days = [end - timedelta(days=i) for i in range(3, 10)]
        day = next(d for d in days if not row(BASE_HIST, SKU, d)["is_censored"])
        before = row(BASE_HIST, SKU, day)["sales_units"]
        start = BASE_HIST.sku_start[SKU]
        hist = build_sales_history(with_lost([
            lost(SKU, day, "50"),
            lost(SKU, day),  # hai lần cùng ngày → một ngày
            lost(None, day, mo_ta="pin AAA"),  # hàng chưa kinh doanh → không vào lịch sử
            lost(SKU2, end + timedelta(days=1)),  # sau ngày dữ liệu cuối (đang bán dở) → bỏ
            lost(SKU2, start - timedelta(days=5)),  # trước khi mở bán → bỏ
        ]), as_of=EVAL)
        r = row(hist, SKU, day)
        self.assertTrue(r["is_censored"])
        self.assertEqual(r["sales_units"], before)  # không cộng 50 khách nói vào cầu
        ff = hist.forecast_frame()
        self.assertTrue(ff[(ff["sku"] == SKU) & (ff["date"] == day.isoformat())]["sales_units"].isna().all())
        self.assertEqual(hist.stats["lostSalesSkuDays"], 1)
        self.assertEqual(hist.stats["lostSalesOnlyCensoredSkuDays"], 1)
        self.assertEqual(hist.stats["censoredSkuDays"], BASE_HIST.stats["censoredSkuDays"] + 1)
        self.assertEqual(int(hist.frame[hist.frame["sku"] == SKU2]["is_censored"].sum()),
                         int(BASE_HIST.frame[BASE_HIST.frame["sku"] == SKU2]["is_censored"].sum()))

    def test_counts_window(self):
        end = EVAL - timedelta(days=1)
        snap = with_lost([lost(SKU, end), lost(SKU, end - timedelta(days=6)), lost(SKU, end - timedelta(days=7)),
                          lost(SKU2, end + timedelta(days=1)), lost(None, end, mo_ta="x")])
        self.assertEqual(lost_sales_counts(snap, end, 7), {SKU: 2})


class TestExportReasons(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import export_ai_outputs
        from ai_output_contract import read_envelope

        cls.tmp = tempfile.TemporaryDirectory()
        cls.old_out = os.environ.get("RETAILSMART_AI_OUTPUT_DIR")
        os.environ["RETAILSMART_AI_OUTPUT_DIR"] = cls.tmp.name
        end = EVAL - timedelta(days=1)
        rsmart_data.install_snapshot(with_lost([
            lost(SKU, end, "3"), lost(SKU, end - timedelta(days=1)), lost(SKU, end - timedelta(days=2)),
            lost(SKU2, end - timedelta(days=10)),  # ngoài 7 ngày
        ]), "seed")
        try:
            export_ai_outputs.export_all(EVAL, source="seed", only=["AI-01", "AI-02", "AI-04"])
            cls.env = {m: read_envelope(m) for m in ("AI-02", "AI-04")}
        finally:
            rsmart_data.clear_memo()
            if cls.old_out is None:
                os.environ.pop("RETAILSMART_AI_OUTPUT_DIR", None)
            else:
                os.environ["RETAILSMART_AI_OUTPUT_DIR"] = cls.old_out

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def _check(self, module, reason_key):
        env = self.env[module]
        self.assertEqual(env["contractVersion"], "1.6")
        by_sku = {r["sku"]: r for r in env["records"]}
        self.assertEqual(by_sku[SKU]["lostSalesCount7d"], 3)
        self.assertIn("Khách hỏi mà hết hàng 3 lần trong 7 ngày qua.", by_sku[SKU][reason_key])
        if SKU2 in by_sku:
            self.assertEqual(by_sku[SKU2]["lostSalesCount7d"], 0)
            self.assertNotIn("Khách hỏi mà hết hàng", by_sku[SKU2][reason_key])
        self.assertEqual(env["summary"]["lostSales"], {"windowDays": 7, "records": 3, "skus": 1})

    def test_ai02(self):
        self._check("AI-02", "riskReason")

    def test_ai04(self):
        self._check("AI-04", "reason")


if __name__ == "__main__":
    unittest.main()
