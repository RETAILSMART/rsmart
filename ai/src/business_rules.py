"""Quy tắc kinh doanh dùng chung backend + AI — nguồn duy nhất là collection `Cau_hinh` của DB rsmart (CLAUDE.md TL;DR 6).

`load_business_rules()`:
1. `path` hoặc biến môi trường `RETAILSMART_BUSINESS_RULES_PATH` → file JSON dạng cũ (chỉ để test / ghi đè có chủ đích).
2. `Cau_hinh` trong snapshot rsmart (rsmart_data.load_snapshot — MongoDB, cache hoặc seed theo RSMART_AI_SOURCE):
   tranGiamToiDaPhanTram/100 → maxDiscountRate · bienLaiGopToiThieuPhanTram/100 → minGrossMarginRate ·
   donViLamTronGia → priceRoundingUnitVnd · ai.soGioCanhBaoDuLieuCu → staleAfterHours.
3. Không đọc được DB → mặc định (cảnh báo ra stderr).

Bất biến (R10-10 / R10-11): biên gộp tối thiểu ≥ 5% (sàn cứng); 0 < trần giảm < 1; đơn vị làm tròn là bội dương của 100.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, Optional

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
    out = {
        "markdown": {"maxDiscountRate": max_rate, "minGrossMarginRate": min_margin, "priceRoundingUnitVnd": unit},
        "ai": {"staleAfterHours": stale},
    }
    if "source" in rules:
        out["source"] = rules["source"]
    return out


def rules_from_cau_hinh(doc: Dict[str, Any], source: str = "Cau_hinh") -> Dict[str, Any]:
    """Cau_hinh (tỷ lệ là số nguyên %) → quy tắc dạng tỷ lệ cho AI."""
    q = doc.get("quyTacGiamGia") or {}
    return validate_rules({
        "markdown": {
            "maxDiscountRate": int(q["tranGiamToiDaPhanTram"]) / 100,
            "minGrossMarginRate": int(q["bienLaiGopToiThieuPhanTram"]) / 100,
            "priceRoundingUnitVnd": int(q["donViLamTronGia"]),
        },
        "ai": {"staleAfterHours": int((doc.get("ai") or {}).get("soGioCanhBaoDuLieuCu", 36))},
        "source": source,
    })


def load_business_rules(path: Path | str | None = None) -> Dict[str, Any]:
    override = path or os.environ.get("RETAILSMART_BUSINESS_RULES_PATH")
    if override:
        target = Path(override)
        if not target.exists():
            raise BusinessRulesError(f"Không có file quy tắc {target}")
        with open(target, "r", encoding="utf-8") as fh:
            return validate_rules({**json.load(fh), "source": f"file:{target.name}"})
    try:
        from rsmart_data import load_snapshot

        snap = load_snapshot()
        docs = snap.coll("Cau_hinh")
        if not docs:
            raise BusinessRulesError("Cau_hinh rỗng")
        return rules_from_cau_hinh(docs[0], source=f"Cau_hinh@{snap.provenance}")
    except (ImportError, KeyError, BusinessRulesError, RuntimeError) as exc:
        # RsmartDataError là RuntimeError: không đọc được DB → mặc định, có cảnh báo
        print(f"[AI] Không đọc được Cau_hinh ({type(exc).__name__}) — dùng quy tắc mặc định.", file=sys.stderr)
        return validate_rules({**DEFAULT_RULES, "source": "DEFAULT"})


def current_rules_source(rules: Optional[Dict[str, Any]] = None) -> str:
    return (rules or {}).get("source", "unknown")
