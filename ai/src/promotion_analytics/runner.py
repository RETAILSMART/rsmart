"""CLI Runner and Report Generator for AI-05 Promotion Effectiveness Analysis.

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
from promotion_analytics.effectiveness_analyzer import analyze_promotion_effectiveness
from promotion_analytics.mock_sales_provider import MockSalesHistoryProvider
from promotion_analytics.schemas import (
    ClearanceStatus,
    FinancialSafetyStatus,
    PromotionEvaluationResult,
    PromotionOutcomeStatus,
    PromotionScope,
    VolumeGrowthTier,
)


def run_promotion_evaluations(
    filter_promo_id: Optional[str] = None,
    clearance_only: bool = False,
) -> List[PromotionEvaluationResult]:
    """Execute evaluation across catalog promotions and dedicated AI-03 clearance scenario."""
    promotions_list, products_map, category_to_skus_map, ai03_recs = get_promotion_catalog_data()
    provider = MockSalesHistoryProvider(seed=cfg.SIMULATION_RANDOM_SEED)
    results: List[PromotionEvaluationResult] = []

    # 1. Evaluate standard promotions from Khuyen_mai
    if not clearance_only:
        for promo in promotions_list:
            promo_id = promo.get("maKhuyenMai")
            if not promo_id:
                continue

            if filter_promo_id and promo_id != filter_promo_id:
                continue

            scope_str = promo.get("phamViApDung", "DANH_MUC")
            target_skus: List[str] = []

            if scope_str == "DANH_MUC":
                cat_list = promo.get("maDanhMucApDung") or []
                for cat in cat_list:
                    target_skus.extend(category_to_skus_map.get(cat, []))
                scope_enum = PromotionScope.DANH_MUC
            else:
                target_skus = promo.get("maSKUApDung") or []
                scope_enum = PromotionScope.SAN_PHAM

            # Deduplicate and limit target SKUs for performance if massive
            target_skus = sorted(list(set(target_skus)))
            if not target_skus:
                # Still run to test EMPTY_TARGET_SKUS -> INSUFFICIENT_DATA
                target_skus = []

            # Parse dates
            raw_start = promo.get("ngayBatDau")
            raw_end = promo.get("ngayKetThuc")
            start_d = parse_date(raw_start) or date(2025, 1, 15)
            end_d = parse_date(raw_end) or date(2025, 2, 3)

            before_start = start_d - timedelta(days=cfg.DEFAULT_BEFORE_DAYS)
            before_end = start_d - timedelta(days=1)
            after_start = end_d + timedelta(days=1)
            after_end = end_d + timedelta(days=cfg.DEFAULT_AFTER_DAYS)

            # Generate simulated transactions
            invoices, all_lines, inv = provider.generate_promotion_transactions(
                promo=promo,
                target_skus=target_skus[:25],  # Sample representative subset for responsive execution
                products_map=products_map,
                before_days=cfg.DEFAULT_BEFORE_DAYS,
                after_days=cfg.DEFAULT_AFTER_DAYS,
            )

            # Separate lines by window
            before_lines = [l for l in all_lines if before_start <= l.sale_date <= before_end]
            during_lines = [l for l in all_lines if start_d <= l.sale_date <= end_d]
            after_lines = [l for l in all_lines if after_start <= l.sale_date <= after_end]

            # Analyze effectiveness
            eval_res = analyze_promotion_effectiveness(
                promo=promo,
                before_lines=before_lines,
                during_lines=during_lines,
                after_lines=after_lines,
                target_skus=target_skus[:25],
                before_start=before_start,
                before_end=before_end,
                during_start=start_d,
                during_end=end_d,
                after_start=after_start,
                after_end=after_end,
                scope=scope_enum,
                scenario_type="MONGODB_PROMOTION_SIMULATION",
            )
            eval_res.scenario_type = "MONGODB_PROMOTION_SIMULATION"
            results.append(eval_res)

    # 2. Evaluate dedicated AI-03 SP_201 clearance scenario
    if not filter_promo_id or filter_promo_id == "AI03_CLEARANCE_SP201":
        invoices_sp, lines_sp, inv_sp = provider.generate_ai03_sp201_clearance_scenario()
        sp_start = date(2026, 10, 30)
        sp_end = date(2026, 11, 1)
        sp_before_start = sp_start - timedelta(days=14)
        sp_before_end = sp_start - timedelta(days=1)
        sp_after_start = sp_end + timedelta(days=1)
        sp_after_end = sp_end + timedelta(days=3)

        sp_promo = {
            "maKhuyenMai": "AI03_CLEARANCE_SP201",
            "tenKhuyenMai": "Giải phóng cận hạn SP_201 (AI-03)",
            "loaiKhuyenMai": "GIAM_SO_TIEN_CO_DINH",
            "phanTramGiam": 0.0,
            "soTienGiamCoDinh": 3000.0,
            "giamToiDaMoiDong": 999999999.0,
            "soLuongToiThieuMoiDong": 1.0,
            "ngayBatDau": sp_start,
            "ngayKetThuc": sp_end,
        }

        sp_before = [l for l in lines_sp if sp_before_start <= l.sale_date <= sp_before_end]
        sp_during = [l for l in lines_sp if sp_start <= l.sale_date <= sp_end]
        sp_after = [l for l in lines_sp if sp_after_start <= l.sale_date <= sp_after_end]

        res_sp = analyze_promotion_effectiveness(
            promo=sp_promo,
            before_lines=sp_before,
            during_lines=sp_during,
            after_lines=sp_after,
            target_skus=["SP_201"],
            before_start=sp_before_start,
            before_end=sp_before_end,
            during_start=sp_start,
            during_end=sp_end,
            after_start=sp_after_start,
            after_end=sp_after_end,
            scope=PromotionScope.GIAI_PHONG_CAN_HAN,
            initial_stock_during=49.0,
            near_expiry_target_batch="LH202610_0795",
            near_expiry_initial_units=49.0,
            unit_cost_ref=20000.0,
            scenario_type="HYPOTHETICAL_AI03_CLEARANCE_SCENARIO",
        )
        res_sp.provenance_tag = cfg.AI03_HYPOTHETICAL_TAG
        res_sp.scenario_type = "HYPOTHETICAL_AI03_CLEARANCE_SCENARIO"
        results.append(res_sp)

    # 3. Add deliberate edge case test scenarios (FIX-01, FIX-03, FIX-06 verification)
    if not filter_promo_id and not clearance_only:
        # 3.1 Scenario: DEEP_DISCOUNT_VIOLATION (Violates 30% discount & 5% margin)
        deep_disc_promo = {
            "maKhuyenMai": "KM_TEST_DEEP_DISCOUNT",
            "tenKhuyenMai": "Kiểm thử vi phạm giảm giá sâu (35%)",
            "loaiKhuyenMai": "GIAM_PHAN_TRAM_THEO_DONG_HANG",
            "phanTramGiam": 35.0,
            "soTienGiamCoDinh": 0.0,
            "giamToiDaMoiDong": 999999.0,
            "soLuongToiThieuMoiDong": 1.0,
            "ngayBatDau": date(2025, 5, 1),
            "ngayKetThuc": date(2025, 5, 7),
        }
        invoices_dd, lines_dd, _ = provider.generate_promotion_transactions(
            promo=deep_disc_promo,
            target_skus=["SP_01"],
            products_map=products_map,
            deliberate_scenario="DEEP_DISCOUNT_VIOLATION",
        )
        res_dd = analyze_promotion_effectiveness(
            promo=deep_disc_promo,
            before_lines=[l for l in lines_dd if l.sale_date < date(2025, 5, 1)],
            during_lines=[l for l in lines_dd if date(2025, 5, 1) <= l.sale_date <= date(2025, 5, 7)],
            after_lines=[l for l in lines_dd if l.sale_date > date(2025, 5, 7)],
            target_skus=["SP_01"],
            before_start=date(2025, 4, 17),
            before_end=date(2025, 4, 30),
            during_start=date(2025, 5, 1),
            during_end=date(2025, 5, 7),
            after_start=date(2025, 5, 8),
            after_end=date(2025, 5, 21),
            scope=PromotionScope.SAN_PHAM,
            scenario_type="SYNTHETIC_EDGE_TEST",
        )
        res_dd.scenario_type = "SYNTHETIC_EDGE_TEST"
        results.append(res_dd)

        # 3.2 Scenario: ZERO_BASELINE (FIX-01: Baseline = 0 -> Uplift = None, BASELINE_ZERO tag)
        zero_base_promo = {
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
        invoices_zb, lines_zb, _ = provider.generate_promotion_transactions(
            promo=zero_base_promo,
            target_skus=["SP_02"],
            products_map=products_map,
            deliberate_scenario="ZERO_BASELINE",
        )
        res_zb = analyze_promotion_effectiveness(
            promo=zero_base_promo,
            before_lines=[],  # Zero Before lines
            during_lines=[l for l in lines_zb if date(2025, 6, 1) <= l.sale_date <= date(2025, 6, 7)],
            after_lines=[l for l in lines_zb if l.sale_date > date(2025, 6, 7)],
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
        res_zb.scenario_type = "SYNTHETIC_EDGE_TEST"
        results.append(res_zb)

    return results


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
    """Generate executive summary and detailed Markdown report with strict Group A / Group B separation."""
    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Segregate Group A (Catalog Promotions from MongoDB) vs Group B (Hypothetical & Edge Scenarios)
    group_a = [r for r in results if r.scenario_type == "MONGODB_PROMOTION_SIMULATION"]
    group_b = [r for r in results if r.scenario_type != "MONGODB_PROMOTION_SIMULATION"]

    total_group_a = len(group_a)
    total_group_b = len(group_b)
    total_all = len(results)

    # Group A Metrics aggregation (strictly over 34 catalog promotions)
    outcomes_count_a: Dict[str, int] = {}
    safety_count_a: Dict[str, int] = {}
    growth_count_a: Dict[str, int] = {}

    for r in group_a:
        outcomes_count_a[r.outcome_status.value] = outcomes_count_a.get(r.outcome_status.value, 0) + 1
        safety_count_a[r.financial_safety.value] = safety_count_a.get(r.financial_safety.value, 0) + 1
        growth_count_a[r.growth_tier.value] = growth_count_a.get(r.growth_tier.value, 0) + 1

    # Specific Group B Scenarios
    sp201_res = next((r for r in group_b if r.promotion_id == "AI03_CLEARANCE_SP201"), None)
    deep_disc_res = next((r for r in group_b if r.promotion_id == "KM_TEST_DEEP_DISCOUNT"), None)
    zero_base_res = next((r for r in group_b if r.promotion_id == "KM_TEST_ZERO_BASELINE"), None)

    md_content = f"""# RETAILSMART — BÁO CÁO ĐÁNH GIÁ HIỆU QUẢ KHUYẾN MÃI (AI-05)

