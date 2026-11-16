"""Phase 6 · S1 — AI đọc DB rsmart (chỉ đọc), HSD/lead time đo được (F-02), ngày giờ VN (F-14), quy tắc chung (F-07).

Chạy trên database/seed (RSMART_AI_SOURCE=seed) nên không cần MongoDB.
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")  # test chạy trên database/seed, không cần MongoDB

import importlib
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import category_config as cc  # noqa: E402
import rsmart_data  # noqa: E402
from business_rules import load_business_rules, rules_from_cau_hinh  # noqa: E402
from catalog_facts import LeadTimeBook, shelf_life_table  # noqa: E402
from rsmart_adapter import category_tree, legacy_lots, legacy_promotions  # noqa: E402
from rsmart_data import RsmartDataError, RsmartSnapshot, load_snapshot, vn_date  # noqa: E402

SNAP = load_snapshot("seed")


class TestSnapshot(unittest.TestCase):
    def test_seed_snapshot_shape(self):
        self.assertEqual(SNAP.source, "SEED")
        self.assertEqual(len(SNAP.coll("San_pham")), 696)
        self.assertNotIn("Khach_hang", SNAP.collections)  # dữ liệu cá nhân không bao giờ vào AI
        lot = SNAP.coll("Lo_hang")[0]
        self.assertNotIn("_id", lot)
        self.assertIsInstance(lot["soLuongTon"], str)  # Decimal128 → chuỗi thập phân
        self.assertRegex(lot["ngayNhap"], r"^\d{4}-\d{2}-\d{2}T.*Z$")
        self.assertNotIn("taiKhoanNhanTien", SNAP.coll("Cua_hang")[0])

    def test_vn_business_date_not_utc_slice(self):
        # 23:00Z ngày 14 = 06:00 ngày 15 giờ VN (cắt [:10] sẽ ra ngày 14 — lỗi F-14)
        self.assertEqual(vn_date("2025-01-14T23:00:00.000Z"), "2025-01-15")
        self.assertEqual(vn_date("2025-01-14T16:59:59.999Z"), "2025-01-14")
        self.assertEqual(vn_date("2027-03-03"), "2027-03-03")

    def test_lots_keep_business_dates(self):
        lots = legacy_lots(SNAP)
        self.assertTrue(all(l["hanSuDung"] is None or len(l["hanSuDung"]) == 10 for l in lots))
        self.assertTrue(all(len(l["ngayNhap"]) == 10 for l in lots))


class TestReadOnlyGuard(unittest.TestCase):
    class _FakeDb:
        def __init__(self, actions):
            self.actions = actions

        def command(self, *_a, **_k):
            return {"authInfo": {"authenticatedUsers": [{"user": "x"}],
                                 "authenticatedUserPrivileges": [{"actions": self.actions}]}}

    def test_account_with_write_privilege_is_rejected(self):
        with self.assertRaises(RsmartDataError) as ctx:
            rsmart_data._check_read_only(self._FakeDb(["find", "insert", "update"]))
        self.assertIn("INV-01", str(ctx.exception))

    def test_read_only_account_passes(self):
        rsmart_data._check_read_only(self._FakeDb(["find", "listCollections", "collStats"]))

    def test_connection_error_never_contains_uri(self):
        secret = "matkhau-bi-mat-123"
        old = os.environ.get("RSMART_AI_MONGODB_URI")
        os.environ["RSMART_AI_MONGODB_URI"] = f"mongodb://rsmart_ai:{secret}@127.0.0.1:1/rsmart?directConnection=true"
        try:
            with self.assertRaises(RsmartDataError) as ctx:
                rsmart_data._read_mongo(timeout_ms=300)
            self.assertNotIn(secret, str(ctx.exception))
            self.assertNotIn("mongodb://", str(ctx.exception))
        finally:
            if old is None:
                os.environ.pop("RSMART_AI_MONGODB_URI", None)
            else:
                os.environ["RSMART_AI_MONGODB_URI"] = old


class TestCategoryConfig(unittest.TestCase):
    def test_config_codes_exist_in_danh_muc(self):
        """CLAUDE.md §19: không thêm cấu hình theo mã nhóm khi mã đó không có trong Danh_muc (gốc của F-02)."""
        level1 = category_tree(SNAP).level1_codes()
        for table in (cc.LEAD_TIME_DAYS, cc.SAFETY_BUFFER_DAYS, cc.SHELF_LIFE_DAYS_AT_RECEIPT):
            self.assertLessEqual(set(table), level1)
        self.assertEqual(set(cc.LEAD_TIME_DAYS), level1)
        self.assertEqual(set(cc.SAFETY_BUFFER_DAYS), level1)


class TestShelfLifeF02(unittest.TestCase):
    TABLE = shelf_life_table(SNAP)

    def test_every_perishable_sku_has_measured_or_explicit_shelf_life(self):
        """F-02 (CLAUDE.md §16.2): hàng dễ hỏng phải có HSD đo được từ lô hoặc cấu hình tường minh — không mặc định."""
        bad = [s["maSKU"] for s in SNAP.coll("San_pham") if s["deHong"] and self.TABLE[s["maSKU"]].status == "DEFAULT"]
        self.assertEqual(bad, [])

    def test_fresh_food_uses_short_shelf_life_from_lots(self):
        tree = category_tree(SNAP)
        for l1 in ("DM_RAU_CU_TRAI_CAY", "DM_THIT_HAI_SAN"):
            vals = [self.TABLE[s["maSKU"]].value for s in SNAP.coll("San_pham")
                    if s["deHong"] and tree.level1(s["maDanhMuc"]) == l1]
            self.assertTrue(vals)
            self.assertLessEqual(sorted(vals)[len(vals) // 2], 14, l1)  # cấu hình cũ rơi về 180 ngày

    def test_untracked_items_have_no_shelf_life_guard(self):
        s = next(p for p in SNAP.coll("San_pham") if not p["theoDoiHanSuDung"])
        self.assertEqual(self.TABLE[s["maSKU"]].status, "NOT_TRACKED")
        self.assertIsNone(self.TABLE[s["maSKU"]].value)


class TestLeadTime(unittest.TestCase):
    def test_from_supplier_terms_then_category(self):
        book = LeadTimeBook(SNAP)
        term = SNAP.coll("NCC_San_pham")[0]
        fact = book.lead_time_for(term["maSKU"], term["maNhaCungCap"])
        self.assertEqual(fact.value, float(term["leadTimeNgay"]))
        self.assertEqual(fact.status, term["nguonLeadTime"])

    def test_measured_needs_three_receipts(self):
        cols = {k: list(v) for k, v in SNAP.collections.items()}
        sku, ncc = "SP000001", "NCC034"
        for i, (ordered, received) in enumerate([("2026-11-01", "2026-11-03"), ("2026-11-05", "2026-11-09"),
                                                 ("2026-11-10", "2026-11-13")]):
            cols["Dat_hang_nhap"].append({"maDatHangNhap": f"DHN90000{i}", "maNhaCungCap": ncc,
                                          "ngayDatHang": f"{ordered}T03:00:00.000Z"})
            cols["Phieu_nhap"].append({"maPhieuNhap": f"PN90000{i}", "loaiPhieu": "NHAP_MUA", "trangThai": "HOAN_THANH",
                                       "maNhaCungCap": ncc, "maDatHangNhap": f"DHN90000{i}",
                                       "thoiDiemNhap": f"{received}T03:00:00.000Z", "chiTiet": [{"maSKU": sku}]})
            snap = RsmartSnapshot("SEED", SNAP.read_at, "seed", cols)
            fact = LeadTimeBook(snap).lead_time_for(sku, ncc)
            self.assertEqual(fact.status, "MEASURED" if i == 2 else "ESTIMATED")
        self.assertEqual(fact.value, 3.0)  # median(2, 4, 3)


class TestPromotionsF14(unittest.TestCase):
    def test_promo_from_15_01_is_active_on_15_01_vn_not_14_01(self):
        """CLAUDE.md §16.2 (timezone): KM "15/01" lưu 2025-01-14T17:00Z có hiệu lực ngày 15/01 giờ VN, không phải 14/01."""
        from pricing.promo_checker import find_active_promotions_for_sku

        km = next(k for k in legacy_promotions(SNAP) if k["maKhuyenMai"] == "KM_CH001_001")
        self.assertEqual((km["ngayBatDau"], km["ngayKetThuc"]), ("2025-01-15", "2025-02-03"))
        active = dict(km, dangKinhDoanh=True)  # giả lập đang kích hoạt
        leaf = km["maDanhMucApDung"][0]
        self.assertEqual(len(find_active_promotions_for_sku("X", leaf, date(2025, 1, 15), [active])), 1)
        self.assertEqual(len(find_active_promotions_for_sku("X", leaf, date(2025, 1, 14), [active])), 0)

    def test_category_scope_expands_to_leaves(self):
        km = next(k for k in legacy_promotions(SNAP) if k["maKhuyenMai"] == "KM_CH001_001")  # nhóm Bánh kẹo
        tree = category_tree(SNAP)
        self.assertIn("DM_SNACK", km["maDanhMucApDung"])
        self.assertTrue(all(tree.level1(c) == "DM_BANH_KEO" for c in km["maDanhMucApDung"]))
        self.assertFalse(km["dangKinhDoanh"])  # KM đã kết thúc không còn hiệu lực ở quầy


class TestBusinessRulesF07(unittest.TestCase):
    def test_rules_come_from_cau_hinh(self):
        rules = rules_from_cau_hinh(SNAP.coll("Cau_hinh")[0])
        self.assertEqual(rules["markdown"], {"maxDiscountRate": 0.30, "minGrossMarginRate": 0.05,
                                             "priceRoundingUnitVnd": 100})
        self.assertEqual(rules["ai"]["staleAfterHours"], 36)

    def _reload_with_cap(self, cap):
        import pricing.config as pcfg
        import promotion_analytics.config as acfg

        if cap is None:
            os.environ.pop("RETAILSMART_BUSINESS_RULES_PATH", None)
        else:
            tmp = Path(tempfile.mkdtemp()) / "rules.json"
            tmp.write_text(json.dumps({"markdown": {"maxDiscountRate": cap, "minGrossMarginRate": 0.05,
                                                    "priceRoundingUnitVnd": 100}}))
            os.environ["RETAILSMART_BUSINESS_RULES_PATH"] = str(tmp)
        importlib.reload(pcfg)
        importlib.reload(acfg)
        return pcfg, acfg

    def test_ai03_and_ai05_share_the_same_cap_030_and_040(self):
        """CLAUDE.md §16.2: AI-03 và AI-05 cho cùng kết luận an toàn với cùng quy tắc (trần 30% và 40%)."""
        from promotion_analytics.financial_guardrails import evaluate_financial_safety
        from promotion_analytics.schemas import FinancialSafetyStatus

        try:
            for cap in (0.30, 0.40):
                pcfg, acfg = self._reload_with_cap(cap)
                self.assertEqual(pcfg.MAX_DISCOUNT_RATE, cap)
                self.assertEqual(acfg.MAX_DISCOUNT_RATE, cap)
                self.assertEqual(acfg.PRICE_ROUNDING_UNIT, 100)  # trước F-07: 500
                status, flags = evaluate_financial_safety([], _metrics(), configured_pct_discount=0.35)
                if cap == 0.30:
                    self.assertIn("CONFIGURED_DISCOUNT_EXCEEDS_30PCT", flags)
                else:
                    self.assertNotIn("CONFIGURED_DISCOUNT_EXCEEDS_30PCT", flags)
                    self.assertEqual(status, FinancialSafetyStatus.SAFE)
        finally:
            self._reload_with_cap(None)
        self.assertEqual(load_business_rules()["markdown"]["maxDiscountRate"], 0.30)


def _metrics():
    from promotion_analytics.schemas import WindowPerformanceMetrics

    fields = WindowPerformanceMetrics.__dataclass_fields__
    values = {name: 0 for name in fields}
    values.update({"window_name": "DURING", "gross_margin_pct": 20.0})
    return WindowPerformanceMetrics(**values)


if __name__ == "__main__":
    unittest.main()
