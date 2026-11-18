"""CLI Runner and Report Generator for AI-05 Promotion Effectiveness Analysis (hóa đơn thật — Phase 6 · S2).

Usage:
    python ai/src/promotion_analytics/runner.py
    python ai/src/promotion_analytics/runner.py --promo-id KM_CH001_001
    python ai/src/promotion_analytics/runner.py --clearance-only
"""

import argparse
import csv
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Dict, List, Optional

# Add src to sys.path
src_dir = Path(__file__).resolve().parent.parent
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import promotion_analytics.config as cfg
from promotion_analytics.db_reader import get_promotion_catalog_data, parse_date
from promotion_analytics.baseline_estimator import compute_matched_period_baseline, compute_window_performance
from promotion_analytics.effectiveness_analyzer import analyze_promotion_effectiveness
from promotion_analytics.financial_guardrails import evaluate_financial_safety
from promotion_analytics.real_sales_provider import real_sales_lines
from rsmart_data import RsmartSnapshot, load_snapshot
from rsmart_sales_history import build_sales_history
from promotion_analytics.schemas import (
    PromotionEvaluationResult,
    PromotionOutcomeStatus,
    PromotionScope,
    VolumeGrowthTier,
)


def _not_evaluated(
    promo: Dict,
    target_skus: List[str],
    scope: PromotionScope,
    windows: Dict[str, date],
    status: PromotionOutcomeStatus,
    reason: str,
) -> PromotionEvaluationResult:
    """KM không đánh giá được trên hóa đơn thật (thiếu số liệu nền / đang chạy) — chỉ số rỗng, kèm lý do."""
    empty = lambda name, a, b: compute_window_performance(name, [], a, b)  # noqa: E731
    during = empty("DURING", windows["during_start"], windows["during_end"])
    cfg_discount = float(promo.get("phanTramGiam") or 0.0) / 100.0
    safety, flags = evaluate_financial_safety([], during, configured_pct_discount=cfg_discount)
    return PromotionEvaluationResult(
        promotion_id=promo.get("maKhuyenMai", "KM_UNKNOWN"),
        promotion_name=promo.get("tenKhuyenMai", "Chương trình khuyến mãi"),
        scope=scope,
        target_ids=target_skus,
        start_date=windows["during_start"],
        end_date=windows["during_end"],
        duration_days=(windows["during_end"] - windows["during_start"]).days + 1,
        before_metrics=empty("BEFORE", windows["before_start"], windows["before_end"]),
        during_metrics=during,
        after_metrics=empty("AFTER", windows["after_start"], windows["after_end"]),
        baseline_metrics=compute_matched_period_baseline(
            [], windows["before_start"], windows["before_end"], windows["during_start"], windows["during_end"]
        ),
        sales_uplift_pct=None,
        gp_uplift_pct=None,
        incremental_sales_units=0.0,
        incremental_gross_profit=0.0,
        sell_through_rate=0.0,
        post_promo_dip_pct=None,
        clearance_metrics=None,
        growth_tier=VolumeGrowthTier.UNDEFINED,
        financial_safety=safety,
        outcome_status=status,
        provenance_tag=cfg.REAL_PROVENANCE_TAG,
        confidence_level="NOT_EVALUATED",
        approval_status=cfg.APPROVAL_STATUS_DEFAULT,
        scenario_type=cfg.REAL_SCENARIO_TYPE,
        audit_flags=flags,
        evaluation_notes=[reason],
    )


