"""RETAILSMART AI <-> Backend output contract (v1.0).

Every AI module publishes one JSON "envelope" file into the shared output
directory. The Node.js backend only READS these files and serves them through
read-only HTTP endpoints; AI never writes to MongoDB.

Envelope fields (camelCase, consumed by backend/src/modules/ai):
    contractVersion   "1.0"
    moduleId          "AI-01" .. "AI-05"
    moduleName        human-readable name
    generatedAt       ISO-8601 UTC timestamp when the file was produced
    evaluationDate    business date (Asia/Ho_Chi_Minh) the analysis targets
    dataAsOf          last date of input data actually used
    modelVersion      model / rule-engine version
    datasetVersion    dataset identifier
    provenance        data provenance tag (e.g. TRAINED_ON_SYNTHETIC_RETAILSMART_DATA)
    isSynthetic       true when any input is simulated
    decisionPolicy    always "ADVISORY_ONLY" — outputs are proposals for the manager
    warnings          list of human-readable caveats
    summary           module-specific aggregate counts
    recordCount       len(records)
    records           list of flat JSON objects
"""

from __future__ import annotations

import json
import math
import os
import tempfile
from dataclasses import asdict, is_dataclass
from datetime import date, datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

CONTRACT_VERSION = "1.7"  # 1.7 (19/11/2026, S9): AI-01 record thêm baseExpectedUnits (trước hệ số mùa vụ), seasonalFactor; summary seasonality {apDung, lyDo, nguon, bang, macDinh, lich (60 ngày), thoiTiet}.  # 1.6 (18/11/2026): AI-02 / AI-04 record thêm lostSalesCount7d (số lần "khách hỏi mà hết hàng" 7 ngày qua, Nhu_cau_bi_mat; > 0 thì lý do có thêm câu); summary lostSales {windowDays, records, skus}; lịch sử bán coi ngày có khách hỏi mà hết là ngày bị kiểm duyệt.  # 1.5 (17/11/2026, S5): AI-03 record thêm recordType (NEAR_EXPIRY/GOLDEN_HOUR/SLOW_MOVING), recordKey, method, elasticityUsed/Source/Weight, expectedSellThrough(NoDiscount), expectedWasteUnits(NoDiscount), expectedGrossProfitImpact, cannibalizationCost, freedCapitalVnd, runwayDaysBefore/After, promoStart/End, timeWindowFrom/To, demandShareSource, confidence, discountLadder[] (batchId rỗng + expiryDate null với tồn chậm); summary byRecordType, suggestedByRecordType, byElasticitySource, elasticity, goldenHour, slowMoving. AI-05 record thêm baselineMethod, counterfactualUnits/GrossProfit, incrementalUnitsCf/GrossProfitCf, cannibalizationUnits/GrossProfit, pullForwardUnits/GrossProfit/Days, giftCost, netIncrementalGrossProfit, netCiLow/High, placeboWindows, conclusionBasis; outcome INCONCLUSIVE; summary byConclusionBasis, baselineMethod, placebo.  # 1.4 (17/11/2026, S4): AI-02 record thêm riskMethod, protectionDays, stockoutProbability(Cycle), secondaryAlerts[]; summary byRiskMethod, bySecondaryAlert, riskPolicy. AI-04 record thêm policy, abcXyz(Source), serviceLevel, criticalRatio, reviewPeriodDays, demandQuantile, expectedExpiryInWindow, stockoutProbabilityBeforeArrival, expectedShortageUnits, priorityScoreVnd, packSize/moq(+Source), purchaseUnit(+Factor), purchaseQty; summary byPolicy, byAbcXyz, abcXyzSource, byNcc, serviceLevelByClass, policySimulation.  # 1.3 (17/11/2026, S3): AI-01 21 ngày, record thêm p50/p90/p95, demandClass; summary methodScoreboard, configuredMethod, intervalSource, demandClassCounts, methodLabels.  # 1.2 (17/11/2026): AI-01 summary thêm salesHistory, insufficientHistory* (lịch sử bán thật — S2). 1.1 (16/11/2026): AI-04 shelfLifeDays/Status, summary coldStart*, dataSource — không đổi/xóa field
DECISION_POLICY = "ADVISORY_ONLY"

AI_DIR = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT_DIR = AI_DIR / "outputs"