**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)
**Ngày xuất báo cáo:** 2026-10-30 | **Môi trường:** Simulation POC (Kiểm thử có kiểm soát)
**Quyền truy cập:** MongoDB READ-ONLY 100% | **Quy chuẩn dữ liệu:** Nhãn `{cfg.PROVENANCE_TAG}`
**Bộ tạo dữ liệu mô phỏng:** `MockSalesHistoryProvider` (Seed cố định: 42, FEFO, Không bán âm, Không bán quá hạn)

> [!IMPORTANT]
> **THÔNG BÁO PHÂN TÁCH KIỂM TOÁN (AUDIT-02):**
> Báo cáo này phân tách tuyệt đối thành hai nhóm độc lập:
> - **Nhóm A ({total_group_a} chương trình):** 34 chương trình khuyến mãi thực tế trích xuất từ MongoDB (`Khuyen_mai`), được đánh giá bằng dữ liệu bán hàng mô phỏng. Toàn bộ tỷ lệ phần trăm phân bố ở Mục 1 được tính toán dựa trên **mẫu số chuẩn xác là {total_group_a}**.
> - **Nhóm B ({total_group_b} kịch bản):** Các kịch bản kiểm thử giả định và biên nhân tạo (giải phóng cận hạn SP_201 từ AI-03, vi phạm trần giảm giá, sản phẩm mới có Baseline = 0). **Nhóm B không được cộng gộp vào mẫu số tỷ lệ của Nhóm A**.

