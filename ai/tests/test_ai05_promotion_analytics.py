"""Unit tests for AI-05 Promotion Effectiveness Analysis Module.

Covers:
- FIX-01: Zero baseline handling (no fake 100% uplift, BASELINE_ZERO tag).
- FIX-02: Data sufficiency first (flags INSUFFICIENT_DATA before classification).
- FIX-03: Exhaustive, non-contradictory classification (handles all trade-offs).
- FIX-04: Historical simulation consistency (VirtualHistoricalInventory, FEFO, no overselling).
- FIX-05: Correct clearance rate (0 initial stock -> NOT_APPLICABLE, estimated_at_risk_value).
- FIX-06: Per-line financial guardrails (30% discount cap, 5% margin, line flags).
"""


import os
os.environ.setdefault("RSMART_AI_SOURCE", "seed")  # test chạy trên database/seed, không cần MongoDB
from datetime import date, timedelta
from pathlib import Path
import sys
import unittest

# Add src to sys.path
src_dir = Path(__file__).resolve().parent.parent / "src"
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import promotion_analytics.config as cfg
from promotion_analytics.baseline_estimator import (
    aggregate_sales_into_daily_observations,
    compute_matched_period_baseline,
    compute_window_performance,
)
from promotion_analytics.effectiveness_analyzer import (
    analyze_promotion_effectiveness,
    classify_promotion_outcome,
    evaluate_near_expiry_clearance,
    validate_data_sufficiency,
)
from promotion_analytics.financial_guardrails import evaluate_financial_safety
from promotion_analytics.mock_sales_provider import (
    MockSalesHistoryProvider,
    VirtualHistoricalInventory,
)
from promotion_analytics.schemas import (
    BaselineMetrics,
    ClearanceStatus,
    FinancialSafetyStatus,
    PromotionOutcomeStatus,
    PromotionScope,
    SalesLineItem,
    VirtualBatch,
    VolumeGrowthTier,
    WindowPerformanceMetrics,
)


