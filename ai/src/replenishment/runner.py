"""AI-04 Execution Runner.

Scans all 691 SKUs from MongoDB Chuoi_Ban_le (Read-Only):
- Resolves candidate suppliers based on recent supply history.
- Simulates FEFO depletion over supplier lead times.
- Calculates LTD, Safety Stock, ROP, Order-Up-To Level, Shelf-Life Guard.
- Enforces MOQ and Pack Size constraints safely.
- Classifies 6 mutually exclusive replenishment priority ranks.
- Exports comprehensive Markdown report and CSV snapshot.
"""

import argparse
from datetime import date, datetime
from pathlib import Path
import sys
import time
from typing import Dict, List, Optional, Tuple
import pandas as pd

# Add src to sys.path
src_dir = Path(__file__).resolve().parent.parent
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import replenishment.config as cfg
from replenishment.demand_provider import (
    MockReplenishmentDemandProvider,
    ReplenishmentDemandProvider,
)
from replenishment.inventory_reader import (
    build_replenishment_contexts,
    load_raw_replenishment_data,
)
from replenishment.replenishment_engine import calculate_replenishment_recommendation
from replenishment.schemas import (
    ReplenishmentPriority,
    ReplenishmentRecommendation,
    ReplenishmentStatus,
    SKUReplenishmentContext,
)


def classify_abc_xyz(contexts, demands, quantiles, eval_date: date, sales_history=None):
    """ABC-XYZ theo hóa đơn thật (≥ 28 ngày) → theo dự báo AI-01 (khi chưa đủ hóa đơn) → chưa phân loại."""
    from replenishment.abc_xyz import classify_from_forecast, classify_from_history
    if sales_history is not None and sales_history.has_real_data:
        real_days = (sales_history.data_end - sales_history.store_start).days + 1
        if real_days >= cfg.ABC_XYZ_MIN_DAYS:
            return classify_from_history(sales_history.frame, sales_history.data_end, sales_history.eligible_skus)
    prices = {c.sku: c.selling_price for c in contexts}
    with_q = {s: m for s, m in demands.items() if m and quantiles.get(s)}
    return classify_from_forecast(with_q, quantiles, prices, eval_date)


def run_replenishment_audit(
    current_date: Optional[date] = None,
    demand_provider: Optional[ReplenishmentDemandProvider] = None,
    target_sku: Optional[str] = None,
    sales_history=None,
) -> Tuple[List[ReplenishmentRecommendation], bool]:
    """Run full replenishment audit across all store SKUs.

    S4: nguồn dự báo có P50/P90 (`get_quantiles`) → chính sách phân vị / newsvendor, α theo ABC-XYZ
    (`sales_history` = lịch sử hóa đơn thật cho phân loại; không có → phân loại theo dự báo AI-01).
    """
    today = date.today()
    eval_date = current_date or today
    is_historical = eval_date < today

    demand_provider = demand_provider or MockReplenishmentDemandProvider(seed=42)

    raw_data = load_raw_replenishment_data()
    contexts, recon_errors = build_replenishment_contexts(raw_data, evaluation_date=eval_date)
    error_sku_map = {e.split(":")[0].replace("SKU ", "").strip(): e for e in recon_errors}

    # 21-day demand forecast (covers LT + Review Period) + khoảng dự báo (S4)
    demands = {
        ctx.sku: demand_provider.get_forecast(
            sku=ctx.sku, start_date=eval_date, horizon_days=cfg.MAX_SIMULATION_DAYS, category=ctx.category,
        )
        for ctx in contexts if not target_sku or ctx.sku == target_sku
    }
    get_q = getattr(demand_provider, "get_quantiles", None)
    quantiles = {s: (get_q(s, eval_date, cfg.MAX_SIMULATION_DAYS) if get_q and d else {}) for s, d in demands.items()}
    classes = classify_abc_xyz(contexts, demands, quantiles, eval_date, sales_history) if get_q else {}

    recommendations: List[ReplenishmentRecommendation] = []

    for ctx in contexts:
        if target_sku and ctx.sku != target_sku:
            continue

        has_err = ctx.sku in error_sku_map
        err_msg = error_sku_map.get(ctx.sku, "")
        cls = classes.get(ctx.sku)
        if cls is not None:
            ctx.abc_xyz, ctx.abc_xyz_source, ctx.service_level = cls.code, cls.source, cls.service_level
        else:
            ctx.service_level = cfg.DEFAULT_SERVICE_LEVEL

        daily_demands = demands[ctx.sku]

        if not daily_demands and not has_err:
            has_err = True
            why = demand_provider.unavailable_reason(ctx.sku, eval_date) if hasattr(demand_provider, "unavailable_reason") else None
            err_msg = why or f"SKU {ctx.sku}: không có dự báo nhu cầu từ nguồn {demand_provider.get_provenance()}."

        rec = calculate_replenishment_recommendation(
            context=ctx,
            daily_demands=daily_demands,
            current_date=eval_date,
            is_historical_sim=is_historical,
            has_data_error=has_err,
            data_error_reason=err_msg,
            daily_quantiles=quantiles.get(ctx.sku) or None,
        )
        recommendations.append(rec)

    # Mức ưu tiên → lãi gộp có thể mất nếu không nhập (rủi ro × biên — chủ dự án chốt 17/11) → runway → tiền nhập
    def sort_key(r: ReplenishmentRecommendation):
        return (r.priority_rank, -r.priority_score_vnd, r.runway_days, -r.estimated_order_cost)

    recommendations.sort(key=sort_key)
    return recommendations, is_historical