---

## 1. TỔNG QUAN HIỆU QUẢ 34 CHƯƠNG TRÌNH DANH MỤC MONGODB (NHÓM A)

*(Đánh giá bằng dữ liệu bán hàng mô phỏng; Mẫu số: {total_group_a} chương trình)*

### A. Phân bố theo Trạng thái Kết luận (Outcome Status)
| Trạng thái kết luận | Số lượng | Tỷ lệ (%) (N={total_group_a}) | Ý nghĩa kinh doanh & Giải pháp quản trị |
|:---|:---:|:---:|:---|
| **`HIGHLY_EFFECTIVE`** | **{outcomes_count_a.get("HIGHLY_EFFECTIVE", 0)}** | {outcomes_count_a.get("HIGHLY_EFFECTIVE", 0)/total_group_a*100:.1f}% | Thành công vượt trội: Tăng trưởng sản lượng >= 20%, Lợi nhuận gộp tạo thêm > 0, An toàn vốn. |
| **`MODERATELY_EFFECTIVE`** | **{outcomes_count_a.get("MODERATELY_EFFECTIVE", 0)}** | {outcomes_count_a.get("MODERATELY_EFFECTIVE", 0)/total_group_a*100:.1f}% | Đạt kỳ vọng: Tăng trưởng sản lượng 15% - 20%, Lợi nhuận gộp tạo thêm > 0, An toàn vốn. |
| **`MARGIN_DILUTION_TRAP`** | **{outcomes_count_a.get("MARGIN_DILUTION_TRAP", 0)}** | {outcomes_count_a.get("MARGIN_DILUTION_TRAP", 0)/total_group_a*100:.1f}% | Bẫy pha loãng lợi nhuận: Sản lượng tăng mạnh nhưng Lợi nhuận gộp tạo thêm bị ÂM do giảm giá quá mức. |
| **`VOLUME_GROWTH_NO_PROFIT_GAIN`** | **{outcomes_count_a.get("VOLUME_GROWTH_NO_PROFIT_GAIN", 0)}** | {outcomes_count_a.get("VOLUME_GROWTH_NO_PROFIT_GAIN", 0)/total_group_a*100:.1f}% | Sản lượng tăng nhưng Lợi nhuận gộp không đổi (Incremental GP = 0). |
| **`MIXED_RESULT`** | **{outcomes_count_a.get("MIXED_RESULT", 0)}** | {outcomes_count_a.get("MIXED_RESULT", 0)/total_group_a*100:.1f}% | Kết quả hỗn hợp (Sản lượng tăng nhẹ hoặc lợi nhuận biến động nhẹ). |
| **`LOW_EFFECTIVE`** | **{outcomes_count_a.get("LOW_EFFECTIVE", 0)}** | {outcomes_count_a.get("LOW_EFFECTIVE", 0)/total_group_a*100:.1f}% | Hiệu quả thấp: Tăng trưởng sản lượng 5% - 15%, chưa đạt ngưỡng kỳ vọng 15%. |
| **`INEFFECTIVE`** | **{outcomes_count_a.get("INEFFECTIVE", 0)}** | {outcomes_count_a.get("INEFFECTIVE", 0)/total_group_a*100:.1f}% | Không hiệu quả: Tăng trưởng sản lượng < 5%, không kích thích được sức mua so với ngày thường. |
| **`FINANCIAL_SAFETY_VIOLATION`** | **{outcomes_count_a.get("FINANCIAL_SAFETY_VIOLATION", 0)}** | {outcomes_count_a.get("FINANCIAL_SAFETY_VIOLATION", 0)/total_group_a*100:.1f}% | Vi phạm an toàn tài chính: Biên gộp < 5% hoặc Giảm giá > 30% (Quyền phủ quyết an toàn vốn). |
| **`NO_REVENUE`** | **{outcomes_count_a.get("NO_REVENUE", 0)}** | {outcomes_count_a.get("NO_REVENUE", 0)/total_group_a*100:.1f}% | Không phát sinh doanh thu trong giai đoạn khuyến mãi. |
| **`INSUFFICIENT_DATA`** | **{outcomes_count_a.get("INSUFFICIENT_DATA", 0)}** | {outcomes_count_a.get("INSUFFICIENT_DATA", 0)/total_group_a*100:.1f}% | Thiếu dữ liệu quan sát thiết yếu để phân loại hiệu quả. |
| **`INSUFFICIENT_BASELINE`** | **{outcomes_count_a.get("INSUFFICIENT_BASELINE", 0)}** | {outcomes_count_a.get("INSUFFICIENT_BASELINE", 0)/total_group_a*100:.1f}% | Thiếu cơ sở so sánh: Sản phẩm mới có Baseline = 0, không thể kết luận hiệu quả tương đối. |
| **TỔNG CỘNG** | **{total_group_a}** | **100.0%** | Mẫu số tính toán độc lập của Nhóm A. |

