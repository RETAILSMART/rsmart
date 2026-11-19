"""Phase 6 · S4 — tồn kho & nhập hàng theo phân phối dự báo (CLAUDE.md §12 AI-02/AI-04; F-05, F-09).

Quyết định chủ dự án 17/11/2026 được kiểm ở đây: mức phục vụ theo nhóm ABC-XYZ (A-X 98% … C-Z 90%); không giới hạn ngân
sách (xếp hạng theo lãi gộp có thể mất, tổng theo NCC); hàng tươi thừa không thu hồi (newsvendor s = 0); chưa có hoãn cảnh
báo theo người dùng. Không cần MongoDB (seed + bộ hóa đơn mẫu).
"""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import copy
import json
import math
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

import rsmart_data  # noqa: E402
from demand_distribution import Z90, day_sigma, expected_shortage, prob_exceeds, quantile, window_moments  # noqa: E402
from inventory.schemas import AlertLevel, BatchInfo, DemandForecast, IncomingShipment, LeadTimeInfo, SKUInventory  # noqa: E402
from inventory.stockout_analyzer import analyze_sku_stockout  # noqa: E402
import replenishment.config as rcfg  # noqa: E402
from replenishment.abc_xyz import SOURCE_FORECAST, SOURCE_HISTORY, classify_from_forecast, classify_from_history  # noqa: E402
from replenishment.replenishment_engine import (  # noqa: E402
    calculate_replenishment_recommendation,
    delivery_schedule,
    review_period,
)
from replenishment.schemas import (  # noqa: E402
    BatchStock,
    IncomingOrder,
    ReplenishmentPriority,
    ReplenishmentStatus,
    SKUReplenishmentContext,
    SupplierCandidate,
)

T0 = date(2026, 12, 7)  # thứ Hai


def flat(mean: float, days: int = 21, start: date = T0):
    return {start + timedelta(days=i): mean for i in range(days)}


def flat_q(mean: float, p90: float, days: int = 21, start: date = T0):
    return {start + timedelta(days=i): (mean, p90) for i in range(days)}


class TestDemandDistribution(unittest.TestCase):
    def test_moments_add_over_days(self):
        mu, var = window_moments(flat(10), flat_q(10, 10 + Z90 * 3), T0, 5)
        self.assertAlmostEqual(mu, 50)
        self.assertAlmostEqual(var, 5 * 9, places=6)

    def test_poisson_fallback_without_interval(self):
        self.assertAlmostEqual(day_sigma(4.0, None, None), 2.0)
        _, var = window_moments(flat(4), None, T0, 3)
        self.assertAlmostEqual(var, 12.0)

    def test_quantile_and_probability_consistent(self):
        mu, var = 70.0, 140.0
        q95 = quantile(mu, var, 0.95)
        self.assertGreater(q95, mu)
        self.assertAlmostEqual(prob_exceeds(mu, var, q95), 0.05, places=3)
        self.assertEqual(prob_exceeds(mu, var, 0), 1.0)
        self.assertEqual(prob_exceeds(0, 0, 5), 0.0)
        self.assertEqual(quantile(0, 0, 0.98), 0.0)

    def test_expected_shortage_matches_monte_carlo(self):
        mu, var, stock = 30.0, 60.0, 35.0
        k, theta = mu * mu / var, var / mu
        sample = np.random.default_rng(1).gamma(k, theta, 400_000)
        mc = float(np.mean(np.maximum(sample - stock, 0)))
        self.assertAlmostEqual(expected_shortage(mu, var, stock), mc, delta=0.02)
        self.assertAlmostEqual(expected_shortage(mu, var, 0), mu)


def inv(stock: float, lt: float = 2, batches=None, incoming=None, idle=None, physical=None) -> SKUInventory:
    batches = batches if batches is not None else [BatchInfo("LH1", "SP1", stock, T0 + timedelta(days=200))]
    return SKUInventory(
        sku="SP1", sku_name="Hàng thử", category="DM_THU",
        physical_stock=physical if physical is not None else sum(b.quantity for b in batches),
        batches=batches, incoming_shipments=incoming or [], lead_time=LeadTimeInfo(lt, "ESTIMATED"),
        days_since_last_sale=idle,
    )


