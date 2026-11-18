"""AI-03 Execution Runner.

Scans all batches from MongoDB Chuoi_Ban_le (Read-Only):
- Identifies near-expiry batches (1 to 7 days before HSD).
- Distributes SKU demand across batches using strict FEFO allocation.
- Computes max safe discount (gross margin >= 5%) and heuristic proposed discount.
- Enforces safe VND currency rounding.
- Checks active promotions and detects promotion conflicts.
- Exports comprehensive Markdown report and CSV snapshot.
"""

import argparse
from datetime import date, datetime
from pathlib import Path
import sys
import time
from typing import Dict, List, Optional, Tuple
import pandas as pd

# Add src to path
src_dir = Path(__file__).resolve().parent.parent
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import pricing.config as cfg
from pricing.db_reader import load_pricing_data
from pricing.demand_provider import MockNearExpiryDemandProvider, NearExpiryDemandProvider
from pricing.discount_engine import allocate_sku_demand_fefo, analyze_batch_discount
from pricing.schemas import DiscountRecommendation, DiscountStatus, NearExpiryBatch


LAST_RUN: Dict[str, object] = {}  # tóm tắt lượt chạy gần nhất cho export (nguồn độ co giãn, tỷ lệ bán giờ vàng)


def run_pricing_analysis(
    current_date: Optional[date] = None,
    demand_provider: Optional[NearExpiryDemandProvider] = None,
    target_sku: Optional[str] = None,
    sales_history=None,
    snapshot=None,
    elasticity_book=None,
    include_slow_moving: bool = True,
) -> Tuple[List[DiscountRecommendation], bool]:
    """Run full pricing analysis (S5): lô cận hạn 1–7 ngày + giờ vàng ngày bán cuối + tồn chậm / tồn đọng.

    Mức giảm chọn theo kỳ vọng với độ co giãn (`elasticity_book`; mặc định: đo trên hóa đơn của `sales_history` co về số
    tham khảo theo nhóm). `sales_history` = lịch sử bán từ hóa đơn thật (tồn đọng, tỷ lệ bán giờ vàng, độ co giãn).
    """
    from demand_distribution import window_moments
    from pricing.db_reader import golden_hour_share, load_product_facts, stop_selling_days
    from pricing.discount_engine import analyze_slow_moving
    from pricing.elasticity import estimate_from_invoices
    from rsmart_data import load_snapshot

    today = date.today()
    eval_date = current_date or today
    is_historical = eval_date < today

    demand_provider = demand_provider or MockNearExpiryDemandProvider(seed=42)
    snap = snapshot or load_snapshot()
    facts = load_product_facts(snap)
    book = elasticity_book or estimate_from_invoices(snap, sales_history, {k: v["level1"] for k, v in facts.items()})
    stop_days = stop_selling_days(snap)
    gh_share, gh_source = golden_hour_share(
        snap, sales_history, cfg.GOLDEN_HOUR_LEAF_CATEGORIES, int(cfg.GOLDEN_HOUR_START[:2]),
        cfg.GOLDEN_HOUR_DEMAND_SHARE, cfg.GOLDEN_HOUR_MIN_INVOICE_DAYS,
    )
    idle = sales_history.days_since_last_sale() if sales_history is not None else {}
    get_q = getattr(demand_provider, "get_quantiles", None)
    get_long = getattr(demand_provider, "get_forecast", None)

    batches, promotions_data, reserved_map = load_pricing_data(snap)

    # Group batches by SKU
    batches_by_sku: Dict[str, List[NearExpiryBatch]] = {}
    for b in batches:
        if target_sku and b.sku != target_sku:
            continue
        batches_by_sku.setdefault(b.sku, []).append(b)

    recommendations: List[DiscountRecommendation] = []
    near_skus = set()

    for sku, sku_batches in batches_by_sku.items():
        sample_b = sku_batches[0]
        category = sample_b.category
        if any(1 <= (b.expiry_date - eval_date).days <= cfg.NEAR_EXPIRY_MAX_DAYS for b in sku_batches):
            near_skus.add(sku)

        # Generate 7-day expected demand forecast for SKU
        daily_demands = demand_provider.get_7d_forecast(sku, eval_date, category=category)
        if not daily_demands:
            # No forecast -> cannot estimate sell-through; never fabricate zero demand.
            continue
        quantiles = get_q(sku, eval_date, 7) if get_q else {}

        # Allocate demand across batches using FEFO
        reserved_stock = reserved_map.get(sku, 0.0)
        allocations = allocate_sku_demand_fefo(
            batches=sku_batches,
            daily_demands=daily_demands,
            current_date=eval_date,
            total_reserved_stock=reserved_stock,
        )
        elasticity = book.for_sku(sku)
        leaf = facts.get(sku, {}).get("leaf", category)

        for b in sku_batches:
            days_left = (b.expiry_date - eval_date).days
            # Consider candidate batches in near-expiry window (1 to 7 days)
            # or batches expiring soon to record their evaluation
            if 1 <= days_left <= cfg.NEAR_EXPIRY_MAX_DAYS:
                alloc_info = allocations.get(b.batch_id, (b.quantity, 0.0, 999.0))
                window = max(0, days_left - stop_days)
                _mu, var = window_moments(daily_demands, quantiles, eval_date, window)
                newer = sum(o.quantity for o in sku_batches
                            if o.batch_id != b.batch_id and o.status == "HOAT_DONG" and o.expiry_date > b.expiry_date)
                gh = None
                if leaf in cfg.GOLDEN_HOUR_LEAF_CATEGORIES and days_left - stop_days == 1:
                    d_mu, d_var = window_moments(daily_demands, quantiles, eval_date, 1)
                    gh = {"dailyMean": d_mu, "dailyVar": d_var, "share": gh_share, "shareSource": gh_source}
                rec = analyze_batch_discount(
                    batch=b,
                    allocated_demand=alloc_info[1],
                    ipr=alloc_info[2],
                    current_date=eval_date,
                    promotions_data=promotions_data,
                    is_historical_sim=is_historical,
                    elasticity=elasticity,
                    demand_variance=var if alloc_info[1] > 0 else None,
                    newer_stock=newer,
                    golden_hour=gh,
                )
                recommendations.append(rec)

    # Tồn chậm / tồn đọng: hàng không dễ hỏng, không có lô cận hạn (đã xử lý ở trên)
    dead_candidates: List[Tuple[float, str, float, Optional[float], Optional[float]]] = []
    slow_candidates: List[Tuple[str, float, Optional[float], Optional[float]]] = []
    if include_slow_moving:
        avail: Dict[str, float] = {}
        for b in batches:
            if b.status == "HOAT_DONG" and b.expiry_date > eval_date and b.quantity > 0:
                avail[b.sku] = avail.get(b.sku, 0.0) + b.quantity
        for sku, f in facts.items():
            if target_sku and sku != target_sku:
                continue
            qty = avail.get(sku, 0.0) - f["reserved"]
            if f["perishable"] or not f["active"] or sku in near_skus or qty <= 0:
                continue
            daily = get_long(sku, eval_date, 21) if get_long else {}
            q21 = get_q(sku, eval_date, 21) if get_q else {}
            mu = var = None
            if daily:
                m, v = window_moments(daily, q21, eval_date, 21)
                mu, var = m / 21, v / 21
            dead = idle.get(sku) is not None and idle[sku] >= cfg.DEAD_STOCK_DAYS and (mu is None or mu < 0.05)
            slow = mu is not None and mu > 0 and qty / mu > cfg.SLOW_MOVING_RUNWAY_DAYS
            if dead:
                dead_candidates.append((qty * f["cost"], sku, qty, mu, var))
            elif slow:
                slow_candidates.append((sku, qty, mu, var))
        # Tồn đọng: chỉ mặt hàng giam nhiều vốn nhất (bằng chứng yếu — đề xuất THỬ); còn lại đếm vào tóm tắt
        dead_candidates.sort(key=lambda x: (-x[0], x[1]))
        kept = [c for c in dead_candidates if c[0] >= cfg.DEAD_STOCK_MIN_VALUE_VND][: cfg.DEAD_STOCK_MAX_PROPOSALS]
        LAST_RUN["dead_stock_candidates"] = len(dead_candidates)
        LAST_RUN["dead_stock_proposed"] = len(kept)
        for _v, sku, qty, mu, var in kept:
            slow_candidates.append((sku, qty, mu, var))
        for sku, qty, mu, var in slow_candidates:
            f = facts[sku]
            recommendations.append(analyze_slow_moving(
                sku=sku, sku_name=f["name"], category=f["leaf"], available_qty=qty, daily_mean=mu, daily_var=var,
                original_price=f["price"], unit_cost=f["cost"], elasticity=book.for_sku(sku), current_date=eval_date,
                promotions_data=promotions_data, days_since_last_sale=idle.get(sku), is_historical_sim=is_historical,
            ))

    # Sort results: CRITICAL > HIGH > MEDIUM > LOW > EXCLUDED, then days_until_expiry ASCENDING
    risk_weights = {"CRITICAL": 1, "HIGH": 2, "MEDIUM": 3, "LOW": 4}
    actionable = {DiscountStatus.SUGGESTED: 0}

    def sort_key(r: DiscountRecommendation):
        w = risk_weights.get(r.risk_level, 9)
        days = r.days_until_expiry if r.days_until_expiry is not None else 999
        value = r.freed_capital_vnd if r.freed_capital_vnd is not None else r.available_quantity * r.unit_cost
        return (actionable.get(r.status, 1), w, days, -value)

    recommendations.sort(key=sort_key)
    LAST_RUN.update(elasticity_book=book, golden_hour_share=gh_share, golden_hour_share_source=gh_source)
    return recommendations, is_historical