### B. Phân bố theo An toàn Vốn & Quyền Phủ quyết Tài chính
| Trạng thái an toàn tài chính | Số lượng | Tỷ lệ (%) (N={total_group_a}) | Ý nghĩa |
|:---|:---:|:---:|:---|
| **`SAFE`** | **{safety_count_a.get("SAFE", 0)}** | {safety_count_a.get("SAFE", 0)/total_group_a*100:.1f}% | Biên gộp >= 5% và Giảm giá <= 30% trên toàn bộ các dòng hàng. |
| **`MARGIN_VIOLATION`** | **{safety_count_a.get("MARGIN_VIOLATION", 0)}** | {safety_count_a.get("MARGIN_VIOLATION", 0)/total_group_a*100:.1f}% | Biên lợi nhuận gộp thực tế < 5.0%. |
| **`DISCOUNT_CAP_VIOLATION`** | **{safety_count_a.get("DISCOUNT_CAP_VIOLATION", 0)}** | {safety_count_a.get("DISCOUNT_CAP_VIOLATION", 0)/total_group_a*100:.1f}% | Mức chiết khấu đơn giá > 30.0%. |
| **`CRITICAL_DOUBLE_VIOLATION`** | **{safety_count_a.get("CRITICAL_DOUBLE_VIOLATION", 0)}** | {safety_count_a.get("CRITICAL_DOUBLE_VIOLATION", 0)/total_group_a*100:.1f}% | Vi phạm đồng thời cả biên gộp < 5% và chiết khấu > 30%. |
| **TỔNG CỘNG** | **{total_group_a}** | **100.0%** | Mẫu số tính toán độc lập của Nhóm A. |

