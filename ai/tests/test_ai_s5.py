"""Phase 6 · S5 — giá & khuyến mại (CLAUDE.md §12 AI-03 / AI-05; F-06, F-07, F-16).

Quyết định chủ dự án 17/11/2026 được kiểm ở đây: độ co giãn = số tham khảo theo nhóm khi chưa có hóa đơn, có hóa đơn đủ
ngày giảm giá thì co về số đo; AI-03 thêm tồn chậm / tồn đọng và giờ vàng cuối ngày (từ 20:00); KHÔNG bán dưới giá vốn
(mọi giá đề xuất giữ biên ≥ sàn). Không cần MongoDB (seed + bộ hóa đơn mẫu + dữ liệu tổng hợp trong test).
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import rsmart_data  # noqa: E402
import pricing.config as pcfg  # noqa: E402
import promotion_analytics.config as acfg  # noqa: E402
from pricing.discount_engine import (  # noqa: E402
    analyze_batch_discount,
    analyze_slow_moving,
    calculate_max_safe_discount,
    round_discounted_price_safely,
)
from pricing.elasticity import (  # noqa: E402
    SOURCE_CATEGORY,
    SOURCE_PRIOR,
    SOURCE_SKU,
    Elasticity,
    ElasticityBook,
    fit_sku_elasticity,
)
from pricing.markdown_optimizer import optimize_lot, optimize_slow_moving  # noqa: E402
from pricing.schemas import DiscountStatus, NearExpiryBatch  # noqa: E402
from promotion_analytics.causal import SalesCube, evaluate, placebo_false_positive_rate  # noqa: E402
from promotion_analytics.schemas import SalesLineItem  # noqa: E402
from rsmart_sales_history import SalesHistory  # noqa: E402

T0 = date(2026, 12, 7)
PRIOR = Elasticity(-2.0, SOURCE_PRIOR, 0.0, 0)


class TestF16Rounding(unittest.TestCase):
    """Cùng bộ ca với frontend/src/domain/pricing.test.ts — Python giờ trùng hệ thống ở cả 2 điểm giữa."""

    CASES = [  # (P, C, d, giá hệ thống)
        (22000, 15000, 0.1, 19800), (35000, 25000, 0.15, 29800), (45000, 32000, 0.2, 36000),
        (12000, 10500, 0.12, 11100), (19000, 16700, 0.3, 17600), (138000, 95000, 0.25, 103500),
        (15000, 10000, 0.33, 10600), (9000, 6000, 0.05, 8600), (175000, 120000, 0.22, 136500),
        (7000, 4000, 0.4, 4900), (48000, 46000, 0.1, 48000), (22000, 19400, 0.02, 21600), (21000, 14000, 0.05, 20000),
        (25000, 15000, 0.15, 21300), (13000, 8000, 0.15, 11100),  # điểm giữa: trước F-16 Python ra 21.200 / 11.000
    ]

    def test_matches_system_rounding(self):
        for P, C, d, expected in self.CASES:
            price, _eff, margin = round_discounted_price_safely(P, C, d, 100, 0.05, 0.30)
            self.assertEqual(price, expected, (P, C, d))
            if price < P:
                self.assertGreaterEqual(margin, 0.05)

    def test_integer_result(self):
        price, _e, _m = round_discounted_price_safely(25000, 15000, 0.15, 100, 0.05, 0.30)
        self.assertEqual(price, int(price))


class TestElasticity(unittest.TestCase):
    def test_prior_by_category(self):
        book = ElasticityBook({"S1": "DM_BANH_KEO", "S2": "DM_KHONG_CO"})
        self.assertEqual(book.for_sku("S1").value, pcfg.ELASTICITY_PRIOR_BY_CATEGORY["DM_BANH_KEO"])
        self.assertEqual(book.for_sku("S2").value, pcfg.DEFAULT_ELASTICITY_PRIOR)
        self.assertEqual(book.for_sku("S1").source, SOURCE_PRIOR)

    def test_prior_categories_exist_in_danh_muc(self):
        codes = {d["maDanhMuc"] for d in rsmart_data.load_snapshot("seed").coll("Danh_muc")}
        self.assertTrue(set(pcfg.ELASTICITY_PRIOR_BY_CATEGORY) <= codes)
        self.assertTrue(set(pcfg.GOLDEN_HOUR_LEAF_CATEGORIES) <= codes)

    def test_shrinkage(self):
        book = ElasticityBook({"S1": "DM_BANH_KEO", "S2": "DM_BANH_KEO"}, {"S1": (-3.0, 21)})
        e1, e2 = book.for_sku("S1"), book.for_sku("S2")
        prior = pcfg.ELASTICITY_PRIOR_BY_CATEGORY["DM_BANH_KEO"]
        group = 0.5 * -3.0 + 0.5 * prior  # 21 ngày giảm giá → nửa số đo, nửa số tham khảo
        self.assertAlmostEqual(e2.value, round(group, 4))
        self.assertEqual(e2.source, SOURCE_CATEGORY)
        self.assertAlmostEqual(e1.value, round(0.5 * -3.0 + 0.5 * group, 4))
        self.assertEqual((e1.source, e1.weight), (SOURCE_SKU, 0.5))

    def test_fit_recovers_true_elasticity(self):
        rng = np.random.default_rng(3)
        n = 140
        ratio = np.where(rng.random(n) < 0.25, rng.choice([0.8, 0.85, 0.9], n), 1.0)
        dow = np.arange(n) % 7
        lam = 8.0 * ratio ** -2.0 * np.where(dow >= 5, 1.3, 1.0)
        units = rng.poisson(lam).astype(float)
        e, n_disc = fit_sku_elasticity(units, ratio, dow)
        self.assertAlmostEqual(e, -2.0, delta=0.4)
        self.assertGreaterEqual(n_disc, pcfg.ELASTICITY_MIN_DISCOUNT_DAYS)

    def test_fit_needs_discount_days(self):
        units = np.full(90, 5.0)
        self.assertIsNone(fit_sku_elasticity(units, np.ones(90), np.arange(90) % 7))


class TestOptimizer(unittest.TestCase):
    def test_overstocked_lot_gets_discount_and_less_waste(self):
        opt = optimize_lot(qty=40, mu=20, var=20, price=20000, cost=12000, elasticity=PRIOR, max_safe=0.30)
        self.assertGreater(opt.best.discount, 0)
        self.assertLess(opt.best.expected_left, opt.base.expected_left)
        self.assertGreater(opt.best.objective, opt.base.objective)
        self.assertTrue(all(s.discount <= 0.30 + 1e-9 for s in opt.ladder))

    def test_enough_demand_no_discount(self):
        opt = optimize_lot(qty=10, mu=40, var=40, price=20000, cost=12000, elasticity=PRIOR, max_safe=0.30)
        self.assertEqual(opt.best.discount, 0)

    def test_zero_demand_no_discount(self):
        opt = optimize_lot(qty=10, mu=0, var=0, price=20000, cost=12000, elasticity=PRIOR, max_safe=0.30)
        self.assertEqual(opt.best.discount, 0)
        self.assertEqual(opt.best.expected_left, 10)

    def test_cannibalization_lowers_discount(self):
        free = optimize_lot(qty=40, mu=20, var=20, price=20000, cost=12000, elasticity=PRIOR, max_safe=0.30)
        cann = optimize_lot(qty=40, mu=20, var=20, price=20000, cost=12000, elasticity=PRIOR, max_safe=0.30,
                            newer_stock=500)
        self.assertLessEqual(cann.best.discount, free.best.discount)
        self.assertGreater(sum(s.cannibalization for s in cann.ladder), 0)

    def test_ladder_respects_safe_cap(self):
        cap = calculate_max_safe_discount(20000, 17000, 0.05, 0.30)  # ≈ 10,5%
        opt = optimize_lot(qty=40, mu=20, var=20, price=20000, cost=17000, elasticity=PRIOR, max_safe=cap)
        for s in opt.ladder:
            self.assertGreaterEqual((s.price - 17000) / s.price, 0.05 - 1e-9)

    def test_slow_moving_reaches_target_runway(self):
        opt = optimize_slow_moving(qty=300, daily_mu=2.0, daily_var=2.0, price=30000, cost=20000, elasticity=PRIOR,
                                   max_safe=0.30)
        self.assertGreater(opt.best.discount, 0)
        self.assertGreater(opt.best.expected_sold, opt.base.expected_sold)


def batch(qty, days_left, leaf="DM_BANH_KEO_KHAC", price=20000, cost=12000):
    return NearExpiryBatch("LH202612_0001", "SP1", "Hàng thử", leaf, T0 + timedelta(days=days_left), days_left, qty,
                           cost, price)


class TestAI03Analysis(unittest.TestCase):
    def test_expected_value_near_expiry(self):
        r = analyze_batch_discount(batch(40, 3), allocated_demand=15, ipr=40 / 15, current_date=T0, promotions_data=[],
                                   elasticity=PRIOR, demand_variance=20)
        self.assertEqual((r.status, r.method, r.record_type, r.record_key),
                         (DiscountStatus.SUGGESTED, "EXPECTED_VALUE", "NEAR_EXPIRY", "LH202612_0001"))
        self.assertLess(r.expected_waste_units, r.expected_waste_units_no_discount)
        self.assertEqual(r.promo_end, T0 + timedelta(days=2))
        self.assertEqual(r.elasticity_source, SOURCE_PRIOR)
        self.assertEqual(r.confidence, "LOW")
        self.assertGreaterEqual(r.effective_gross_margin, 0.05)
        self.assertTrue(r.discount_ladder)

    def test_golden_hour(self):
        gh = {"dailyMean": 20.0, "dailyVar": 25.0, "share": 0.25, "shareSource": "CONFIGURED"}
        r = analyze_batch_discount(batch(25, 1, leaf="DM_BANH_MI_NGOT"), allocated_demand=20, ipr=1.25,
                                   current_date=T0, promotions_data=[], elasticity=PRIOR, golden_hour=gh)
        self.assertEqual(r.record_type, "GOLDEN_HOUR")
        self.assertEqual((r.time_window_from, r.time_window_to), ("20:00", "23:59"))
        self.assertEqual(r.promo_end, T0)
        self.assertEqual(r.status, DiscountStatus.SUGGESTED)  # còn ~10 lúc 20:00, nhu cầu khung giờ 5
        sold_out = analyze_batch_discount(batch(10, 1, leaf="DM_BANH_MI_NGOT"), allocated_demand=20, ipr=0.5,
                                          current_date=T0, promotions_data=[], elasticity=PRIOR, golden_hour=gh)
        self.assertEqual(sold_out.status, DiscountStatus.NO_DISCOUNT_NEEDED)
        self.assertIn("bán hết trước 20:00", sold_out.reason)

    def test_without_elasticity_keeps_heuristic(self):
        r = analyze_batch_discount(batch(40, 3), allocated_demand=15, ipr=40 / 15, current_date=T0, promotions_data=[])
        self.assertEqual(r.method, "HEURISTIC_IPR")

    def test_slow_moving(self):
        r = analyze_slow_moving("SP1", "Hàng thử", "DM_X", 300, 2.0, 2.0, 30000, 20000, PRIOR, T0, [])
        self.assertEqual((r.status, r.record_type, r.record_key, r.method),
                         (DiscountStatus.SUGGESTED, "SLOW_MOVING", "SP1", "TARGET_RUNWAY"))
        self.assertIsNone(r.expiry_date)
        self.assertGreater(r.freed_capital_vnd, 0)
        self.assertLess(r.runway_days_after, r.runway_days_before)
        self.assertGreaterEqual(r.effective_gross_margin, 0.05)
        self.assertEqual(r.promo_end, T0 + timedelta(days=pcfg.SLOW_MOVING_PROMO_DAYS - 1))

    def test_dead_stock_trial_and_no_below_cost(self):
        r = analyze_slow_moving("SP1", "Hàng thử", "DM_X", 50, 0.0, None, 30000, 20000, PRIOR, T0, [],
                                days_since_last_sale=40)
        self.assertEqual((r.status, r.method), (DiscountStatus.SUGGESTED, "TRIAL"))
        self.assertAlmostEqual(r.proposed_discount, pcfg.DEAD_STOCK_TRIAL_DISCOUNT, places=2)
        thin = analyze_slow_moving("SP1", "Hàng thử", "DM_X", 300, 2.0, 2.0, 21000, 20000, PRIOR, T0, [])
        self.assertEqual(thin.status, DiscountStatus.NO_SAFE_DISCOUNT)


class TestGoldenHourShare(unittest.TestCase):
    def test_measured_from_invoices(self):
        from pricing.db_reader import golden_hour_share
        from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot
        from rsmart_sales_history import build_sales_history
        snap = sample_snapshot()
        share, src = golden_hour_share(snap, build_sales_history(snap, as_of=SAMPLE_EVAL_DATE),
                                       pcfg.GOLDEN_HOUR_LEAF_CATEGORIES, 20, 0.25, 14)
        self.assertIn(src, ("MEASURED_FROM_INVOICES", "CONFIGURED"))
        self.assertTrue(0 <= share <= 1)
        share0, src0 = golden_hour_share(snap, None, pcfg.GOLDEN_HOUR_LEAF_CATEGORIES, 20, 0.25, 14)
        self.assertEqual((share0, src0), (0.25, "CONFIGURED"))


def synthetic_cube(effect: float = 0.0, cannib: float = 0.0, days: int = 170, seed: int = 7):
    """5 mặt hàng cùng nhóm, Poisson(10)/ngày; KM cho A ngày 140–146: lượng × (1 + effect), lãi 1.500đ/sp (thường
    2.000đ); B giảm `cannib` trong KM."""
    rng = np.random.default_rng(seed)
    start = date(2026, 1, 1)
    rows, lines = [], {}
    promo = (start + timedelta(days=140), start + timedelta(days=146))
    for sku in ["A", "B", "C", "D", "E"]:
        for i in range(days):
            d = start + timedelta(days=i)
            lam = 10.0
            in_promo = promo[0] <= d <= promo[1]
            if in_promo and sku == "A":
                lam *= 1 + effect
            if in_promo and sku == "B":
                lam *= 1 - cannib
            q = float(rng.poisson(lam))
            rows.append({"date": d, "sku": sku, "sales_units": q, "is_censored": False})
            gp_unit = 1500.0 if (in_promo and sku == "A") else 2000.0
            if q:
                lines.setdefault(sku, []).append(SalesLineItem(
                    f"{sku}{i}", f"HD{i}", d, sku, None, q, 10000, 0, 10000, 10000 - gp_unit, q * 10000,
                    q * (10000 - gp_unit), 0, in_promo and sku == "A", gp_unit / 100))
    frame = pd.DataFrame(rows)
    hist = SalesHistory(frame, start, start + timedelta(days=days - 1), {s: start for s in "ABCDE"})
    return SalesCube(hist, lines, {s: 2000.0 for s in "ABCDE"}), promo


class TestAI05Counterfactual(unittest.TestCase):
    def test_strong_promotion_ci_above_zero(self):
        cube, (a, b) = synthetic_cube(effect=2.0, cannib=0.2)
        r = evaluate(cube, ["A"], ["B", "C", "D", "E"], a, b, "BASELINE_MA14", {"A": {a + timedelta(days=i) for i in range(7)}})
        self.assertGreaterEqual(len(r.placebo), acfg.PLACEBO_MIN_WINDOWS)
        self.assertAlmostEqual(r.stat.units_actual - r.stat.units_cf, 140, delta=40)  # +200% × 10 × 7
        self.assertGreater(r.stat.cannib_units, 0)  # B giảm trong KM → ăn mòn dương
        self.assertGreater(r.ci[0], 0)
        self.assertAlmostEqual(r.net, r.stat.incremental_gp - r.stat.cannib_gp - r.stat.pull_gp, places=6)

    def test_null_promotion_rarely_called_effective(self):
        """KM không tăng lượng bán (chỉ giảm lãi / sp): trên 10 bộ dữ liệu, kết luận nhầm 'hiệu quả' ≤ 2 lần
        (khoảng 95% → kỳ vọng ~2,5% mỗi phía)."""
        wrong = 0
        for seed in range(10):
            cube, (a, b) = synthetic_cube(effect=0.0, seed=seed)
            r = evaluate(cube, ["A"], ["B", "C", "D", "E"], a, b, "BASELINE_MA14", {})
            wrong += int(r.ci[0] > 0)
        self.assertLessEqual(wrong, 2)

    def test_counterfactual_uses_only_pre_promo_data(self):
        cube, (a, b) = synthetic_cube(effect=2.0)
        cube2, _ = synthetic_cube(effect=5.0)  # cùng seed: khác nhau chỉ trong / sau KM
        cf1 = cube.counterfactual(["A"], a - timedelta(days=1), 0, 7, "MA14_THEO_THU")
        cf2 = cube2.counterfactual(["A"], a - timedelta(days=1), 0, 7, "MA14_THEO_THU")
        np.testing.assert_allclose(cf1, cf2)

    def test_too_few_windows_no_ci(self):
        cube, (a, b) = synthetic_cube(effect=2.0, days=150)
        busy = {"A": {date(2026, 1, 1) + timedelta(days=i) for i in range(0, 120)}}
        r = evaluate(cube, ["A"], [], a, b, "BASELINE_MA14", busy)
        self.assertIsNone(r.ci)

    def test_placebo_false_positive_rate(self):
        rng = np.random.default_rng(1)
        fpr, n = placebo_false_positive_rate([list(rng.normal(0, 1, 40)) for _ in range(10)])
        self.assertEqual(n, 400)
        self.assertLessEqual(fpr, acfg.PLACEBO_MAX_FALSE_POSITIVE)
        self.assertEqual(placebo_false_positive_rate([[1.0, 2.0]]), (None, 0))

    def test_apply_classification(self):
        from promotion_analytics.runner import _not_evaluated, apply_counterfactual
        from promotion_analytics.schemas import PromotionOutcomeStatus, PromotionScope
        cube, (a, b) = synthetic_cube(effect=2.0)
        w = {"before_start": a - timedelta(days=14), "before_end": a - timedelta(days=1), "during_start": a,
             "during_end": b, "after_start": b + timedelta(days=1), "after_end": b + timedelta(days=14)}
        res = _not_evaluated({"maKhuyenMai": "KM_X"}, ["A"], PromotionScope.SAN_PHAM, w,
                             PromotionOutcomeStatus.MIXED_RESULT, "test")
        leaf = {s: "DM_L" for s in "ABCDE"}
        import promotion_analytics.runner as run
        run.LAST_RUN.update(placebo={})
        apply_counterfactual(res, cube, {"maKhuyenMai": "KM_X"}, ["A"], a, b, "BASELINE_MA14", leaf, {}, {})
        self.assertEqual(res.outcome_status, PromotionOutcomeStatus.HIGHLY_EFFECTIVE)
        self.assertEqual(res.conclusion_basis, "CI95_PLACEBO")
        self.assertGreater(res.net_ci_low, 0)
        res2 = _not_evaluated({"maKhuyenMai": "KM_Y"}, ["A"], PromotionScope.SAN_PHAM, w,
                              PromotionOutcomeStatus.INSUFFICIENT_BASELINE, "test")
        apply_counterfactual(res2, cube, {"maKhuyenMai": "KM_Y"}, ["A"], a, b, "BASELINE_MA14", leaf, {}, {})
        self.assertEqual(res2.outcome_status, PromotionOutcomeStatus.INSUFFICIENT_BASELINE)  # trạng thái ưu tiên giữ nguyên

    def test_gift_cost_counted_outside_targets(self):
        from promotion_analytics.runner import _not_evaluated, apply_counterfactual
        from promotion_analytics.schemas import PromotionOutcomeStatus, PromotionScope
        cube, (a, b) = synthetic_cube(effect=2.0)
        gift = SalesLineItem("G1", "HD", a, "Z", None, 2, 0, 0, 0, 3000, 0, 6000, 0, False, 0, promo_ids=["KM_G"],
                             is_gift=True)
        w = {"before_start": a, "before_end": a, "during_start": a, "during_end": b, "after_start": b, "after_end": b}
        res = _not_evaluated({"maKhuyenMai": "KM_G"}, ["A"], PromotionScope.SAN_PHAM, w,
                             PromotionOutcomeStatus.MIXED_RESULT, "test")
        import promotion_analytics.runner as run
        run.LAST_RUN.update(placebo={})
        apply_counterfactual(res, cube, {"maKhuyenMai": "KM_G"}, ["A"], a, b, "BASELINE_MA14",
                             {s: "DM_L" for s in "ABCDE"}, {}, {"Z": [gift]})
        self.assertEqual(res.gift_cost, 6000)


class TestExportS5OnInvoices(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import export_ai_outputs
        from ai_output_contract import read_envelope
        from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot

        cls.tmp = tempfile.TemporaryDirectory()
        cls.old_out = os.environ.get("RETAILSMART_AI_OUTPUT_DIR")
        os.environ["RETAILSMART_AI_OUTPUT_DIR"] = cls.tmp.name
        rsmart_data.install_snapshot(sample_snapshot(), "seed")
        try:
            export_ai_outputs.export_all(SAMPLE_EVAL_DATE, source="seed", only=["AI-01", "AI-03", "AI-05"])
            cls.env = {m: read_envelope(m) for m in ("AI-03", "AI-05")}
        finally:
            rsmart_data.clear_memo()
            if cls.old_out is None:
                os.environ.pop("RETAILSMART_AI_OUTPUT_DIR", None)
            else:
                os.environ["RETAILSMART_AI_OUTPUT_DIR"] = cls.old_out

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_ai03_record_types_and_keys(self):
        e = self.env["AI-03"]
        self.assertEqual(e["contractVersion"], "1.7")
        keys = [r["recordKey"] for r in e["records"]]
        self.assertEqual(len(keys), len(set(keys)))
        s = e["summary"]
        self.assertLessEqual(s["slowMoving"]["deadStockProposed"], pcfg.DEAD_STOCK_MAX_PROPOSALS)
        self.assertIn("goldenHour", s)
        for r in e["records"]:
            self.assertEqual(r["approvalStatus"] in ("CHO_PHE_DUYET", "KHONG_AP_DUNG"), True)
            if r["status"] == "SUGGESTED":
                self.assertGreaterEqual(r["effectiveGrossMargin"], pcfg.MIN_GROSS_MARGIN - 1e-9)  # không dưới sàn biên
                self.assertEqual(r["discountedPrice"] % pcfg.PRICE_ROUNDING_UNIT, 0)
            if r["recordType"] == "SLOW_MOVING":
                self.assertEqual((r["batchId"], r["expiryDate"], r["recordKey"]), ("", None, r["sku"]))

    def test_ai05_counterfactual_fields(self):
        e = self.env["AI-05"]
        s = e["summary"]
        self.assertEqual(s["baselineMethod"], "BASELINE_MA14")
        self.assertIn("falsePositiveRate", s["placebo"])
        evaluated = [r for r in e["records"] if r.get("baselineMethod")]
        self.assertTrue(evaluated)
        for r in evaluated:
            self.assertIn(r["conclusionBasis"], ("CI95_PLACEBO", "KHONG_DU_CUA_SO_PLACEBO", "KHONG_AP_DUNG"))
            if r["conclusionBasis"] == "KHONG_DU_CUA_SO_PLACEBO":
                self.assertEqual(r["outcomeStatus"], "INCONCLUSIVE")


if __name__ == "__main__":
    unittest.main()