def run_promotion_evaluations(
    filter_promo_id: Optional[str] = None,
    clearance_only: bool = False,
    snapshot: Optional[RsmartSnapshot] = None,
    as_of: Optional[date] = None,
) -> List[PromotionEvaluationResult]:
    """Đánh giá các KM trong DB trên HÓA ĐƠN THẬT (Phase 6 · S2 — chủ dự án chốt 17/11/2026: bỏ hẳn doanh số mô phỏng).

    Mỗi KM cần: 14 ngày trước KM nằm trọn trong khoảng có hóa đơn (số liệu nền) và KM đã kết thúc trước ngày dữ liệu cuối.
    Thiếu → INSUFFICIENT_BASELINE / NOT_EVALUABLE kèm lý do, không đoán. `clearance_only` = chỉ KM theo lô cận hạn (AI-03).
    """
    snap = snapshot or load_snapshot()
    promotions_list, products, category_to_skus_map, _ai03 = get_promotion_catalog_data(snap)
    history = build_sales_history(snap, as_of=as_of)
    lines_by_sku = real_sales_lines(snap, history.data_end) if history.has_real_data else {}
    results: List[PromotionEvaluationResult] = []

    # S5: lớp phản thực (dùng chung cho mọi KM)
    from promotion_analytics.causal import SalesCube, baseline_method, promo_days_by_sku
    cau_hinh = (snap.collections.get("Cau_hinh") or [{}])[0]
    method = baseline_method(((cau_hinh.get("ai") or {}).get("phuongPhapDuBao")))
    leaf_of = {s: p.get("maDanhMuc") for s, p in products.items()}
    unit_gp = {s: float(p.get("giaBanHienTai") or 0) - float(p.get("giaVonThamKhao") or 0) for s, p in products.items()}
    cube = SalesCube(history, lines_by_sku, unit_gp) if history.has_real_data else None

    def scope_of(p: Dict) -> List[str]:
        if p.get("phamViApDung", "DANH_MUC") == "DANH_MUC":
            return sorted({s for c in p.get("maDanhMucApDung") or [] for s in category_to_skus_map.get(c, [])})
        return sorted(set(p.get("maSKUApDung") or []))

    busy = promo_days_by_sku(promotions_list, scope_of)
    LAST_RUN.clear()
    LAST_RUN.update(method=method, placebo={})

    for promo in promotions_list:
        promo_id = promo.get("maKhuyenMai")
        if not promo_id or (filter_promo_id and promo_id != filter_promo_id):
            continue
        if clearance_only and not promo.get("maLoHangApDung"):
            continue
        if promo.get("trangThai") == "NHAP":
            continue  # nháp chưa từng áp dụng
        if promo.get("phamViApDung", "DANH_MUC") == "DANH_MUC":
            target_skus = sorted({s for cat in promo.get("maDanhMucApDung") or [] for s in category_to_skus_map.get(cat, [])})
            scope = PromotionScope.DANH_MUC
        else:
            target_skus = sorted(set(promo.get("maSKUApDung") or []))
            scope = PromotionScope.SAN_PHAM

        start_d = parse_date(promo.get("ngayBatDau"))
        end_d = parse_date(promo.get("ngayKetThuc"))
        if start_d is None or end_d is None:
            continue
        w = {
            "before_start": start_d - timedelta(days=cfg.DEFAULT_BEFORE_DAYS),
            "before_end": start_d - timedelta(days=1),
            "during_start": start_d,
            "during_end": end_d,
            "after_start": end_d + timedelta(days=1),
            "after_end": end_d + timedelta(days=cfg.DEFAULT_AFTER_DAYS),
        }
        reason = None
        status = PromotionOutcomeStatus.INSUFFICIENT_BASELINE
        if not history.has_real_data:
            reason = "Chưa có hóa đơn thật trong DB — chưa có số liệu để đánh giá (không dùng doanh số mô phỏng)."
        elif w["before_start"] < history.store_start:
            reason = (
                f"Hóa đơn thật bắt đầu từ {history.store_start.isoformat()} — chưa đủ {cfg.DEFAULT_BEFORE_DAYS} ngày "
                f"bán trước KM (cần từ {w['before_start'].isoformat()}) để làm số liệu nền."
            )
        elif end_d > history.data_end:
            status = PromotionOutcomeStatus.NOT_EVALUABLE
            reason = (
                f"KM {'chưa bắt đầu' if start_d > history.data_end else 'đang chạy'} (kết thúc {end_d.isoformat()}; "
                f"dữ liệu bán tới {history.data_end.isoformat()}) — đánh giá sau khi KM kết thúc."
            )
        if reason:
            results.append(_not_evaluated(promo, target_skus, scope, w, status, reason))
            continue

        after_end = min(w["after_end"], history.data_end)
        lines = [l for s in target_skus for l in lines_by_sku.get(s, [])]
        res = analyze_promotion_effectiveness(
            promo=promo,
            before_lines=[l for l in lines if w["before_start"] <= l.sale_date <= w["before_end"]],
            during_lines=[l for l in lines if start_d <= l.sale_date <= end_d],
            after_lines=[l for l in lines if w["after_start"] <= l.sale_date <= after_end],
            target_skus=target_skus,
            before_start=w["before_start"],
            before_end=w["before_end"],
            during_start=start_d,
            during_end=end_d,
            after_start=w["after_start"],
            after_end=after_end,
            scope=scope,
            scenario_type=cfg.REAL_SCENARIO_TYPE,
        )
        res.provenance_tag = cfg.REAL_PROVENANCE_TAG
        res.confidence_level = cfg.CONFIDENCE_LEVEL_REAL
        res.scenario_type = cfg.REAL_SCENARIO_TYPE
        if after_end < w["after_end"]:
            res.evaluation_notes.append(
                f"Giai đoạn sau KM mới có dữ liệu tới {after_end.isoformat()} (đủ {cfg.DEFAULT_AFTER_DAYS} ngày vào "
                f"{w['after_end'].isoformat()})."
            )
        if cube is not None:
            apply_counterfactual(res, cube, promo, target_skus, start_d, end_d, method, leaf_of, busy, lines_by_sku)
        results.append(res)
    return results


