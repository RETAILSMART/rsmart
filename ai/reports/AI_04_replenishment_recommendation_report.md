# RETAILSMART — BÁO CÁO GỢI Ý NHẬP HÀNG THÔNG MINH (AI-04)
**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)<br>
**Ngày đánh giá:** 2026-10-30 (ĐÁNH GIÁ THỰC TẾ (LIVE_DATE))<br>
**Thời điểm quét:** 2026-10-30 23:07:44 | **Thời gian xử lý:** 0.13 giây<br>
**Quyền truy cập:** MongoDB READ-ONLY 100% | **Phạm vi phân tích:** Toàn bộ 691 SKUs cửa hàng

---

## 1. TỔNG QUAN PHÂN CẤP ƯU TIÊN NHẬP HÀNG (691 SKUS)

| Mức độ ưu tiên | Số SKU | Tỷ lệ (%) | Ý nghĩa nghiệp vụ | Hành động khuyến nghị |
|:---|:---:|:---:|:---|:---|
| **`URGENT_REORDER`** | **294** | 42.5% | Đã hết hàng hoặc chắc chắn cạn kho trước khi hàng mới về ($Runway \le LT$). | **Tạo đơn đặt hàng khẩn cấp trong 24h.** |
| **`REORDER_NOW`** | **148** | 21.4% | Đủ bán trong Lead Time, nhưng tồn khi hàng về sẽ chạm hoặc thấp hơn Tồn an toàn ($I_{arr} \le SS$). | **Đặt hàng ngay hôm nay để hàng về gối đầu.** |
| **`REORDER_SOON`** | **202** | 29.2% | Tồn an toàn hiện tại, chạm ROP trong chu kỳ review 7 ngày tới. | **Chuẩn bị kế hoạch đợt nhập kế tiếp.** |
| **`NO_REORDER`** | **47** | 6.8% | Tồn kho dồi dào, đáp ứng an toàn trên toàn bộ chu kỳ $LT + R$. | **Duy trì theo dõi, chưa cần đặt hàng.** |
| **`OVERSTOCK_RISK`** | **0** | 0.0% | Tồn kho quá cao (Runway > 30 ngày hoặc vượt 1.5 lần mức tồn tối đa). | **Tạm dừng nhập để tránh ứ đọng vốn.** |
| **`INSUFFICIENT_DATA`** | **0** | 0.0% | Lỗi đối chiếu kho, tồn âm, hoặc thiếu nhà cung cấp hợp lệ. | **Kiểm tra dữ liệu kho và danh mục NCC.** |

> **Chỉ số kinh tế tổng hợp:**
> - **Tổng số lượng đề xuất đặt hàng:** **47,601** đơn vị sản phẩm.
> - **Tổng giá trị đơn hàng dự kiến:** **1,748,483,000 VND** (Tính theo giá vốn tham khảo).
> - **Nguyên tắc an toàn bắt buộc:** Mọi đề xuất mang trạng thái **`CHO_PHE_DUYET`**; hệ thống **tuyệt đối không tự động tạo phiếu nhập hoặc tự gửi đơn cho nhà cung cấp**.

---

## 2. DANH SÁCH SẢN PHẨM CẦN ĐẶT HÀNG NGAY (TOP ƯU TIÊN CAO NHẤT)

