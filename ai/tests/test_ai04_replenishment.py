"""Unit test suite for AI-04 Smart Replenishment System.

Covers 29 comprehensive test cases:
1. Urgent reorder when stockout is imminent or already occurred before shipment arrival.
2. Reorder now when expected stock at arrival <= Safety Stock (below ROP).
3. Reorder soon when stock reaches ROP within periodic review cycle.
4. No reorder needed for healthy stock beyond LT + Review Period.
5. Confirmed incoming order prevents duplicate reordering.
6. Confirmed incoming order insufficient to cover demand -> reorders remaining deficit.
7. Expired batches at t0 excluded from available stock.
8. Perishable product Shelf-Life Guard caps order-up-to level.
9. Near-expiry batch partially consumed before expiry -> expiring remainder excluded from arrival stock.
10. Single supplier resolution from Lo_hang.
11. Multi-supplier resolution picks active supplier of most recent batch.
12. Discontinued supplier excluded in favor of active candidate.
13. Zero demand handling (division by zero protection).
14. Spike demand increases LTD, ROP, and recommended order quantity.
15. Pack size rounding logic.
16. MOQ enforcement logic.
17. Reserved stock deduction accelerates reorder point.
18. Data reconciliation mismatch -> INSUFFICIENT_DATA.
19. Lead time status labeled ESTIMATED.
20. Historical date simulation labeled HISTORICAL_DATE_SIMULATION.
21. Q_raw == 0 and MOQ > 0 -> Q_order == 0 (Never trigger MOQ when no order is needed).
22. MOQ not divisible by Pack Size -> rounded up to next multiple of Pack Size >= MOQ.
23. Rounding to MOQ/PackSize exceeds Shelf-Life Guard -> REQUIRES_MANAGER_REVIEW.
24. Incoming shipment arrives AFTER stockout occurs -> triggers URGENT_REORDER.
25. Multiple batches with different HSDs expiring during lead time -> FEFO day-by-day handling.
26. Reserved stock is never double-deducted.
27. Mutually exclusive priority classification (no overlapping states).
28. Unconfirmed incoming orders are ignored in inventory projection.
29. SKU with unresolvable supplier -> INSUFFICIENT_DATA.
"""


import os
os.environ.setdefault("RSMART_AI_SOURCE", "seed")  # test chạy trên database/seed, không cần MongoDB
from datetime import date, timedelta
import math
import sys
from pathlib import Path
import unittest

# Add src to sys.path
src_dir = Path(__file__).resolve().parent.parent / "src"
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import replenishment.config as cfg
from replenishment.replenishment_engine import (
    calculate_replenishment_recommendation,
    simulate_lead_time_fefo_depletion,
)
from replenishment.schemas import (
    BatchStock,
    IncomingOrder,
    ReplenishmentPriority,
    ReplenishmentRecommendation,
    ReplenishmentStatus,
    SKUReplenishmentContext,
    SupplierCandidate,
)
from replenishment.supplier_selector import select_candidate_supplier