def fc(mean: float, p90=None) -> DemandForecast:
    return DemandForecast("SP1", flat(mean), "TEST", daily_quantiles=flat_q(mean, p90) if p90 is not None else {})


class TestAI02Probabilistic(unittest.TestCase):
    def test_wide_interval_turns_mean_safe_stock_into_risk(self):
        # Tồn 34, nhu cầu 10/ngày: theo trung bình đủ 3,4 ngày > 3 ngày bảo vệ, nhưng khoảng dự báo rộng → P ≥ 30%
        r = analyze_sku_stockout(inv(34, lt=2), fc(10, p90=22), current_date=T0)
        self.assertEqual(r.risk_method, "PROBABILISTIC_AI01")
        self.assertEqual(r.protection_days, 3)  # max(3, LT 2)
        self.assertGreaterEqual(r.stockout_probability, 0.30)
        self.assertEqual(r.alert_level, AlertLevel.STOCKOUT_RISK)
        self.assertIn("Xác suất hết hàng", r.risk_reason)

    def test_narrow_interval_same_stock_is_low_or_normal(self):
        r = analyze_sku_stockout(inv(34, lt=2), fc(10, p90=11), current_date=T0)
        self.assertLess(r.stockout_probability, 0.30)
        self.assertIn(r.alert_level, (AlertLevel.LOW_STOCK, AlertLevel.NORMAL))

    def test_low_stock_uses_cycle_window(self):
        # Đủ cho 3 ngày bảo vệ chắc chắn, nhưng không đủ 3 + 7 ngày
        r = analyze_sku_stockout(inv(48, lt=1), fc(5, p90=6), current_date=T0)
        self.assertLess(r.stockout_probability, 0.30)
        self.assertGreaterEqual(r.stockout_probability_cycle, 0.30)
        self.assertEqual(r.alert_level, AlertLevel.LOW_STOCK)

    def test_lead_time_widens_protection_window(self):
        r = analyze_sku_stockout(inv(100, lt=6), fc(10, p90=13), current_date=T0)
        self.assertEqual(r.protection_days, 6)

    def test_incoming_inside_window_lowers_probability(self):
        base = analyze_sku_stockout(inv(25, lt=3), fc(10, p90=14), current_date=T0)
        inc = [IncomingShipment(40, T0 + timedelta(days=1))]
        withinc = analyze_sku_stockout(inv(25, lt=3, incoming=inc), fc(10, p90=14), current_date=T0)
        self.assertLess(withinc.stockout_probability, base.stockout_probability)

    def test_expiring_lot_counts_against_position(self):
        fresh = [BatchInfo("LH1", "SP1", 30, T0 + timedelta(days=200))]
        expiring = [BatchInfo("LH1", "SP1", 30, T0 + timedelta(days=1))]
        a = analyze_sku_stockout(inv(30, batches=fresh), fc(8, p90=10), current_date=T0)
        b = analyze_sku_stockout(inv(30, batches=expiring), fc(8, p90=10), current_date=T0)
        self.assertGreater(b.stockout_probability, a.stockout_probability)

    def test_without_interval_keeps_old_rules(self):
        r = analyze_sku_stockout(inv(40, lt=2), fc(10), current_date=T0)
        self.assertEqual(r.risk_method, "DETERMINISTIC_MEAN")
        self.assertIsNone(r.stockout_probability)

    def test_out_of_stock_not_probabilistic(self):
        r = analyze_sku_stockout(inv(0, batches=[]), fc(10, p90=12), current_date=T0)
        self.assertEqual(r.alert_level, AlertLevel.OUT_OF_STOCK)
        self.assertEqual(r.risk_method, "KHONG_AP_DUNG")