def export_recommendations_to_csv(
    results: List[ReplenishmentRecommendation], filepath: Path
):
    """Export replenishment recommendations to CSV snapshot."""
    records = []
    for r in results:
        records.append({
            "maSKU": r.sku,
            "tenSanPham": r.sku_name,
            "maDanhMuc": r.category,
            "mucUuTien": r.priority.value,
            "thuTuUuTien": r.priority_rank,
            "trangThaiDeXuat": r.status.value,
            "tonKhoVatLyHienTai": f"{r.current_physical_stock:.0f}",
            "tonKhoKhaDungHienTai": f"{r.current_available_stock:.0f}",
            "tonKhoDuKienKhiHangVe": f"{r.expected_stock_at_arrival:.0f}",
            "soLuongHetHanTrongLeadTime": f"{r.expired_qty_during_lead_time:.0f}",
            "soNgayTonKhoRunway": f"{r.runway_days:.1f}" if r.runway_days < 900 else "> 30 ngày",
            "thoiGianGiaoHangLeadTime": f"{r.lead_time_days} ngày",
            "nhanLeadTime": r.lead_time_status,
            "nhuCauTrungBinhNgay": f"{r.daily_avg_demand:.1f}",
            "nhuCauTrongLeadTime_LTD": f"{r.lead_time_demand:.1f}",
            "tonKhoAnToan_SS": f"{r.safety_stock:.1f}",
            "diemDatHangLai_ROP": f"{r.reorder_point:.1f}",
            "mucTonKhoToiDa_S": f"{r.target_max_stock:.1f}",
            "tranHanDung_ShelfLifeCap": f"{r.shelf_life_cap:.1f}",
            "soLuongDeXuatNhap": f"{r.recommended_order_qty:.0f}",
            "chiPhiDuKienVND": f"{r.estimated_order_cost:,.0f} VND",
            "ngayDeXuatDatHang": r.order_date.strftime("%Y-%m-%d"),
            "ngayDuKienNhanHang": r.expected_delivery_date.strftime("%Y-%m-%d"),
            "maNhaCungCapUngVien": r.supplier_id,
            "tenNhaCungCapUngVien": r.supplier_name,
            "lyDoChonNhaCungCap": r.supplier_selection_reason,
            "lyDoDeXuat": r.reason,
            "trangThaiPheDuyet": r.approval_status,
            "nguonGocDuLieu": r.data_provenance,
            "nhanMocThoiGian": r.date_provenance,
            "nguonGiaVon": r.cost_provenance,
        })
    df = pd.DataFrame(records)
    filepath.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(filepath, index=False, encoding="utf-8")


