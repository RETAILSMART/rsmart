"""Tests for the AI <-> backend bridge: output contract, AI-01 reader, shared business rules (R10-10/R10-11)."""

import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from ai_output_contract import (  # noqa: E402
    DECISION_POLICY, MODULE_FILES, build_envelope, read_envelope, validate_envelope, write_envelope,
)
from ai01_forecast_reader import AI01ForecastReader  # noqa: E402
from business_rules import BusinessRulesError, load_business_rules, validate_rules  # noqa: E402
from pricing.discount_engine import calculate_max_safe_discount, round_discounted_price_safely  # noqa: E402


def _ai01_envelope(start="2026-09-01"):
    base = date.fromisoformat(start)
    records = []
    for h in range(1, 8):
        d = date.fromordinal(base.toordinal() + h - 1)
        records.append({"sku": "SP_01", "forecastDate": d.isoformat(), "horizon": h,
                        "expectedUnits": float(h), "operationalUnits": float(h)})
    return build_envelope("AI-01", records, evaluation_date=base, model_version="test_v2",
                          provenance="TEST", is_synthetic=True)


class TestOutputContract(unittest.TestCase):
    def test_envelope_roundtrip_and_atomic_write(self):
        env = _ai01_envelope()
        with tempfile.TemporaryDirectory() as d:
            path = write_envelope(env, Path(d))
            self.assertEqual(path.name, MODULE_FILES["AI-01"])
            self.assertEqual([p.name for p in Path(d).iterdir()], [MODULE_FILES["AI-01"]])  # no temp leftovers
            back = read_envelope("AI-01", Path(d))
        self.assertEqual(back["recordCount"], 7)
        self.assertEqual(back["decisionPolicy"], DECISION_POLICY)
        self.assertTrue(back["isSynthetic"])

    def test_envelope_rejects_non_advisory_policy(self):
        env = _ai01_envelope()
        env["decisionPolicy"] = "AUTO_APPLY"
        with self.assertRaises(ValueError):
            validate_envelope(env)

    def test_nan_is_serialized_as_null(self):
        env = build_envelope("AI-02", [{"x": float("nan")}], evaluation_date=date(2026, 1, 1),
                             model_version="v", provenance="p", is_synthetic=True)
        self.assertIsNone(env["records"][0]["x"])
        json.dumps(env, allow_nan=False)


class TestAI01Reader(unittest.TestCase):
    def test_exact_dates_used_when_available(self):
        r = AI01ForecastReader(envelope=_ai01_envelope())
        out = r.daily_demands("SP_01", date(2026, 9, 1), 7)
        self.assertEqual(list(out.values()), [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0])
        self.assertEqual(r.weekday_aligned_days, 0)

    def test_weekday_alignment_for_stale_or_long_horizons(self):
        r = AI01ForecastReader(envelope=_ai01_envelope())
        out = r.daily_demands("SP_01", date(2026, 9, 8), 14)  # same weekday as 2026-09-01
        self.assertEqual(out[date(2026, 9, 8)], 1.0)
        self.assertEqual(out[date(2026, 9, 21)], 7.0)
        self.assertEqual(r.weekday_aligned_days, 14)

    def test_unknown_sku_returns_empty(self):
        r = AI01ForecastReader(envelope=_ai01_envelope())
        self.assertEqual(r.daily_demands("SP_UNKNOWN", date(2026, 9, 1)), {})

    def test_missing_file_raises(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(FileNotFoundError):
                AI01ForecastReader(output_dir=Path(d))


class TestBusinessRulesR10(unittest.TestCase):
    def test_repo_rules_file_is_valid(self):
        rules = load_business_rules()
        self.assertGreaterEqual(rules["markdown"]["minGrossMarginRate"], 0.05)
        self.assertEqual(rules["markdown"]["priceRoundingUnitVnd"] % 100, 0)

    def test_margin_floor_cannot_be_lowered(self):
        with self.assertRaises(BusinessRulesError):
            validate_rules({"markdown": {"minGrossMarginRate": 0.03}})

    def test_rounding_unit_must_be_multiple_of_100(self):
        with self.assertRaises(BusinessRulesError):
            validate_rules({"markdown": {"priceRoundingUnitVnd": 250}})

    def test_cap_above_30_percent_allowed_when_margin_holds(self):
        # R10-11: manager may allow > 30% if gross margin stays >= 5%
        d = calculate_max_safe_discount(100000, 40000, min_margin=0.05, max_rate=0.5)
        self.assertAlmostEqual(d, 0.5)

    def test_rounding_100_and_margin_recheck_after_rounding(self):
        # C=20000 -> min safe price = 21052.63; target 15% of 24900 = 21165 -> nearest 100 = 21200 (OK)
        p, disc, gm = round_discounted_price_safely(24900, 20000, 0.15, rounding_unit=100, min_margin=0.05)
        self.assertEqual(p % 100, 0)
        self.assertGreaterEqual(gm, 0.05)
        # Target that would round below the floor must round UP
        p2, _, gm2 = round_discounted_price_safely(22200, 20000, 0.052, rounding_unit=100, min_margin=0.05)
        self.assertEqual(p2, 21100.0)
        self.assertGreaterEqual(gm2, 0.05)

    def test_rounding_never_exceeds_configured_cap(self):
        # 30% of 10,150 -> 7105 -> nearest 100 = 7100 would be 30.05% > cap -> round UP to 7200
        p, disc, _ = round_discounted_price_safely(10150, 1000, 0.30, rounding_unit=100, min_margin=0.05, max_rate=0.30)
        self.assertEqual(p, 7200.0)
        self.assertLessEqual(disc, 0.30)


if __name__ == "__main__":
    unittest.main()
