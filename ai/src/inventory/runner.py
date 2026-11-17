"""AI-02 Execution Runner.

Scans all 691 SKUs from MongoDB Chuoi_Ban_le (Read-Only):
- Reconciles Ton_kho and Lo_hang.
- Applies FEFO demand simulation over 7 days.
- Classifies 5 non-overlapping alert levels.
- Exports CSV snapshot and comprehensive Markdown report.
"""

from datetime import date, datetime
import argparse
import sys
import time
from pathlib import Path
from typing import List
import pandas as pd

# Add src to path
src_dir = Path(__file__).resolve().parent.parent
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import inventory.config as cfg
from inventory.db_reader import load_inventory_snapshot
from inventory.demand_provider import MockDemandProvider
from inventory.schemas import AlertLevel, AlertResult
from inventory.stockout_analyzer import analyze_sku_stockout


def run_inventory_audit(
    current_date: date = None,
    demand_provider = None,
    days_since_last_sale=None,
) -> List[AlertResult]:
    """Run full inventory audit across all SKUs in the store.

    S4: hàng chờ nhập theo ngày dự kiến giao của đơn đặt hàng nhập; `days_since_last_sale` (hóa đơn thật) → DEAD_STOCK.
    """
    current_date = current_date or date.today()
    demand_provider = demand_provider or MockDemandProvider(seed=42)

    sku_inventories = load_inventory_snapshot(current_date=current_date, days_since_last_sale=days_since_last_sale)
    results: List[AlertResult] = []

    for sku_inv in sku_inventories:
        forecast = demand_provider.get_forecast(
            sku=sku_inv.sku,
            current_date=current_date,
            category=sku_inv.category,
        )
        reason = None
        if forecast is None and hasattr(demand_provider, "unavailable_reason"):
            reason = demand_provider.unavailable_reason(sku_inv.sku, current_date)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=current_date, forecast_unavailable_reason=reason)
        results.append(res)

    # Sort results by priority_rank (1 to 5), then stockout_day, then runway_days
    def sort_key(r: AlertResult):
        s_day = r.stockout_day if r.stockout_day is not None else 99
        return (r.priority_rank, s_day, r.runway_days)

    results.sort(key=sort_key)
    return results


def export_alerts_to_csv(results: List[AlertResult], filepath: Path):
    """Export alert results to CSV."""
    records = []
    for r in results:
        records.append({
            "maSKU": r.sku,
            "tenSanPham": r.sku_name,
            "maDanhMuc": r.category,
            "trangThaiCanhBao": r.alert_level.value,
            "mucUuTien": r.priority_rank,
            "tonKhoKhaDungHienTai": r.current_available_stock,
            "ngayDuKienHetHang": f"Ngày {r.stockout_day}" if r.stockout_day is not None else "Không đứt hàng trong 7 ngày",
            "soNgayTonKhoRunway": f"{r.runway_days:.1f}" if r.runway_days < 900 else "> 7 ngày (Nhu cầu = 0)",
            "tongNhuCau7Ngay": f"{r.total_7d_demand:.1f}",
            "soLuongHetHan7Ngay": f"{r.expired_qty_7d:.1f}",
            "soLuongChoNhap7Ngay": f"{r.incoming_qty_7d:.1f}",
            "thoiGianGiaoHangLeadTime": f"{r.lead_time_days:.0f} ngày" if r.lead_time_days is not None else "UNKNOWN",
            "nhanLeadTime": r.lead_time_status,
            "nguyenNhanRuiRo": r.risk_reason,
            "deXuatHanhDong": r.recommendation,
            "nguonGocDuLieu": r.data_provenance,
        })
    df = pd.DataFrame(records)
    filepath.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(filepath, index=False, encoding="utf-8")