LAST_RUN: Dict[str, object] = {}  # tóm tắt lượt chạy gần nhất cho export (phương pháp nền, cửa sổ placebo)

_KEEP = {
    PromotionOutcomeStatus.FINANCIAL_SAFETY_VIOLATION, PromotionOutcomeStatus.NO_REVENUE,
    PromotionOutcomeStatus.INSUFFICIENT_DATA, PromotionOutcomeStatus.INSUFFICIENT_BASELINE,
    PromotionOutcomeStatus.NOT_EVALUABLE, PromotionOutcomeStatus.CLEARANCE_SUCCESS,
    PromotionOutcomeStatus.CLEARANCE_PARTIAL_OR_FAILED, PromotionOutcomeStatus.CLEARANCE_NOT_APPLICABLE,
}


def _vnd(x: float) -> str:
    return f"{x:,.0f}đ".replace(",", ".")


def apply_counterfactual(res: PromotionEvaluationResult, cube, promo: Dict, targets: List[str], start: date, end: date,
                         method: str, leaf_of: Dict[str, str], busy: Dict, lines_by_sku: Dict) -> None:
    """S5: số liệu nền phản thực (AI-01 as-of trước KM), ăn mòn cùng nhóm lá, kéo cầu sớm, hàng tặng, khoảng tin cậy
    placebo → kết luận chỉ khi khoảng tin cậy 95% của lãi ròng không chứa 0 (CLAUDE.md §12 AI-05)."""
    from promotion_analytics.causal import evaluate
    pid = promo.get("maKhuyenMai")
    window = {start + timedelta(days=i) for i in range((end - start).days + 1)}
    tset = set(targets)
    leaves = {leaf_of.get(s) for s in targets}
    others = sorted(s for s, l in leaf_of.items()
                    if l in leaves and s not in tset and not (busy.get(s, set()) & window))
    gift = sum(l.total_cogs for s, ls in lines_by_sku.items() if s not in tset for l in ls
               if l.is_gift and pid in l.promo_ids and start <= l.sale_date <= end)
    r = evaluate(cube, targets, others, start, end, method, busy, gift_cost=gift)
    res.baseline_method = method
    if r is None:
        res.conclusion_basis = "KHONG_AP_DUNG"
        res.evaluation_notes.append("Không lập được số liệu nền phản thực (mặt hàng chưa có lịch sử bán trước KM).")
        if res.outcome_status not in _KEEP:
            res.outcome_status = PromotionOutcomeStatus.INCONCLUSIVE
        return
    st = r.stat
    res.counterfactual_units = round(st.units_cf, 2)
    res.counterfactual_gross_profit = round(st.gp_cf)
    res.incremental_units_cf = round(st.units_actual - st.units_cf, 2)
    res.incremental_gross_profit_cf = round(st.incremental_gp)
    res.cannibalization_units = round(st.cannib_units, 2)
    res.cannibalization_gross_profit = round(st.cannib_gp)
    res.pull_forward_units = round(st.pull_units, 2)
    res.pull_forward_gross_profit = round(st.pull_gp)
    res.pull_forward_days = r.post_days
    res.gift_cost = round(r.gift_cost)
    res.net_incremental_gross_profit = round(r.net)
    res.placebo_windows = len(r.placebo)
    LAST_RUN["placebo"][pid] = r.placebo
    if r.ci is not None:
        res.net_ci_low, res.net_ci_high = round(r.ci[0]), round(r.ci[1])
    res.evaluation_notes.append(
        f"Số liệu nền phản thực ({method}, lập từ {(start - timedelta(days=1)).isoformat()}): lãi tăng thêm "
        f"{_vnd(st.incremental_gp)}, ăn mòn hàng cùng nhóm {_vnd(st.cannib_gp)}, kéo cầu sớm {r.post_days} ngày sau "
        f"{_vnd(st.pull_gp)}, hàng tặng {_vnd(r.gift_cost)} → lãi ròng {_vnd(r.net)}"
        + (f", khoảng tin cậy 95% [{_vnd(r.ci[0])}; {_vnd(r.ci[1])}] từ {len(r.placebo)} cửa sổ không KM."
           if r.ci else f"; chưa đủ {cfg.PLACEBO_MIN_WINDOWS} cửa sổ không KM để ước lượng độ bất định "
                        f"(có {len(r.placebo)}).")
    )
    if res.outcome_status in _KEEP:
        res.conclusion_basis = "KHONG_AP_DUNG"
        return
    uplift = (st.units_actual - st.units_cf) / st.units_cf * 100 if st.units_cf > 0 else None
    if r.ci is None:
        res.conclusion_basis = "KHONG_DU_CUA_SO_PLACEBO"
        res.confidence_level = cfg.CONFIDENCE_LEVEL_NO_CI
        res.outcome_status = PromotionOutcomeStatus.INCONCLUSIVE
        return
    res.conclusion_basis = cfg.CONFIDENCE_LEVEL_CI
    res.confidence_level = cfg.CONFIDENCE_LEVEL_CI
    lo, hi = r.ci
    if lo > 0:
        res.outcome_status = (PromotionOutcomeStatus.HIGHLY_EFFECTIVE
                              if uplift is not None and uplift >= cfg.SALES_UPLIFT_STRONG_THRESHOLD * 100
                              else PromotionOutcomeStatus.MODERATELY_EFFECTIVE)
    elif hi < 0:
        res.outcome_status = (PromotionOutcomeStatus.MARGIN_DILUTION_TRAP
                              if uplift is not None and uplift >= cfg.SALES_UPLIFT_LOW_THRESHOLD * 100
                              else PromotionOutcomeStatus.INEFFECTIVE)
    else:
        res.outcome_status = PromotionOutcomeStatus.INCONCLUSIVE