| Mã SKU | Tên sản phẩm | Mức ưu tiên | Tồn khả dụng | Tồn khi hàng về | Runway | Lead Time | SL Đặt | Chi phí dự kiến (VND) | NCC ứng viên |
|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `SP_476` | Sầu riêng Ri6 tươi tách  | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **98** | 11,760,000 | `NCC012` |
| `SP_565` | Bơ đậu phộng mịn Skippy  | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **160** | 10,400,000 | `NCC032` |
| `SP_470` | Nho xanh không hạt Mỹ Vi | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **101** | 9,595,000 | `NCC015` |
| `SP_224` | Phi lê cá hồi tươi VinMa | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **97** | 9,215,000 | `NCC017` |
| `SP_220` | Thịt bò fillet cắt lát V | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **106** | 9,010,000 | `NCC018` |
| `SP_645` | Phô mai lát Cheddar Anch | `URGENT_REORDER` | **0** | 0 | 0.0d | 2d (ESTIMATED) | **169** | 8,788,000 | `NCC023` |
| `SP_286` | Chả lụa heo đặc biệt Vin | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **107** | 8,025,000 | `NCC006` |
| `SP_477` | Dâu tây Đà Lạt tươi VinM | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **107** | 5,885,000 | `NCC001` |
| `SP_468` | Lê Nam Phi tươi VinMart  | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **107** | 5,350,000 | `NCC013` |
| `SP_101` | Bánh tét VinMart Cook | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **102** | 5,100,000 | `NCC017` |
| `SP_98` | Tai heo ngâm dấm VinMart | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **110** | 4,950,000 | `NCC006` |
| `SP_219` | Thịt nạc dăm heo VinMart | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **103** | 4,944,000 | `NCC017` |
| `SP_475` | Bơ sáp Đắk Lắk tươi VinM | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **107** | 4,815,000 | `NCC015` |
| `SP_06` | Giò xào VinMart Cook | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **106** | 4,770,000 | `NCC006` |
| `SP_124` | Giò xào VinMart Cook | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **106** | 4,770,000 | `NCC004` |
| `SP_92` | Xúc xích xông Khói VinMa | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **109** | 4,578,000 | `NCC006` |
| `SP_218` | Thịt heo ba rọi cắt lát  | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **101** | 4,545,000 | `NCC017` |
| `SP_230` | Táo Gala nhập khẩu VinMa | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **101** | 4,545,000 | `NCC001` |
| `SP_280` | Xoài cát Hòa Lộc tươi Vi | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **101** | 4,545,000 | `NCC014` |
| `SP_287` | Chả quế thơm ngon VinMar | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **98** | 4,410,000 | `NCC004` |
| `SP_467` | Táo Gala Mỹ tươi VinMart | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **98** | 4,410,000 | `NCC014` |
| `SP_91` | Xúc xích thượng hạng Vin | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **104** | 4,160,000 | `NCC006` |
| `SP_30` | Bò kho | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **102** | 4,080,000 | `NCC004` |
| `SP_289` | Thịt heo xay nhuyễn VinM | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **97** | 4,074,000 | `NCC005` |
| `SP_469` | Cam vàng Import VinMart  | `URGENT_REORDER` | **0** | 0 | 0.0d | 3d (ESTIMATED) | **97** | 4,074,000 | `NCC014` |

---

## 3. PHÂN TÍCH QUY TRÌNH TOÁN HỌC & KIẾN TRÚC NGHIỆP VỤ

### A. Mô phỏng FEFO tồn kho dự kiến tại ngày nhận hàng ($I_{arr}$)
- Không dùng công thức gộp thiếu kiểm soát. Hệ thống chạy mô phỏng tiêu thụ dòng hàng theo nguyên tắc **FEFO (First Expired, First Out)** qua từng ngày từ $t_0$ đến $t_0 + LT$:
  - Loại trừ các lô hàng đã hết hạn hoặc sẽ hết hạn trong thời gian chờ giao hàng.
  - Khấu trừ hàng đã giữ chỗ (`soLuongDaGiuCho`) từ các lô cận hạn nhất trước, bảo đảm **không trừ trùng hai lần**.
  - Chỉ cộng các lô hàng đang chờ nhập (`soLuongDatHangChoNhap`) vào đúng ngày dự kiến giao đã xác nhận.
- Xác định chính xác lượng hàng còn lại thực tế khi xe giao hàng tới cửa hàng: $I_{arr} = I_{expected\_stock\_at\_arrival}$.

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
- Khi $Q_{raw} = 0 -> Q_{order} = 0$ (tuyệt đối không kích hoạt đặt hàng MOQ khi không có nhu cầu).
- Khi $Q_{raw} > 0$: Số lượng đặt được làm tròn lên theo bội số của `PackSize` và đạt tối thiểu `MOQ`.
- Nếu việc làm tròn đẩy lượng hàng đặt vượt quá ngưỡng Shelf-Life Guard ($> S_{capped} * 1.30$), hệ thống chuyển trạng thái sang **`REQUIRES_MANAGER_REVIEW`** thay vì tự động đề xuất số lượng không an toàn.

### E. Ca kiểm chứng thực nghiệm chi tiết: SKU SP_201 (Sữa chua ăn vị dâu VinMart Good)
- **Dữ liệu thực tế 2 lô hàng từ MongoDB:**
  - Lô `LH202610_0166`: Số lượng 42 lốc, HSD `2026-10-24`. Tại $t_0$ (`2026-10-30`) lô này **đã hết hạn** trước đó 6 ngày -> FEFO loại bỏ hoàn toàn tại $t_0$.
  - Lô `LH202610_0795`: Số lượng 49 lốc, HSD đúng trong MongoDB là **`2026-11-02`** (còn 3 ngày sử dụng tại $t_0$).
  - Tồn kho khả dụng thực tế tại $t_0$: $I_{avail} = 91 - 42 =$ **49 lốc**.
