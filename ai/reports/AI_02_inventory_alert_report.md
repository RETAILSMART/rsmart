# RETAILSMART — BÁO CÁO CẢNH BÁO TỒN KHO & NGUY CƠ HẾT HÀNG (AI-02)
**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)
**Ngày đánh giá:** 2026-10-30 (Thời điểm quét: 2026-10-30 20:29:58)
**Thời gian xử lý:** 0.55 giây | **Quyền truy cập:** MongoDB READ-ONLY 100%

---

## 1. TỔNG QUAN TỒN KHO TOÀN CỬA HÀNG (691 SKUs)

| Phân loại cảnh báo | Số lượng SKU | Tỷ lệ (%) | Mức độ ưu tiên | Ý nghĩa nghiệp vụ |
|:---|:---:|:---:|:---:|:---|
| **`OUT_OF_STOCK`** | **107** | 15.5% | **P1 (Khẩn cấp)** | Đã hết hàng có thể bán ngay hôm nay. |
| **`STOCKOUT_RISK`** | **306** | 44.3% | **P2 (Rất cao)** | Dự kiến cạn kiệt hàng trong vòng 5 ngày tới. |
| **`LOW_STOCK`** | **122** | 17.7% | **P3 (Cần theo dõi)** | Hết hàng ngày 6-7 hoặc Runway gần sát Lead Time. |
| **`NORMAL`** | **156** | 22.6% | **P4 (An toàn)** | Tồn kho đủ đáp ứng an toàn trên 7 ngày. |
| **`INSUFFICIENT_DATA`** | **0** | 0.0% | **P5 (Lỗi dữ liệu)** | Thiếu dự báo hoặc dữ liệu kho không nhất quán. |

> **Thông điệp nghiệp vụ:**
> - Cảnh báo `STOCKOUT_RISK` phát hiện nguy cơ hết hàng trong vòng 5 ngày tới dựa trên mô phỏng dòng tiền hàng xuất bán theo nguyên tắc **FEFO (First Expired, First Out)**.
> - Hàng hết hạn trong `Lo_hang` đã được loại trừ khỏi khả năng đáp ứng nhu cầu.

---

## 2. DANH SÁCH SẢN PHẨM CẦN ƯU TIÊN XỬ LÝ (TOP CẢNH BÁO CAO NHẤT)

| Mã SKU | Tên sản phẩm | Trạng thái | Tồn khả dụng | Hết hàng dự kiến | Runway | Lead Time | Nguyên nhân cảnh báo |
|:---|:---|:---:|:---:|:---:|:---:|:---:|:---|
| `SP_03` | Thịt heo kho trứng VinMart C | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_05` | Đậu nhồi thịt sốt cà chua Vi | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_06` | Giò xào VinMart Cook | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_101` | Bánh tét VinMart Cook | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_106` | Nem rán VinMart Cook | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_12` | Chè đỗ đen VinMart Cook | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_124` | Giò xào VinMart Cook | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_130` | BÁNH MÌ BAGUETTE SẤY BƠ TỎI | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_135` | Bánh mỳ chà bông VinMart Coo | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_139` | Bánh mỳ croissant VinMart Co | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_140` | Bánh mì bông cúc Vinmart Coo | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_15` | Bánh Biscotte lạt | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_16` | Bánh Biscotte bơ đường | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_20` | Bánh mì sừng trâu (Croissant | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_21` | Bánh mì gối lúa mạch | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | 3d (ESTIMATED) | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_218` | Thịt heo ba rọi cắt lát VinM | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_219` | Thịt nạc dăm heo VinMart Goo | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_220` | Thịt bò fillet cắt lát VinMa | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_221` | Đùi gà công nghiệp tươi VinM | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |
| `SP_222` | Cánh gà tươi VinMart Good kh | `OUT_OF_STOCK` | **0** | Đã hết | 0.0 ngày | UNKNOWN | Đã hết hàng có thể bán ngay tại thời điểm hiệ... |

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
