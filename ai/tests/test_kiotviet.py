"""S7 (19/11/2026): bộ dữ liệu neo hóa đơn thật KiotViet — làm sạch, ẩn danh, hệ số nhân, kéo dài không rò rỉ."""

from __future__ import annotations

import gzip
import json
import sys
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
sys.path.insert(0, str(SRC))

import kiotviet_data as kd  # noqa: E402
import kiotviet_extend as ke  # noqa: E402

SEED = Path(__file__).resolve().parent.parent.parent / "database" / "seed"


def _raw(rows):
    return pd.DataFrame(rows, columns=kd.USE_COLUMNS)


def _line(code, ts, group, sku, name, dvt, qty, value, vat=0):
    return [code, pd.Timestamp(ts), group, sku, name, dvt, qty, value, vat]


class MappingTest(unittest.TestCase):
    def test_targets_exist_in_rsmart(self):
        """Mọi nhóm cấp 1 / đơn vị đích có thật trong Danh_muc / Don_vi_tinh (CLAUDE.md §19: không thêm mã không tồn tại)."""
        l1 = {d["maDanhMuc"] for d in json.loads((SEED / "Danh_muc.json").read_text()) if d["capDo"] == 1}
        units = {d["maDonVi"] for d in json.loads((SEED / "Don_vi_tinh.json").read_text())}
        targets = set(kd.SUBGROUP_TO_L1.values()) | {c for _, c in kd.NAME_TO_L1} | set(kd.DEFAULT_UNIT_BY_L1)
        self.assertLessEqual(targets, l1)
        self.assertLessEqual(set(kd.UNIT_MAP.values()) | {kd.DEFAULT_UNIT} | set(kd.DEFAULT_UNIT_BY_L1.values())
                             | {c for _, c in kd.NAME_UNIT}, units)
        self.assertLessEqual(set(ke.TET_PEAK) | set(ke.HOLIDAY_LIFT), l1)

    def test_plain(self):
        self.assertEqual(kd.plain("  Đồ   Khô "), "do kho")
        self.assertEqual(kd.plain("BIA, ĐỒ UỐNG, THUỐC LÁ>>Thuốc Lá").split(">>")[-1], "thuoc la")


class CleanTest(unittest.TestCase):
    def setUp(self):
        self.raw = _raw([
            _line("HD100", "2026-09-01 22:00", "BIA, ĐỒ UỐNG, THUỐC LÁ>>Bia, Nước Có Cồn", "SP1", "Bia A", "Lon", 2, 20000, 2000),
            _line("HD100", "2026-09-01 22:00", "BIA, ĐỒ UỐNG, THUỐC LÁ>>Thuốc Lá", "SP2", "Thuốc B", "Gói", 1, 30000),
            _line("HD101", "2026-09-01 23:00", "THỰC PHẨM>>Đồ Khô", "SP3", "Trứng Gà", "Quả", 10, 30000),
            _line("HD101", "2026-09-01 23:00", "BÁNH KẸO CÁC LOẠI>>Snack, Bánh Cá, Bánh Gấu, Đồ Ăn Vặt...", "SP4", "Snack C", None, 1, 5000),
            _line("HDO99_1", "2026-09-01 23:10", "THỰC PHẨM>>Mì Tôm", "SP5", "Mì D", "Gói", 1, 4000),
            _line("HD102", "2026-09-01 23:20", "Nhóm lạ", "SP6", "Hàng E", "Gói", 1, 4000),
        ])

    def test_clean(self):
        r = kd.clean_lines(self.raw)
        lines = r.lines.set_index("sku")
        self.assertEqual(r.dropped["ma_hoa_don_la"], 1)
        self.assertEqual(r.dropped["thuoc_la_dong"], 1)
        self.assertEqual(r.dropped["khong_ghep_nhom_dong"], 1)
        self.assertEqual(sorted(lines.index), ["KV_SP1", "KV_SP3", "KV_SP4"])
        self.assertEqual(lines.loc["KV_SP1", "category_l1"], "DM_DO_UONG")
        self.assertEqual(lines.loc["KV_SP1", "value_vnd"], 22000)  # gồm VAT
        self.assertEqual(lines.loc["KV_SP3", "category_l1"], "DM_THIT_HAI_SAN")  # trứng theo tên
        self.assertEqual(lines.loc["KV_SP4", "unit_id"], "GOI")  # ĐVT trống → đơn vị phổ biến của nhóm
        self.assertNotIn("Người bán", r.lines.columns)
        self.assertNotIn("Mã khách hàng", r.lines.columns)

    def test_scale_and_daily(self):
        codes = pd.Series([100, 150, 1000, 1001, 2000])
        dates = pd.Series(["2026-09-01", "2026-09-01", "2026-09-02", "2026-09-02", "2026-09-03"])
        sc = kd.daily_scale(pd.DataFrame(), codes, dates)
        self.assertEqual(sc.loc["2026-09-02", "est_invoices"], 851)        # 1001 − 150
        self.assertEqual(sc.loc["2026-09-03", "est_invoices"], 999)        # 2000 − 1001
        self.assertEqual(sc.loc["2026-09-01", "est_invoices"], 925)        # ngày đầu: trung vị
        self.assertAlmostEqual(sc.loc["2026-09-02", "scale"], 425.5)
        lines = pd.DataFrame({"invoice_no": [1001], "ts": [pd.Timestamp("2026-09-02 23:00")], "date": ["2026-09-02"],
                              "sku": ["KV_X"], "category_l1": ["DM_DO_UONG"], "unit_id": ["LON"], "qty": [2.0],
                              "value_vnd": [20000]})
        d = kd.daily_sales(lines, sc).set_index("date")
        self.assertEqual(d.loc["2026-09-02", "sales_units"], 851.0)
        self.assertEqual(d.loc["2026-09-01", "sales_units"], 0.0)          # ngày không bán trong mẫu = 0
        self.assertEqual(d.loc["2026-09-02", "price_vnd"], 10000)