def export_recommendations_to_csv(results: List[DiscountRecommendation], filepath: Path):
    """Export discount recommendations to CSV snapshot."""
    records = []
    for r in results:
        records.append({
            "maSKU": r.sku,
            "maLoHang": r.batch_id,
            "tenSanPham": r.sku_name,
            "maDanhMuc": r.category,
            "hanSuDung": r.expiry_date.strftime("%Y-%m-%d") if r.expiry_date else "",
            "loaiDeXuat": r.record_type,
            "soNgayConLai": r.days_until_expiry,
            "soLuongTonLo": f"{r.available_quantity:.0f}",
            "nhuCauDuKienPhanBo": f"{r.allocated_demand:.1f}",
            "heSoApLucTonKho_IPR": f"{r.inventory_pressure_ratio:.2f}",
            "giaBanHienTai": f"{r.original_price:,.0f} VND",
            "giaNhapDonVi": f"{r.unit_cost:,.0f} VND",
            "mucGiamToiDaAnToan": f"{r.max_safe_discount*100:.1f}%",
            "mucGiamDeXuat": f"{r.proposed_discount*100:.1f}%",
            "giaBanSauGiam": f"{r.discounted_price:,.0f} VND",
            "bienLoiNhuanGop": f"{r.effective_gross_margin*100:.2f}%",
            "mucDoRuiRoTonDong": r.risk_level,
            "trangThaiDeXuat": r.status.value,
            "trangThaiPheDuyet": r.approval_status,
            "chuongTrinhKhuyenMaiHienHanh": r.active_promotion_info,
            "lyDoDeXuat": r.reason,
            "nguonGocDuLieu": r.data_provenance,
            "nhanMocThoiGian": r.date_provenance,
            "nguonGiaBan": r.pricing_provenance,
            "nguonGiaNhap": r.cost_provenance,
        })
    df = pd.DataFrame(records)
    filepath.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(filepath, index=False, encoding="utf-8")