class TestAI02SecondaryAlerts(unittest.TestCase):
    def test_near_expiry_lots(self):
        batches = [BatchInfo("LH1", "SP1", 5, T0 + timedelta(days=3)), BatchInfo("LH2", "SP1", 50, T0 + timedelta(days=90)),
                   BatchInfo("LH3", "SP1", 4, T0 + timedelta(days=7))]
        r = analyze_sku_stockout(inv(0, batches=batches), fc(5, p90=6), current_date=T0)
        near = [a for a in r.secondary_alerts if a["type"] == "NEAR_EXPIRY"]
        self.assertEqual(len(near), 1)
        self.assertEqual(near[0]["lots"], ["LH1", "LH3"])
        self.assertEqual(near[0]["quantity"], 9)

    def test_dead_stock_needs_30_days_and_stock(self):
        r = analyze_sku_stockout(inv(20, idle=30), fc(0.1, p90=0.5), current_date=T0)
        self.assertIn("DEAD_STOCK", [a["type"] for a in r.secondary_alerts])
        r2 = analyze_sku_stockout(inv(20, idle=29), fc(0.1, p90=0.5), current_date=T0)
        self.assertNotIn("DEAD_STOCK", [a["type"] for a in r2.secondary_alerts])
        r3 = analyze_sku_stockout(inv(20, idle=None), fc(0.1, p90=0.5), current_date=T0)
        self.assertEqual(r3.secondary_alerts, [])

    def test_ledger_mismatch(self):
        r = analyze_sku_stockout(inv(20, physical=25), fc(5, p90=6), current_date=T0)
        self.assertEqual(r.alert_level, AlertLevel.INSUFFICIENT_DATA)
        self.assertEqual(r.secondary_alerts[0]["type"], "LEDGER_MISMATCH")


class TestPendingReceipts(unittest.TestCase):
    def snap(self, orders):
        s = copy.copy(rsmart_data.load_snapshot("seed"))
        s.collections = dict(s.collections, Dat_hang_nhap=orders, Phieu_nhap=[])
        return s

    def order(self, code, status, expected, lines, ordered="2026-12-01T03:00:00.000Z"):
        return {"maDatHangNhap": code, "maNhaCungCap": "NCC001", "trangThai": status, "ngayDatHang": ordered,
                "ngayDuKienGiao": expected, "chiTiet": [
                    {"maSKU": sku, "soLuongQuyDoi": str(q), "soLuongQuyDoiDaNhan": str(got)} for sku, q, got in lines]}

    def test_remaining_quantity_dates_and_status(self):
        from catalog_facts import pending_receipts
        snap = self.snap([
            self.order("DHN000001", "DA_GUI", "2026-12-09", [("SP000201", 24, 0)]),
            self.order("DHN000002", "NHAN_MOT_PHAN", "2026-12-03", [("SP000201", 10, 4), ("SP000202", 5, 5)]),
            self.order("DHN000003", "NHAP", "2026-12-08", [("SP000203", 9, 0)]),
            self.order("DHN000004", "HOAN_THANH", "2026-12-08", [("SP000203", 9, 9)]),
            self.order("DHN000005", "DA_GUI", None, [("SP000204", 6, 0)], ordered="2026-12-06T03:00:00.000Z"),
        ])
        p = pending_receipts(snap, T0)
        got = sorted((r.order_code, r.quantity, r.expected_date.isoformat(), r.date_status) for r in p["SP000201"])
        self.assertEqual(got, [("DHN000001", 24.0, "2026-12-09", "ON_SCHEDULE"), ("DHN000002", 6.0, "2026-12-07", "LATE")])
        self.assertNotIn("SP000202", p)  # đã nhận đủ
        self.assertNotIn("SP000203", p)  # đơn nháp / hoàn thành không tính
        self.assertEqual(p["SP000204"][0].date_status, "ESTIMATED_FROM_LEAD_TIME")

    def test_ai02_reads_incoming_with_dates(self):
        from inventory.db_reader import load_inventory_snapshot
        snap = self.snap([self.order("DHN000001", "DA_GUI", "2026-12-09", [("SP000201", 24, 0)])])
        rows = {r.sku: r for r in load_inventory_snapshot(snap, current_date=T0, days_since_last_sale={"SP000201": 3})}
        inc = rows["SP000201"].incoming_shipments
        self.assertEqual([(s.quantity, s.expected_date) for s in inc], [(24.0, date(2026, 12, 9))])
        self.assertEqual(rows["SP000201"].days_since_last_sale, 3)