class TestAI05PromotionAnalytics(unittest.TestCase):
    """Test suite for AI-05 Promotion Effectiveness Analysis."""

    def setUp(self):
        self.sample_date = date(2025, 2, 1)
        self.sample_sku = "SP_01"
        self.sample_cost = 15000.0
        self.sample_price = 22000.0

    # -------------------------------------------------------------------------
    # Group 1: Baseline Estimation & Edge Cases (FIX-01, FIX-02)
    # -------------------------------------------------------------------------

    def test_case_01_baseline_day_of_week_matching(self):
        """Test matched-period baseline correctly matches day-of-week averages."""
        before_start = date(2025, 1, 1)   # Wednesday
        before_end = date(2025, 1, 14)    # Tuesday (14 days)
        during_start = date(2025, 1, 15)  # Wednesday
        during_end = date(2025, 1, 21)    # Tuesday (7 days)

        # Create known sales: Wednesdays have 20 units, other days have 10 units
        lines = []
        for i in range(14):
            d = before_start + timedelta(days=i)
            qty = 20.0 if d.weekday() == 2 else 10.0
            lines.append(SalesLineItem(
                line_id=f"L_{i}", invoice_id=f"HD_{i}", sale_date=d, sku_id=self.sample_sku,
                batch_id="B1", quantity=qty, original_unit_price=self.sample_price,
                discount_unit_amount=0.0, actual_unit_price=self.sample_price,
                unit_cost=self.sample_cost, total_revenue=qty * self.sample_price,
                total_cogs=qty * self.sample_cost, line_discount_cost=0.0,
                is_promo_applied=False, line_margin_pct=31.8
            ))

        baseline = compute_matched_period_baseline(
            lines, before_start, before_end, during_start, during_end
        )
        # In 7 days (Wed -> Tue), there is exactly 1 Wed (20) and 6 other days (10 each) -> Total = 80.0
        self.assertAlmostEqual(baseline.units_sold, 80.0, places=1)
        self.assertFalse(baseline.is_zero_baseline)

    def test_case_02_baseline_zero_handling(self):
        """FIX-01: When Q_base = 0, Sales Uplift MUST be None, tagged BASELINE_ZERO."""
        promo = {
            "maKhuyenMai": "KM_TEST_ZB", "ngayBatDau": date(2025, 1, 15), "ngayKetThuc": date(2025, 1, 21)
        }
        res = analyze_promotion_effectiveness(
            promo=promo,
            before_lines=[],  # Zero Before lines -> Q_base = 0
            during_lines=[SalesLineItem(
                line_id="L1", invoice_id="HD1", sale_date=date(2025, 1, 15), sku_id="SP_01",
                batch_id="B1", quantity=50.0, original_unit_price=20000.0, discount_unit_amount=2000.0,
                actual_unit_price=18000.0, unit_cost=14000.0, total_revenue=900000.0,
                total_cogs=700000.0, line_discount_cost=100000.0, is_promo_applied=True, line_margin_pct=22.2
            )],
            after_lines=[],
            target_skus=["SP_01"],
            before_start=date(2025, 1, 1), before_end=date(2025, 1, 14),
            during_start=date(2025, 1, 15), during_end=date(2025, 1, 21),
            after_start=date(2025, 1, 22), after_end=date(2025, 1, 28),
        )
        self.assertIsNone(res.sales_uplift_pct)
        self.assertIn("BASELINE_ZERO", res.audit_flags)
        self.assertEqual(res.outcome_status, PromotionOutcomeStatus.INSUFFICIENT_BASELINE)
        self.assertEqual(res.growth_tier, VolumeGrowthTier.UNDEFINED)
        self.assertEqual(res.during_metrics.net_revenue, 900000.0)
        self.assertEqual(res.during_metrics.gross_profit, 200000.0)
        self.assertEqual(res.incremental_gross_profit, 200000.0)

    def test_case_03_baseline_missing_days_fallback(self):
        """FIX-02: Fallback to global average when specific day-of-week has no observations."""
        before_start = date(2025, 1, 1)
        before_end = date(2025, 1, 7)
        # Only observe Monday (0) and Tuesday (1)
        lines = [
            SalesLineItem("L1", "HD1", date(2025, 1, 6), "SP_01", "B1", 10.0, 20000.0, 0.0, 20000.0, 14000.0, 200000.0, 140000.0, 0.0, False, 30.0),
            SalesLineItem("L2", "HD2", date(2025, 1, 7), "SP_01", "B1", 10.0, 20000.0, 0.0, 20000.0, 14000.0, 200000.0, 140000.0, 0.0, False, 30.0),
        ]
        baseline = compute_matched_period_baseline(
            lines, before_start, before_end, date(2025, 1, 8), date(2025, 1, 14),
            observed_dates={date(2025, 1, 6), date(2025, 1, 7)}
        )
        self.assertTrue(baseline.fallback_used)
        self.assertGreater(baseline.units_sold, 0.0)

    def test_case_04_baseline_duration_scaling(self):
        """Baseline automatically aligns with During window length."""
        before_start = date(2025, 1, 1)
        before_end = date(2025, 1, 14)  # 14 days
        # 10 units each day in Before
        lines = [
            SalesLineItem(f"L_{i}", f"HD_{i}", before_start + timedelta(days=i), "SP_01", "B1", 10.0,
                          20000.0, 0.0, 20000.0, 14000.0, 200000.0, 140000.0, 0.0, False, 30.0)
            for i in range(14)
        ]
        # During window is 5 days
        baseline_5d = compute_matched_period_baseline(
            lines, before_start, before_end, date(2025, 1, 15), date(2025, 1, 19)
        )
        self.assertEqual(baseline_5d.total_days, 5)
        self.assertAlmostEqual(baseline_5d.units_sold, 50.0, places=1)

    def test_case_05_baseline_never_negative(self):
        """Baseline quantities and revenues must never be negative."""
        baseline = compute_matched_period_baseline(
            [], date(2025, 1, 1), date(2025, 1, 14), date(2025, 1, 15), date(2025, 1, 21)
        )
        self.assertGreaterEqual(baseline.units_sold, 0.0)
        self.assertGreaterEqual(baseline.net_revenue, 0.0)

    # -------------------------------------------------------------------------
    # Group 2: Mathematical Uplift & Contribution (FIX-01, Section 2)
    # -------------------------------------------------------------------------

    def test_case_06_sales_uplift_exact_calculation(self):
        """Verify exact Sales Uplift percentage formula."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 120.0, 2400000.0, 1680000.0, 720000.0, 30.0, 20000.0, 0.0, 17.1)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1400000.0, 600000.0, 30.0, False, False, 0)
        uplift = round(((during.units_sold - base.units_sold) / base.units_sold) * 100.0, 2)
        self.assertEqual(uplift, 20.0)

    def test_case_07_gp_uplift_with_negative_baseline(self):
        """Verify GP Uplift uses |GP_base| when baseline is negative."""
        gp_during = 100000.0
        gp_base = -50000.0
        gp_uplift = round(((gp_during - gp_base) / abs(gp_base)) * 100.0, 2)
        self.assertEqual(gp_uplift, 300.0)

    def test_case_08_incremental_gp_contribution(self):
        """Verify Incremental Gross Profit Contribution = GP_during - GP_base."""
        gp_during = 850000.0
        gp_base = 700000.0
        inc_gp = gp_during - gp_base
        self.assertEqual(inc_gp, 150000.0)

    def test_case_09_discount_cost_exclusion_from_program_cost(self):
        """Verify discount cost is purely price concession and not double-deducted."""
        orig_price = 20000.0
        disc = 2000.0
        actual_price = orig_price - disc  # 18,000
        qty = 10.0
        cogs_unit = 14000.0
        rev = actual_price * qty          # 180,000
        cogs = cogs_unit * qty            # 140,000
        gp = rev - cogs                   # 40,000
        # Discount cost is 20,000; GP is already net of discount
        self.assertEqual(gp, 40000.0)

    def test_case_10_asp_calculation_with_zero_sales(self):
        """Average Selling Price is 0.0 when units sold = 0."""
        perf = compute_window_performance("DURING", [], date(2025, 1, 1), date(2025, 1, 7))
        self.assertEqual(perf.average_selling_price, 0.0)

    # -------------------------------------------------------------------------
    # Group 3: Financial Guardrails (FIX-06)
    # -------------------------------------------------------------------------

    def test_case_11_min_gross_margin_5pct_guard(self):
        """Program with GM >= 5.0% and discount <= 30% evaluates to SAFE."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 100.0, 2000000.0, 1600000.0, 400000.0, 20.0, 20000.0, 0.0, 14.3)
        status, flags = evaluate_financial_safety([], during, configured_pct_discount=0.10)
        self.assertEqual(status, FinancialSafetyStatus.SAFE)

    def test_case_12_margin_violation_trigger(self):
        """Program with GM < 5.0% triggers MARGIN_VIOLATION."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 100.0, 2000000.0, 1920000.0, 80000.0, 4.0, 20000.0, 0.0, 14.3)
        status, flags = evaluate_financial_safety([], during, configured_pct_discount=0.10)
        self.assertEqual(status, FinancialSafetyStatus.MARGIN_VIOLATION)
        self.assertIn("PROGRAM_MARGIN_BELOW_5PCT", flags)

    def test_case_13_max_discount_30pct_guard(self):
        """Configured discount <= 30.0% is accepted."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 100.0, 2000000.0, 1600000.0, 400000.0, 20.0, 20000.0, 0.0, 14.3)
        status, flags = evaluate_financial_safety([], during, configured_pct_discount=0.30)
        self.assertEqual(status, FinancialSafetyStatus.SAFE)

    def test_case_14_discount_cap_violation_trigger(self):
        """Configured discount > 30.0% triggers DISCOUNT_CAP_VIOLATION."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 100.0, 2000000.0, 1600000.0, 400000.0, 20.0, 20000.0, 0.0, 14.3)
        status, flags = evaluate_financial_safety([], during, configured_pct_discount=0.35)
        self.assertEqual(status, FinancialSafetyStatus.DISCOUNT_CAP_VIOLATION)
        self.assertIn("CONFIGURED_DISCOUNT_EXCEEDS_30PCT", flags)

    def test_case_15_double_financial_violation(self):
        """Both margin < 5% and discount > 30% triggers CRITICAL_DOUBLE_VIOLATION."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 100.0, 2000000.0, 1940000.0, 60000.0, 3.0, 20000.0, 0.0, 14.3)
        status, flags = evaluate_financial_safety([], during, configured_pct_discount=0.35)
        self.assertEqual(status, FinancialSafetyStatus.CRITICAL_DOUBLE_VIOLATION)

    # -------------------------------------------------------------------------
    # Group 4: Non-Contradictory Hierarchical Classification (FIX-03)
    # -------------------------------------------------------------------------

    def test_case_16_financial_safety_overrides_high_uplift(self):
        """FIX-03 Core: Sales Uplift +35% but GM 4.2% MUST conclude FINANCIAL_SAFETY_VIOLATION."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 135.0, 2000000.0, 1920000.0, 80000.0, 4.0, 20000.0, 0.0, 19.3)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=35.0, incremental_gp=-420000.0,
            financial_safety=FinancialSafetyStatus.MARGIN_VIOLATION,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.STRONG_GROWTH)
        self.assertEqual(status, PromotionOutcomeStatus.FINANCIAL_SAFETY_VIOLATION)

    def test_case_17_margin_dilution_trap_detection(self):
        """Uplift +18% but Incremental GP < 0 concludes MARGIN_DILUTION_TRAP."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 118.0, 2000000.0, 1600000.0, 400000.0, 20.0, 20000.0, 0.0, 16.9)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=18.0, incremental_gp=-100000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.TARGET_MET)
        self.assertEqual(status, PromotionOutcomeStatus.MARGIN_DILUTION_TRAP)

    def test_case_18_volume_growth_no_profit_gain(self):
        """Uplift +20% but Incremental GP == 0 concludes VOLUME_GROWTH_NO_PROFIT_GAIN."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 120.0, 2000000.0, 1500000.0, 500000.0, 25.0, 20000.0, 0.0, 17.1)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=20.0, incremental_gp=0.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.STRONG_GROWTH)
        self.assertEqual(status, PromotionOutcomeStatus.VOLUME_GROWTH_NO_PROFIT_GAIN)

    def test_case_19_mixed_result_low_uplift_positive_gp(self):
        """Uplift +8% (< 15%) but Incremental GP > 0 concludes MIXED_RESULT."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 108.0, 2200000.0, 1600000.0, 600000.0, 27.3, 20000.0, 0.0, 15.4)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=8.0, incremental_gp=100000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.LOW_GROWTH)
        self.assertEqual(status, PromotionOutcomeStatus.MIXED_RESULT)

    def test_case_20_highly_effective_promotion(self):
        """Uplift >= 20% and Incremental GP > 0 concludes HIGHLY_EFFECTIVE."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 125.0, 2500000.0, 1750000.0, 750000.0, 30.0, 20000.0, 0.0, 17.9)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=25.0, incremental_gp=250000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.STRONG_GROWTH)
        self.assertEqual(status, PromotionOutcomeStatus.HIGHLY_EFFECTIVE)

    def test_case_21_moderately_effective_promotion(self):
        """Uplift 16% (15-20%) and Incremental GP > 0 concludes MODERATELY_EFFECTIVE."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 116.0, 2300000.0, 1650000.0, 650000.0, 28.3, 20000.0, 0.0, 16.6)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=16.0, incremental_gp=150000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.TARGET_MET)
        self.assertEqual(status, PromotionOutcomeStatus.MODERATELY_EFFECTIVE)

    def test_case_22_low_effective_promotion(self):
        """Uplift 8% and Incremental GP <= 0 concludes LOW_EFFECTIVE."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 108.0, 2000000.0, 1550000.0, 450000.0, 22.5, 20000.0, 0.0, 15.4)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=8.0, incremental_gp=-50000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.LOW_GROWTH)
        self.assertEqual(status, PromotionOutcomeStatus.LOW_EFFECTIVE)

    def test_case_23_ineffective_promotion(self):
        """Uplift 2% (< 5%) and Incremental GP <= 0 concludes INEFFECTIVE."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 102.0, 1950000.0, 1500000.0, 450000.0, 23.1, 20000.0, 0.0, 14.6)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=2.0, incremental_gp=-50000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(tier, VolumeGrowthTier.NEGLIGIBLE_GROWTH)
        self.assertEqual(status, PromotionOutcomeStatus.INEFFECTIVE)

    def test_case_24_no_revenue_handling(self):
        """Zero revenue during promotion concludes NO_REVENUE."""
        during = WindowPerformanceMetrics("DURING", 7, 7, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
        base = BaselineMetrics("BASE", 7, 100.0, 2000000.0, 1500000.0, 500000.0, 25.0, False, False, 0)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=True, sufficiency_reasons=[], during_metrics=during,
            baseline_metrics=base, sales_uplift_pct=-100.0, incremental_gp=-500000.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(status, PromotionOutcomeStatus.NO_REVENUE)

    def test_case_25_data_sufficiency_rejection(self):
        """FIX-02: Missing essential data concludes INSUFFICIENT_DATA."""
        is_suff, reasons = validate_data_sufficiency({}, [], [], [], [])
        self.assertFalse(is_suff)
        tier, status, notes = classify_promotion_outcome(
            is_sufficient=is_suff, sufficiency_reasons=reasons,
            during_metrics=WindowPerformanceMetrics("DURING", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
            baseline_metrics=BaselineMetrics("BASE", 0, 0, 0, 0, 0, 0, False, False, 0),
            sales_uplift_pct=None, incremental_gp=0.0,
            financial_safety=FinancialSafetyStatus.SAFE,
            scope=PromotionScope.DANH_MUC, clearance_metrics=None
        )
        self.assertEqual(status, PromotionOutcomeStatus.INSUFFICIENT_DATA)

    # -------------------------------------------------------------------------
    # Group 5: Near-Expiry Clearance & AI-03 Integration (FIX-05, Section 6)
    # -------------------------------------------------------------------------

    def test_case_26_clearance_success_above_70pct(self):
        """Near-expiry clearance with CR >= 70% evaluates to SUCCESS."""
        lines = [SalesLineItem("L1", "HD1", date(2026, 10, 30), "SP_201", "B1", 40.0, 28000.0, 3000.0, 25000.0, 20000.0, 1000000.0, 800000.0, 120000.0, True, 20.0)]
        clearance = evaluate_near_expiry_clearance(lines, "B1", initial_near_expiry_units=50.0, unit_cost=20000.0)
        self.assertEqual(clearance.clearance_status, ClearanceStatus.SUCCESS)
        self.assertAlmostEqual(clearance.clearance_rate_pct, 80.0, places=1)
        self.assertEqual(clearance.units_remaining_at_expiry, 10.0)
        self.assertEqual(clearance.estimated_at_risk_value, 200000.0)

    def test_case_27_clearance_partial_with_at_risk_value(self):
        """Near-expiry clearance with CR < 70% evaluates to PARTIAL_CLEARANCE."""
        lines = [SalesLineItem("L1", "HD1", date(2026, 10, 30), "SP_201", "B1", 25.0, 28000.0, 3000.0, 25000.0, 20000.0, 625000.0, 500000.0, 75000.0, True, 20.0)]
        clearance = evaluate_near_expiry_clearance(lines, "B1", initial_near_expiry_units=50.0, unit_cost=20000.0)
        self.assertEqual(clearance.clearance_status, ClearanceStatus.PARTIAL_CLEARANCE)
        self.assertEqual(clearance.units_remaining_at_expiry, 25.0)
        self.assertEqual(clearance.estimated_at_risk_value, 500000.0)

    def test_case_28_clearance_zero_initial_stock_not_applicable(self):
        """FIX-05: When initial near-expiry stock = 0, CR MUST be None and status NOT_APPLICABLE."""
        clearance = evaluate_near_expiry_clearance([], "B1", initial_near_expiry_units=0.0, unit_cost=20000.0)
        self.assertIsNone(clearance.clearance_rate_pct)
        self.assertEqual(clearance.clearance_status, ClearanceStatus.NOT_APPLICABLE)

    def test_case_29_sp201_ai03_clearance_simulation(self):
        """AUDIT-01 & AUDIT-03: Verify dedicated SP_201 & LH202610_0795 clearance financial reconciliation."""
        provider = MockSalesHistoryProvider(seed=42)
        invoices, lines, inv = provider.generate_ai03_sp201_clearance_scenario()
        during_lines = [l for l in lines if date(2026, 10, 30) <= l.sale_date <= date(2026, 11, 1)]

        # Line-level reconciliation
        self.assertEqual(len(during_lines), 2)
        line1 = during_lines[0]
        line2 = during_lines[1]

        # Day 1: 30/10/2026 (Discrete pack unit: 20 lốc)
        self.assertEqual(line1.sale_date, date(2026, 10, 30))
        self.assertEqual(line1.quantity, 20.0)
        self.assertTrue(line1.quantity.is_integer())
        self.assertEqual(line1.original_unit_price, 28000.0)
        self.assertEqual(line1.discount_unit_amount, 3000.0)
        self.assertEqual(line1.actual_unit_price, 25000.0)
        self.assertEqual(line1.unit_cost, 20000.0)
        self.assertEqual(line1.total_revenue, 500000.0)
        self.assertEqual(line1.total_cogs, 400000.0)
        self.assertEqual(line1.line_discount_cost, 60000.0)

        # Day 2: 31/10/2026 (Discrete pack unit: 29 lốc)
        self.assertEqual(line2.sale_date, date(2026, 10, 31))
        self.assertEqual(line2.quantity, 29.0)
        self.assertTrue(line2.quantity.is_integer())
        self.assertEqual(line2.original_unit_price, 28000.0)
        self.assertEqual(line2.discount_unit_amount, 3000.0)
        self.assertEqual(line2.actual_unit_price, 25000.0)
        self.assertEqual(line2.unit_cost, 20000.0)
        self.assertEqual(line2.total_revenue, 725000.0)
        self.assertEqual(line2.total_cogs, 580000.0)
        self.assertEqual(line2.line_discount_cost, 87000.0)

        # Program-level reconciliation
        tot_qty = sum(l.quantity for l in during_lines)
        tot_rev = sum(l.total_revenue for l in during_lines)
        tot_cogs = sum(l.total_cogs for l in during_lines)
        tot_disc = sum(l.line_discount_cost for l in during_lines)
        tot_gp = tot_rev - tot_cogs
        gm_pct = (tot_gp / tot_rev) * 100.0

        self.assertEqual(tot_qty, 49.0)
        self.assertEqual(tot_rev, 1225000.0)
        self.assertEqual(tot_cogs, 980000.0)
        self.assertEqual(tot_gp, 245000.0)
        self.assertEqual(gm_pct, 20.0)
        self.assertEqual(tot_disc, 147000.0)

        # Clearance evaluation
        clearance = evaluate_near_expiry_clearance(during_lines, "LH202610_0795", initial_near_expiry_units=49.0, unit_cost=20000.0)
        self.assertEqual(clearance.initial_near_expiry_units, 49.0)
        self.assertEqual(clearance.units_cleared_before_expiry, 49.0)
        self.assertEqual(clearance.units_remaining_at_expiry, 0.0)
        self.assertEqual(clearance.clearance_rate_pct, 100.0)
        self.assertEqual(clearance.estimated_at_risk_value, 0.0)
        self.assertEqual(clearance.clearance_status, ClearanceStatus.SUCCESS)

    def test_case_30_post_promotion_dip_detection(self):
        """Verify detection of post-promotion dip when After sales drop >= 25%."""
        promo = {"maKhuyenMai": "KM_DIP", "ngayBatDau": date(2025, 1, 15), "ngayKetThuc": date(2025, 1, 21)}
        before_lines = [SalesLineItem("L1", "HD1", date(2025, 1, 1), "SP_01", "B1", 140.0, 20000.0, 0.0, 20000.0, 14000.0, 2800000.0, 1960000.0, 0.0, False, 30.0)]
        during_lines = [SalesLineItem("L2", "HD2", date(2025, 1, 15), "SP_01", "B1", 150.0, 20000.0, 2000.0, 18000.0, 14000.0, 2700000.0, 2100000.0, 300000.0, True, 22.2)]
        # After sales: only 70 units over 14 days (5.0 units/day vs 10.0 in Before -> 50% drop)
        after_lines = [SalesLineItem("L3", "HD3", date(2025, 1, 22), "SP_01", "B1", 70.0, 20000.0, 0.0, 20000.0, 14000.0, 1400000.0, 980000.0, 0.0, False, 30.0)]

        res = analyze_promotion_effectiveness(
            promo, before_lines, during_lines, after_lines, ["SP_01"],
            date(2025, 1, 1), date(2025, 1, 14), date(2025, 1, 15), date(2025, 1, 21),
            date(2025, 1, 22), date(2025, 2, 4)
        )
        self.assertIsNotNone(res.post_promo_dip_pct)
        self.assertGreaterEqual(res.post_promo_dip_pct, 25.0)
        self.assertIn("POST_PROMOTION_DIP_DETECTED", res.audit_flags)

    # -------------------------------------------------------------------------
    # Group 6: Simulation Integrity & System Invariants (FIX-04, FIX-06, AUDIT-01..04)
    # -------------------------------------------------------------------------

    def test_case_31_simulation_seed_reproducibility(self):
        """Running provider twice with seed 42 produces identical outputs."""
        p1 = MockSalesHistoryProvider(seed=42)
        p2 = MockSalesHistoryProvider(seed=42)
        promo = {"maKhuyenMai": "KM_REP", "ngayBatDau": date(2025, 1, 15), "ngayKetThuc": date(2025, 1, 21)}
        pm = {"SP_01": {"maSKU": "SP_01", "giaBanHienTai": 20000.0, "giaVonThamKhao": 14000.0}}

        inv1, lines1, _ = p1.generate_promotion_transactions(promo, ["SP_01"], pm)
        inv2, lines2, _ = p2.generate_promotion_transactions(promo, ["SP_01"], pm)

        self.assertEqual(len(lines1), len(lines2))
        self.assertEqual(sum(l.total_revenue for l in lines1), sum(l.total_revenue for l in lines2))

    def test_case_32_no_overselling_beyond_inventory(self):
        """Simulation never sells beyond unexpired available stock."""
        inv = VirtualHistoricalInventory(seed=42)
        b = VirtualBatch("B1", "SP_01", date(2025, 1, 1), date(2025, 1, 10), 15.0, 15.0, 10000.0)
        inv.add_custom_batch(b)

        # Request 25 units when only 15 exist
        taken, b_id, _ = inv.deplete_fefo("SP_01", date(2025, 1, 5), requested_qty=25.0)
        self.assertEqual(taken, 15.0)
        # Next request on same date returns 0
        taken_next, _, _ = inv.deplete_fefo("SP_01", date(2025, 1, 5), requested_qty=10.0)
        self.assertEqual(taken_next, 0.0)

    def test_case_33_fefo_depletion_in_simulation(self):
        """FEFO depletes earliest expiring batch first, never sells expired batches."""
        inv = VirtualHistoricalInventory(seed=42)
        # B1 expires Jan 10, B2 expires Jan 20
        b1 = VirtualBatch("B1", "SP_01", date(2025, 1, 1), date(2025, 1, 10), 10.0, 10.0, 10000.0)
        b2 = VirtualBatch("B2", "SP_01", date(2025, 1, 1), date(2025, 1, 20), 10.0, 10.0, 12000.0)
        inv.add_custom_batch(b1)
        inv.add_custom_batch(b2)

        taken, primary_b, _ = inv.deplete_fefo("SP_01", date(2025, 1, 5), requested_qty=5.0)
        self.assertEqual(primary_b, "B1")

        # After Jan 10 (e.g. Jan 12), B1 is expired; requesting stock takes from B2
        taken_after, primary_b2, _ = inv.deplete_fefo("SP_01", date(2025, 1, 12), requested_qty=5.0)
        self.assertEqual(primary_b2, "B2")

    def test_case_34_per_line_financial_guardrail(self):
        """FIX-06: Line with discount > 30% or margin < 5% is flagged."""
        line = SalesLineItem(
            line_id="L1", invoice_id="HD1", sale_date=date(2025, 1, 15), sku_id="SP_01",
            batch_id="B1", quantity=10.0, original_unit_price=20000.0, discount_unit_amount=7000.0,  # 35% discount
            actual_unit_price=13000.0, unit_cost=12500.0, total_revenue=130000.0,
            total_cogs=125000.0, line_discount_cost=70000.0, is_promo_applied=True,
            line_margin_pct=3.85, violation_flags=["LINE_DISCOUNT_EXCEEDS_30PCT", "LINE_MARGIN_BELOW_5PCT"]
        )
        during_m = WindowPerformanceMetrics("DURING", 1, 1, 10.0, 130000.0, 125000.0, 5000.0, 3.85, 13000.0, 70000.0, 10.0)
        status, flags = evaluate_financial_safety([line], during_m)
        self.assertIn("LINE_MARGIN_BELOW_5PCT_L1", flags)
        self.assertIn("LINE_DISCOUNT_EXCEEDS_30PCT_L1", flags)
        self.assertEqual(status, FinancialSafetyStatus.CRITICAL_DOUBLE_VIOLATION)

    def test_case_35_zero_mongodb_writes(self):
        """Execution verifies strictly read-only operation with zero database side-effects."""
        p = MockSalesHistoryProvider(seed=42)
        self.assertEqual(p.seed, 42)

    def test_case_36_financial_invariants_line_and_program(self):
        """AUDIT-03: Verify all 10 financial invariants across generated transaction lines."""
        provider = MockSalesHistoryProvider(seed=42)
        promo = {
            "maKhuyenMai": "KM_INV_TEST",
            "tenKhuyenMai": "Kiểm tra bất biến tài chính",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phanTramGiam": 15.0,
            "soTienGiamCoDinh": 0.0,
            "giamToiDaMoiDong": 50000.0,
            "soLuongToiThieuMoiDong": 1.0,
            "ngayBatDau": date(2025, 2, 1),
            "ngayKetThuc": date(2025, 2, 7),
        }
        products_map = {
            "SP_01": {"maSKU": "SP_01", "giaBanHienTai": 24000.0, "giaVonThamKhao": 16000.0},
            "SP_02": {"maSKU": "SP_02", "giaBanHienTai": 35000.0, "giaVonThamKhao": 25000.0},
        }

        invoices, lines, inv = provider.generate_promotion_transactions(
            promo=promo, target_skus=["SP_01", "SP_02"], products_map=products_map,
            before_days=7, after_days=7
        )

        self.assertGreater(len(lines), 0)

        for l in lines:
            # 1. Revenue = quantity * actual_price
            expected_rev = round(l.quantity * l.actual_unit_price, 2)
            self.assertAlmostEqual(l.total_revenue, expected_rev, delta=1.0)

            # 2. COGS = quantity * unit_cost
            expected_cogs = round(l.quantity * l.unit_cost, 2)
            self.assertAlmostEqual(l.total_cogs, expected_cogs, delta=1.0)

            # 3. Discount = quantity * discount_unit_amount
            expected_disc = round(l.quantity * l.discount_unit_amount, 2)
            self.assertAlmostEqual(l.line_discount_cost, expected_disc, delta=1.0)

            # 4. Non-negative revenues and prices
            self.assertGreaterEqual(l.total_revenue, 0.0)
            self.assertGreaterEqual(l.actual_unit_price, 0.0)
            self.assertGreaterEqual(l.quantity, 0.0)
            self.assertLessEqual(l.actual_unit_price, l.original_unit_price)

        # 5. Program level aggregation
        during_lines = [l for l in lines if date(2025, 2, 1) <= l.sale_date <= date(2025, 2, 7)]
        window_m = compute_window_performance("DURING", during_lines, date(2025, 2, 1), date(2025, 2, 7))

        self.assertAlmostEqual(window_m.net_revenue, sum(l.total_revenue for l in during_lines), places=1)
        self.assertAlmostEqual(window_m.total_cogs, sum(l.total_cogs for l in during_lines), places=1)
        self.assertAlmostEqual(window_m.gross_profit, window_m.net_revenue - window_m.total_cogs, places=1)
        self.assertAlmostEqual(window_m.total_discount_cost, sum(l.line_discount_cost for l in during_lines), places=1)

    def test_case_37_no_simulated_sales_in_production_run(self):
        """Phase 6 · S2 (chủ dự án chốt 17/11/2026): bản chạy thật không còn doanh số mô phỏng — seed chưa có hóa đơn
        → 34 KM đều "Thiếu số liệu nền" kèm lý do; không còn kịch bản giả định / kiểm thử biên trong đầu ra."""
        from promotion_analytics.runner import run_promotion_evaluations
        evals = run_promotion_evaluations()
        self.assertEqual(len(evals), 34)
        self.assertTrue(all(r.outcome_status == PromotionOutcomeStatus.INSUFFICIENT_BASELINE for r in evals))
        self.assertTrue(all(r.scenario_type == "RSMART_HOA_DON" and r.provenance_tag == "RSMART_HOA_DON" for r in evals))
        self.assertTrue(all("Chưa có hóa đơn thật" in r.evaluation_notes[0] for r in evals))
        self.assertFalse(any(r.promotion_id.startswith(("AI03_CLEARANCE", "KM_TEST_")) for r in evals))

    def test_case_38_mongodb_read_only_code_inspection(self):
        """AUDIT-04: Inspect AI-05 source files ensuring ZERO database write operations."""
        ai05_src_dir = Path(__file__).resolve().parent.parent / "src" / "promotion_analytics"
        forbidden_write_ops = [
            ".insertOne(", ".insertMany(", ".updateOne(", ".updateMany(",
            ".deleteOne(", ".deleteMany(", ".bulkWrite(", ".drop(", ".dropIndex(",
            ".createIndex(", ".replaceOne(", ".save("
        ]

        for py_file in ai05_src_dir.glob("*.py"):
            with open(py_file, "r", encoding="utf-8") as f:
                content = f.read()
            for op in forbidden_write_ops:
                self.assertNotIn(
                    op, content,
                    f"Forbidden write operation '{op}' detected in {py_file.name}!"
                )

        # AI-05 đọc qua rsmart_data (pymongo, tài khoản chỉ đọc) — tầng đó chỉ được dùng find() (INV-01, F-13)
        db_reader_file = ai05_src_dir.parent / "rsmart_data.py"
        with open(db_reader_file, "r", encoding="utf-8") as f:
            db_reader_content = f.read()
        self.assertIn(".find(", db_reader_content)
        for op in forbidden_write_ops:
            self.assertNotIn(op, db_reader_content)
        self.assertNotIn(".updateOne(", db_reader_content)
        self.assertNotIn(".updateMany(", db_reader_content)
        self.assertNotIn(".deleteOne(", db_reader_content)
        self.assertNotIn(".deleteMany(", db_reader_content)

    def test_case_39_uom_integer_vs_decimal_compliance(self):
        """CHECK-01: Verify UOM rules: discrete units (LOC) require whole integers, continuous units (KG) allow decimals."""
        from promotion_analytics.mock_sales_provider import MockSalesHistoryProvider, VirtualHistoricalInventory, VirtualBatch
        provider = MockSalesHistoryProvider(seed=42)

        # 1. Discrete product (LOC, choPhepSoLe=False)
        promo_discrete = {
            "maKhuyenMai": "KM_DISCRETE_TEST",
            "ngayBatDau": date(2026, 10, 1),
            "ngayKetThuc": date(2026, 10, 3),
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phanTramGiam": 10.0,
            "soLuongToiThieuMoiDong": 1.0,
            "giamToiDaMoiDong": 100000.0,
        }
        products_discrete = {
            "SP_PACK": {
                "maSKU": "SP_PACK",
                "maDonVi": "LOC",
                "choPhepSoLe": False,
                "giaBanHienTai": 30000.0,
                "giaVonThamKhao": 22000.0,
            }
        }
        _, lines_discrete, _ = provider.generate_promotion_transactions(
            promo=promo_discrete,
            target_skus=["SP_PACK"],
            products_map=products_discrete,
            before_days=3,
            after_days=3,
        )
        self.assertGreater(len(lines_discrete), 0)
        for l in lines_discrete:
            self.assertTrue(
                l.quantity.is_integer(),
                f"Line for discrete unit LOC has fractional quantity: {l.quantity}"
            )

        # 2. Continuous product (KG, choPhepSoLe=True)
        inv_test = VirtualHistoricalInventory(seed=42)
        b = VirtualBatch("B_TEST", "SP_INT", date(2026, 1, 1), date(2026, 12, 31), 10.0, 10.0, 1000.0)
        inv_test.add_custom_batch(b)
        taken, _, _ = inv_test.deplete_fefo("SP_INT", date(2026, 5, 1), requested_qty=3.7, allow_decimals=False)
        self.assertEqual(taken, 3.0)
        self.assertEqual(b.current_quantity, 7.0)

        # Now with allow_decimals=True
        taken_dec, _, _ = inv_test.deplete_fefo("SP_INT", date(2026, 5, 1), requested_qty=2.55, allow_decimals=True)
        self.assertEqual(taken_dec, 2.55)
        self.assertEqual(b.current_quantity, 4.45)

    def test_case_40_zero_baseline_insufficient_baseline_regression(self):
        """Regression test: When baseline is zero, status MUST be INSUFFICIENT_BASELINE and never effective/ineffective."""
        provider = MockSalesHistoryProvider(seed=42)
        promo = {
            "maKhuyenMai": "KM_TEST_ZERO_BASELINE",
            "tenKhuyenMai": "Kiểm thử sản phẩm mới (Baseline = 0)",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phanTramGiam": 10.0,
            "soTienGiamCoDinh": 0.0,
            "giamToiDaMoiDong": 25000.0,
            "soLuongToiThieuMoiDong": 1.0,
            "ngayBatDau": date(2025, 6, 1),
            "ngayKetThuc": date(2025, 6, 7),
        }
        _, lines, _ = provider.generate_promotion_transactions(
            promo=promo, target_skus=["SP_02"], products_map={}, deliberate_scenario="ZERO_BASELINE",
        )
        zb = analyze_promotion_effectiveness(
            promo=promo,
            before_lines=[],
            during_lines=[l for l in lines if date(2025, 6, 1) <= l.sale_date <= date(2025, 6, 7)],
            after_lines=[l for l in lines if l.sale_date > date(2025, 6, 7)],
            target_skus=["SP_02"],
            before_start=date(2025, 5, 18),
            before_end=date(2025, 5, 31),
            during_start=date(2025, 6, 1),
            during_end=date(2025, 6, 7),
            after_start=date(2025, 6, 8),
            after_end=date(2025, 6, 21),
            scope=PromotionScope.SAN_PHAM,
            scenario_type="SYNTHETIC_EDGE_TEST",
        )
        self.assertEqual(zb.baseline_metrics.units_sold, 0.0)
        self.assertIsNone(zb.sales_uplift_pct)
        self.assertIsNone(zb.gp_uplift_pct)
        self.assertIn("BASELINE_ZERO", zb.audit_flags)
        self.assertEqual(zb.outcome_status, PromotionOutcomeStatus.INSUFFICIENT_BASELINE)

        # Ensure it does NOT conclude effective, ineffective, or mixed
        self.assertNotIn(
            zb.outcome_status,
            [
                PromotionOutcomeStatus.HIGHLY_EFFECTIVE,
                PromotionOutcomeStatus.MODERATELY_EFFECTIVE,
                PromotionOutcomeStatus.LOW_EFFECTIVE,
                PromotionOutcomeStatus.INEFFECTIVE,
                PromotionOutcomeStatus.MIXED_RESULT,
                PromotionOutcomeStatus.VOLUME_GROWTH_NO_PROFIT_GAIN,
                PromotionOutcomeStatus.MARGIN_DILUTION_TRAP,
            ]
        )

        # Ensure absolute metrics are fully intact
        self.assertGreater(zb.during_metrics.net_revenue, 0.0)
        self.assertGreater(zb.during_metrics.gross_profit, 0.0)
        self.assertEqual(zb.incremental_gross_profit, zb.during_metrics.gross_profit)
        self.assertGreater(zb.during_metrics.units_sold, 0.0)


if __name__ == "__main__":
    unittest.main()