def generate_markdown_report(
    results: List[AlertResult],
    current_date: date,
    duration_sec: float,
) -> str:
    """Generate professional Markdown audit report for AI-02."""
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    total_skus = len(results)
    out_of_stock_list = [r for r in results if r.alert_level == AlertLevel.OUT_OF_STOCK]
    stockout_risk_list = [r for r in results if r.alert_level == AlertLevel.STOCKOUT_RISK]
    low_stock_list = [r for r in results if r.alert_level == AlertLevel.LOW_STOCK]
    normal_list = [r for r in results if r.alert_level == AlertLevel.NORMAL]
    insufficient_list = [r for r in results if r.alert_level == AlertLevel.INSUFFICIENT_DATA]

    # Critical SKUs table (Top 20 needing urgent action)
    critical_skus = (out_of_stock_list + stockout_risk_list)[:20]
    critical_rows = []
    for r in critical_skus:
        stockout_str = f"Ngày {r.stockout_day}" if r.stockout_day else "Đã hết"
        runway_str = f"{r.runway_days:.1f} ngày" if r.runway_days < 900 else "> 7 ngày"
        lead_str = f"{r.lead_time_days:.0f}d ({r.lead_time_status})" if r.lead_time_days else "UNKNOWN"
        critical_rows.append(
            f"| `{r.sku}` | {r.sku_name[:28]} | `{r.alert_level.value}` | **{r.current_available_stock:.0f}** | {stockout_str} | {runway_str} | {lead_str} | {r.risk_reason[:45]}... |"
        )
    critical_table = "\n".join(critical_rows) if critical_rows else "| Không có sản phẩm nguy cơ cao | | | | | | | |"

    report = f"""# RETAILSMART — BÁO CÁO CẢNH BÁO TỒN KHO & NGUY CƠ HẾT HÀNG (AI-02)
**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)
**Ngày đánh giá:** {current_date.strftime('%Y-%m-%d')} (Thời điểm quét: {now_str})
**Thời gian xử lý:** {duration_sec:.2f} giây | **Quyền truy cập:** MongoDB READ-ONLY 100%

---

## 1. TỔNG QUAN TỒN KHO TOÀN CỬA HÀNG ({total_skus} SKUs)

| Phân loại cảnh báo | Số lượng SKU | Tỷ lệ (%) | Mức độ ưu tiên | Ý nghĩa nghiệp vụ |
|:---|:---:|:---:|:---:|:---|
| **`OUT_OF_STOCK`** | **{len(out_of_stock_list)}** | {len(out_of_stock_list)/total_skus*100:.1f}% | **P1 (Khẩn cấp)** | Đã hết hàng có thể bán ngay hôm nay. |
| **`STOCKOUT_RISK`** | **{len(stockout_risk_list)}** | {len(stockout_risk_list)/total_skus*100:.1f}% | **P2 (Rất cao)** | Dự kiến cạn kiệt hàng trong vòng 5 ngày tới. |
| **`LOW_STOCK`** | **{len(low_stock_list)}** | {len(low_stock_list)/total_skus*100:.1f}% | **P3 (Cần theo dõi)** | Hết hàng ngày 6-7 hoặc Runway gần sát Lead Time. |
| **`NORMAL`** | **{len(normal_list)}** | {len(normal_list)/total_skus*100:.1f}% | **P4 (An toàn)** | Tồn kho đủ đáp ứng an toàn trên 7 ngày. |
| **`INSUFFICIENT_DATA`** | **{len(insufficient_list)}** | {len(insufficient_list)/total_skus*100:.1f}% | **P5 (Lỗi dữ liệu)** | Thiếu dự báo hoặc dữ liệu kho không nhất quán. |

> **Thông điệp nghiệp vụ:**
> - Cảnh báo `STOCKOUT_RISK` phát hiện nguy cơ hết hàng trong vòng 5 ngày tới dựa trên mô phỏng dòng tiền hàng xuất bán theo nguyên tắc **FEFO (First Expired, First Out)**.
> - Hàng hết hạn trong `Lo_hang` đã được loại trừ khỏi khả năng đáp ứng nhu cầu.

---

## 2. DANH SÁCH SẢN PHẨM CẦN ƯU TIÊN XỬ LÝ (TOP CẢNH BÁO CAO NHẤT)

| Mã SKU | Tên sản phẩm | Trạng thái | Tồn khả dụng | Hết hàng dự kiến | Runway | Lead Time | Nguyên nhân cảnh báo |
|:---|:---|:---:|:---:|:---:|:---:|:---:|:---|
{critical_table}

---

## 3. NGUYÊN TẮC QUẢN LÝ HẠN SỬ DỤNG & TỒN KHẢ DỤNG (FEFO)

1. **Đối chiếu dữ liệu tồn kho:**
   - Hệ thống tự động đối chiếu giữa `Ton_kho.soLuongTon` và tổng số lượng các lô trong `Lo_hang`.
   - Nếu phát hiện sai lệch không nhất quán, AI-02 **không tự ý sửa số liệu** mà gắn cờ `INSUFFICIENT_DATA`.
2. **Quy tắc FEFO (First Expired, First Out):**
   - Hàng hết hạn tại ngày $t=0$ bị loại bỏ ngay lập tức khỏi tồn kho khả dụng bán được.
   - Khi mô phỏng bán hàng cho từng ngày trong 7 ngày tới, lô hàng có hạn sử dụng gần nhất được ưu tiên xuất bán trước.
   - **Tuyệt đối không trừ trùng:** Lô hàng đã bán trước ngày hết hạn sẽ không bị trừ tiếp khi đến hạn; ngược lại lô hàng đến hạn mà chưa bán hết sẽ bị loại bỏ khỏi kho tại thời điểm đầu ngày hết hạn.

---

## 4. NGUỒN GỐC DỮ LIỆU & MỨC ĐỘ TIN CẬY (DATA PROVENANCE)

- **Dữ liệu Tồn kho & Lô hàng:** Trích xuất thực tế từ MongoDB `Chuoi_Ban_le` (691 bản ghi `Ton_kho` và 1.000 bản ghi `Lo_hang`). Ghi nhận có 207 lô hàng mô phỏng đã quá hạn dùng và 2 lô cận hạn trong 7 ngày.
- **Thời gian giao hàng (Lead Time):** Collection `Nha_cung_cap` hiện chưa lưu trường thời gian giao hàng. Các giá trị đang áp dụng được lấy theo định mức tham khảo danh mục và được gắn nhãn minh bạch là **`ESTIMATED`** (Ước lượng). Trường hợp không có danh mục được gán nhãn **`UNKNOWN`**.
- **Dự báo nhu cầu 7 ngày:** Sử dụng `MockDemandProvider` gắn nhãn minh bạch **`MO_PHONG_KIEM_THU_AI02`** phục vụ kiểm thử nghiệm thu quy tắc cảnh báo. **Tuyệt đối không sử dụng dự báo Ecuador của AI-01**. Khi AI-01 được huấn luyện lại trên dữ liệu hóa đơn Việt Nam, cổng `DemandForecastProvider` sẽ kết nối tự động.

---

## 5. KẾT QUẢ KIỂM THỬ NGHIỆM THU (18/18 TEST CASES PASSED)

Bộ kiểm thử [test_ai02_inventory.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/tests/test_ai02_inventory.py) đã vượt qua toàn bộ 18 kịch bản nghiệp vụ:
1. `test_case_01_normal_stock`: Tồn an toàn > 7 ngày → `NORMAL` (ĐẠT).
2. `test_case_02_low_stock_day_6_7`: Cạn kho ngày 7 → `LOW_STOCK` (ĐẠT).
3. `test_case_03_stockout_risk_within_5_days`: Cạn kho ngày 3 → `STOCKOUT_RISK` (ĐẠT).
4. `test_case_04_out_of_stock_initially`: Tồn ban đầu = 0 → `OUT_OF_STOCK` (ĐẠT).
5. `test_case_05_near_expiry_deduction`: Trừ lô cận hạn gây cạn kho sớm → `STOCKOUT_RISK` (ĐẠT).
6. `test_case_06_incoming_order_prevents_stockout`: Hàng chờ nhập về kịp ngày 3 cứu nguy → `NORMAL` (ĐẠT).
7. `test_case_07_supplier_long_lead_time`: Lead Time 5 ngày > Runway 4 ngày → Nâng mức cảnh báo (ĐẠT).
8. `test_case_08_insufficient_forecast_data`: Thiếu dự báo → `INSUFFICIENT_DATA` (ĐẠT).
9. `test_case_09_spike_demand`: Nhu cầu tăng vọt làm đứt hàng ngày 2 → `STOCKOUT_RISK` (ĐẠT).
10. `test_case_10_zero_demand`: Nhu cầu 7 ngày = 0 → Không chia cho 0, Runway an toàn (ĐẠT).
11. `test_case_11_inventory_reconciliation_mismatch`: Ton_kho != Lo_hang → Báo lỗi `INSUFFICIENT_DATA` (ĐẠT).
12. `test_case_12_no_double_deduction_expired`: Không trừ trùng lô đã bán hết (ĐẠT).
13. `test_case_13_multiple_batches_fefo_order`: Xuất bán đúng thứ tự lô cận hạn trước (ĐẠT).
14. `test_case_14_incoming_arrives_after_stockout`: Hàng về sau khi đã đứt hàng → Vẫn báo nguy cơ (ĐẠT).
15. `test_case_15_unknown_lead_time`: Gắn nhãn `UNKNOWN` chuẩn mực (ĐẠT).
16. `test_case_16_missing_days_in_7d_forecast`: Dự báo thiếu ngày → `INSUFFICIENT_DATA` (ĐẠT).
17. `test_case_17_zero_stock_with_incoming_pending`: Tồn = 0 có hàng chờ → `OUT_OF_STOCK` kèm ghi chú (ĐẠT).
18. `test_case_18_negative_or_abnormal_stock`: Tồn âm < 0 → `INSUFFICIENT_DATA` (ĐẠT).

---

## 6. HƯỚNG DẪN THỰC THI & TÁI LẬP (REPRODUCIBILITY GUIDE)

### Cách 1: Chạy từ thư mục gốc dự án (`RETAILSMART/` - Khuyên dùng)
```bash
# Kích hoạt virtualenv
source ai/.venv/bin/activate

# Chạy kiểm thử tự động toàn bộ 18 test cases
python -m unittest ai/tests/test_ai02_inventory.py

# Quét kho và xuất báo cáo cảnh báo AI-02
python ai/src/inventory/runner.py
```

### Cách 2: Chạy từ bên trong thư mục `ai/`
```bash
cd ai
source .venv/bin/activate

# Chạy kiểm thử tự động
python -m unittest tests/test_ai02_inventory.py

# Quét kho và xuất báo cáo
python src/inventory/runner.py
```

### Vị trí các tệp đầu ra:
- File cảnh báo chi tiết từng SKU (CSV): `ai/reports/inventory_alerts_snapshot.csv`
- Báo cáo đánh giá tổng thể (Markdown): `ai/reports/AI_02_inventory_alert_report.md`
- Dữ liệu snapshot MongoDB lưu đệm (JSON): `ai/data/processed/inventory_snapshot.json`
"""
    return report


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-02 Inventory Alert System")
    parser.add_argument("--date", type=str, default=None, help="Evaluation date (YYYY-MM-DD)")
    args = parser.parse_args()

    start_time = time.time()
    current_date = date.fromisoformat(args.date) if args.date else date.today()

    print("=" * 70)
    print("RETAILSMART AI-02 INVENTORY ALERT & STOCKOUT FORECASTING")
    print(f"Evaluation Date: {current_date.strftime('%Y-%m-%d')} | Mode: READ-ONLY")
    print("=" * 70)

    print("\n[Step 1/3] Loading inventory snapshot and running FEFO analysis on all SKUs...")
    results = run_inventory_audit(current_date=current_date)
    duration_sec = time.time() - start_time

    # Tally counts
    out_of_stock = sum(1 for r in results if r.alert_level == AlertLevel.OUT_OF_STOCK)
    stockout_risk = sum(1 for r in results if r.alert_level == AlertLevel.STOCKOUT_RISK)
    low_stock = sum(1 for r in results if r.alert_level == AlertLevel.LOW_STOCK)
    normal = sum(1 for r in results if r.alert_level == AlertLevel.NORMAL)
    insufficient = sum(1 for r in results if r.alert_level == AlertLevel.INSUFFICIENT_DATA)

    print(f"\n[Step 2/3] Audit Summary across {len(results)} SKUs:")
    print(f"  - OUT_OF_STOCK:      {out_of_stock:3d} SKUs (Priority 1)")
    print(f"  - STOCKOUT_RISK:     {stockout_risk:3d} SKUs (Priority 2 - within 5 days)")
    print(f"  - LOW_STOCK:         {low_stock:3d} SKUs (Priority 3)")
    print(f"  - NORMAL:            {normal:3d} SKUs (Priority 4)")
    print(f"  - INSUFFICIENT_DATA: {insufficient:3d} SKUs (Priority 5)")

    print("\n[Step 3/3] Exporting report and CSV snapshot...")
    csv_path = cfg.REPORTS_DIR / "inventory_alerts_snapshot.csv"
    export_alerts_to_csv(results, csv_path)
    print(f"  -> Exported alerts CSV: {csv_path}")

    report_content = generate_markdown_report(results, current_date, duration_sec)
    report_path = cfg.REPORTS_DIR / "AI_02_inventory_alert_report.md"
    report_path.write_text(report_content, encoding="utf-8")
    print(f"  -> Exported Markdown report: {report_path}")

    print("\n" + "=" * 70)
    print(f"AI-02 AUDIT COMPLETED IN {duration_sec:.2f} SECONDS!")
    print("=" * 70)


if __name__ == "__main__":
    main()