def ctx(stock=100.0, lt=2, sl=3650, price=20000, cost=15000, incoming=None, alpha=0.95, cls="BY", pack=1, moq=0.0,
        weekdays=None, batches=None) -> SKUReplenishmentContext:
    return SKUReplenishmentContext(
        sku="SP1", sku_name="Hàng thử", category="DM_THU", unit="GOI",
        current_physical_stock=stock, reserved_stock=0.0,
        batches=batches if batches is not None else [BatchStock("LH1", "SP1", stock, T0 + timedelta(days=min(sl, 400)))],
        incoming_orders=incoming or [],
        supplier=SupplierCandidate("NCC001", "NCC thử"), unit_cost=cost, selling_price=price,
        lead_time_days=lt, lead_time_status="ESTIMATED", shelf_life_days=sl,
        pack_size=pack, moq=moq, abc_xyz=cls, abc_xyz_source=SOURCE_HISTORY, service_level=alpha,
        delivery_weekdays=weekdays,
    )


def rec(c, mean=10.0, p90=13.0, days=28):
    return calculate_replenishment_recommendation(c, flat(mean, days), T0, daily_quantiles=flat_q(mean, p90, days))


class TestAI04QuantilePolicy(unittest.TestCase):
    def test_order_up_to_formula(self):
        r = rec(ctx(stock=50, lt=2, alpha=0.95))
        mu, var = window_moments(flat(10), flat_q(10, 13), T0, 9)
        self.assertEqual(r.policy, "QUANTILE_ORDER_UP_TO")
        self.assertEqual(r.review_period_days, 7)
        self.assertAlmostEqual(r.demand_quantile, quantile(mu, var, 0.95), places=2)
        self.assertAlmostEqual(r.raw_order_qty, quantile(mu, var, 0.95) - 50, places=2)
        self.assertEqual(r.recommended_order_qty, math.ceil(r.raw_order_qty))
        self.assertEqual(r.status, ReplenishmentStatus.RECOMMENDED)
        self.assertEqual(r.approval_status, "CHO_PHE_DUYET")

    def test_higher_service_level_orders_more(self):
        lo, hi = rec(ctx(stock=50, alpha=0.90, cls="CZ")), rec(ctx(stock=50, alpha=0.98, cls="AX"))
        self.assertGreater(hi.recommended_order_qty, lo.recommended_order_qty)
        self.assertEqual((hi.service_level, hi.abc_xyz), (0.98, "AX"))

    def test_incoming_within_window_is_counted(self):
        inc = [IncomingOrder("DHN1", "SP1", 40, T0 + timedelta(days=3))]
        a, b = rec(ctx(stock=50)), rec(ctx(stock=50, incoming=inc))
        self.assertAlmostEqual(a.raw_order_qty - b.raw_order_qty, 40, places=6)

    def test_expiring_stock_raises_order(self):
        keep = rec(ctx(stock=50, sl=3650))
        exp = rec(ctx(stock=50, sl=3650, batches=[BatchStock("LH1", "SP1", 50, T0 + timedelta(days=4))]))
        self.assertGreater(exp.expected_expiry_in_window, 0)
        self.assertGreater(exp.recommended_order_qty, keep.recommended_order_qty)

    def test_urgent_when_stockout_likely_before_arrival(self):
        r = rec(ctx(stock=15, lt=3), mean=10, p90=13)
        self.assertGreaterEqual(r.stockout_probability_before_arrival, rcfg.URGENT_STOCKOUT_PROBABILITY)
        self.assertEqual(r.priority, ReplenishmentPriority.URGENT_REORDER)

    def test_priority_score_is_expected_shortage_times_margin(self):
        r = rec(ctx(stock=30, price=20000, cost=15000))
        self.assertGreater(r.expected_shortage_units, 0)
        self.assertEqual(r.priority_score_vnd, round(r.expected_shortage_units * 5000))

    def test_overstock(self):
        r = rec(ctx(stock=2000), mean=10, p90=13)
        self.assertEqual(r.priority, ReplenishmentPriority.OVERSTOCK_RISK)
        self.assertEqual(r.recommended_order_qty, 0)

    def test_pack_and_moq(self):
        r = rec(ctx(stock=50, pack=24, moq=48))
        self.assertEqual(r.recommended_order_qty % 24, 0)
        self.assertGreaterEqual(r.recommended_order_qty, 48)
        none = rec(ctx(stock=2000, pack=24, moq=48))
        self.assertEqual(none.recommended_order_qty, 0)  # Q_raw = 0 → không bao giờ đặt MOQ

    def test_purchase_unit_quantity(self):
        c = ctx(stock=50, pack=12)
        c.purchase_unit, c.purchase_unit_factor = "THUNG", 12.0
        r = rec(c)
        self.assertEqual(r.purchase_qty, r.recommended_order_qty / 12)
        self.assertEqual(r.purchase_unit, "THUNG")

    def test_without_interval_old_policy(self):
        r = calculate_replenishment_recommendation(ctx(stock=50), flat(10), T0)
        self.assertEqual(r.policy, "BUFFER_DAYS")
        self.assertIsNone(r.stockout_probability_before_arrival)