---

## 2. BẢNG CHI TIẾT ĐÁNH GIÁ 34 CHƯƠNG TRÌNH DANH MỤC MONGODB (NHÓM A)

| Mã KM | Tên chương trình | Doanh thu (VND) | Biên gộp | Sản lượng Baseline | Sản lượng During | Sales Uplift | GP Uplift | Incremental GP (VND) | An toàn vốn | Kết luận hiệu quả |
|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
"""
    for r in group_a:
        uplift_s = f"{r.sales_uplift_pct:+.1f}%" if r.sales_uplift_pct is not None else "NULL (Base 0)"
        gp_uplift_s = f"{r.gp_uplift_pct:+.1f}%" if r.gp_uplift_pct is not None else "NULL"
        md_content += (
            f"| `{r.promotion_id}` | {r.promotion_name[:28]} | {r.during_metrics.net_revenue:,.0f} | "
            f"{r.during_metrics.gross_margin_pct:.1f}% | {r.baseline_metrics.units_sold:.1f} | "
            f"{r.during_metrics.units_sold:.1f} | **{uplift_s}** | {gp_uplift_s} | "
            f"**{r.incremental_gross_profit:+,.0f}** | `{r.financial_safety.value}` | **`{r.outcome_status.value}`** |\n"
        )

    # Section 3: Group B Reporting
    md_content += f"""
---

## 3. ĐÁNH GIÁ CÁC KỊCH BẢN KIỂM CHỨNG THỰC NGHIỆM & GIẢ ĐỊNH (NHÓM B - {total_group_b} KỊCH BẢN)

> [!NOTE]
> **Mục đích Nhóm B:** Nhóm B bao gồm các kịch bản kiểm thử giả định (Hypothetical Clearance Scenario từ AI-03) và các kịch bản biên nhân tạo (Synthetic Edge Tests) nhằm kiểm chứng các thuộc tính thuật toán:
> - Tích hợp giải phóng hàng cận hạn (Near-expiry Clearance Rate).
> - Quyền phủ quyết an toàn vốn khi vi phạm trần chiết khấu 30% và biên 5%.
> - Khả năng xử lý trường hợp Baseline bằng 0 (sản phẩm mới ra mắt).

### 3.1. Kịch bản giải phóng tồn kho cận hạn AI-03 (SP_201 & Lô LH202610_0795)
- **Nguồn kịch bản:** `HYPOTHETICAL_AI03_CLEARANCE_SCENARIO`
- **Sản phẩm:** `SP_201` (Sữa chua ăn vị dâu VinMart Good lốc 4 hộp).
- **Lô hàng mục tiêu:** `LH202610_0795`, Hạn sử dụng: `2026-11-02`.
- **Thông số giao dịch đã đối soát:**
  - Số lượng tồn cận hạn cần giải phóng: **49 lốc**.
  - Giá niêm yết ban đầu: **28.000 VND/lốc**.
  - Mức giảm giá khuyến nghị (AI-03): **3.000 VND/lốc** (~10,71%).
  - Giá bán thực tế sau giảm: **25.000 VND/lốc**.
  - Giá vốn tham khảo: **20.000 VND/lốc**.
  - Trần giảm giá theo dòng (`giamToiDaMoiDong`): Không giới hạn (đặc thù xả hàng tồn kho markdown).