class TestAI04Replenishment(unittest.TestCase):
    """Test suite for AI-04 smart replenishment logic."""

    def setUp(self):
        self.current_date = date(2026, 10, 30)
        self.sample_supplier = SupplierCandidate(
            supplier_id="NCC001",
            supplier_name="Công ty TNHH WinEco",
            is_active=True,
            verification_level="DOANH_NGHIEP_DA_XAC_MINH",
            selection_reason="Nhà cung cấp duy nhất",
        )

    _DEFAULT_SUPPLIER = object()

    def _make_context(
        self,
        sku="SP_TEST",
        category="DM_BANH_KEO",
        physical_stock=100.0,
        reserved_stock=0.0,
        batches=None,
        incoming_orders=None,
        supplier=_DEFAULT_SUPPLIER,
        unit_cost=15000.0,
        selling_price=25000.0,
        lead_time_days=3,
        shelf_life_days=180,
        pack_size=1,
        moq=0.0,
    ) -> SKUReplenishmentContext:
        """Helper to construct SKUReplenishmentContext."""
        if batches is None:
            batches = [
                BatchStock(
                    batch_id="LH_DEFAULT",
                    sku=sku,
                    quantity=physical_stock,
                    expiry_date=self.current_date + timedelta(days=90),
                    status="HOAT_DONG",
                    unit_cost=unit_cost,
                )
            ]
        if incoming_orders is None:
            incoming_orders = []
        if supplier is self._DEFAULT_SUPPLIER:
            supplier = self.sample_supplier

        return SKUReplenishmentContext(
            sku=sku,
            sku_name=f"Sản phẩm {sku}",
            category=category,
            unit="GOI",
            current_physical_stock=physical_stock,
            reserved_stock=reserved_stock,
            batches=batches,
            incoming_orders=incoming_orders,
            supplier=supplier,
            unit_cost=unit_cost,
            selling_price=selling_price,
            lead_time_days=lead_time_days,
            lead_time_status=cfg.LEAD_TIME_STATUS_ESTIMATED,
            shelf_life_days=shelf_life_days,
            pack_size=pack_size,
            moq=moq,
        )

    # -------------------------------------------------------------------------
    # 1. Core Priority Ranking & Simulation
    # -------------------------------------------------------------------------
    def test_case_01_urgent_reorder_stockout_imminent(self):
        """Stockout occurs within lead time (Runway <= LT) with no incoming shipment -> URGENT_REORDER."""
        # Stock = 15, Demand = 10/day, Lead time = 3 days -> Stockout on day 2
        ctx = self._make_context(physical_stock=15.0, lead_time_days=3)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.priority, ReplenishmentPriority.URGENT_REORDER)
        self.assertEqual(rec.priority_rank, 1)
        self.assertGreater(rec.recommended_order_qty, 0.0)

    def test_case_02_reorder_now_below_rop(self):
        """Stock covers lead time, but expected stock at arrival <= Safety Stock -> REORDER_NOW."""
        # Lead time = 2 days, Buffer = 1.5 days -> SS = 15, LTD = 20, ROP = 35
        # Stock = 32 (> LTD 20, so no stockout during lead time), Expected at arrival = 12 <= SS 15
        ctx = self._make_context(physical_stock=32.0, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.priority, ReplenishmentPriority.REORDER_NOW)
        self.assertEqual(rec.priority_rank, 2)
        self.assertGreater(rec.recommended_order_qty, 0.0)

    def test_case_03_reorder_soon_approaching_rop(self):
        """Stock is safe at arrival, but drops below ROP within review period -> REORDER_SOON."""
        # Lead time = 2, Review = 7 -> LT + R = 9 days
        # Stock = 60, Demand = 10/day -> Runway = 6 days (2 < Runway <= 9)
        ctx = self._make_context(physical_stock=60.0, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.priority, ReplenishmentPriority.REORDER_SOON)
        self.assertEqual(rec.priority_rank, 3)

    def test_case_04_no_reorder_healthy_stock(self):
        """Stock is healthy beyond LT + Review period -> NO_REORDER, Q_order = 0."""
        # Stock = 150, Demand = 10/day -> Runway = 15 days (> 2 + 7 = 9)
        ctx = self._make_context(physical_stock=150.0, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.priority, ReplenishmentPriority.NO_REORDER)
        self.assertEqual(rec.priority_rank, 4)
        self.assertEqual(rec.recommended_order_qty, 0.0)
        self.assertEqual(rec.status, ReplenishmentStatus.NO_ORDER_NEEDED)

    # -------------------------------------------------------------------------
    # 2. Incoming Orders & Anti-Duplication
    # -------------------------------------------------------------------------
    def test_case_05_incoming_shipment_prevents_duplicate_order(self):
        """Confirmed incoming order arrives in time to replenish stock -> INCOMING_COVERS_DEMAND, Q_order = 0."""
        # Stock = 10 (low), but 100 units arrive on day 1 (LT = 2 days)
        inc = [IncomingOrder("INC_01", "SP_TEST", 100.0, self.current_date + timedelta(days=1), is_confirmed=True)]
        ctx = self._make_context(physical_stock=10.0, incoming_orders=inc, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.recommended_order_qty, 0.0)
        self.assertEqual(rec.status, ReplenishmentStatus.INCOMING_COVERS_DEMAND)
        self.assertEqual(rec.priority, ReplenishmentPriority.NO_REORDER)

    def test_case_06_incoming_shipment_insufficient(self):
        """Incoming order arrives in time but only partially covers target -> orders remaining deficit."""
        # Target S = 100, Stock = 10, Incoming = 20 -> Net stock at arrival = 30 - 20 (demand) = 10
        # Deficit = 100 - 10 = 90
        inc = [IncomingOrder("INC_02", "SP_TEST", 20.0, self.current_date + timedelta(days=1), is_confirmed=True)]
        ctx = self._make_context(physical_stock=10.0, incoming_orders=inc, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertGreater(rec.recommended_order_qty, 0.0)

    # -------------------------------------------------------------------------
    # 3. Expiry, FEFO, and Shelf-Life Guard
    # -------------------------------------------------------------------------
    def test_case_07_fefo_expired_stock_excluded(self):
        """Batches expired at t0 must be completely excluded from available inventory."""
        batches = [
            BatchStock("LH_EXP", "SP_TEST", 80.0, self.current_date - timedelta(days=1), "HOAT_DONG"),
            BatchStock("LH_VALID", "SP_TEST", 20.0, self.current_date + timedelta(days=30), "HOAT_DONG"),
        ]
        # Total physical = 100, but valid available = 20
        ctx = self._make_context(physical_stock=100.0, batches=batches, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.current_available_stock, 20.0)

    def test_case_08_perishable_shelf_life_guard(self):
        """Perishable product: Shelf-Life Guard caps order-up-to level to prevent waste."""
        # Category DM_BANH_MI, shelf life = 5 days, demand = 10/day
        # Unconstrained S = 10 * (1 + 7) + 5 = 85 units
        # Shelf life cap = 10 * 5 * 0.75 = 37.5 units -> S_capped = 37.5 units
        ctx = self._make_context(
            category="DM_BANH_MI",
            physical_stock=5.0,
            lead_time_days=1,
            shelf_life_days=5,
        )
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertAlmostEqual(rec.shelf_life_cap, 37.5, places=1)
        self.assertLessEqual(rec.raw_order_qty, 37.5)

    def test_case_09_anti_cannibalization_near_expiry(self):
        """Near-expiry batch partially consumed before expiry: expiring portion excluded from arrival stock."""
        # Batch 1 has 30 units, expires in 2 days. Lead time is 3 days. Demand is 10/day.
        # Days 0, 1: 20 units consumed.
        # Day 2: 10 units expire and are thrown away!
        # At day 3 (arrival): 0 units remaining.
        batches = [
            BatchStock("LH_NEAR", "SP_TEST", 30.0, self.current_date + timedelta(days=2), "HOAT_DONG"),
        ]
        ctx = self._make_context(physical_stock=30.0, batches=batches, lead_time_days=3)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.expired_qty_during_lead_time, 10.0)
        self.assertEqual(rec.expected_stock_at_arrival, 0.0)

    # -------------------------------------------------------------------------
    # 4. Supplier Selection
    # -------------------------------------------------------------------------
    def test_case_10_single_supplier_resolution(self):
        """SKU with 1 supplier in batch history selects that supplier."""
        raw_batches = [{"maLoHang": "B1", "maNhaCungCap": "NCC001", "ngayNhap": "2026-10-01"}]
        ncc_map = {"NCC001": {"tenNhaCungCap": "WinEco", "dangKinhDoanh": True}}
        supp = select_candidate_supplier("SP_01", raw_batches, ncc_map)
        self.assertIsNotNone(supp)
        self.assertEqual(supp.supplier_id, "NCC001")

    def test_case_11_multi_supplier_most_recent(self):
        """SKU with multiple suppliers selects the active supplier of the most recent batch."""
        raw_batches = [
            {"maLoHang": "B_OLD", "maNhaCungCap": "NCC001", "ngayNhap": "2026-09-01"},
            {"maLoHang": "B_NEW", "maNhaCungCap": "NCC002", "ngayNhap": "2026-10-15"},
        ]
        ncc_map = {
            "NCC001": {"tenNhaCungCap": "WinEco", "dangKinhDoanh": True},
            "NCC002": {"tenNhaCungCap": "Masan", "dangKinhDoanh": True},
        }
        supp = select_candidate_supplier("SP_01", raw_batches, ncc_map)
        self.assertEqual(supp.supplier_id, "NCC002")
        self.assertEqual(supp.most_recent_batch_id, "B_NEW")

    def test_case_12_discontinued_supplier_excluded(self):
        """Supplier of most recent batch is inactive -> selects next most recent active supplier."""
        raw_batches = [
            {"maLoHang": "B_OLD", "maNhaCungCap": "NCC001", "ngayNhap": "2026-09-01"},
            {"maLoHang": "B_NEW", "maNhaCungCap": "NCC002", "ngayNhap": "2026-10-15"},
        ]
        ncc_map = {
            "NCC001": {"tenNhaCungCap": "WinEco", "dangKinhDoanh": True},
            "NCC002": {"tenNhaCungCap": "Masan (Inactive)", "dangKinhDoanh": False},
        }
        supp = select_candidate_supplier("SP_01", raw_batches, ncc_map)
        self.assertEqual(supp.supplier_id, "NCC001")

    # -------------------------------------------------------------------------
    # 5. Demand & Edge Cases
    # -------------------------------------------------------------------------
    def test_case_13_zero_demand_handling(self):
        """Zero demand in all days -> protected against division by zero, runway > 30d -> OVERSTOCK_RISK."""
        ctx = self._make_context(physical_stock=50.0, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 0.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.daily_avg_demand, 0.0)
        self.assertEqual(rec.recommended_order_qty, 0.0)
        self.assertEqual(rec.priority, ReplenishmentPriority.OVERSTOCK_RISK)

    def test_case_14_spike_demand_handling(self):
        """Spike in demand increases LTD, ROP, and recommended order quantity."""
        ctx = self._make_context(physical_stock=20.0, lead_time_days=2)
        # Normal demand 10 vs Spike demand 30
        normal_demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}
        spike_demands = {self.current_date + timedelta(days=i): 30.0 for i in range(14)}

        rec_normal = calculate_replenishment_recommendation(ctx, normal_demands, self.current_date)
        rec_spike = calculate_replenishment_recommendation(ctx, spike_demands, self.current_date)

        self.assertGreater(rec_spike.lead_time_demand, rec_normal.lead_time_demand)
        self.assertGreater(rec_spike.recommended_order_qty, rec_normal.recommended_order_qty)

    def test_case_15_pack_size_rounding(self):
        """Pack size rounding rounds Q_raw up to next multiple of PackSize."""
        # Q_raw = 25, PackSize = 12 -> Q_order = 36
        ctx = self._make_context(physical_stock=10.0, lead_time_days=2, pack_size=12)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.recommended_order_qty % 12, 0)

    def test_case_16_moq_enforcement(self):
        """MOQ enforcement raises order quantity to at least MOQ."""
        # Q_raw = 15, MOQ = 50 -> Q_order = 50
        ctx = self._make_context(physical_stock=80.0, lead_time_days=2, moq=50.0)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        if rec.raw_order_qty > 0:
            self.assertGreaterEqual(rec.recommended_order_qty, 50.0)

    def test_case_17_reserved_stock_deduction(self):
        """Reserved stock reduces available stock, precipitating earlier stockout."""
        batches = [BatchStock("LH_RES", "SP_TEST", 30.0, self.current_date + timedelta(days=90), "HOAT_DONG")]
        # Total physical = 30, Reserved = 20 -> Available = 10
        ctx = self._make_context(physical_stock=30.0, reserved_stock=20.0, batches=batches, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.current_available_stock, 10.0)

    def test_case_18_inventory_mismatch_insufficient_data(self):
        """Data reconciliation error between Ton_kho and Lo_hang -> INSUFFICIENT_DATA."""
        ctx = self._make_context(physical_stock=100.0)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(
            ctx, demands, self.current_date, has_data_error=True, data_error_reason="Lệch tồn kho"
        )
        self.assertEqual(rec.priority, ReplenishmentPriority.INSUFFICIENT_DATA)
        self.assertEqual(rec.priority_rank, 6)

    def test_case_19_unknown_lead_time_labeled(self):
        """Estimated lead time is explicitly labeled ESTIMATED."""
        ctx = self._make_context()
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.lead_time_status, cfg.LEAD_TIME_STATUS_ESTIMATED)

    def test_case_20_historical_date_simulation(self):
        """Running on historical date is labeled HISTORICAL_DATE_SIMULATION."""
        ctx = self._make_context()
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date, is_historical_sim=True)
        self.assertEqual(rec.date_provenance, cfg.HISTORICAL_DATE_TAG)

    # -------------------------------------------------------------------------
    # 6. Specific User-Requested Edge Cases (Cases 21 - 29)
    # -------------------------------------------------------------------------
    def test_case_21_q_raw_zero_and_moq_positive(self):
        """User Rule: When Q_raw == 0 and MOQ > 0 -> Q_order MUST be 0 (never trigger MOQ when no order needed)."""
        # Stock = 150 (dồi dào), MOQ = 100 -> Q_raw = 0 -> Q_order must be 0!
        ctx = self._make_context(physical_stock=150.0, lead_time_days=2, moq=100.0)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.raw_order_qty, 0.0)
        self.assertEqual(rec.recommended_order_qty, 0.0)
        self.assertEqual(rec.status, ReplenishmentStatus.NO_ORDER_NEEDED)

    def test_case_22_moq_not_divisible_by_pack_size(self):
        """MOQ not divisible by Pack Size -> rounded up to next multiple of Pack Size >= MOQ."""
        # Target = 105, stock at arrival = 55 - 20 = 35 -> Q_raw = 50
        # MOQ = 50, PackSize = 12 -> next multiple >= 50 is 60 (12 * 5)
        ctx = self._make_context(physical_stock=55.0, lead_time_days=2, pack_size=12, moq=50.0)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.recommended_order_qty, 60.0)
        self.assertEqual(rec.recommended_order_qty % 12, 0)

    def test_case_23_pack_rounding_exceeds_shelf_life_guard(self):
        """Rounding to MOQ/PackSize pushes inventory beyond Shelf-Life Guard -> REQUIRES_MANAGER_REVIEW."""
        # Product shelf life = 5 days (Bakery), demand = 5/day -> Shelf life cap = 5 * 5 * 0.75 = 18.75 SP
        # But supplier enforces MOQ = 100! Ordering 100 would guarantee massive spoilage!
        ctx = self._make_context(
            category="DM_BANH_MI",
            physical_stock=2.0,
            lead_time_days=1,
            shelf_life_days=5,
            moq=100.0,
        )
        demands = {self.current_date + timedelta(days=i): 5.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.status, ReplenishmentStatus.REQUIRES_MANAGER_REVIEW)
        self.assertIn("vượt ngưỡng hạn dùng an toàn", rec.reason)

    def test_case_24_incoming_arrives_after_stockout(self):
        """Incoming shipment arrives on day 5, but stockout happens on day 2 -> URGENT_REORDER."""
        # Stock = 15, Demand = 10/day -> stockout on day 2.
        # Order of 100 units arrives on day 5 (too late!). Still urgent reorder for the gap.
        inc = [IncomingOrder("INC_LATE", "SP_TEST", 100.0, self.current_date + timedelta(days=5), is_confirmed=True)]
        ctx = self._make_context(physical_stock=15.0, incoming_orders=inc, lead_time_days=3)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.priority, ReplenishmentPriority.URGENT_REORDER)

    def test_case_25_multiple_batches_different_hsd_fefo(self):
        """Multiple batches with different HSDs expiring on day 1 and day 3 -> FEFO day-by-day handling."""
        batches = [
            BatchStock("B1", "SP_TEST", 10.0, self.current_date + timedelta(days=1), "HOAT_DONG"),
            BatchStock("B2", "SP_TEST", 15.0, self.current_date + timedelta(days=3), "HOAT_DONG"),
            BatchStock("B3", "SP_TEST", 50.0, self.current_date + timedelta(days=30), "HOAT_DONG"),
        ]
        ctx = self._make_context(physical_stock=75.0, batches=batches, lead_time_days=4)
        demands = {self.current_date + timedelta(days=i): 5.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertGreater(rec.expected_stock_at_arrival, 0.0)

    def test_case_26_no_double_deduction_reserved(self):
        """Reserved stock is deducted at t0 and never double-deducted during lead time simulation."""
        batches = [BatchStock("B1", "SP_TEST", 50.0, self.current_date + timedelta(days=30), "HOAT_DONG")]
        ctx = self._make_context(physical_stock=50.0, reserved_stock=20.0, batches=batches, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 5.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        # 50 - 20 (reserved) = 30 initial available.
        # Over 2 days lead time, 5 * 2 = 10 units consumed.
        # Expected at arrival must be exactly 30 - 10 = 20!
        self.assertEqual(rec.expected_stock_at_arrival, 20.0)

    def test_case_27_mutually_exclusive_priorities(self):
        """All priority levels are mutually exclusive; exactly one priority is assigned."""
        ctx = self._make_context()
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertIsInstance(rec.priority, ReplenishmentPriority)
        self.assertIn(rec.priority_rank, [1, 2, 3, 4, 5, 6])

    def test_case_28_unconfirmed_incoming_not_counted(self):
        """Incoming shipment with is_confirmed = False is ignored in inventory projection."""
        inc = [IncomingOrder("INC_UNCONF", "SP_TEST", 100.0, self.current_date + timedelta(days=1), is_confirmed=False)]
        ctx = self._make_context(physical_stock=10.0, incoming_orders=inc, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        # Unconfirmed shipment should NOT prevent reordering
        self.assertNotEqual(rec.status, ReplenishmentStatus.INCOMING_COVERS_DEMAND)

    def test_case_29_missing_supplier_insufficient_data(self):
        """SKU with unresolvable supplier -> INSUFFICIENT_DATA."""
        ctx = self._make_context(supplier=None)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.priority, ReplenishmentPriority.INSUFFICIENT_DATA)
        self.assertEqual(rec.priority_rank, 6)

    def test_case_30_combined_inventory_position_no_double_counting(self):
        """Combined test: simultaneous incoming order, expiring batch, and reserved stock without double-counting."""
        batches = [
            BatchStock("B1", "SP_TEST", 20.0, self.current_date + timedelta(days=1), "HOAT_DONG"),
            BatchStock("B2", "SP_TEST", 100.0, self.current_date + timedelta(days=60), "HOAT_DONG"),
        ]
        inc = [IncomingOrder("INC_01", "SP_TEST", 40.0, self.current_date + timedelta(days=1), is_confirmed=True)]
        ctx = self._make_context(physical_stock=120.0, reserved_stock=10.0, batches=batches, incoming_orders=inc, lead_time_days=2)
        demands = {self.current_date + timedelta(days=i): 10.0 for i in range(14)}

        rec = calculate_replenishment_recommendation(ctx, demands, self.current_date)
        self.assertEqual(rec.current_available_stock, 110.0)
        self.assertEqual(rec.expected_stock_at_arrival, 130.0)
        self.assertEqual(rec.raw_order_qty, 0.0)
        self.assertEqual(rec.recommended_order_qty, 0.0)
        self.assertEqual(rec.status, ReplenishmentStatus.INCOMING_COVERS_DEMAND)
        self.assertEqual(rec.priority, ReplenishmentPriority.NO_REORDER)


if __name__ == "__main__":
    unittest.main()