def generate_markdown_report(
    results: List[ReplenishmentRecommendation],
    current_date: date,
    is_historical: bool,
    duration_sec: float,
) -> str:
    """Generate professional Markdown audit report for AI-04."""
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    date_label = (
        "MÔ PHỎNG MỐC QUÁ KHỨ (HISTORICAL_DATE_SIMULATION)"
        if is_historical
        else "ĐÁNH GIÁ THỰC TẾ (LIVE_DATE)"
    )

    total_skus = len(results)
    urgent = [r for r in results if r.priority == ReplenishmentPriority.URGENT_REORDER]
    reorder_now = [r for r in results if r.priority == ReplenishmentPriority.REORDER_NOW]
    reorder_soon = [r for r in results if r.priority == ReplenishmentPriority.REORDER_SOON]
    no_reorder = [r for r in results if r.priority == ReplenishmentPriority.NO_REORDER]
    overstock = [r for r in results if r.priority == ReplenishmentPriority.OVERSTOCK_RISK]
    insufficient = [r for r in results if r.priority == ReplenishmentPriority.INSUFFICIENT_DATA]

    total_order_qty = sum(r.recommended_order_qty for r in results)
    total_order_cost = sum(r.estimated_order_cost for r in results)

    # Top critical SKUs table (Top 25 needing urgent / immediate reorder)
    critical_skus = (urgent + reorder_now)[:25]
    table_rows = []
    for r in critical_skus:
        lead_str = f"{r.lead_time_days}d ({r.lead_time_status})"
        runway_str = f"{r.runway_days:.1f}d" if r.runway_days < 900 else "> 30d"
        table_rows.append(
            f"| `{r.sku}` | {r.sku_name[:24]} | `{r.priority.value}` | **{r.current_available_stock:.0f}** | "
            f"{r.expected_stock_at_arrival:.0f} | {runway_str} | {lead_str} | **{r.recommended_order_qty:.0f}** | "
            f"{r.estimated_order_cost:,.0f} | `{r.supplier_id}` |"
        )
    critical_table = (
        "\n".join(table_rows)
        if table_rows
        else "| Không có sản phẩm nào thuộc diện đặt hàng khẩn cấp | | | | | | | | | |"
    )

    report = f"""# RETAILSMART — BÁO CÁO GỢI Ý NHẬP HÀNG THÔNG MINH (AI-04)
**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)<br>
**Ngày đánh giá:** {current_date.strftime('%Y-%m-%d')} ({date_label})<br>
**Thời điểm quét:** {now_str} | **Thời gian xử lý:** {duration_sec:.2f} giây<br>
**Quyền truy cập:** MongoDB READ-ONLY 100% | **Phạm vi phân tích:** Toàn bộ {total_skus} SKUs cửa hàng

---

## 1. TỔNG QUAN PHÂN CẤP ƯU TIÊN NHẬP HÀNG ({total_skus} SKUS)

| Mức độ ưu tiên | Số SKU | Tỷ lệ (%) | Ý nghĩa nghiệp vụ | Hành động khuyến nghị |
|:---|:---:|:---:|:---|:---|
| **`URGENT_REORDER`** | **{len(urgent)}** | {(len(urgent)/total_skus*100) if total_skus > 0 else 0.0:.1f}% | Đã hết hàng hoặc chắc chắn cạn kho trước khi hàng mới về ($Runway \\le LT$). | **Tạo đơn đặt hàng khẩn cấp trong 24h.** |
| **`REORDER_NOW`** | **{len(reorder_now)}** | {(len(reorder_now)/total_skus*100) if total_skus > 0 else 0.0:.1f}% | Đủ bán trong Lead Time, nhưng tồn khi hàng về sẽ chạm hoặc thấp hơn Tồn an toàn ($I_{{arr}} \\le SS$). | **Đặt hàng ngay hôm nay để hàng về gối đầu.** |
| **`REORDER_SOON`** | **{len(reorder_soon)}** | {(len(reorder_soon)/total_skus*100) if total_skus > 0 else 0.0:.1f}% | Tồn an toàn hiện tại, chạm ROP trong chu kỳ review 7 ngày tới. | **Chuẩn bị kế hoạch đợt nhập kế tiếp.** |
| **`NO_REORDER`** | **{len(no_reorder)}** | {(len(no_reorder)/total_skus*100) if total_skus > 0 else 0.0:.1f}% | Tồn kho dồi dào, đáp ứng an toàn trên toàn bộ chu kỳ $LT + R$. | **Duy trì theo dõi, chưa cần đặt hàng.** |
| **`OVERSTOCK_RISK`** | **{len(overstock)}** | {(len(overstock)/total_skus*100) if total_skus > 0 else 0.0:.1f}% | Tồn kho quá cao (Runway > 30 ngày hoặc vượt 1.5 lần mức tồn tối đa). | **Tạm dừng nhập để tránh ứ đọng vốn.** |
| **`INSUFFICIENT_DATA`** | **{len(insufficient)}** | {(len(insufficient)/total_skus*100) if total_skus > 0 else 0.0:.1f}% | Lỗi đối chiếu kho, tồn âm, hoặc thiếu nhà cung cấp hợp lệ. | **Kiểm tra dữ liệu kho và danh mục NCC.** |

> **Chỉ số kinh tế tổng hợp:**
> - **Tổng số lượng đề xuất đặt hàng:** **{total_order_qty:,.0f}** đơn vị sản phẩm.
> - **Tổng giá trị đơn hàng dự kiến:** **{total_order_cost:,.0f} VND** (Tính theo giá vốn tham khảo).
> - **Nguyên tắc an toàn bắt buộc:** Mọi đề xuất mang trạng thái **`CHO_PHE_DUYET`**; hệ thống **tuyệt đối không tự động tạo phiếu nhập hoặc tự gửi đơn cho nhà cung cấp**.

---

## 2. DANH SÁCH SẢN PHẨM CẦN ĐẶT HÀNG NGAY (TOP ƯU TIÊN CAO NHẤT)

| Mã SKU | Tên sản phẩm | Mức ưu tiên | Tồn khả dụng | Tồn khi hàng về | Runway | Lead Time | SL Đặt | Chi phí dự kiến (VND) | NCC ứng viên |
|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
{critical_table}

---

## 3. PHÂN TÍCH QUY TRÌNH TOÁN HỌC & KIẾN TRÚC NGHIỆP VỤ

### A. Mô phỏng FEFO tồn kho dự kiến tại ngày nhận hàng ($I_{{arr}}$)
- Không dùng công thức gộp thiếu kiểm soát. Hệ thống chạy mô phỏng tiêu thụ dòng hàng theo nguyên tắc **FEFO (First Expired, First Out)** qua từng ngày từ $t_0$ đến $t_0 + LT$:
  - Loại trừ các lô hàng đã hết hạn hoặc sẽ hết hạn trong thời gian chờ giao hàng.
  - Khấu trừ hàng đã giữ chỗ (`soLuongDaGiuCho`) từ các lô cận hạn nhất trước, bảo đảm **không trừ trùng hai lần**.
  - Chỉ cộng các lô hàng đang chờ nhập (`soLuongDatHangChoNhap`) vào đúng ngày dự kiến giao đã xác nhận.
- Xác định chính xác lượng hàng còn lại thực tế khi xe giao hàng tới cửa hàng: $I_{{arr}} = I_{{expected\\_stock\\_at\\_arrival}}$.

### B. Công thức điểm đặt hàng lại (ROP) & Tồn kho tối đa (Order-Up-To Level)
```
Lead Time Demand (LTD) = d_avg * LT
Safety Stock (SS)      = d_avg * Buffer_Days
Reorder Point (ROP)    = LTD + SS
Target Max Stock (S)   = d_avg * (LT + Review_Period) + SS
```

### C. Bộ lọc hạn sử dụng (Shelf-Life Guard — Tránh nhập dư hàng nhanh hỏng)
```
S_capped = min(S, d_avg * Shelf_Life_Days * 0.75)
Q_raw    = max(0, S_capped - I_arr)
```
- Hệ số $0.75$ được áp dụng như một giả định thử nghiệm POC để khống chế trần nhập hàng cho các sản phẩm nhanh hỏng (sữa, bánh mì tươi), bảo đảm cửa hàng không đặt lượng hàng vượt quá sức tiêu thụ trong vòng đời sản phẩm.

### D. Ràng buộc MOQ & Quy cách đóng gói (Pack Size)
- Khi $Q_{{raw}} = 0 -> Q_{{order}} = 0$ (tuyệt đối không kích hoạt đặt hàng MOQ khi không có nhu cầu).
- Khi $Q_{{raw}} > 0$: Số lượng đặt được làm tròn lên theo bội số của `PackSize` và đạt tối thiểu `MOQ`.
- Nếu việc làm tròn đẩy lượng hàng đặt vượt quá ngưỡng Shelf-Life Guard ($> S_{{capped}} * 1.30$), hệ thống chuyển trạng thái sang **`REQUIRES_MANAGER_REVIEW`** thay vì tự động đề xuất số lượng không an toàn.

### E. Ca kiểm chứng thực nghiệm chi tiết: SKU SP_201 (Sữa chua ăn vị dâu VinMart Good)
- **Dữ liệu thực tế 2 lô hàng từ MongoDB:**
  - Lô `LH202610_0166`: Số lượng 42 lốc, HSD `2026-10-24`. Tại $t_0$ (`2026-10-30`) lô này **đã hết hạn** trước đó 6 ngày -> FEFO loại bỏ hoàn toàn tại $t_0$.
  - Lô `LH202610_0795`: Số lượng 49 lốc, HSD đúng trong MongoDB là **`2026-11-02`** (còn 3 ngày sử dụng tại $t_0$).
  - Tồn kho khả dụng thực tế tại $t_0$: $I_{{avail}} = 91 - 42 =$ **49 lốc**.
- **Bảng mô phỏng FEFO từng ngày qua Lead Time ($LT = 2$ ngày):**
  | Ngày mô phỏng | Thứ | Tồn đầu ngày | Nhu cầu ($d_t$) | Bán ($S_t$) | Hết hạn ($E_t$) | Nhận thêm | Tồn cuối ngày | Ghi chú |
  |:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
  | **2026-10-30** | Sáu | **49.0** | 14.5 | 14.5 | 0.0 | 0.0 | **34.5** | Xuất bán từ lô `LH202610_0795`. |
  | **2026-10-31** | Bảy | **34.5** | 22.5 | 22.5 | 0.0 | 0.0 | **12.0** | Cầu tăng theo hệ số cuối tuần (1.4x). |
  | **2026-11-01** | CN | **12.0** | — | — | — | — | — | **Thời điểm nhận hàng ($t_0 + LT$).** |
- **Giải trình phép tính tồn khi hàng về ($I_{{arr}}$):**
  $$I_{{arr}} = 49.0 - 14.5 - 22.5 = 12.0 \text{{ (lốc)}}$$
  *(Kết quả 12.0 lốc đến từ mô phỏng ngày rời rạc chính xác của FEFO, không phải phép làm tròn xấp xỉ).*
- **Toàn bộ chuỗi công thức từ $S = 159.4444$ đến $Q_{{order}} = 111$:**
  - Dãy cầu 9 ngày ($LT + R = 2 + 7$): $[14.5, 22.5, 21.1, 14.1, 14.6, 10.5, 15.6, 12.9, 17.7] \to \text{{Tong}} = 143.5$.
  - Nhu cầu trung bình ngày: $d_{{avg}} = 143.5 / 9 = 15.9444$ lốc/ngày.
  - $LTD = 15.9444 * 2 = 31.8889$ lốc.
  - $SS = 15.9444 * 1.0 = 15.9444$ lốc (Buffer_Days = 1.0).
  - $ROP = LTD + SS = 31.8889 + 15.9444 = 47.8333$ lốc.
  - $S = 15.9444 * (2 + 7) + 15.9444 = 159.4444$ lốc.
  - $S_{{capped}} = \text{{min}}(159.4444, 15.9444 * 25 * 0.75 = 298.958) = 159.4444$ lốc.
  - Vị thế tồn kho hữu dụng: $I_{{effective}} = I_{{arr}} + \text{{(cầu đã bán trong LT)}} = 12.0 + 37.0 = 49.0$ lốc.
  - $Q_{{raw}} = S_{{capped}} - I_{{effective}} = 159.4444 - 49.0 = 110.4444$ lốc.
  - Ràng buộc đóng gói ($PackSize = 1, MOQ = 0$): $Q_{{order}} = \text{{ceil}}(110.4444) =$ **111 lốc**.
- **Phân biệt 3 khái niệm tồn kho:**
  - **Tồn khả dụng hiện tại ($I_{{avail}} = 49.0$ lốc):** Hàng thực tế trên kệ sẵn sàng bán tại $t_0$.
  - **Tồn dự kiến khi nhận hàng ($I_{{arr}} = 12.0$ lốc):** Hàng còn lại sau khi trừ tiêu thụ qua Lead Time.
  - **Vị thế tồn kho (Inventory Position $IP = 49.0$ lốc):** Tồn khả dụng cộng hàng chờ nhập trừ giữ chỗ. Công thức $Q_{{order}} = S - IP$ tuân thủ chuẩn chuỗi cung ứng quốc tế.
- **Cảnh báo nguồn gốc & Giới hạn thử nghiệm:** Lượng nhập **111 lốc** là kết quả mô phỏng POC theo nhu cầu nhân tạo `MO_PHONG_KIEM_THU_AI04`, **tuyệt đối không phải lượng nhập tối ưu đã được kiểm chứng từ dữ liệu bán hàng thực tế**.

---

## 4. NGUỒN GỐC DỮ LIỆU & GIỚI HẠN THỰC THI (DATA PROVENANCE)

- **Nguồn gốc dữ liệu nhu cầu:** Sử dụng `MockReplenishmentDemandProvider` gắn nhãn **`MO_PHONG_KIEM_THU_AI04`** phục vụ kiểm thử thuật toán và quy tắc nghiệp vụ. **Tuyệt đối không sử dụng mô hình Kaggle Ecuador của AI-01**.
- **Thời gian giao hàng (Lead Time):** Lấy theo định mức danh mục tham khảo và gắn nhãn **`ESTIMATED`**.
- **Nhà cung cấp:** Được xác định tự động từ lịch sử các lô hàng nhập gần đây nhất (`ngayNhap` mới nhất) của nhà cung cấp đang hoạt động kinh doanh và được gắn nhãn là **`NHA_CUNG_CAP_UNG_VIEN`** (chưa phải nhà cung cấp cam kết theo hợp đồng).
- **Mốc thời gian đánh giá:** {date_label}. Khi chạy mô phỏng mốc ngày trong quá khứ trên snapshot hiện tại, số liệu mang tính chất minh họa kịch bản, không đại diện cho sổ cái tồn kho lịch sử.
- **Hạn sử dụng hàng mới:** Giả định định mức theo danh mục (Category Estimate), không phải thông số nhà sản xuất thật.
- **Tính chất Shelf-Life Guard:** Hệ số 0.75 là giả định thử nghiệm POC, không đảm bảo tuyệt đối 100% tránh hết hạn.

---

## 5. HƯỚNG DẪN TÁI LẬP & KIỂM THỬ (REPRODUCIBILITY GUIDE)

```bash
# Kích hoạt môi trường ảo
source ai/.venv/bin/activate

# Chạy toàn bộ bài kiểm thử tự động của AI-04
python -m unittest ai/tests/test_ai04_replenishment.py

# Chạy phân tích gợi ý nhập hàng tại mốc ngày hiện tại
python ai/src/replenishment/runner.py

# Chạy phân tích tại mốc ngày cụ thể
python ai/src/replenishment/runner.py --date 2026-10-30
```
"""
    return report


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-04 Smart Replenishment System")
    parser.add_argument("--date", type=str, default=None, help="Evaluation date (YYYY-MM-DD)")
    parser.add_argument("--sku", type=str, default=None, help="Specific SKU to evaluate (optional)")
    args = parser.parse_args()

    start_time = time.time()
    today = date.today()
    eval_date = date.fromisoformat(args.date) if args.date else today

    print("=" * 70)
    print("RETAILSMART AI-04 SMART REPLENISHMENT RECOMMENDATION")
    print(f"Evaluation Date: {eval_date.strftime('%Y-%m-%d')} | Mode: READ-ONLY")
    print("=" * 70)

    print("\n[Step 1/3] Loading inventory contexts, resolving suppliers, and simulating FEFO lead-time depletion...")
    results, is_historical = run_replenishment_audit(current_date=eval_date, target_sku=args.sku)
    duration_sec = time.time() - start_time

    urgent_count = sum(1 for r in results if r.priority == ReplenishmentPriority.URGENT_REORDER)
    reorder_now_count = sum(1 for r in results if r.priority == ReplenishmentPriority.REORDER_NOW)
    reorder_soon_count = sum(1 for r in results if r.priority == ReplenishmentPriority.REORDER_SOON)
    no_reorder_count = sum(1 for r in results if r.priority == ReplenishmentPriority.NO_REORDER)
    overstock_count = sum(1 for r in results if r.priority == ReplenishmentPriority.OVERSTOCK_RISK)
    insufficient_count = sum(1 for r in results if r.priority == ReplenishmentPriority.INSUFFICIENT_DATA)

    total_order_qty = sum(r.recommended_order_qty for r in results)
    total_order_cost = sum(r.estimated_order_cost for r in results)

    print(f"\n[Step 2/3] Replenishment Summary across {len(results)} SKUs:")
    print(f"  - URGENT_REORDER:    {urgent_count:3d} SKUs (Priority 1 - Stockout imminent/already occurred)")
    print(f"  - REORDER_NOW:       {reorder_now_count:3d} SKUs (Priority 2 - Expected stock <= SS at arrival)")
    print(f"  - REORDER_SOON:      {reorder_soon_count:3d} SKUs (Priority 3 - Approaching ROP within review period)")
    print(f"  - NO_REORDER:        {no_reorder_count:3d} SKUs (Priority 4 - Healthy stock)")
    print(f"  - OVERSTOCK_RISK:    {overstock_count:3d} SKUs (Priority 5 - Runway > 30 days)")
    print(f"  - INSUFFICIENT_DATA: {insufficient_count:3d} SKUs (Priority 6 - Data mismatch or missing supplier)")
    print(f"\nTotal Recommended Order Quantity: {total_order_qty:,.0f} units")
    print(f"Total Estimated Order Value:    {total_order_cost:,.0f} VND")

    print("\n[Step 3/3] Exporting report and CSV snapshot...")
    csv_path = cfg.REPORTS_DIR / "replenishment_recommendations_snapshot.csv"
    export_recommendations_to_csv(results, csv_path)
    print(f"  -> Exported CSV: {csv_path}")

    report_content = generate_markdown_report(results, eval_date, is_historical, duration_sec)
    report_path = cfg.REPORTS_DIR / "AI_04_replenishment_recommendation_report.md"
    report_path.write_text(report_content, encoding="utf-8")
    print(f"  -> Exported Markdown report: {report_path}")

    print("\n" + "=" * 70)
    print(f"AI-04 REPLENISHMENT AUDIT COMPLETED IN {duration_sec:.2f} SECONDS!")
    print("=" * 70)


if __name__ == "__main__":
    main()