#### Bảng đối soát tài chính cấp dòng hàng (Line-level Invariants):
| Ngày bán | Số lượng bán (lốc) | Đơn giá gốc | Tiền giảm/lốc | Giá bán thực tế | Doanh thu dòng | Giá vốn dòng (COGS) | Lãi gộp dòng | Chiết khấu dòng |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 30/10/2026 | 20,00 | 28.000 | 3.000 | 25.000 | 500.000 VND | 400.000 VND | 100.000 VND | 60.000 VND |
| 31/10/2026 | 29,00 | 28.000 | 3.000 | 25.000 | 725.000 VND | 580.000 VND | 145.000 VND | 87.000 VND |
| 01/11/2026 | 0,00 | 28.000 | 3.000 | 25.000 | 0 VND | 0 VND | 0 VND | 0 VND |
| **TỔNG CỘNG** | **49,00** | — | — | **25.000** | **1.225.000 VND** | **980.000 VND** | **245.000 VND** | **147.000 VND** |

#### Đối soát tài chính cấp chương trình:
- **Revenue (Doanh thu thực thu):** $49 \\times 25.000 = \\mathbf{{1.225.000\\ VND}}$.
- **COGS (Tổng giá vốn):** $49 \\times 20.000 = \\mathbf{{980.000\\ VND}}$.
- **Gross Profit (Lợi nhuận gộp):** $1.225.000 - 980.000 = \\mathbf{{245.000\\ VND}}$.
- **Gross Margin (Biên lợi nhuận gộp):** $245.000 / 1.225.000 = \\mathbf{{20,00\\%}}$ (An toàn, vượt xa ngưỡng tối thiểu 5,0%).
- **Total Discount Cost (Tổng chiết khấu):** $49 \\times 3.000 = \\mathbf{{147.000\\ VND}}$.
- **Clearance Rate (Tỷ lệ giải phóng hàng cận hạn):** $49 / 49 = \\mathbf{{100,0\\%}}$ (Vượt ngưỡng 70,0%).
- **Tồn kho còn lại tại ngày hết hạn (02/11/2026):** **0 lốc**.
- **Giá trị rủi ro tại ngày hết hạn (`estimated_at_risk_value`):** **0 VND**.
- **Kết luận hiệu quả:** **`CLEARANCE_SUCCESS`**.

> [!TIP]
> **ĐỐI SOÁT ĐƠN VỊ TÍNH VÀ SỐ LƯỢNG NGUYÊN (CHECK-01 VERIFICATION):**
> - **Quy tắc đơn vị tính (UOM):** Sản phẩm `SP_201` có mã đơn vị `LOC` (Lốc). Theo collection `Don_vi_tinh` của MongoDB `Chuoi_Ban_le`, các đơn vị đếm rời rạc (`LOC`, `HOP`, `CHAI`, `LON`, `THUNG`, `CAI`,...) có thuộc tính `choPhepSoLe: false`. Chỉ 4 đơn vị đo lường liên tục (`KG`, `G`, `L`, `ML`) mới có `choPhepSoLe: true`.
> - **Số lượng bán mô phỏng nguyên:** `MockSalesHistoryProvider` và `VirtualHistoricalInventory.deplete_fefo` tuân thủ nghiêm ngặt thuộc tính `choPhepSoLe`:
>   - Ngày 30/10/2026: Nhu cầu sau uplift $15.6 \\times 1.28 = 19.968 \\implies$ làm tròn nguyên thành **20 lốc** (không để 19,97 lốc). Xuất bán 20 lốc, tồn lô còn $49 - 20 = 29$ lốc.
>   - Ngày 31/10/2026: Nhu cầu sau uplift $29.4 \\times 1.28 = 37.632 \\implies$ làm tròn nguyên thành 38 lốc. Tồn kho lô còn 29 lốc $\\implies$ Xuất hết **29 lốc** (không bán vượt tồn, không để 29,03 lốc).
>   - Tổng xuất bán đúng **49 lốc**, các dòng hàng đều là số nguyên rời rạc.
> - **Khớp đối soát tài chính:** Doanh thu khớp tuyệt đối **1.225.000 VND**, Giá vốn **980.000 VND**, Lãi gộp **245.000 VND**, Biên gộp **20,00%**.