class TestNewsvendor(unittest.TestCase):
    def test_critical_ratio_is_margin_with_zero_salvage(self):
        # HSD 2 ngày, LT 1, đặt mỗi ngày (HSD < 7) → LT + R = 2 ≥ HSD → newsvendor
        c = ctx(stock=0, lt=1, sl=2, price=10000, cost=7000, batches=[])
        r = rec(c, mean=20, p90=28)
        self.assertEqual(r.policy, "NEWSVENDOR")
        self.assertEqual(r.review_period_days, 1)
        self.assertAlmostEqual(r.critical_ratio, 0.30)
        mu, var = window_moments(flat(20), flat_q(20, 28), T0 + timedelta(days=1), 1)
        self.assertAlmostEqual(r.demand_quantile, quantile(mu, var, 0.30), places=2)
        self.assertLess(r.demand_quantile, mu)  # biên mỏng, hàng thừa hủy → đặt dưới trung bình

    def test_shelf_life_cap(self):
        r = rec(ctx(stock=0, lt=1, sl=2, price=10000, cost=1000, batches=[]), mean=20, p90=40)
        self.assertLessEqual(r.target_max_stock, 20 * 2 * rcfg.SHELF_LIFE_GUARD_ALPHA + 1e-6)

    def test_short_life_daily_review_uses_quantile_with_cap(self):
        r = rec(ctx(stock=0, lt=1, sl=5, batches=[]), mean=10, p90=13)
        self.assertEqual(r.policy, "QUANTILE_ORDER_UP_TO")
        self.assertEqual(r.review_period_days, 1)
        self.assertLessEqual(r.target_max_stock, 10 * (1 + 5 * rcfg.SHELF_LIFE_GUARD_ALPHA) + 1e-6)


class TestDeliverySchedule(unittest.TestCase):
    def test_review_period_fresh(self):
        self.assertEqual(review_period(3), rcfg.FRESH_REVIEW_PERIOD_DAYS)
        self.assertEqual(review_period(7), 7)

    def test_weekly_days(self):
        # Thứ Hai 07/12, LT 1 → sớm nhất thứ Ba; NCC giao thứ 2 và thứ 5 → về thứ Năm (3 ngày), R = tới thứ Hai (4 ngày)
        self.assertEqual(delivery_schedule([1, 4], T0, 1, 7), (3, 4))
        self.assertEqual(delivery_schedule(None, T0, 2, 7), (2, 7))
        self.assertEqual(delivery_schedule([2], T0, 1, 7), (1, 7))

    def test_schedule_drives_recommendation(self):
        r = rec(ctx(stock=10, lt=1, weekdays=[1, 4]))
        self.assertEqual((r.lead_time_days, r.review_period_days), (3, 4))
        self.assertEqual(r.expected_delivery_date, date(2026, 12, 10))