MODULE_FILES: Dict[str, str] = {
    "AI-01": "ai01_demand_forecast.json",
    "AI-02": "ai02_inventory_alerts.json",
    "AI-03": "ai03_markdown_recommendations.json",
    "AI-04": "ai04_replenishment_recommendations.json",
    "AI-05": "ai05_promotion_effectiveness.json",
}

MODULE_NAMES: Dict[str, str] = {
    "AI-01": "Demand Forecasting (7 ngày)",
    "AI-02": "Intelligent Inventory Alerts",
    "AI-03": "Near-Expiry Markdown",
    "AI-04": "Smart Replenishment",
    "AI-05": "Promotion Analytics",
}

REQUIRED_FIELDS = (
    "contractVersion", "moduleId", "generatedAt", "evaluationDate", "modelVersion",
    "provenance", "isSynthetic", "decisionPolicy", "records",
)


def get_output_dir() -> Path:
    """Output directory, overridable with RETAILSMART_AI_OUTPUT_DIR."""
    override = os.environ.get("RETAILSMART_AI_OUTPUT_DIR")
    return Path(override) if override else DEFAULT_OUTPUT_DIR


def to_jsonable(value: Any) -> Any:
    """Recursively convert dataclasses, enums, dates and numpy scalars to JSON types."""
    if is_dataclass(value) and not isinstance(value, type):
        return to_jsonable(asdict(value))
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(to_jsonable(k)): to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [to_jsonable(v) for v in value]
    if hasattr(value, "item") and callable(getattr(value, "item")):  # numpy scalar
        try:
            value = value.item()
        except (TypeError, ValueError):
            pass
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    return value


def build_envelope(
    module_id: str,
    records: Iterable[Any],
    *,
    evaluation_date: date,
    model_version: str,
    provenance: str,
    is_synthetic: bool,
    data_as_of: Optional[date] = None,
    dataset_version: Optional[str] = None,
    warnings: Optional[List[str]] = None,
    summary: Optional[Dict[str, Any]] = None,
    generated_at: Optional[datetime] = None,
) -> Dict[str, Any]:
    if module_id not in MODULE_FILES:
        raise ValueError(f"Unknown AI module id: {module_id}")
    recs = [to_jsonable(r) for r in records]
    return {
        "contractVersion": CONTRACT_VERSION,
        "moduleId": module_id,
        "moduleName": MODULE_NAMES[module_id],
        "generatedAt": (generated_at or datetime.now(timezone.utc)).isoformat(),
        "evaluationDate": evaluation_date.isoformat(),
        "dataAsOf": data_as_of.isoformat() if data_as_of else None,
        "modelVersion": model_version,
        "datasetVersion": dataset_version,
        "provenance": provenance,
        "isSynthetic": bool(is_synthetic),
        "decisionPolicy": DECISION_POLICY,
        "warnings": list(warnings or []),
        "summary": to_jsonable(summary or {}),
        "recordCount": len(recs),
        "records": recs,
    }


def validate_envelope(envelope: Dict[str, Any]) -> None:
    missing = [f for f in REQUIRED_FIELDS if f not in envelope]
    if missing:
        raise ValueError(f"Envelope missing fields: {missing}")
    if envelope["decisionPolicy"] != DECISION_POLICY:
        raise ValueError("decisionPolicy must be ADVISORY_ONLY")
    if not isinstance(envelope["records"], list):
        raise ValueError("records must be a list")


def write_envelope(envelope: Dict[str, Any], output_dir: Optional[Path] = None) -> Path:
    """Atomically write an envelope (temp file + rename) so readers never see partial JSON."""
    validate_envelope(envelope)
    out_dir = Path(output_dir) if output_dir else get_output_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / MODULE_FILES[envelope["moduleId"]]
    fd, tmp_path = tempfile.mkstemp(prefix=".tmp_", suffix=".json", dir=str(out_dir))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(envelope, fh, ensure_ascii=False, indent=1, allow_nan=False)
        os.replace(tmp_path, target)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise
    return target


def read_envelope(module_id: str, output_dir: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    out_dir = Path(output_dir) if output_dir else get_output_dir()
    path = out_dir / MODULE_FILES[module_id]
    if not path.exists():
        return None
    with open(path, "r", encoding="utf-8") as fh:
        envelope = json.load(fh)
    validate_envelope(envelope)
    return envelope