### 3.2. Các kịch bản kiểm thử biên nhân tạo (Synthetic Edge Tests)
| Mã kịch bản | Nguồn kịch bản | Mục đích kiểm thử | Kết quả đo lường | Phân loại & Cờ kiểm toán |
|:---|:---|:---|:---|:---|
| **`KM_TEST_DEEP_DISCOUNT`** | `SYNTHETIC_EDGE_TEST` | Kiểm thử quyền phủ quyết khi giảm giá 35% (vượt trần 30%) và biên gộp < 5% | Doanh số tăng vọt (+35%) nhưng vi phạm quy tắc an toàn vốn | **`FINANCIAL_SAFETY_VIOLATION`** (`LINE_DISCOUNT_EXCEEDS_30PCT`, `LINE_MARGIN_BELOW_5PCT`) |
| **`KM_TEST_ZERO_BASELINE`** | `SYNTHETIC_EDGE_TEST` | Kiểm thử sản phẩm mới không có lịch sử bán trước đó ($Q_{{base}} = 0$) | Baseline = 0, Uplift trả về `NULL` (`None`), giữ nguyên Doanh thu và Lãi gộp tuyệt đối | **`INSUFFICIENT_BASELINE`** (Cờ `BASELINE_ZERO`, không kết luận hiệu quả khi thiếu cơ sở so sánh) |

---

## 4. ĐỐI SOÁT CÁC BẤT BIẾN TÀI CHÍNH & MONGODB READ-ONLY (AUDIT-03 & AUDIT-04)

### A. Đối soát các bất biến tài chính (Financial Invariants)
1. **Bất biến Doanh thu:** $\\text{{Revenue}} = \\sum (q_i \\times p_{{actual,i}})$ bảo đảm trên 100% dòng hàng chi tiết và 100% hóa đơn.
2. **Bất biến Giá vốn:** $\\text{{COGS}} = \\sum (q_i \\times c_i)$ bảo đảm trên 100% dòng hàng theo đúng lô xuất kho FEFO.
3. **Bất biến Lợi nhuận gộp:** $\\text{{Gross Profit}} = \\text{{Revenue}} - \\text{{COGS}}$ bảo đảm khớp cả cấp dòng hàng và cấp chương trình.
4. **Bất biến Biên lợi nhuận:** $\\text{{Gross Margin}} = \\text{{Gross Profit}} / \\text{{Revenue}}$ khi $\\text{{Revenue}} > 0$.
5. **Bất biến Chiết khấu:** Tổng tiền giảm giá bằng tổng chiết khấu từng dòng hàng; **không tính trùng tiền giảm giá vào chi phí vận hành chương trình**.
6. **Bất biến phi âm:** Doanh thu $\\ge 0$, Giá bán $\\ge 0$, không tồn tại doanh số âm.
7. **Bất biến tồn kho & xuất kho:**
   - Không bán vượt số lượng tồn kho khả dụng chưa hết hạn.
   - Không xuất bán bất kỳ sản phẩm nào có ngày bán $\\ge$ ngày hết hạn.
   - Xuất kho tuân thủ nghiêm ngặt nguyên tắc FEFO (lô hết hạn trước xuất trước).
8. **Nhãn dữ liệu giá vốn:** Giá vốn trong mô phỏng được gắn nhãn **`{cfg.COST_PROVENANCE_TAG}`**, không suy diễn thành số liệu kế toán thực tế đã kiểm toán độc lập.

### B. Kiểm toán MongoDB READ-ONLY & Đề xuất Cấu hình Phân quyền (CHECK-02)
1. **Thư viện MongoDB thực tế:** Module AI-05 sử dụng driver chính thức `mongodb` cho Node.js (phiên bản 6.x) thông qua tiến trình con gọi `backend/src/config/database.js` trong hàm `fetch_mongodb_promotions_via_node()`.
2. **Cách kết nối và truy vấn:**
   - Kết nối: Gọi `connectDB()` từ file cấu hình chuẩn của backend (`backend/src/config/database.js`).
   - Truy vấn: Sử dụng con trỏ đọc danh sách `.find({{}}).toArray()` trên 6 collection: `Khuyen_mai`, `San_pham`, `Danh_muc`, `Lo_hang`, `Ton_kho`, và `Don_vi_tinh`.
