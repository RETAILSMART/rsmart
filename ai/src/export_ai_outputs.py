"""RETAILSMART — Export all AI module outputs for the backend (AI <-> Backend bridge).

Pipeline:
    AI-01 forecast (LightGBM v2) ──► AI-02 inventory alerts
                                 ├─► AI-03 near-expiry markdown
                                 └─► AI-04 replenishment
    AI-05 promotion analytics (real invoices of DB rsmart; promotions without enough
    invoices → INSUFFICIENT_BASELINE — no simulated sales since Phase 6 · S2)

Each module writes one envelope JSON into ai/outputs/ (see ai_output_contract.py).
A failed module keeps its previous file untouched, so the backend serves the
last good output with a staleness warning. Per-module status is written to
ai/outputs/export_status.json.

MongoDB access: READ-ONLY — rsmart_data.py (pymongo, account rsmart_ai with role
read; refuses to run if the account can write). Nothing is written to the database.
Data source: --source / RSMART_AI_SOURCE (auto = MongoDB, falls back to the last
cache with a warning; seed = database/seed demo data for tests/CI).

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
from datetime import date, datetime, timedelta, timezone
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


def _snap():
    from rsmart_data import load_snapshot
    return load_snapshot()


_HISTORY_CACHE: Dict[Any, Any] = {}


def _sales_history(eval_date: date):
    """Lịch sử bán từ hóa đơn thật (một lần cho mỗi snapshot × ngày đánh giá) — AI-02 DEAD_STOCK, AI-04 ABC-XYZ, AI-05."""
    from rsmart_sales_history import build_sales_history
    snap = _snap()
    key = (id(snap), snap.read_at, eval_date)
    if key not in _HISTORY_CACHE:
        _HISTORY_CACHE.clear()
        _HISTORY_CACHE[key] = build_sales_history(snap, as_of=eval_date)
    return _HISTORY_CACHE[key]


def _data_warnings() -> List[str]:
    """Cảnh báo về nguồn dữ liệu rsmart (cache, seed) + nhãn mô phỏng — sinh từ dữ liệu, không gõ tay (INV-13)."""
    snap = _snap()
    out = list(snap.warnings)
    lots = snap.coll("Lo_hang")
    sim = sum(1 for l in lots if l.get("loaiDuLieu") == "MO_PHONG")
    if sim:
        out.append(f"{sim}/{len(lots)} lô hàng trong DB là dữ liệu mô phỏng (loaiDuLieu=MO_PHONG), chưa kiểm kê thực tế.")
    return out


def _synthetic_inputs(reader: AI01ForecastReader) -> bool:
    """Đầu ra dựa trên dữ liệu mô phỏng? — dự báo AI-01 mô phỏng, hoặc DB còn lô mô phỏng (tồn chưa kiểm kê thật)."""
    lots = _snap().coll("Lo_hang")
    return bool(reader.envelope.get("isSynthetic", True)) or any(l.get("loaiDuLieu") == "MO_PHONG" for l in lots)


def _stale_warning(reader: AI01ForecastReader, eval_date: date) -> List[str]:
    out = []
    if reader.stale_requests:
        out.append(
            f"{reader.stale_requests} lượt không có dự báo còn hiệu lực: dữ liệu bán tới "
            f"{reader.data_as_of.isoformat() if reader.data_as_of else '?'} cũ {reader.gap_days(eval_date)} ngày "
            f"(tối đa {reader.max_gap_days}) → 'Thiếu dữ liệu' thay vì dùng dự báo cũ (F-04)."
        )
    if reader.profile_extended_days:
        out.append(f"{reader.profile_extended_days} ngày-SKU ngoài khoảng dự báo của AI-01 dùng mẫu hình tuần của lần dự báo đó.")
    return out


def export_ai01(eval_date: date) -> Dict[str, Any]:
    from retailsmart_forecast_inference import build_ai01_envelope, forecast_next_7_days
    df, info = forecast_next_7_days(snapshot=_snap(), as_of=eval_date)
    envelope = build_ai01_envelope(df, info, eval_date)
    envelope["summary"]["dataSource"] = _snap().provenance
    write_envelope(envelope)
    return envelope


LOST_SALES_WINDOW_DAYS = 7


def _add_lost_sales(records: List[Dict[str, Any]], eval_date: date, reason_key: str) -> Dict[str, Any]:
    """Khách hỏi mà hết hàng (Nhu_cau_bi_mat) 7 ngày qua → record `lostSalesCount7d` + câu trong lý do (18/11/2026)."""
    from rsmart_sales_history import lost_sales_counts
    counts = lost_sales_counts(_snap(), eval_date - timedelta(days=1), LOST_SALES_WINDOW_DAYS)
    for r in records:
        n = counts.get(str(r.get("sku")), 0)
        r["lostSalesCount7d"] = n
        if n:
            r[reason_key] = f"{str(r.get(reason_key) or '').rstrip()} Khách hỏi mà hết hàng {n} lần trong 7 ngày qua.".strip()
    return {"windowDays": LOST_SALES_WINDOW_DAYS, "records": sum(counts.values()),
            "skus": sum(1 for r in records if r["lostSalesCount7d"])}


def export_ai02(eval_date: date, reader: AI01ForecastReader) -> None:
    from inventory.demand_provider import AI01DemandAdapter
    from inventory.runner import run_inventory_audit
    import inventory.config as icfg
    adapter = AI01DemandAdapter(reader=reader)
    reader.weekday_aligned_days = 0
    history = _sales_history(eval_date)
    results = run_inventory_audit(
        current_date=eval_date, demand_provider=adapter, days_since_last_sale=history.days_since_last_sale(),
    )
    records = _records(results, adapter.get_provenance())
    lost_sales = _add_lost_sales(records, eval_date, "riskReason")
    by_method = _count(records, "riskMethod")
    secondary = dict(Counter(a["type"] for r in records for a in r.get("secondaryAlerts") or []))
    warnings = _data_warnings() + [
        "Cảnh báo là đề xuất; đánh dấu đã xem không xóa rủi ro thực tế.",
        "Hết hàng (OUT_OF_STOCK) xác định từ tồn kho, không cần dự báo; các mức khác cần dự báo còn hiệu lực.",
        f"Mức cảnh báo theo XÁC SUẤT hết hàng (P50/P90 của AI-01): STOCKOUT_RISK khi P(hết trước khi kịp nhập, "
        f"≥ {icfg.MIN_PROTECTION_DAYS} ngày và ≥ thời gian giao hàng) ≥ {icfg.STOCKOUT_RISK_PROBABILITY:.0%}; LOW_STOCK khi "
        f"P(hết trong cửa sổ đó + {icfg.REVIEW_PERIOD_DAYS} ngày) ≥ {icfg.STOCKOUT_RISK_PROBABILITY:.0%} — POC, chưa hiệu chỉnh "
        f"trên dữ liệu thật. {by_method.get('PROBABILISTIC_AI01', 0)} mặt hàng theo xác suất, "
        f"{by_method.get('DETERMINISTIC_MEAN', 0)} theo trung bình (không có khoảng dự báo), "
        f"{by_method.get('KHONG_AP_DUNG', 0)} không áp dụng (đã hết hàng / thiếu dữ liệu).",
        "Hàng chờ nhập tính theo ngày dự kiến giao của đơn đặt hàng nhập đã gửi; đơn trễ hạn coi như về hôm nay.",
    ] + (
        [] if history.has_real_data else
        ["Chưa có hóa đơn thật → chưa xét 'hàng không bán được' (DEAD_STOCK)."]
    ) + _stale_warning(reader, eval_date)
    write_envelope(build_envelope(
        "AI-02", records, evaluation_date=eval_date, data_as_of=reader.data_as_of or eval_date,  # ngày bán cuối mà dự báo dựa vào
        model_version=f"{RULE_ENGINE_VERSIONS['AI-02']}+{reader.model_version}",
        provenance=f"{_snap().provenance}+{reader.provenance}", is_synthetic=_synthetic_inputs(reader),
        warnings=warnings,
        summary={"byAlertLevel": _count(records, "alertLevel"), "byLeadTimeStatus": _count(records, "leadTimeStatus"),
                 "byRiskMethod": by_method, "bySecondaryAlert": secondary,
                 "riskPolicy": {"stockoutProbability": icfg.STOCKOUT_RISK_PROBABILITY,
                                "minProtectionDays": icfg.MIN_PROTECTION_DAYS,
                                "reviewPeriodDays": icfg.REVIEW_PERIOD_DAYS,
                                "nearExpiryDays": icfg.NEAR_EXPIRY_DAYS, "deadStockDays": icfg.DEAD_STOCK_DAYS},
                 "lostSales": lost_sales,
                 "dataSource": _snap().provenance, "inventoryReadAt": _snap().read_at},
    ))


def export_ai03(eval_date: date, reader: AI01ForecastReader) -> None:
    import pricing.config as pcfg
    from pricing.db_reader import load_pricing_data
    from pricing.demand_provider import AI01PricingAdapter
    from pricing.runner import LAST_RUN as PRICING_RUN, run_pricing_analysis
    adapter = AI01PricingAdapter(reader=reader)
    reader.weekday_aligned_days = 0
    history = _sales_history(eval_date)
    results, is_historical = run_pricing_analysis(
        current_date=eval_date, demand_provider=adapter, sales_history=history, snapshot=_snap(),
    )
    records = _records(results, adapter.get_provenance())
    near = [b for b in load_pricing_data(_snap())[0] if 1 <= (b.expiry_date - eval_date).days <= pcfg.NEAR_EXPIRY_MAX_DAYS]
    skipped = [b for b in near if adapter.unavailable_reason(b.sku, eval_date)]
    rules = load_business_rules()
    book = PRICING_RUN.get("elasticity_book")
    el_src = _count(records, "elasticitySource")
    dead_total, dead_kept = PRICING_RUN.get("dead_stock_candidates", 0), PRICING_RUN.get("dead_stock_proposed", 0)
    warnings = _data_warnings() + [
        f"Trần giảm giá {pcfg.MAX_DISCOUNT_RATE*100:.0f}% (quản lý cấu hình, R10-11); biên gộp tối thiểu "
        f"{pcfg.MIN_GROSS_MARGIN*100:.0f}%; làm tròn bội {pcfg.PRICE_ROUNDING_UNIT}đ, 0,5 lên (R10-10, F-16) — nguồn {rules.get('source')}.",
        "Mọi đề xuất ở trạng thái CHO_PHE_DUYET; AI không tự đổi giá. Không đề xuất bán dưới giá vốn (chủ dự án chốt "
        "17/11/2026) — lô không bán hết ở trần an toàn ghi số dự kiến hủy.",
        "Mức giảm chọn theo kỳ vọng (doanh thu thu hồi − ăn mòn lô mới) với độ co giãn: "
        + ", ".join(f"{k} {v}" for k, v in sorted(el_src.items()) if k != "None")
        + " (ELASTICITY_PRIOR_CONFIG = số tham khảo theo nhóm, chưa kiểm chứng).",
        "Giá vốn lấy từ giá nhập của lô / giá vốn bình quân / giaVonThamKhao (chưa xác minh).",
    ]
    if dead_total > dead_kept:
        warnings.append(
            f"Tồn đọng (30 ngày không bán): {dead_total} mặt hàng, chỉ đề xuất thử giảm cho {dead_kept} mặt hàng giam nhiều "
            f"vốn nhất (≥ {pcfg.DEAD_STOCK_MIN_VALUE_VND:,}đ) — còn lại xem cảnh báo AI-02.".replace(",", ".")
        )
    if skipped:
        warnings.append(
            f"{len(skipped)}/{len(near)} lô cận hạn (1–{pcfg.NEAR_EXPIRY_MAX_DAYS} ngày) chưa đánh giá: "
            f"{adapter.unavailable_reason(skipped[0].sku, eval_date)}"
        )
    if is_historical:
        warnings.append("Ngày đánh giá nằm trong quá khứ (mô phỏng lịch sử).")
    write_envelope(build_envelope(
        "AI-03", records, evaluation_date=eval_date, data_as_of=reader.data_as_of or eval_date,  # ngày bán cuối mà dự báo dựa vào
        model_version=f"{RULE_ENGINE_VERSIONS['AI-03']}+{reader.model_version}",
        provenance=f"{_snap().provenance}+{reader.provenance}", is_synthetic=_synthetic_inputs(reader),
        warnings=warnings,
        summary={
            "byStatus": _count(records, "status"),
            "byRecordType": _count(records, "recordType"),
            "suggestedByRecordType": _count([r for r in records if r.get("status") == "SUGGESTED"], "recordType"),
            "byElasticitySource": el_src,
            "elasticity": book.summary() if book is not None else None,
            "goldenHour": {"from": pcfg.GOLDEN_HOUR_START, "to": pcfg.GOLDEN_HOUR_END,
                           "demandShare": PRICING_RUN.get("golden_hour_share"),
                           "demandShareSource": PRICING_RUN.get("golden_hour_share_source"),
                           "leafCategories": list(pcfg.GOLDEN_HOUR_LEAF_CATEGORIES)},
            "slowMoving": {"runwayDays": pcfg.SLOW_MOVING_RUNWAY_DAYS, "promoDays": pcfg.SLOW_MOVING_PROMO_DAYS,
                           "deadStockDays": pcfg.DEAD_STOCK_DAYS, "deadStockCandidates": dead_total,
                           "deadStockProposed": dead_kept},
            "byRiskLevel": _count(records, "riskLevel"),
            "nearExpiryLots": len(near),
            "nearExpiryLotsWithoutForecast": len(skipped),
            "rules": {
                "maxDiscountRate": pcfg.MAX_DISCOUNT_RATE,
                "minGrossMarginRate": pcfg.MIN_GROSS_MARGIN,
                "priceRoundingUnitVnd": pcfg.PRICE_ROUNDING_UNIT,
                "source": rules.get("source"),
            },
            "dataSource": _snap().provenance,
            "inventoryReadAt": _snap().read_at,
        },
    ))


def export_ai04(eval_date: date, reader: AI01ForecastReader) -> None:
    import replenishment.config as rcfg
    from replenishment.demand_provider import AI01ReplenishmentAdapter
    from replenishment.runner import run_replenishment_audit
    from replenishment.policy_simulation import load_simulation_summary
    adapter = AI01ReplenishmentAdapter(reader=reader)
    reader.weekday_aligned_days = 0
    history = _sales_history(eval_date)
    results, is_historical = run_replenishment_audit(
        current_date=eval_date, demand_provider=adapter, sales_history=history,
    )
    records = _records(results, adapter.get_provenance())
    lost_sales = _add_lost_sales(records, eval_date, "reason")
    lead = _count(records, "leadTimeStatus")
    by_policy = _count(records, "policy")
    by_class = _count([r for r in records if r.get("abcXyz")], "abcXyz")
    class_src = _count(records, "abcXyzSource")
    ordered = [r for r in records if r.get("status") in ("RECOMMENDED", "REQUIRES_MANAGER_REVIEW")]
    by_ncc: Dict[str, Dict[str, Any]] = {}
    for r in ordered:
        g = by_ncc.setdefault(str(r.get("supplierId")), {"supplierName": r.get("supplierName"), "lines": 0,
                                                         "estimatedOrderCostVnd": 0, "priorityScoreVnd": 0})
        g["lines"] += 1
        g["estimatedOrderCostVnd"] += round(float(r.get("estimatedOrderCost") or 0))
        g["priorityScoreVnd"] += round(float(r.get("priorityScoreVnd") or 0))
    pack_known = sum(1 for r in records if r.get("packSource") != "CHUA_BIET")
    moq_known = sum(1 for r in records if r.get("moqSource") != "CHUA_BIET")
    sim = load_simulation_summary()
    warnings = _data_warnings() + [
        "Đề xuất nhập ở trạng thái CHO_PHE_DUYET; tạo PO nháp cần quản lý duyệt trên backend.",
        "Lead time theo nguồn: " + ", ".join(f"{k} {v}" for k, v in sorted(lead.items()))
        + " (MEASURED cần ≥ 3 lần nhập theo đơn đặt hàng).",
        "HSD dùng cho chốt chặn = HSD CÒN LẠI khi nhận, đo từ lô (F-02).",
        f"Chính sách: {by_policy.get('QUANTILE_ORDER_UP_TO', 0)} mặt hàng nhập tới mức theo phân vị (α theo ABC-XYZ), "
        f"{by_policy.get('NEWSVENDOR', 0)} hàng tươi theo newsvendor (hàng thừa coi như hủy), "
        f"{by_policy.get('BUFFER_DAYS', 0)} theo số ngày tồn an toàn (không có khoảng dự báo), "
        f"{by_policy.get('KHONG_AP_DUNG', 0)} chưa tính được (thiếu dữ liệu). Bảng α là POC — chưa hiệu chỉnh.",
        "Phân loại ABC-XYZ theo " + (
            "hóa đơn thật 13 tuần gần nhất." if class_src.get("RSMART_HOA_DON") else
            "dự báo AI-01 (chưa đủ 28 ngày hóa đơn thật)."
        ),
        f"Điều kiện mua NCC (NCC_San_pham): quy cách biết {pack_known}/{len(records)}, MOQ biết {moq_known}/{len(records)} "
        "mặt hàng — chưa biết thì đặt lẻ theo đơn vị cơ bản (F-09: cần cập nhật ở Đối tác › điều kiện mua).",
        "Không giới hạn ngân sách: xếp hạng theo lãi gộp có thể mất nếu không nhập; quản lý bỏ bớt dòng khi duyệt.",
    ] + _stale_warning(reader, eval_date)
    if is_historical:
        warnings.append("Ngày đánh giá nằm trong quá khứ (mô phỏng lịch sử).")
    write_envelope(build_envelope(
        "AI-04", records, evaluation_date=eval_date, data_as_of=reader.data_as_of or eval_date,  # ngày bán cuối mà dự báo dựa vào
        model_version=f"{RULE_ENGINE_VERSIONS['AI-04']}+{reader.model_version}",
        provenance=f"{_snap().provenance}+{reader.provenance}", is_synthetic=_synthetic_inputs(reader),
        warnings=warnings,
        summary={"byPriority": _count(records, "priority"), "byStatus": _count(records, "status"),
                 "byLeadTimeStatus": lead, "byShelfLifeStatus": _count(records, "shelfLifeStatus"),
                 "byPolicy": by_policy, "byAbcXyz": by_class, "abcXyzSource": class_src,
                 "byNcc": dict(sorted(by_ncc.items(), key=lambda kv: -kv[1]["priorityScoreVnd"])),
                 "serviceLevelByClass": rcfg.SERVICE_LEVEL_BY_CLASS, "defaultServiceLevel": rcfg.DEFAULT_SERVICE_LEVEL,
                 "policySimulation": sim,
                 "horizonDays": rcfg.MAX_SIMULATION_DAYS,
                 "totalEstimatedOrderCostVnd": round(sum(float(r.get("estimatedOrderCost") or 0) for r in records)),
                 "lostSales": lost_sales,
                 "dataSource": _snap().provenance, "inventoryReadAt": _snap().read_at},
    ))


def export_ai05(eval_date: date) -> None:
    import promotion_analytics.config as acfg
    from promotion_analytics.causal import placebo_false_positive_rate
    from promotion_analytics.runner import LAST_RUN as PROMO_RUN, run_promotion_evaluations
    history = _sales_history(eval_date)
    results = run_promotion_evaluations(snapshot=_snap(), as_of=eval_date)
    records = _records(results)
    rules = load_business_rules()
    by_outcome = _count(records, "outcomeStatus")
    not_evaluated = by_outcome.get("INSUFFICIENT_BASELINE", 0) + by_outcome.get("NOT_EVALUABLE", 0)
    hist = history.summary()
    warnings = _data_warnings() + [
        (
            f"Số liệu: hóa đơn thật {hist['storeStart']} → {hist['dataEnd']} ({hist['realDays']} ngày). "
            if history.has_real_data else "Chưa có hóa đơn thật trong DB. "
        ) + "Không dùng doanh số mô phỏng (chủ dự án chốt 17/11/2026).",
        f"{not_evaluated}/{len(records)} KM chưa đánh giá được (thiếu 14 ngày hóa đơn trước KM, hoặc KM chưa kết thúc).",
        f"Số liệu nền phản thực = dự báo {PROMO_RUN.get('method')} lập từ ngày trước KM; lãi ròng = lãi tăng thêm − ăn mòn "
        "hàng cùng nhóm − kéo cầu sớm 14 ngày sau − hàng tặng. Chỉ kết luận hiệu quả / không hiệu quả khi khoảng tin cậy "
        f"95% (từ ≥ {acfg.PLACEBO_MIN_WINDOWS} cửa sổ không KM) không chứa 0; ngược lại 'chưa kết luận được'.",
        f"Rào chắn tài chính dùng chung quy tắc với AI-03 ({rules.get('source')}) — F-07.",
    ]
    write_envelope(build_envelope(
        "AI-05", records, evaluation_date=eval_date, data_as_of=history.data_end,
        model_version=RULE_ENGINE_VERSIONS["AI-05"], provenance=f"{acfg.REAL_PROVENANCE_TAG}+{_snap().provenance}",
        # Doanh số từ hóa đơn; giá vốn (lãi gộp) còn dựa trên lô mô phỏng chưa kiểm kê → vẫn gắn nhãn mô phỏng
        is_synthetic=any(l.get("loaiDuLieu") == "MO_PHONG" for l in _snap().coll("Lo_hang")),
        warnings=warnings,
        summary={"byOutcome": by_outcome, "byFinancialSafety": _count(records, "financialSafety"),
                 "byConclusionBasis": _count([r for r in records if r.get("conclusionBasis")], "conclusionBasis"),
                 "baselineMethod": PROMO_RUN.get("method"),
                 "placebo": _placebo_summary(placebo_false_positive_rate((PROMO_RUN.get("placebo") or {}).values()),
                                             acfg),
                 "dataSource": _snap().provenance, "salesHistory": hist},
    ))


def _placebo_summary(fpr_total, acfg) -> Dict[str, Any]:
    fpr, total = fpr_total
    return {"windows": total, "falsePositiveRate": fpr, "maxFalsePositiveRate": acfg.PLACEBO_MAX_FALSE_POSITIVE,
            "minWindowsPerPromotion": acfg.PLACEBO_MIN_WINDOWS,
            "gatePassed": None if fpr is None else fpr <= acfg.PLACEBO_MAX_FALSE_POSITIVE}


def _write_status(status: Dict[str, Any]) -> None:
    out_dir = get_output_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp_status_", suffix=".json", dir=str(out_dir))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(status, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, out_dir / "export_status.json")


def export_all(eval_date: date, only: Optional[List[str]] = None, source: Optional[str] = None) -> Dict[str, Any]:
    from rsmart_data import RsmartDataError, load_snapshot, resolve_source

    # Một nguồn cho cả lượt chạy (module + quy tắc kinh doanh dùng chung snapshot đã ghi nhớ)
    os.environ["RSMART_AI_SOURCE"] = resolve_source(source)
    wanted = set(only or ["AI-01", "AI-02", "AI-03", "AI-04", "AI-05"])
    status: Dict[str, Any] = {"startedAt": datetime.now(timezone.utc).isoformat(),
                              "evaluationDate": eval_date.isoformat(), "modules": {}}
    try:
        snap = load_snapshot()
    except RsmartDataError as exc:
        status.update({"ok": False, "error": str(exc), "finishedAt": datetime.now(timezone.utc).isoformat()})
        _write_status(status)
        print(f"[FAIL] Không đọc được dữ liệu rsmart: {exc}")
        return status
    status["dataSource"] = snap.provenance
    status["dataReadAt"] = snap.read_at
    load_business_rules()  # fail fast on an invalid Cau_hinh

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

    # S6: lưu lịch sử đầu ra (so đề xuất ngầm với thực tế) + theo dõi vận hành → ai_monitoring.json
    try:
        from ops_monitoring import archive_outputs, build_monitoring, write_monitoring
        archive_outputs(eval_date, [m for m, v in status["modules"].items() if v.get("ok")])
        write_monitoring(build_monitoring(_snap(), _sales_history(eval_date), eval_date))
        status["monitoring"] = {"ok": True}
    except Exception as exc:  # không chặn đầu ra chính
        status["monitoring"] = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
        traceback.print_exc()

    status["finishedAt"] = datetime.now(timezone.utc).isoformat()
    status["ok"] = all(m.get("ok") for m in status["modules"].values())
    _write_status(status)
    return status


def main() -> int:
    parser = argparse.ArgumentParser(description="Export RETAILSMART AI outputs for the backend")
    parser.add_argument("--date", type=str, default=None, help="Evaluation date YYYY-MM-DD (default: today)")
    parser.add_argument("--only", nargs="*", default=None, help="Subset of modules, e.g. AI-01 AI-02")
    parser.add_argument("--source", choices=["auto", "mongo", "cache", "seed"], default=None,
                        help="Nguồn dữ liệu rsmart (mặc định RSMART_AI_SOURCE hoặc auto: MongoDB → cache)")
    args = parser.parse_args()
    from rsmart_data import VN_TZ
    eval_date = date.fromisoformat(args.date) if args.date else datetime.now(VN_TZ).date()  # ngày nghiệp vụ giờ VN
    status = export_all(eval_date, args.only, args.source)
    print(f"Output dir: {get_output_dir()} | ok={status['ok']}")
    return 0 if status["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
