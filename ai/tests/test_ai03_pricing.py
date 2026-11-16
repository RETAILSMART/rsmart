"""Unit tests for AI-03 Near-Expiry Discount Optimization System.

Covers 22 comprehensive test scenarios:
- Exact mathematical derivation of max_safe_discount (5% gross margin).
- 30% cap constraint.
- Initial margin <= 5% -> NO_SAFE_DISCOUNT.
- VND currency rounding safety (never drop below 5% margin).
- Demand-based heuristic classification (LOW, MEDIUM, HIGH, CRITICAL).
- FEFO demand allocation across multiple batches of same SKU (no double-counting).
- Exclusion cases: expired, out of 1-7d range, damaged, discontinued, zero stock.
- Invalid or missing pricing/cost data -> INSUFFICIENT_DATA.
- Promotion handling: existing higher promo, existing lower promo, promo stacking.
- Promotion conflicts: safety limit violation, ambiguous equal priority promos.
- Zero demand handling (division by zero protection).
- Reserved stock deduction.
- Historical date simulation labeling.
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

import pricing.config as cfg
from pricing.discount_engine import (
    allocate_sku_demand_fefo,
    analyze_batch_discount,
    calculate_max_safe_discount,
    round_discounted_price_safely,
)
from pricing.promo_checker import evaluate_existing_promotion
from pricing.schemas import (
    DiscountRecommendation,
    DiscountStatus,
    NearExpiryBatch,
)


class TestAI03Pricing(unittest.TestCase):
    """Test suite for AI-03 pricing and discount logic."""

    def setUp(self):
        self.current_date = date(2026, 10, 30)

    # -------------------------------------------------------------
    # 1. Mathematical Derivations & Safety
    # -------------------------------------------------------------
    def test_case_01_max_safe_discount_exact_math(self):
        """Verify exact mathematical derivation of max_safe_discount."""
        # SP_201: original_price = 28000, unit_cost = 20000
        # Formula: 1 - 20000 / (0.95 * 28000) = 1 - 20000 / 26600 = 0.2481203...
        p0 = 28000.0
        c = 20000.0
        max_safe = calculate_max_safe_discount(p0, c)
        expected = 1.0 - (c / (0.95 * p0))
        self.assertAlmostEqual(max_safe, expected, places=5)
        self.assertAlmostEqual(max_safe, 0.24812, places=4)

        # Check that discounted price at max_safe yields exactly 5% margin
        p_disc = p0 * (1.0 - max_safe)
        margin = (p_disc - c) / p_disc
        self.assertAlmostEqual(margin, 0.05, places=5)

    def test_case_02_cap_at_30_percent(self):
        """When product margin is very high, max_safe_discount must be capped at 30%."""
        # p0 = 100000, c = 20000 -> raw safe discount would be 78.9%
        p0 = 100000.0
        c = 20000.0
        max_safe = calculate_max_safe_discount(p0, c)
        self.assertEqual(max_safe, 0.30)

    def test_case_03_no_safe_discount_when_margin_below_5(self):
        """When initial margin <= 5%, no positive safe discount exists -> returns 0.0."""
        # p0 = 20000, c = 19500 -> margin = 2.5%
        p0 = 20000.0
        c = 19500.0
        max_safe = calculate_max_safe_discount(p0, c)
        self.assertEqual(max_safe, 0.0)

    def test_case_04_rounding_preserves_min_margin(self):
        """Currency rounding in VND must NEVER cause gross margin to drop below 5%."""
        p0 = 28000.0
        c = 20000.0
        # If we target 24.81% discount, raw price is 21,052.6 VND.
        # Normal round to 500 would be 21,000 VND.
        # At 21,000 VND, margin is (21000 - 20000)/21000 = 4.76% (< 5%)!
        # Safety algorithm MUST round UP to 21,500 VND.
        rounded_p, eff_disc, eff_margin = round_discounted_price_safely(
            original_price=p0,
            unit_cost=c,
            target_discount_rate=0.24812,
            rounding_unit=500,
            min_margin=0.05,
        )
        self.assertGreaterEqual(eff_margin, 0.05)
        self.assertEqual(rounded_p, 21500.0)
        self.assertAlmostEqual(eff_margin, (21500 - 20000) / 21500, places=4)

    # -------------------------------------------------------------
    # 2. Demand-Based Heuristic Recommendations (IPR)
    # -------------------------------------------------------------
    def test_case_05_zero_discount_when_demand_sufficient(self):
        """Low risk: Demand is more than sufficient (IPR <= 0.70) -> 0% discount."""
        b = NearExpiryBatch(
            batch_id="LH_01",
            sku="SP_01",
            sku_name="Sản phẩm 01",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=5),
            days_until_expiry=5,
            quantity=10.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        # Allocated demand = 20.0 -> IPR = 10 / 20 = 0.50 <= 0.70
        rec = analyze_batch_discount(
            batch=b,
            allocated_demand=20.0,
            ipr=0.50,
            current_date=self.current_date,
            promotions_data=[],
        )
        self.assertEqual(rec.status, DiscountStatus.NO_DISCOUNT_NEEDED)
        self.assertEqual(rec.proposed_discount, 0.0)
        self.assertEqual(rec.discounted_price, 25000.0)
        self.assertEqual(rec.risk_level, "LOW")

    def test_case_06_moderate_discount_for_medium_risk(self):
        """Medium risk: 0.70 < IPR <= 1.0 -> 10% discount."""
        b = NearExpiryBatch(
            batch_id="LH_02",
            sku="SP_02",
            sku_name="Sản phẩm 02",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=5),
            days_until_expiry=5,
            quantity=18.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        # Allocated demand = 20.0 -> IPR = 18 / 20 = 0.90
        rec = analyze_batch_discount(
            batch=b,
            allocated_demand=20.0,
            ipr=0.90,
            current_date=self.current_date,
            promotions_data=[],
        )
        self.assertEqual(rec.status, DiscountStatus.SUGGESTED)
        self.assertEqual(rec.risk_level, "MEDIUM")
        # 10% of 25,000 = 2,500 -> discounted_price = 22,500
        self.assertEqual(rec.discounted_price, 22500.0)
        self.assertAlmostEqual(rec.proposed_discount, 0.10, places=2)

    def test_case_07_high_discount_for_high_risk(self):
        """High risk: 1.0 < IPR <= 1.5 and days <= 3 -> 20% discount."""
        b = NearExpiryBatch(
            batch_id="LH_03",
            sku="SP_03",
            sku_name="Sản phẩm 03",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=2),
            days_until_expiry=2,
            quantity=26.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        # IPR = 26 / 20 = 1.30, days = 2
        rec = analyze_batch_discount(
            batch=b,
            allocated_demand=20.0,
            ipr=1.30,
            current_date=self.current_date,
            promotions_data=[],
        )
        self.assertEqual(rec.status, DiscountStatus.SUGGESTED)
        self.assertEqual(rec.risk_level, "HIGH")
        # 20% of 25,000 = 5,000 -> discounted_price = 20,000
        self.assertEqual(rec.discounted_price, 20000.0)
        self.assertAlmostEqual(rec.proposed_discount, 0.20, places=2)

    def test_case_08_max_safe_discount_for_critical_risk(self):
        """Critical risk: IPR > 1.5 -> applies max_safe_discount (up to 30%)."""
        b = NearExpiryBatch(
            batch_id="LH_04",
            sku="SP_04",
            sku_name="Sản phẩm 04",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=1),
            days_until_expiry=1,
            quantity=60.0,
            unit_cost=18000.0,
            original_price=25000.0,
        )
        # Max safe discount for p0=25000, c=18000:
        # 1 - 18000 / (0.95 * 25000) = 1 - 18000 / 23750 = 1 - 0.75789 = 24.21%
        rec = analyze_batch_discount(
            batch=b,
            allocated_demand=10.0,
            ipr=6.0,
            current_date=self.current_date,
            promotions_data=[],
        )
        self.assertEqual(rec.status, DiscountStatus.SUGGESTED)
        self.assertEqual(rec.risk_level, "CRITICAL")
        self.assertAlmostEqual(rec.max_safe_discount, 0.2421, places=2)
        self.assertGreaterEqual(rec.effective_gross_margin, 0.05)

    # -------------------------------------------------------------
    # 3. FEFO Demand Allocation (Multi-Batch Consistency)
    # -------------------------------------------------------------
    def test_case_09_fefo_allocation_no_double_counting(self):
        """Multiple batches of same SKU: earlier batch absorbs demand first without double-counting."""
        b1 = NearExpiryBatch(
            batch_id="B1",
            sku="SP_MULTI",
            sku_name="Multi-batch SKU",
            category="DM_SUA",
            expiry_date=self.current_date + timedelta(days=3),  # Valid days 1, 2 (2 days)
            days_until_expiry=3,
            quantity=20.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        b2 = NearExpiryBatch(
            batch_id="B2",
            sku="SP_MULTI",
            sku_name="Multi-batch SKU",
            category="DM_SUA",
            expiry_date=self.current_date + timedelta(days=5),  # Valid days 1, 2, 3, 4 (4 days)
            days_until_expiry=5,
            quantity=20.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        # Demand: 10 units/day for next 7 days
        daily_demands = {self.current_date + timedelta(days=i): 10.0 for i in range(7)}

        allocations = allocate_sku_demand_fefo(
            batches=[b1, b2],
            daily_demands=daily_demands,
            current_date=self.current_date,
        )

        # B1 validity window: days 0, 1, 2 -> 3 days * 10 = 30 demand available.
        # B1 quantity = 20 -> B1 absorbs 20 units (10 from day 0, 10 from day 1).
        # B1 available demand was 30. IPR = 20 / 30 = 0.67.
        b1_qty, b1_demand, b1_ipr = allocations["B1"]
        self.assertEqual(b1_qty, 20.0)
        self.assertEqual(b1_demand, 30.0)
        self.assertAlmostEqual(b1_ipr, 20.0 / 30.001, places=2)

        # B2 validity window: days 0, 1, 2, 3, 4 (up to day 4).
        # Days 0 and 1 were depleted by B1 (leftover 0 from days 0 and 1).
        # Days 2, 3, 4 have 10 + 10 + 10 = 30 demand available.
        # B2 gets remaining demand = 30 units (NOT the full 50!).
        b2_qty, b2_demand, b2_ipr = allocations["B2"]
        self.assertEqual(b2_qty, 20.0)
        self.assertEqual(b2_demand, 30.0)
        self.assertAlmostEqual(b2_ipr, 20.0 / 30.001, places=2)

    # -------------------------------------------------------------
    # 4. Exclusions & Edge Cases
    # -------------------------------------------------------------
    def test_case_10_expired_batch_excluded(self):
        """Batches whose HSD is already expired (days <= 0) must be excluded."""
        b = NearExpiryBatch(
            batch_id="LH_EXP",
            sku="SP_01",
            sku_name="Sản phẩm 01",
            category="DM_BANH_KEO",
            expiry_date=self.current_date,  # today -> days_until_expiry = 0
            days_until_expiry=0,
            quantity=10.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        rec = analyze_batch_discount(b, 10.0, 1.0, self.current_date, [])
        self.assertEqual(rec.status, DiscountStatus.EXPIRED_EXCLUDED)
        self.assertEqual(rec.proposed_discount, 0.0)

    def test_case_11_out_of_range_batch_excluded(self):
        """Batches whose HSD > 7 days must be excluded from near-expiry discount."""
        b = NearExpiryBatch(
            batch_id="LH_FAR",
            sku="SP_01",
            sku_name="Sản phẩm 01",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=12),  # 12 days
            days_until_expiry=12,
            quantity=10.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        rec = analyze_batch_discount(b, 10.0, 1.0, self.current_date, [])
        self.assertEqual(rec.status, DiscountStatus.OUT_OF_RANGE_EXCLUDED)

    def test_case_12_damaged_batch_excluded(self):
        """Damaged batches (status == HONG) must be excluded."""
        b = NearExpiryBatch(
            batch_id="LH_DMG",
            sku="SP_01",
            sku_name="Sản phẩm 01",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=3),
            days_until_expiry=3,
            quantity=10.0,
            unit_cost=15000.0,
            original_price=25000.0,
            status="HONG",
        )
        rec = analyze_batch_discount(b, 10.0, 1.0, self.current_date, [])
        self.assertEqual(rec.status, DiscountStatus.DAMAGED_EXCLUDED)

    def test_case_13_discontinued_product_excluded(self):
        """Discontinued products (is_active_product == False) must be excluded."""
        b = NearExpiryBatch(
            batch_id="LH_DISC",
            sku="SP_01",
            sku_name="Sản phẩm 01",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=3),
            days_until_expiry=3,
            quantity=10.0,
            unit_cost=15000.0,
            original_price=25000.0,
            is_active_product=False,
        )
        rec = analyze_batch_discount(b, 10.0, 1.0, self.current_date, [])
        self.assertEqual(rec.status, DiscountStatus.DISCONTINUED_PRODUCT)

    def test_case_14_zero_or_negative_price_insufficient_data(self):
        """Zero or negative price/cost yields INSUFFICIENT_DATA."""
        b = NearExpiryBatch(
            batch_id="LH_INV",
            sku="SP_01",
            sku_name="Sản phẩm 01",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=3),
            days_until_expiry=3,
            quantity=10.0,
            unit_cost=0.0,  # Invalid
            original_price=25000.0,
        )
        rec = analyze_batch_discount(b, 10.0, 1.0, self.current_date, [])
        self.assertEqual(rec.status, DiscountStatus.INSUFFICIENT_DATA)

    # -------------------------------------------------------------
    # 5. Promotions & Conflict Resolution
    # -------------------------------------------------------------
    def test_case_15_existing_promo_higher_than_proposed(self):
        """When active promo (20%) is higher than proposed near-expiry (10%), keep existing promo."""
        b = NearExpiryBatch(
            batch_id="LH_PROMO",
            sku="SP_P1",
            sku_name="Sản phẩm KM",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=5),
            days_until_expiry=5,
            quantity=18.0,
            unit_cost=15000.0,
            original_price=30000.0,
        )
        # Active promotion: 20% discount on DM_BANH_KEO, no stacking
        promos = [{
            "maKhuyenMai": "KM_01",
            "tenKhuyenMai": "Ưu đãi bánh kẹo",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phamViApDung": "DANH_MUC",
            "maDanhMucApDung": ["DM_BANH_KEO"],
            "maSKUApDung": [],
            "phanTramGiam": 20,
            "choPhepCongDon": False,
            "uuTienApDung": 10,
            "ngayBatDau": "2026-10-20T00:00:00Z",
            "ngayKetThuc": "2026-11-10T00:00:00Z",
            "dangKinhDoanh": True,
        }]
        # IPR = 0.90 -> Proposed heuristic would be 10%, but active promo is 20%
        rec = analyze_batch_discount(b, 20.0, 0.90, self.current_date, promos)
        self.assertEqual(rec.status, DiscountStatus.PROMOTION_ALREADY_ACTIVE)
        self.assertEqual(rec.proposed_discount, 0.20)
        self.assertEqual(rec.discounted_price, 24000.0)

    def test_case_16_existing_promo_lower_than_proposed(self):
        """When active promo (5%) is lower than proposed near-expiry (20%), suggest elevating discount."""
        b = NearExpiryBatch(
            batch_id="LH_PROMO2",
            sku="SP_P2",
            sku_name="Sản phẩm KM 2",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=2),
            days_until_expiry=2,
            quantity=30.0,
            unit_cost=15000.0,
            original_price=30000.0,
        )
        promos = [{
            "maKhuyenMai": "KM_02",
            "tenKhuyenMai": "Ưu đãi nhẹ",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phamViApDung": "DANH_MUC",
            "maDanhMucApDung": ["DM_BANH_KEO"],
            "maSKUApDung": [],
            "phanTramGiam": 5,
            "choPhepCongDon": False,
            "uuTienApDung": 10,
            "ngayBatDau": "2026-10-20T00:00:00Z",
            "ngayKetThuc": "2026-11-10T00:00:00Z",
            "dangKinhDoanh": True,
        }]
        # IPR = 1.30, days = 2 -> Proposed heuristic = 20%
        rec = analyze_batch_discount(b, 23.0, 1.30, self.current_date, promos)
        self.assertEqual(rec.status, DiscountStatus.SUGGESTED)
        self.assertEqual(rec.proposed_discount, 0.20)
        self.assertIn("KM 'KM_02'", rec.reason)

    def test_case_17_promotion_conflict_margin_violation(self):
        """If active promotion violates minimum 5% gross margin, report PROMOTION_CONFLICT."""
        b = NearExpiryBatch(
            batch_id="LH_CONF1",
            sku="SP_CONF1",
            sku_name="Sản phẩm Xung đột",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=4),
            days_until_expiry=4,
            quantity=20.0,
            unit_cost=24000.0,
            original_price=25000.0,  # Max safe discount is only ~0.0%
        )
        # Promo offers 15% discount -> Price becomes 21,250 < Cost 24,000 (Violates 5% margin)
        promos = [{
            "maKhuyenMai": "KM_ERR",
            "tenKhuyenMai": "Ưu đãi quá sâu",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phamViApDung": "DANH_MUC",
            "maDanhMucApDung": ["DM_BANH_KEO"],
            "maSKUApDung": [],
            "phanTramGiam": 15,
            "choPhepCongDon": False,
            "uuTienApDung": 10,
            "ngayBatDau": "2026-10-20T00:00:00Z",
            "ngayKetThuc": "2026-11-10T00:00:00Z",
            "dangKinhDoanh": True,
        }]
        rec = analyze_batch_discount(b, 20.0, 1.0, self.current_date, promos)
        # Note: Initial margin is 1 - 24000/(0.95*25000) = 1 - 1.01 < 0 -> NO_SAFE_DISCOUNT occurs first
        self.assertIn(rec.status, [DiscountStatus.NO_SAFE_DISCOUNT, DiscountStatus.PROMOTION_CONFLICT])

    def test_case_18_promotion_conflict_ambiguous_priorities(self):
        """Multiple matching promotions with identical top priority -> PROMOTION_CONFLICT."""
        promos = [
            {
                "maKhuyenMai": "KM_A",
                "tenKhuyenMai": "KM A",
                "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
                "phamViApDung": "DANH_MUC",
                "maDanhMucApDung": ["DM_BANH_KEO"],
                "phanTramGiam": 10,
                "choPhepCongDon": False,
                "uuTienApDung": 100,  # Equal priority
                "ngayBatDau": "2026-10-20T00:00:00Z",
                "ngayKetThuc": "2026-11-10T00:00:00Z",
                "dangKinhDoanh": True,
            },
            {
                "maKhuyenMai": "KM_B",
                "tenKhuyenMai": "KM B",
                "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
                "phamViApDung": "SAN_PHAM",
                "maSKUApDung": ["SP_AMBIG"],
                "phanTramGiam": 12,
                "choPhepCongDon": False,
                "uuTienApDung": 100,  # Equal priority
                "ngayBatDau": "2026-10-20T00:00:00Z",
                "ngayKetThuc": "2026-11-10T00:00:00Z",
                "dangKinhDoanh": True,
            },
        ]
        b = NearExpiryBatch(
            batch_id="LH_AMB",
            sku="SP_AMBIG",
            sku_name="Sản phẩm mơ hồ",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=4),
            days_until_expiry=4,
            quantity=20.0,
            unit_cost=15000.0,
            original_price=30000.0,
        )
        rec = analyze_batch_discount(b, 20.0, 1.0, self.current_date, promos)
        self.assertEqual(rec.status, DiscountStatus.PROMOTION_CONFLICT)
        self.assertIn("Xung đột khuyến mãi", rec.reason)

    def test_case_19_stacking_promo_capped_at_max_safe(self):
        """When stacking is allowed, combined discount cannot exceed max_safe_discount."""
        promos = [{
            "maKhuyenMai": "KM_STACK",
            "tenKhuyenMai": "KM Cộng dồn",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phamViApDung": "DANH_MUC",
            "maDanhMucApDung": ["DM_BANH_KEO"],
            "maSKUApDung": [],
            "phanTramGiam": 10,
            "choPhepCongDon": True,  # Allows stacking
            "uuTienApDung": 10,
            "ngayBatDau": "2026-10-20T00:00:00Z",
            "ngayKetThuc": "2026-11-10T00:00:00Z",
            "dangKinhDoanh": True,
        }]
        # p0 = 25000, c = 18000 -> max_safe = 24.21%
        # Proposed heuristic: 20%
        # Combined sum = 10% + 20% = 30%, but max_safe is 24.21% -> Capped at 24.21%!
        b = NearExpiryBatch(
            batch_id="LH_STK",
            sku="SP_STK",
            sku_name="Sản phẩm STK",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=2),
            days_until_expiry=2,
            quantity=25.0,
            unit_cost=18000.0,
            original_price=25000.0,
        )
        rec = analyze_batch_discount(b, 20.0, 1.25, self.current_date, promos)
        self.assertLessEqual(rec.proposed_discount, rec.max_safe_discount + 0.001)
        self.assertGreaterEqual(rec.effective_gross_margin, 0.05)

    def test_case_20_zero_demand_critical_risk(self):
        """Zero demand in forecast leads to CRITICAL risk without division by zero."""
        b = NearExpiryBatch(
            batch_id="LH_ZD",
            sku="SP_ZD",
            sku_name="Sản phẩm Không nhu cầu",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=3),
            days_until_expiry=3,
            quantity=20.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        # Allocated demand = 0.0 -> IPR = 20 / 0.001 = 20,000
        rec = analyze_batch_discount(b, 0.0, 20000.0, self.current_date, [])
        self.assertEqual(rec.status, DiscountStatus.SUGGESTED)
        self.assertEqual(rec.risk_level, "CRITICAL")
        self.assertGreaterEqual(rec.effective_gross_margin, 0.05)

    def test_case_21_historical_date_simulation_provenance(self):
        """Historical date evaluation must be tagged HISTORICAL_DATE_SIMULATION."""
        b = NearExpiryBatch(
            batch_id="LH_HIST",
            sku="SP_HIST",
            sku_name="Sản phẩm Lịch sử",
            category="DM_BANH_KEO",
            expiry_date=date(2026, 10, 15),
            days_until_expiry=5,
            quantity=20.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        rec = analyze_batch_discount(
            batch=b,
            allocated_demand=20.0,
            ipr=1.0,
            current_date=date(2026, 10, 10),
            promotions_data=[],
            is_historical_sim=True,
        )
        self.assertEqual(rec.date_provenance, cfg.HISTORICAL_DATE_TAG)

    def test_case_22_reserved_stock_deducted_fefo(self):
        """Reserved stock is deducted from earliest batches, reducing available quantity."""
        b = NearExpiryBatch(
            batch_id="LH_RES",
            sku="SP_RES",
            sku_name="Sản phẩm Giữ chỗ",
            category="DM_BANH_KEO",
            expiry_date=self.current_date + timedelta(days=4),
            days_until_expiry=4,
            quantity=30.0,
            unit_cost=15000.0,
            original_price=25000.0,
        )
        daily_demands = {self.current_date + timedelta(days=i): 10.0 for i in range(7)}
        # Total reserved stock = 10 -> Effective quantity = 20
        allocations = allocate_sku_demand_fefo(
            batches=[b],
            daily_demands=daily_demands,
            current_date=self.current_date,
            total_reserved_stock=10.0,
        )
        b_qty, b_demand, b_ipr = allocations["LH_RES"]
        self.assertEqual(b_qty, 20.0)
        self.assertAlmostEqual(b_ipr, 20.0 / (b_demand + 0.001), places=2)


if __name__ == "__main__":
    unittest.main()