class TestAbcXyz(unittest.TestCase):
    def test_history_classes(self):
        end = date(2026, 12, 6)
        rows = []
        for i in range(91):
            d = end - timedelta(days=i)
            rows += [
                {"date": d.isoformat(), "sku": "A1", "sales_units": 100.0, "price_vnd": 10000},       # doanh thu lớn, đều
                {"date": d.isoformat(), "sku": "B1", "sales_units": 10.0, "price_vnd": 10000},
                {"date": d.isoformat(), "sku": "C1", "sales_units": (14.0 if (i // 7) % 3 == 0 else 0.0), "price_vnd": 1000},
            ]
        out = classify_from_history(pd.DataFrame(rows), end, ["A1", "B1", "C1"])
        self.assertEqual(out["A1"].code, "AX")
        self.assertEqual(out["B1"].abc, "B")
        self.assertEqual(out["C1"].code, "CZ")
        self.assertEqual(out["A1"].service_level, 0.98)
        self.assertEqual(out["C1"].service_level, 0.90)
        self.assertEqual(out["A1"].source, SOURCE_HISTORY)

    def test_forecast_classes(self):
        means = {"S1": flat(50), "S2": flat(0.3)}
        q = {"S1": flat_q(50, 55), "S2": flat_q(0.0, 1.5)}
        out = classify_from_forecast(means, q, {"S1": 10000, "S2": 10000}, T0)
        self.assertEqual(out["S1"].code, "AX")
        self.assertEqual(out["S2"].xyz, "Z")
        self.assertEqual(out["S2"].source, SOURCE_FORECAST)


class TestReaderPurchaseTerms(unittest.TestCase):
    def test_main_supplier_moq_pack_schedule(self):
        from replenishment.inventory_reader import build_replenishment_contexts, load_raw_replenishment_data
        base = rsmart_data.load_snapshot("seed")
        rows = copy.deepcopy(base.coll("NCC_San_pham"))
        main = next(r for r in rows if r["laNhaCungCapChinh"])
        main.update({"moq": "48", "quyCachDongGoi": "24", "lichGiao": [1, 4]})
        s = copy.copy(base)
        s.collections = dict(base.collections, NCC_San_pham=rows, Dat_hang_nhap=[], Phieu_nhap=[])
        contexts, _ = build_replenishment_contexts(load_raw_replenishment_data(s), evaluation_date=T0)
        c = next(c for c in contexts if c.sku == main["maSKU"])
        self.assertEqual(c.supplier.supplier_id, main["maNhaCungCap"])
        self.assertEqual((c.pack_size, c.pack_source, c.moq, c.moq_source), (24, "NCC_SAN_PHAM", 48.0, "NCC_SAN_PHAM"))
        self.assertEqual(c.delivery_weekdays, [1, 4])
        other = next(c for c in contexts if c.sku != main["maSKU"])
        self.assertEqual((other.pack_size, other.pack_source, other.moq_source), (1, "CHUA_BIET", "CHUA_BIET"))


class TestPolicySimulation(unittest.TestCase):
    def test_smoke_on_small_synthetic_frame(self):
        from replenishment.policy_simulation import load_simulation_summary, run_policy_simulation, write_json_atomic
        from rsmart_training_data import load_training_frame
        snap = rsmart_data.load_snapshot("seed")
        frame = load_training_frame(snapshot=snap)
        skus = sorted(set(frame["sku"]))[:12]
        r = run_policy_simulation(snap, frame[frame["sku"].isin(skus)], weeks=8, data_source="test")
        self.assertTrue(r["isSynthetic"])
        for pol in ("CU", "MOI"):
            m = r["policies"][pol]
            self.assertTrue(0 <= m["fillRate"] <= 1)
            self.assertGreaterEqual(m["wasteValueVnd"], 0)
        self.assertEqual(len(r["gate"]["checks"]), 3)
        self.assertEqual([x["alphaShift"] for x in r["alphaSensitivity"]], [0.0, -0.03, -0.05, -0.08])
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sim.json"
            write_json_atomic(r, path)
            s = load_simulation_summary(path)
            self.assertEqual(s["fillRate"]["MOI"], r["policies"]["MOI"]["fillRate"])
            self.assertIsNone(load_simulation_summary(Path(tmp) / "khong_co.json"))

    def test_no_future_leak_in_review(self):
        """Đổi nhu cầu sau ngày xem xét không đổi lượng đặt của ngày đó (σ, trung bình chỉ dùng dữ liệu ≤ hôm qua)."""
        from replenishment.policy_simulation import SkuParams, _simulate_sku
        p = SkuParams("S", 10000, 7000, 2, 3650, 2.0, 0.95, "A", "X", 7, False)
        demand = np.full(120, 5.0)
        a = _simulate_sku("MOI", p, demand, 30, 30)
        spiked = demand.copy()
        spiked[31:] = 50.0
        b = _simulate_sku("MOI", p, spiked, 30, 30)
        first_a = _simulate_sku("MOI", p, demand[:31], 30, 30)
        first_b = _simulate_sku("MOI", p, spiked[:31], 30, 30)
        self.assertEqual(first_a["ordered_units"], first_b["ordered_units"])
        self.assertNotEqual(a["ordered_units"], b["ordered_units"])


class TestExportS4OnInvoices(unittest.TestCase):
    """AI-02 / AI-04 trên hóa đơn mẫu 35 ngày: ABC-XYZ theo hóa đơn, cảnh báo theo xác suất, tổng theo NCC."""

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
            cls.status = export_ai_outputs.export_all(SAMPLE_EVAL_DATE, source="seed", only=["AI-01", "AI-02", "AI-04"])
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

    def test_contract_version(self):
        self.assertEqual(self.env["AI-02"]["contractVersion"], "1.7")
        self.assertEqual(self.env["AI-04"]["contractVersion"], "1.7")

    def test_ai02_probabilistic_on_invoices(self):
        s = self.env["AI-02"]["summary"]
        self.assertGreater(s["byRiskMethod"].get("PROBABILISTIC_AI01", 0), 0)
        self.assertEqual(s["riskPolicy"]["stockoutProbability"], 0.30)
        evaluated = [r for r in self.env["AI-02"]["records"] if r["riskMethod"] == "PROBABILISTIC_AI01"]
        self.assertTrue(all(0 <= r["stockoutProbability"] <= 1 for r in evaluated))
        levels = {r["alertLevel"] for r in evaluated}
        self.assertTrue(levels <= {"STOCKOUT_RISK", "LOW_STOCK", "NORMAL"})

    def test_ai04_classes_from_invoices_and_totals_by_ncc(self):
        e = self.env["AI-04"]
        s = e["summary"]
        self.assertGreater(s["abcXyzSource"].get("RSMART_HOA_DON", 0), 0)
        self.assertNotIn("FORECAST_AI01", s["abcXyzSource"])
        self.assertEqual(s["serviceLevelByClass"]["AX"], 0.98)
        ordered = [r for r in e["records"] if r["status"] in ("RECOMMENDED", "REQUIRES_MANAGER_REVIEW")]
        self.assertEqual(sum(g["lines"] for g in s["byNcc"].values()), len(ordered))
        for r in e["records"]:
            self.assertEqual(r["approvalStatus"], "CHO_PHE_DUYET")
            if r["policy"] == "QUANTILE_ORDER_UP_TO" and r["abcXyz"]:
                self.assertEqual(r["serviceLevel"], rcfg.SERVICE_LEVEL_BY_CLASS[r["abcXyz"]])
        # Trong cùng mức ưu tiên: lãi gộp có thể mất giảm dần
        ranks = [(r["priorityRank"], -r["priorityScoreVnd"]) for r in e["records"]]
        for (r1, s1), (r2, s2) in zip(ranks, ranks[1:]):
            self.assertTrue(r1 < r2 or (r1 == r2 and s1 <= s2))


if __name__ == "__main__":
    unittest.main()