def _fake_clean(seed=0):
    rng = np.random.default_rng(seed)
    days = pd.date_range("2026-09-01", "2026-09-30").strftime("%Y-%m-%d")
    scale = pd.DataFrame({"sample_invoices": 100, "est_invoices": rng.integers(900, 1100, len(days)).astype(float)}, index=days)
    scale["scale"] = scale["est_invoices"] / 100
    rows = []
    for sku, l1, unit in (("KV_A", "DM_DO_UONG", "LON"), ("KV_B", "DM_BANH_KEO", "GOI"), ("KV_C", "DM_DO_UONG", "KG")):
        for d in days:
            rows.append({"date": d, "sku": sku, "sales_units": float(rng.poisson(3) * 10), "category_l1": l1,
                         "unit_id": unit, "price_vnd": 10000})
    return {"daily": pd.DataFrame(rows), "scale": scale}


class ExtendTest(unittest.TestCase):
    def test_shape_labels_and_real_kept(self):
        clean = _fake_clean()
        df = ke.build_dataset(clean)
        n_days = len(pd.date_range(ke.START, ke.END))
        self.assertEqual(len(df), 3 * n_days)
        self.assertEqual(list(df.columns), ke.COLUMNS)
        real = df[df["date"] >= ke.REAL_START]
        self.assertTrue((real["data_provenance"] == kd.REAL_PROVENANCE).all())
        self.assertTrue((df[df["date"] < ke.REAL_START]["data_provenance"] == kd.EXTENDED_PROVENANCE).all())
        exp = clean["daily"].set_index(["date", "sku"])["sales_units"]
        got = real.set_index(["date", "sku"])["sales_units"]
        self.assertTrue((got == exp.reindex(got.index)).all())  # tháng 9 giữ nguyên số thật
        gen = df[df["date"] < ke.REAL_START]
        self.assertTrue((gen["sales_units"] >= 0).all())
        self.assertTrue((gen[gen["unit_id"] == "LON"]["sales_units"] % 1 == 0).all())  # đơn vị rời = số nguyên
        self.assertEqual(df.isna().sum().sum(), 0)

    def test_no_leak_from_evaluation_days(self):
        """Phần kéo dài chỉ dựa vào 01–16/09: đổi số 17–30/09 → phần sinh không đổi (bài chấm điểm sạch)."""
        a = _fake_clean()
        b = _fake_clean()
        late = b["daily"]["date"] > ke.BASE_END
        b["daily"].loc[late, "sales_units"] = 99_999.0
        b["scale"].loc[b["scale"].index > ke.BASE_END, "est_invoices"] = 5.0
        da, db = ke.build_dataset(a), ke.build_dataset(b)
        gen = da["date"] < ke.REAL_START
        pd.testing.assert_series_equal(da.loc[gen, "sales_units"], db.loc[gen, "sales_units"])

    def test_season(self):
        from datetime import date
        self.assertEqual(ke.season_multiplier(date(2026, 2, 17), "DM_DO_UONG", 1), 0.15)   # mùng 1 Tết
        self.assertGreater(ke.season_multiplier(date(2026, 2, 15), "DM_BANH_KEO", 0), 2.0)  # sát Tết
        self.assertEqual(ke.season_multiplier(date(2026, 6, 10), "DM_SUA", 0), 1.0)


@unittest.skipUnless(ke.DATA_CSV.exists(), "chưa sinh bộ KiotViet (python ai/src/kiotviet_extend.py)")
class GeneratedFileTest(unittest.TestCase):
    def test_metadata_and_no_personal_data(self):
        meta = json.loads(ke.META_JSON.read_text(encoding="utf-8"))
        import hashlib
        self.assertEqual(hashlib.sha256(ke.DATA_CSV.read_bytes()).hexdigest(), meta["sha256"])
        header = gzip.open(ke.DATA_CSV, "rt", encoding="utf-8").readline().strip().split(",")
        self.assertEqual(header, ke.COLUMNS)  # chỉ cột tổng hợp — không người bán / khách hàng / mã hóa đơn
        self.assertNotIn("Thuốc", json.dumps(meta, ensure_ascii=False).split('"by_category_l1"')[1])

    def test_not_tracked_by_git(self):
        import subprocess
        root = Path(__file__).resolve().parent.parent.parent
        for p in (kd.RAW_PATH, ke.DATA_CSV):
            r = subprocess.run(["git", "check-ignore", "-q", str(p)], cwd=root)
            self.assertEqual(r.returncode, 0, f"{p.name} phải nằm ngoài git (dữ liệu cửa hàng khác)")


if __name__ == "__main__":
    unittest.main()