def generate_markdown_report(
    results: List[DiscountRecommendation],
    current_date: date,
    is_historical: bool,
    duration_sec: float,
) -> str:
    """Generate Markdown audit report for AI-03."""
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    date_label = "MÔ PHỎNG MỐC QUÁ KHỨ (HISTORICAL_DATE_SIMULATION)" if is_historical else "ĐÁNH GIÁ THỰC TẾ (LIVE_DATE)"

    total_candidates = len(results)
    suggested = [r for r in results if r.status == DiscountStatus.SUGGESTED]
    no_discount = [r for r in results if r.status == DiscountStatus.NO_DISCOUNT_NEEDED]
    no_safe = [r for r in results if r.status == DiscountStatus.NO_SAFE_DISCOUNT]
    conflicts = [r for r in results if r.status == DiscountStatus.PROMOTION_CONFLICT]
    promo_active = [r for r in results if r.status == DiscountStatus.PROMOTION_ALREADY_ACTIVE]
    other_excluded = [r for r in results if r.status not in (
        DiscountStatus.SUGGESTED,
        DiscountStatus.NO_DISCOUNT_NEEDED,
        DiscountStatus.NO_SAFE_DISCOUNT,
        DiscountStatus.PROMOTION_CONFLICT,
        DiscountStatus.PROMOTION_ALREADY_ACTIVE,
    )]

    # Recommendation table (top batches)
    table_rows = []
    for r in results[:25]:
        table_rows.append(
            f"| `{r.sku}` | `{r.batch_id}` | {r.sku_name[:26]} | {r.expiry_date.strftime('%Y-%m-%d') + f' ({r.days_until_expiry}d)' if r.expiry_date else r.record_type} | "
            f"**{r.available_quantity:.0f}** | {r.original_price:,.0f} | **{r.proposed_discount*100:.1f}%** | "
            f"**{r.discounted_price:,.0f}** | {r.effective_gross_margin*100:.1f}% | `{r.risk_level}` | `{r.status.value}` |"
        )
    rec_table = "\n".join(table_rows) if table_rows else "| Không có lô hàng cận hạn nào trong khoảng 1-7 ngày | | | | | | | | | | |"

    report = f"""# RETAILSMART — BÁO CÁO GỢI Ý GIẢM GIÁ HÀNG CẬN HẠN (AI-03)
**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)<br>
**Ngày đánh giá:** {current_date.strftime('%Y-%m-%d')} ({date_label})<br>
**Thời điểm quét:** {now_str} | **Thời gian xử lý:** {duration_sec:.2f} giây<br>
**Quyền truy cập:** MongoDB READ-ONLY 100% | **Phạm vi phân tích:** Cấp độ `SKU × Lô hàng`

---

## 1. TỔNG QUAN KẾT QUẢ ĐÁNH GIÁ ({total_candidates} LÔ CẬN HẠN 1–7 NGÀY)

| Phân loại đề xuất | Số lượng lô | Tỷ lệ (%) | Ý nghĩa nghiệp vụ |
|:---|:---:|:---:|:---|
| **`SUGGESTED`** | **{len(suggested)}** | {(len(suggested)/total_candidates*100) if total_candidates > 0 else 0.0:.1f}% | Đề xuất mức giảm giá hợp lệ để kích cầu, giải phóng hàng tồn trước HSD. |
| **`NO_DISCOUNT_NEEDED`** | **{len(no_discount)}** | {(len(no_discount)/total_candidates*100) if total_candidates > 0 else 0.0:.1f}% | Nhu cầu dự kiến đủ tiêu thụ hết hàng (IPR ≤ 0.70); giữ nguyên giá bán. |
| **`NO_SAFE_DISCOUNT`** | **{len(no_safe)}** | {(len(no_safe)/total_candidates*100) if total_candidates > 0 else 0.0:.1f}% | Biên gộp ban đầu ≤ 5%; không thể giảm giá mà vẫn bảo đảm lãi tối thiểu. |
| **`PROMOTION_ALREADY_ACTIVE`** | **{len(promo_active)}** | {(len(promo_active)/total_candidates*100) if total_candidates > 0 else 0.0:.1f}% | Đang có khuyến mãi bao phủ hoặc vượt mức đề xuất cận hạn. |
| **`PROMOTION_CONFLICT`** | **{len(conflicts)}** | {(len(conflicts)/total_candidates*100) if total_candidates > 0 else 0.0:.1f}% | Xung đột khuyến mãi hoặc chương trình hiện hành vi phạm an toàn. |
| **Loại trừ khác** | **{len(other_excluded)}** | {(len(other_excluded)/total_candidates*100) if total_candidates > 0 else 0.0:.1f}% | Lô hỏng, tồn kho = 0, hàng ngừng kinh doanh hoặc thiếu dữ liệu. |

> **Quy tắc an toàn tài chính bắt buộc:**
> - Mọi mức giảm giá đều bị khống chế tối đa **{cfg.MAX_DISCOUNT_RATE*100:.0f}%** (`MAX_DISCOUNT_RATE`, quản lý cấu hình trong config/business-rules.json — R10-11).
> - Biên lợi nhuận gộp sau giảm giá và sau khi làm tròn giá VND luôn bảo đảm **≥ {cfg.MIN_GROSS_MARGIN*100:.2f}%** (`MIN_GROSS_MARGIN`).
> - Mọi đề xuất mang trạng thái **`CHO_PHE_DUYET`**; hệ thống **tuyệt đối không tự động thay đổi giá bán hoặc áp dụng khuyến mãi** trong cơ sở dữ liệu.

---

## 2. DANH SÁCH CHI TIẾT CÁC LÔ HÀNG ĐƯỢC ĐỀ XUẤT GIẢM GIÁ

| Mã SKU | Mã lô | Tên sản phẩm | HSD (Còn lại) | Tồn lô | Giá gốc (VND) | Mức giảm | Giá sau giảm (VND) | Biên gộp | Rủi ro | Trạng thái |
|:---|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
{rec_table}

---

## 3. PHÂN TÍCH QUY TRÌNH KỸ THUẬT VÀ TOÁN HỌC

### A. Công thức trần giảm giá an toàn vốn (`max_safe_discount`)
```
d_max_safe = min({cfg.MAX_DISCOUNT_RATE*100:.0f}%, 1 - C / ({1-cfg.MIN_GROSS_MARGIN:.2f} * P_0))
```
- Bảo đảm giá bán sau giảm $P_d = P_0 \\times (1 - d)$ luôn thỏa mãn:
```
GM = (P_d - C) / P_d >= 5.00%
```

### B. Cơ chế làm tròn giá VND an toàn
- Giá bán sau giảm được làm tròn theo bội số {cfg.PRICE_ROUNDING_UNIT} VND (R10-10), không vượt trần giảm giá đã cấu hình.
- Khi giá làm tròn candidate rơi xuống dưới ngưỡng giá an toàn tối thiểu $P_{{min\\_safe}} = C / 0.95$, thuật toán **tự động làm tròn lên (round UP)** để triệt tiêu nguy cơ vi phạm biên lợi nhuận 5%.

### C. Phân bổ nhu cầu theo FEFO (Không trừ trùng nhu cầu giữa các lô)
- Khi một SKU có nhiều lô hàng cận hạn khác nhau, nhu cầu tiêu thụ hàng ngày được phân bổ ưu tiên cho lô có HSD cận nhất trước theo nguyên tắc **FEFO (First Expired, First Out)**.
- Chỉ khi lô cận hơn được tiêu thụ hết, phần nhu cầu còn dư mới chuyển tiếp sang các lô tiếp theo. Tuyệt đối không dùng toàn bộ nhu cầu SKU để nhân bản độc lập cho từng lô.

---

## 4. NGUỒN GỐC DỮ LIỆU & GIỚI HẠN THỰC THI (DATA PROVENANCE)

- **Nguồn gốc dữ liệu nhu cầu:** Sử dụng `MockNearExpiryDemandProvider` gắn nhãn **`MO_PHONG_KIEM_THU_AI03`** phục vụ kiểm thử thuật toán và quy tắc nghiệp vụ. **Tuyệt đối không sử dụng mô hình Kaggle Ecuador của AI-01**.
- **Nguồn gốc giá bán & giá vốn:**
  - Giá bán trích xuất từ `San_pham.giaBanHienTai` (gắn nhãn `MO_PHONG_TU_FILE_GOC`).
  - Giá vốn trích xuất từ `Lo_hang.giaNhapMoiDonVi` (gắn nhãn `GIA_VON_THAM_KHAO_TU_SAN_PHAM`, chưa phải giá vốn kiểm toán thực tế).
- **Mốc thời gian đánh giá:** {date_label}. Khi chạy mô phỏng mốc ngày trong quá khứ trên snapshot hiện tại, số liệu mang tính chất minh họa kịch bản, không đại diện cho sổ cái tồn kho lịch sử.

---

## 5. HƯỚNG DẪN TÁI LẬP & KIỂM THỬ (REPRODUCIBILITY GUIDE)

```bash
# Kích hoạt môi trường ảo
source ai/.venv/bin/activate

# Chạy toàn bộ bài kiểm thử tự động của AI-03
python -m unittest ai/tests/test_ai03_pricing.py

# Chạy phân tích giảm giá tại mốc ngày hiện tại
python ai/src/pricing/runner.py

# Chạy phân tích giảm giá tại mốc ngày cụ thể (ví dụ: mốc khởi tạo cơ sở dữ liệu 2026-10-08)
python ai/src/pricing/runner.py --date 2026-10-08
```
"""
    return report


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-03 Near-Expiry Discount System")
    parser.add_argument("--date", type=str, default=None, help="Evaluation date (YYYY-MM-DD)")
    parser.add_argument("--sku", type=str, default=None, help="Specific SKU to evaluate (optional)")
    args = parser.parse_args()

    start_time = time.time()
    today = date.today()
    eval_date = date.fromisoformat(args.date) if args.date else today

    print("=" * 70)
    print("RETAILSMART AI-03 NEAR-EXPIRY DISCOUNT RECOMMENDATION")
    print(f"Evaluation Date: {eval_date.strftime('%Y-%m-%d')} | Mode: READ-ONLY")
    print("=" * 70)

    print("\n[Step 1/3] Loading batches and allocating FEFO demand across candidates...")
    results, is_historical = run_pricing_analysis(current_date=eval_date, target_sku=args.sku)
    duration_sec = time.time() - start_time

    suggested_count = sum(1 for r in results if r.status == DiscountStatus.SUGGESTED)
    no_discount_count = sum(1 for r in results if r.status == DiscountStatus.NO_DISCOUNT_NEEDED)
    no_safe_count = sum(1 for r in results if r.status == DiscountStatus.NO_SAFE_DISCOUNT)
    conflicts_count = sum(1 for r in results if r.status == DiscountStatus.PROMOTION_CONFLICT)

    print(f"\n[Step 2/3] Evaluation Summary across {len(results)} near-expiry batches (1-7 days):")
    print(f"  - SUGGESTED:               {suggested_count:3d} batches (Discount recommended)")
    print(f"  - NO_DISCOUNT_NEEDED:      {no_discount_count:3d} batches (Demand is sufficient)")
    print(f"  - NO_SAFE_DISCOUNT:        {no_safe_count:3d} batches (Margin <= 5%)")
    print(f"  - PROMOTION_CONFLICT:      {conflicts_count:3d} batches (Promotion conflict/violation)")

    print("\n[Step 3/3] Exporting report and CSV snapshot...")
    csv_path = cfg.REPORTS_DIR / "near_expiry_discounts_snapshot.csv"
    export_recommendations_to_csv(results, csv_path)
    print(f"  -> Exported CSV: {csv_path}")

    report_content = generate_markdown_report(results, eval_date, is_historical, duration_sec)
    report_path = cfg.REPORTS_DIR / "AI_03_near_expiry_discount_report.md"
    report_path.write_text(report_content, encoding="utf-8")
    print(f"  -> Exported Markdown report: {report_path}")

    print("\n" + "=" * 70)
    print(f"AI-03 ANALYSIS COMPLETED IN {duration_sec:.2f} SECONDS!")
    print("=" * 70)


if __name__ == "__main__":
    main()