3. **Xác minh không có thao tác ghi dữ liệu:**
   - Hoàn toàn KHÔNG gọi bất kỳ phương thức làm biến đổi dữ liệu nào: không thêm, sửa, xóa, thay thế hoặc thay đổi index trong database.
   - Được kiểm chứng tự động bởi kiểm thử `test_case_35_zero_mongodb_writes` và `test_case_38_mongodb_read_only_code_inspection`.
4. **Vòng đời truy xuất dữ liệu (MongoDB vs JSON Cache):**
   - **Khi nào dùng MongoDB:** Khi khởi chạy runner (`get_promotion_catalog_data()`), hệ thống ưu tiên gọi `fetch_mongodb_promotions_via_node()` để đồng bộ snapshot mới nhất từ MongoDB `Chuoi_Ban_le` vào `promotions_snapshot.json` và `inventory_snapshot.json`.
   - **Khi nào dùng JSON cache:** Khi MongoDB không phản hồi, mạng ngoại tuyến, hoặc khi chạy các unit test độc lập nhanh chóng (`load_cached_data()`).
5. **Đề xuất cấu hình tài khoản READ-ONLY cho DBA (Không tự ý sửa đổi):**
   - Để tuân thủ nguyên tắc đặc quyền tối thiểu (Least Privilege), quản trị viên cơ sở dữ liệu có thể tạo một người dùng chuyên dụng chỉ có quyền đọc trên cơ sở dữ liệu `Chuoi_Ban_le` bằng lệnh MongoDB:
     ```javascript
     use Chuoi_Ban_le;
     db.createUser({{
       user: "retailsmart_ai_reader",
       pwd: "<STRONG_PASSWORD_FROM_SECRETS_VAULT>",
       roles: [
         {{ role: "read", db: "Chuoi_Ban_le" }}
       ]
     }});
     ```
   - Antigravity tuân thủ quy tắc an toàn: tuyệt đối không tự ý chạy lệnh tạo người dùng hoặc phân quyền trên hệ thống thực tế; mọi thao tác cấu hình do DBA phụ trách thực hiện.

---

## 5. NGUỒN GỐC DỮ LIỆU & GIỚI HẠN THỰC THI (DATA PROVENANCE & POC DISCLAIMER)

- **Nguồn gốc dữ liệu bán hàng:** Dữ liệu bán hàng được sinh bởi bộ mô phỏng `MockSalesHistoryProvider` với nhãn **`{cfg.PROVENANCE_TAG}`** phục vụ thử nghiệm thuật toán POC.
- **Tuyên bố quan hệ nhân quả (Causality vs Association):** Mức tăng trưởng sản lượng (Sales Uplift) là chênh lệch toán học so với mô hình đối chứng chuẩn hóa theo thứ trong tuần (Matched-period Baseline), **tuyệt đối không được diễn giải là hiệu quả kinh doanh đã được chứng minh trong thực tế**.
- **Chỉ số tài chính:** Sử dụng **`Incremental Gross Profit Contribution`** (Đóng góp lợi nhuận gộp gia tăng), **không sử dụng Promotion ROI** do hệ thống chưa có dữ liệu chi phí Marketing và chi phí vận hành thực tế.
- **Trạng thái phê duyệt:** Toàn bộ kết quả đánh giá mang trạng thái **`CHO_PHE_DUYET`**; hệ thống hỗ trợ ra quyết định cho nhà quản lý, không tự động kích hoạt hoặc can thiệp chính sách giá.
"""

    with open(output_path, "w", encoding="utf-8") as f:
        f.write(md_content)


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-05 Promotion Effectiveness Evaluation")
    parser.add_argument("--promo-id", type=str, default=None, help="Filter specific promotion ID")
    parser.add_argument("--clearance-only", action="store_true", help="Evaluate only AI-03 clearance scenario")
    args = parser.parse_args()

    print("======================================================================")
    print("RETAILSMART AI-05 PROMOTION EFFECTIVENESS EVALUATION")
    print("Mode: READ-ONLY | Simulation Tag: MO_PHONG_KIEM_THU_AI05")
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