def export_csv_snapshot(results: List[PromotionEvaluationResult], output_path: Path):
    """Export evaluation results to CSV snapshot with scenario_type separation."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow([
            "maKhuyenMai",
            "loaiKichBan",
            "tenKhuyenMai",
            "phamVi",
            "ngayBatDau",
            "ngayKetThuc",
            "soNgayKhuyenMai",
            "soLuongBan_During",
            "doanhThu_During_VND",
            "giaVon_During_VND",
            "laiGop_During_VND",
            "bienLoiNhuanGop_During_Pct",
            "soLuongBan_Baseline",
            "doanhThu_Baseline_VND",
            "laiGop_Baseline_VND",
            "salesUplift_Pct",
            "gpUplift_Pct",
            "incrementalGrossProfit_VND",
            "tangTruongSanLuong",
            "anToanTaiChinh",
            "ketLuanHieuQua",
            "clearanceRate_Pct",
            "giaTriTonConRuiRo_VND",
            "tyLeSutGiamSauKM_Pct",
            "nguonGocDuLieu",
            "trangThaiPheDuyet",
            "coKiemToan",
        ])

        for r in results:
            uplift_str = f"{r.sales_uplift_pct:.2f}%" if r.sales_uplift_pct is not None else "NULL"
            gp_uplift_str = f"{r.gp_uplift_pct:.2f}%" if r.gp_uplift_pct is not None else "NULL"
            cr_str = (
                f"{r.clearance_metrics.clearance_rate_pct:.2f}%"
                if r.clearance_metrics and r.clearance_metrics.clearance_rate_pct is not None
                else "N/A"
            )
            at_risk_str = (
                f"{r.clearance_metrics.estimated_at_risk_value:,.0f}"
                if r.clearance_metrics
                else "0"
            )
            dip_str = f"{r.post_promo_dip_pct:.2f}%" if r.post_promo_dip_pct is not None else "0.00%"

            writer.writerow([
                r.promotion_id,
                r.scenario_type,
                r.promotion_name,
                r.scope.value,
                r.start_date.isoformat(),
                r.end_date.isoformat(),
                r.duration_days,
                f"{r.during_metrics.units_sold:.2f}",
                f"{r.during_metrics.net_revenue:,.0f}",
                f"{r.during_metrics.total_cogs:,.0f}",
                f"{r.during_metrics.gross_profit:,.0f}",
                f"{r.during_metrics.gross_margin_pct:.2f}%",
                f"{r.baseline_metrics.units_sold:.2f}",
                f"{r.baseline_metrics.net_revenue:,.0f}",
                f"{r.baseline_metrics.gross_profit:,.0f}",
                uplift_str,
                gp_uplift_str,
                f"{r.incremental_gross_profit:,.0f}",
                r.growth_tier.value,
                r.financial_safety.value,
                r.outcome_status.value,
                cr_str,
                at_risk_str,
                dip_str,
                r.provenance_tag,
                r.approval_status,
                " | ".join(r.audit_flags) if r.audit_flags else "CLEAN",
            ])


def export_markdown_report(results: List[PromotionEvaluationResult], output_path: Path):
    """Báo cáo markdown — MỌI con số sinh từ kết quả (INV-13)."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    by_status: Dict[str, int] = {}
    for r in results:
        by_status[r.outcome_status.value] = by_status.get(r.outcome_status.value, 0) + 1
    evaluated = [
        r for r in results
        if r.outcome_status not in (PromotionOutcomeStatus.INSUFFICIENT_BASELINE, PromotionOutcomeStatus.NOT_EVALUABLE)
    ]
    lines = [
        "# AI-05 — Đánh giá hiệu quả khuyến mại",
        "",
        f"Nguồn số liệu: hóa đơn trong DB (`{cfg.REAL_PROVENANCE_TAG}`). Không dùng doanh số mô phỏng "
        "(chủ dự án chốt 17/11/2026). Mọi kết luận ở trạng thái `CHO_PHE_DUYET`, là ước lượng điểm (chưa có khoảng tin cậy — S5).",
        "",
        f"## Tổng hợp ({len(results)} chương trình)",
        "",
        "| Kết luận | Số KM |",
        "|---|---:|",
        *[f"| `{k}` | {v} |" for k, v in sorted(by_status.items())],
        "",
        f"## Chương trình đánh giá được ({len(evaluated)})",
        "",
    ]
    if evaluated:
        lines += [
            "| Mã KM | Tên | Từ | Đến | SL trong KM | SL nền | Uplift | Lãi gộp tăng thêm (đ) | An toàn tài chính | Kết luận |",
            "|---|---|---|---|---:|---:|---:|---:|---|---|",
        ]
        for r in evaluated:
            uplift = f"{r.sales_uplift_pct:.1f}%" if r.sales_uplift_pct is not None else "—"
            lines.append(
                f"| {r.promotion_id} | {r.promotion_name} | {r.start_date.isoformat()} | {r.end_date.isoformat()} | "
                f"{r.during_metrics.units_sold:g} | {r.baseline_metrics.units_sold:g} | {uplift} | "
                f"{r.incremental_gross_profit:,.0f} | `{r.financial_safety.value}` | `{r.outcome_status.value}` |"
            )
    else:
        lines.append("Chưa có chương trình nào đủ hóa đơn thật trước và trong thời gian chạy.")
    skipped = [r for r in results if r not in evaluated]
    if skipped:
        lines += ["", f"## Chưa đánh giá được ({len(skipped)})", ""]
        lines += [f"- {r.promotion_id} — {r.evaluation_notes[0] if r.evaluation_notes else r.outcome_status.value}" for r in skipped]
    lines += [
        "",
        "## Giới hạn",
        "",
        "- Số liệu nền = trung bình theo thứ của 14 ngày trước KM (chưa tách mùa vụ, lễ; chưa đo ăn mòn nội bộ / kéo cầu sớm — S5).",
        "- Lãi gộp dùng giá vốn ghi trên dòng hóa đơn lúc bán (bình quân gia quyền); không tính ROI vì chưa có chi phí marketing.",
    ]
    output_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-05 Promotion Effectiveness Evaluation")
    parser.add_argument("--promo-id", type=str, default=None, help="Filter specific promotion ID")
    parser.add_argument("--clearance-only", action="store_true", help="Chỉ KM theo lô cận hạn (tạo từ đề xuất AI-03)")
    args = parser.parse_args()

    print("======================================================================")
    print("RETAILSMART AI-05 PROMOTION EFFECTIVENESS EVALUATION")
    print(f"Mode: READ-ONLY | Nguồn: {cfg.REAL_PROVENANCE_TAG}")
    print("======================================================================")

    results = run_promotion_evaluations(
        filter_promo_id=args.promo_id,
        clearance_only=args.clearance_only,
    )

    print(f"\n[Step 1/2] Evaluated {len(results)} promotion programs and scenarios successfully.")

    csv_path = cfg.REPORTS_DIR / "promotion_effectiveness_snapshot.csv"
    md_path = cfg.REPORTS_DIR / "AI_05_promotion_effectiveness_report.md"

    print("[Step 2/2] Exporting CSV snapshot and Executive Markdown Report...")
    export_csv_snapshot(results, csv_path)
    export_markdown_report(results, md_path)

    print(f"  -> Exported CSV: {csv_path}")
    print(f"  -> Exported Markdown report: {md_path}")
    print("\n======================================================================")
    print("AI-05 PROMOTION EFFECTIVENESS EVALUATION COMPLETED CLEANLY!")
    print("======================================================================")


if __name__ == "__main__":
    main()
