"""RETAILSMART — Export all AI module outputs for the backend (AI <-> Backend bridge).

Pipeline:
    AI-01 forecast (LightGBM v2) ──► AI-02 inventory alerts
                                 ├─► AI-03 near-expiry markdown
                                 └─► AI-04 replenishment
    AI-05 promotion analytics (simulated sales history; Chi_tiet_hoa_don is still empty)

Each module writes one envelope JSON into ai/outputs/ (see ai_output_contract.py).
A failed module keeps its previous file untouched, so the backend serves the
last good output with a staleness warning. Per-module status is written to
ai/outputs/export_status.json.

MongoDB access: READ-ONLY (module db_readers run find() through the backend
connection helper). Nothing is written to the database.

Usage:
    python ai/src/export_ai_outputs.py                 # evaluation date = today
    python ai/src/export_ai_outputs.py --date 2026-11-10
    python ai/src/export_ai_outputs.py --only AI-01 AI-02
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
import time
import traceback
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ai_output_contract import build_envelope, get_output_dir, to_jsonable, write_envelope  # noqa: E402
from ai01_forecast_reader import AI01ForecastReader  # noqa: E402
from business_rules import load_business_rules  # noqa: E402

RULE_ENGINE_VERSIONS = {
    "AI-02": "ai02_inventory_rules_v1",
    "AI-03": "ai03_markdown_rules_v2_r10",
    "AI-04": "ai04_replenishment_rules_v1",
    "AI-05": "ai05_promotion_analytics_v1",
}

_CAMEL_RE = re.compile(r"_([a-z0-9])")


def camelize(obj: Any) -> Any:
    """snake_case keys -> camelCase keys (recursively) for the JSON contract."""
    if isinstance(obj, dict):
        return {_CAMEL_RE.sub(lambda m: m.group(1).upper(), str(k)): camelize(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [camelize(v) for v in obj]
    return obj


def _records(results: List[Any], demand_provenance: Optional[str] = None) -> List[Dict[str, Any]]:
    out = []
    for r in results:
        rec = camelize(to_jsonable(r))
        if demand_provenance:
            rec["demandProvenance"] = demand_provenance
        out.append(rec)
    return out


def _count(records: List[Dict[str, Any]], key: str) -> Dict[str, int]:
    return dict(Counter(str(r.get(key)) for r in records))


def export_ai01(eval_date: date) -> Dict[str, Any]:
    from retailsmart_forecast_inference import build_ai01_envelope, forecast_next_7_days

    df, info = forecast_next_7_days()
    envelope = build_ai01_envelope(df, info, eval_date)
    write_envelope(envelope)
    return envelope


def export_ai02(eval_date: date, reader: AI01ForecastReader) -> None:
    from inventory.demand_provider import AI01DemandAdapter
    from inventory.runner import run_inventory_audit

    adapter = AI01DemandAdapter(reader=reader)
    reader.weekday_aligned_days = 0
    results = run_inventory_audit(current_date=eval_date, demand_provider=adapter)
    records = _records(results, adapter.get_provenance())
    warnings = [
        "Tồn kho và lô hàng trong MongoDB là dữ liệu mô phỏng (MO_PHONG_DO_AN), chưa kiểm kê thực tế.",
        "Cảnh báo là đề xuất; đánh dấu đã xem không xóa rủi ro thực tế.",
    ]
    if reader.weekday_aligned_days:
        warnings.append(f"{reader.weekday_aligned_days} ngày-SKU dùng dự báo AI-01 ánh xạ theo thứ trong tuần (dữ liệu bán cũ).")
    write_envelope(build_envelope(
        "AI-02", records, evaluation_date=eval_date, data_as_of=eval_date,
        model_version=f"{RULE_ENGINE_VERSIONS['AI-02']}+{reader.model_version}",
        provenance="MONGODB_SIMULATED_INVENTORY+" + reader.provenance, is_synthetic=True,
        warnings=warnings, summary={"byAlertLevel": _count(records, "alertLevel")},
    ))


def export_ai03(eval_date: date, reader: AI01ForecastReader) -> None:
    import pricing.config as pcfg
    from pricing.demand_provider import AI01PricingAdapter
    from pricing.runner import run_pricing_analysis

    adapter = AI01PricingAdapter(reader=reader)
    reader.weekday_aligned_days = 0
    results, is_historical = run_pricing_analysis(current_date=eval_date, demand_provider=adapter)
    records = _records(results, adapter.get_provenance())
    warnings = [
        f"Trần giảm giá {pcfg.MAX_DISCOUNT_RATE*100:.0f}% (quản lý cấu hình, R10-11); biên gộp tối thiểu "
        f"{pcfg.MIN_GROSS_MARGIN*100:.0f}%; làm tròn bội {pcfg.PRICE_ROUNDING_UNIT}đ (R10-10).",
        "Mọi đề xuất ở trạng thái CHO_PHE_DUYET; AI không tự đổi giá. Thanh lý chịu lỗ là quy trình riêng.",
        "Giá vốn lấy từ giaVonThamKhao (chưa xác minh).",
    ]
    if is_historical:
        warnings.append("Ngày đánh giá nằm trong quá khứ (mô phỏng lịch sử).")
    write_envelope(build_envelope(
        "AI-03", records, evaluation_date=eval_date, data_as_of=eval_date,
        model_version=f"{RULE_ENGINE_VERSIONS['AI-03']}+{reader.model_version}",
        provenance="MONGODB_SIMULATED_LOTS+" + reader.provenance, is_synthetic=True,
        warnings=warnings,
        summary={
            "byStatus": _count(records, "status"),
            "byRiskLevel": _count(records, "riskLevel"),
            "rules": {
                "maxDiscountRate": pcfg.MAX_DISCOUNT_RATE,
                "minGrossMarginRate": pcfg.MIN_GROSS_MARGIN,
                "priceRoundingUnitVnd": pcfg.PRICE_ROUNDING_UNIT,
            },
        },
    ))


def export_ai04(eval_date: date, reader: AI01ForecastReader) -> None:
    import replenishment.config as rcfg
    from replenishment.demand_provider import AI01ReplenishmentAdapter
    from replenishment.runner import run_replenishment_audit

    adapter = AI01ReplenishmentAdapter(reader=reader)
    reader.weekday_aligned_days = 0
    results, is_historical = run_replenishment_audit(current_date=eval_date, demand_provider=adapter)
    records = _records(results, adapter.get_provenance())
    warnings = [
        f"AI-01 chỉ dự báo 7 ngày; ngày 8-{rcfg.MAX_SIMULATION_DAYS} dùng mẫu hình tuần của AI-01.",
        "Đề xuất nhập ở trạng thái CHO_PHE_DUYET; tạo PO nháp cần quản lý duyệt trên backend.",
        "Lead time và nhà cung cấp phần lớn chưa xác minh (29/34 NCC chưa xác minh nguồn).",
    ]
    if is_historical:
        warnings.append("Ngày đánh giá nằm trong quá khứ (mô phỏng lịch sử).")
    write_envelope(build_envelope(
        "AI-04", records, evaluation_date=eval_date, data_as_of=eval_date,
        model_version=f"{RULE_ENGINE_VERSIONS['AI-04']}+{reader.model_version}",
        provenance="MONGODB_SIMULATED_INVENTORY+" + reader.provenance, is_synthetic=True,
        warnings=warnings,
        summary={"byPriority": _count(records, "priority"), "byStatus": _count(records, "status"),
                 "totalEstimatedOrderCostVnd": round(sum(float(r.get("estimatedOrderCost") or 0) for r in records))},
    ))


def export_ai05(eval_date: date) -> None:
    import promotion_analytics.config as acfg
    from promotion_analytics.runner import run_promotion_evaluations

    results = run_promotion_evaluations()
    records = _records(results)
    write_envelope(build_envelope(
        "AI-05", records, evaluation_date=eval_date, data_as_of=None,
        model_version=RULE_ENGINE_VERSIONS["AI-05"], provenance=acfg.PROVENANCE_TAG, is_synthetic=True,
        warnings=[
            "Chi_tiet_hoa_don đang rỗng: lịch sử bán theo SKU được MÔ PHỎNG (MockSalesHistoryProvider).",
            "Kết luận chỉ phục vụ kiểm thử thuật toán, không chứng minh hiệu quả khuyến mãi thực tế.",
        ],
        summary={"byOutcome": _count(records, "outcomeStatus"), "byFinancialSafety": _count(records, "financialSafety")},
    ))


def _write_status(status: Dict[str, Any]) -> None:
    out_dir = get_output_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp_status_", suffix=".json", dir=str(out_dir))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(status, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, out_dir / "export_status.json")


def export_all(eval_date: date, only: Optional[List[str]] = None) -> Dict[str, Any]:
    load_business_rules()  # fail fast on an invalid rules file
    wanted = set(only or ["AI-01", "AI-02", "AI-03", "AI-04", "AI-05"])
    status: Dict[str, Any] = {"startedAt": datetime.now(timezone.utc).isoformat(),
                              "evaluationDate": eval_date.isoformat(), "modules": {}}

    def step(module_id: str, fn: Callable[[], Any]) -> None:
        if module_id not in wanted:
            return
        t0 = time.time()
        try:
            fn()
            status["modules"][module_id] = {"ok": True, "durationSec": round(time.time() - t0, 2)}
            print(f"[OK]   {module_id} ({time.time() - t0:.1f}s)")
        except Exception as exc:  # keep previous output; surface the error
            status["modules"][module_id] = {"ok": False, "error": f"{type(exc).__name__}: {exc}",
                                            "durationSec": round(time.time() - t0, 2)}
            print(f"[FAIL] {module_id}: {exc}")
            traceback.print_exc()

    step("AI-01", lambda: export_ai01(eval_date))
    try:
        reader: Optional[AI01ForecastReader] = AI01ForecastReader()
    except FileNotFoundError as exc:
        reader = None
        for mid in ("AI-02", "AI-03", "AI-04"):
            if mid in wanted:
                status["modules"][mid] = {"ok": False, "error": str(exc)}
    if reader is not None:
        step("AI-02", lambda: export_ai02(eval_date, reader))
        step("AI-03", lambda: export_ai03(eval_date, reader))
        step("AI-04", lambda: export_ai04(eval_date, reader))
    step("AI-05", lambda: export_ai05(eval_date))

    status["finishedAt"] = datetime.now(timezone.utc).isoformat()
    status["ok"] = all(m.get("ok") for m in status["modules"].values())
    _write_status(status)
    return status


def main() -> int:
    parser = argparse.ArgumentParser(description="Export RETAILSMART AI outputs for the backend")
    parser.add_argument("--date", type=str, default=None, help="Evaluation date YYYY-MM-DD (default: today)")
    parser.add_argument("--only", nargs="*", default=None, help="Subset of modules, e.g. AI-01 AI-02")
    args = parser.parse_args()
    eval_date = date.fromisoformat(args.date) if args.date else date.today()
    status = export_all(eval_date, args.only)
    print(f"Output dir: {get_output_dir()} | ok={status['ok']}")
    return 0 if status["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
