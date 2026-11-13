"""Loader for the shared business-rules file (config/business-rules.json).

Single source of truth shared with the backend (backend/src/config/business.rules.js).
Enforced invariants (decisions R10-10 / R10-11):
- minGrossMarginRate >= 0.05 (the 5% floor cannot be configured lower).
- 0 < maxDiscountRate < 1 (manager-configurable AI markdown cap).
- priceRoundingUnitVnd is a positive multiple of 100.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Dict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RULES_PATH = PROJECT_ROOT / "config" / "business-rules.json"

MIN_GROSS_MARGIN_FLOOR = 0.05
DEFAULT_RULES: Dict[str, Any] = {
    "markdown": {"maxDiscountRate": 0.30, "minGrossMarginRate": 0.05, "priceRoundingUnitVnd": 100},
    "ai": {"staleAfterHours": 36},
}


class BusinessRulesError(ValueError):
    pass


def validate_rules(rules: Dict[str, Any]) -> Dict[str, Any]:
    md = rules.get("markdown", {})
    max_rate = float(md.get("maxDiscountRate", DEFAULT_RULES["markdown"]["maxDiscountRate"]))
    min_margin = float(md.get("minGrossMarginRate", DEFAULT_RULES["markdown"]["minGrossMarginRate"]))
    unit = int(md.get("priceRoundingUnitVnd", DEFAULT_RULES["markdown"]["priceRoundingUnitVnd"]))
    if not (0.0 < max_rate < 1.0):
        raise BusinessRulesError(f"maxDiscountRate phải trong (0, 1), nhận {max_rate}")
    if min_margin < MIN_GROSS_MARGIN_FLOOR or min_margin >= 1.0:
        raise BusinessRulesError(f"minGrossMarginRate phải >= {MIN_GROSS_MARGIN_FLOOR} và < 1, nhận {min_margin}")
    if unit <= 0 or unit % 100 != 0:
        raise BusinessRulesError(f"priceRoundingUnitVnd phải là bội số dương của 100, nhận {unit}")
    stale = float(rules.get("ai", {}).get("staleAfterHours", DEFAULT_RULES["ai"]["staleAfterHours"]))
    return {
        "markdown": {"maxDiscountRate": max_rate, "minGrossMarginRate": min_margin, "priceRoundingUnitVnd": unit},
        "ai": {"staleAfterHours": stale},
    }


def load_business_rules(path: Path | str | None = None) -> Dict[str, Any]:
    target = Path(path or os.environ.get("RETAILSMART_BUSINESS_RULES_PATH") or DEFAULT_RULES_PATH)
    if not target.exists():
        return validate_rules(DEFAULT_RULES)
    with open(target, "r", encoding="utf-8") as fh:
        return validate_rules(json.load(fh))