- **Bảng mô phỏng FEFO từng ngày qua Lead Time ($LT = 2$ ngày):**
  | Ngày mô phỏng | Thứ | Tồn đầu ngày | Nhu cầu ($d_t$) | Bán ($S_t$) | Hết hạn ($E_t$) | Nhận thêm | Tồn cuối ngày | Ghi chú |
  |:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
  | **2026-10-30** | Sáu | **49.0** | 14.5 | 14.5 | 0.0 | 0.0 | **34.5** | Xuất bán từ lô `LH202610_0795`. |
  | **2026-10-31** | Bảy | **34.5** | 22.5 | 22.5 | 0.0 | 0.0 | **12.0** | Cầu tăng theo hệ số cuối tuần (1.4x). |
  | **2026-11-01** | CN | **12.0** | — | — | — | — | — | **Thời điểm nhận hàng ($t_0 + LT$).** |
- **Giải trình phép tính tồn khi hàng về ($I_{arr}$):**
  $$I_{arr} = 49.0 - 14.5 - 22.5 = 12.0 	ext{ (lốc)}$$
  *(Kết quả 12.0 lốc đến từ mô phỏng ngày rời rạc chính xác của FEFO, không phải phép làm tròn xấp xỉ).*
- **Toàn bộ chuỗi công thức từ $S = 159.4444$ đến $Q_{order} = 111$:**
  - Dãy cầu 9 ngày ($LT + R = 2 + 7$): $[14.5, 22.5, 21.1, 14.1, 14.6, 10.5, 15.6, 12.9, 17.7] 	o 	ext{Tong} = 143.5$.
  - Nhu cầu trung bình ngày: $d_{avg} = 143.5 / 9 = 15.9444$ lốc/ngày.
  - $LTD = 15.9444 * 2 = 31.8889$ lốc.
  - $SS = 15.9444 * 1.0 = 15.9444$ lốc (Buffer_Days = 1.0).
  - $ROP = LTD + SS = 31.8889 + 15.9444 = 47.8333$ lốc.
  - $S = 15.9444 * (2 + 7) + 15.9444 = 159.4444$ lốc.
  - $S_{capped} = 	ext{min}(159.4444, 15.9444 * 25 * 0.75 = 298.958) = 159.4444$ lốc.
  - Vị thế tồn kho hữu dụng: $I_{effective} = I_{arr} + 	ext{(cầu đã bán trong LT)} = 12.0 + 37.0 = 49.0$ lốc.
  - $Q_{raw} = S_{capped} - I_{effective} = 159.4444 - 49.0 = 110.4444$ lốc.
  - Ràng buộc đóng gói ($PackSize = 1, MOQ = 0$): $Q_{order} = 	ext{ceil}(110.4444) =$ **111 lốc**.
- **Phân biệt 3 khái niệm tồn kho:**
  - **Tồn khả dụng hiện tại ($I_{avail} = 49.0$ lốc):** Hàng thực tế trên kệ sẵn sàng bán tại $t_0$.
  - **Tồn dự kiến khi nhận hàng ($I_{arr} = 12.0$ lốc):** Hàng còn lại sau khi trừ tiêu thụ qua Lead Time.
  - **Vị thế tồn kho (Inventory Position $IP = 49.0$ lốc):** Tồn khả dụng cộng hàng chờ nhập trừ giữ chỗ. Công thức $Q_{order} = S - IP$ tuân thủ chuẩn chuỗi cung ứng quốc tế.
- **Cảnh báo nguồn gốc & Giới hạn thử nghiệm:** Lượng nhập **111 lốc** là kết quả mô phỏng POC theo nhu cầu nhân tạo `MO_PHONG_KIEM_THU_AI04`, **tuyệt đối không phải lượng nhập tối ưu đã được kiểm chứng từ dữ liệu bán hàng thực tế**.

---

## 4. NGUỒN GỐC DỮ LIỆU & GIỚI HẠN THỰC THI (DATA PROVENANCE)

- **Nguồn gốc dữ liệu nhu cầu:** Sử dụng `MockReplenishmentDemandProvider` gắn nhãn **`MO_PHONG_KIEM_THU_AI04`** phục vụ kiểm thử thuật toán và quy tắc nghiệp vụ. **Tuyệt đối không sử dụng mô hình Kaggle Ecuador của AI-01**.
- **Thời gian giao hàng (Lead Time):** Lấy theo định mức danh mục tham khảo và gắn nhãn **`ESTIMATED`**.
- **Nhà cung cấp:** Được xác định tự động từ lịch sử các lô hàng nhập gần đây nhất (`ngayNhap` mới nhất) của nhà cung cấp đang hoạt động kinh doanh và được gắn nhãn là **`NHA_CUNG_CAP_UNG_VIEN`** (chưa phải nhà cung cấp cam kết theo hợp đồng).
- **Mốc thời gian đánh giá:** ĐÁNH GIÁ THỰC TẾ (LIVE_DATE). Khi chạy mô phỏng mốc ngày trong quá khứ trên snapshot hiện tại, số liệu mang tính chất minh họa kịch bản, không đại diện cho sổ cái tồn kho lịch sử.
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
