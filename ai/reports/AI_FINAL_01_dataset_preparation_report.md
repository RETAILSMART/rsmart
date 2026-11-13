# RETAILSMART — BÁO CÁO CHUẨN BỊ BỘ DỮ LIỆU BÁN LẺ MÔ PHỎNG THEO SKU
**Module:** AI-Final Phase 1 — Synthetic SKU Sales Dataset Preparation  
**Thời điểm thực hiện:** 2026-10-31  
**Phạm vi:** 691 SKU RETAILSMART × 608 ngày (2025-01-01 đến 2026-08-31) = 420.128 bản ghi  
**Nhãn xuất xứ (Provenance):** `SYNTHETIC_OFFLINE_FOR_STUDY`  
**Trạng thái cơ sở dữ liệu:** READ-ONLY 100% (MongoDB không bị thay đổi)

---

## 1. TỔNG QUAN VÀ MỤC TIÊU NGHIÊN CỨU

Bộ dữ liệu này được xây dựng nhằm giải quyết **khoảng trống dữ liệu cốt lõi (Core Data Gap)** của dự án RETAILSMART:
- Cơ sở dữ liệu MongoDB `Chuoi_Ban_le` hiện có 5.100 bản ghi header trong `Hoa_don`, nhưng collection `Chi_tiet_hoa_don` có **0 bản ghi** (rỗng hoàn toàn), khiến việc trích xuất chuỗi thời gian bán hàng thực tế theo từng SKU là bất khả thi.
- Bộ dữ liệu `sku_daily_sales.csv` được sinh ra hoàn toàn ngoại tuyến trên ổ đĩa cục bộ, phục vụ trực tiếp cho việc huấn luyện và kiểm thử mô hình Machine Learning dự báo nhu cầu bán lẻ 7 ngày tiếp theo (AI-Final Phase 2), thay thế mô hình ngoại lai Kaggle Ecuador.

> [!IMPORTANT]
> **Tuyên bố về độ tin cậy và nguồn gốc:**
> - Toàn bộ số lượng bán (`sales_units`) trong tập dữ liệu này là **dữ liệu mô phỏng toán học có kiểm soát** (`SYNTHETIC_OFFLINE_FOR_STUDY`).
> - Tuyệt đối không đánh đồng các quy luật nhu cầu trong tập dữ liệu này với hành vi tiêu dùng thực tế đã được kiểm chứng của khách hàng WinMart/RETAILSMART.
> - Kết quả đánh giá mô hình (WAPE, MAE) trên bộ dữ liệu này chỉ có giá trị chứng minh tính khả thi thuật toán của đồ án, không phải bằng chứng về độ chính xác vận hành ngoài đời thực.

---

## 2. DATASET SCHEMA & RÀNG BUỘC CỘT DỮ LIỆU

Bộ dữ liệu gồm đúng 12 cột chuẩn hóa, được đối chiếu chặt chẽ từ master data của hệ thống:

| Tên cột | Kiểu dữ liệu | Mô tả chi tiết & Ràng buộc nghiệp vụ | Nguồn gốc xác minh |
| :--- | :--- | :--- | :--- |
| `date` | `string` (`YYYY-MM-DD`) | Ngày bán hàng, từ `2025-01-01` đến `2026-08-31` (608 ngày liên tục). | Lịch niên giám chuẩn. |
| `sku` | `string` | Mã định danh sản phẩm (từ `SP_01` đến `SP_691`, đúng 691 SKU). | Master `San_pham` MongoDB. |
| `category_id` | `string` | Mã danh mục sản phẩm (15 danh mục cấp 1). | Master `Danh_muc` MongoDB. |
| `unit_id` | `string` | Đơn vị tính cơ sở của SKU (36 đơn vị đo lường). | Master `Don_vi_tinh` MongoDB. |
| `sales_units` | `float` / `int` | Số lượng bán ra trong ngày. **Không âm ($\ge 0$)**. Số nguyên đối với 32 DVT đếm được; số thập phân ($\le 2$ chữ số lẻ) đối với 4 DVT liên tục. | Mô phỏng thống kê (`SYNTHETIC`). |
| `price_vnd` | `integer` | Giá bán lẻ niêm yết hiện hành của SKU (VND, số nguyên). | Trường `giaBanHienTai` trong `San_pham`. |
| `is_weekend` | `integer` (`0`/`1`) | Cờ ngày cuối tuần (`1` nếu là Thứ Bảy hoặc Chủ Nhật, `0` nếu là ngày thường). | Tính toán từ lịch chuẩn. |
| `is_holiday` | `integer` (`0`/`1`) | Cờ ngày nghỉ lễ chính thức của Việt Nam (Tết Dương lịch, Tết Âm lịch, 30/4, 2/9, Giỗ Tổ). | Trích xuất từ `vietnam_holidays.csv`. |
| `temperature` | `float` | Nhiệt độ trung bình ngày tại TP. Đà Nẵng ($^\circ\text{C}$). | Trích xuất từ `danang_weather_cleaned.csv`. |
| `rainfall` | `float` | Tổng lượng mưa ngày tại TP. Đà Nẵng (mm). | Trích xuất từ `danang_weather_cleaned.csv`. |
| `on_promotion` | `integer` (`0`/`1`) | Cờ áp dụng khuyến mãi (`1` nếu SKU hoặc danh mục thuộc 34 chương trình đang kích hoạt). | Trích xuất từ `promotions_snapshot.json`. |
| `data_provenance`| `string` | Nhãn xuất xứ bắt buộc: `SYNTHETIC_OFFLINE_FOR_STUDY`. | Chuẩn hóa toàn hệ thống. |

---

## 3. THIẾT KẾ THUẬT TOÁN SINH DỮ LIỆU (GENERATOR ARCHITECTURE)

Bộ sinh [synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/src/synthetic_time_series_generator.py) được thiết kế theo các nguyên tắc thống kê hiện đại, tránh việc sử dụng công thức tuyến tính đơn giản:

```
[Master 691 SKU & 36 UOM] ---> Deterministic Hash PRNG (Seed 42)
                                       |
                                       v
                              [Phân loại Velocity ABC]
                      +----------------+---------------+----------------+
                      | Fast (25%)     | Medium (45%)  | Slow/ZIP (30%) |
                      | NegativeBinom  | NegativeBinom | Zero-Inflated  |
                      +----------------+---------------+----------------+
                                       |
                   +-------------------+-------------------+
                   |                   |                   |
                   v                   v                   v
            [Weekend Lift]      [Tet Seasonality]   [Weather Impact]
             Category-based      2025 & 2026 Wave    Hot/Rain Effects
                   |                   |                   |
                   +-------------------+-------------------+
                                       |
                                       v
                           [Promotional Modulation]
                           34 MongoDB Promo Windows
                                       |
                                       v
                           [Discrete / Decimal UOM]
                           Integer for 32 Units; 2 Decimals for KG
                                       |
                                       v
                           [Final Synthetic Time-Series]
                           420,128 records (CSV & Parquet)
```

### 3.1. Phân loại vận tốc bán lẻ (ABC Velocity Tiers)
- **Fast Mover (Nhóm tiêu dùng nhanh - ~25% SKU):** Các mặt hàng sữa tươi, bánh mì, rau củ quả, thịt tươi, nước tinh khiết. Nhu cầu phân phối theo **Negative Binomial** với mean $\mu \in [14, 32]$, độ phân tán $r \in [12, 25]$, tỷ lệ ngày không bán được cực thấp ($1\% - 4\%$).
- **Medium Mover (Nhóm hàng ổn định - ~45% SKU):** Bánh kẹo đóng gói, mì ăn liền, gia vị, dầu ăn chai nhỏ. Phân phối **Negative Binomial** với $\mu \in [4, 14]$, $r \in [4, 10]$, tỷ lệ zero sales $6\% - 20\%$.
- **Slow Mover / Intermittent (Nhóm hàng gián đoạn - ~30% SKU):** Đồ gia dụng, hóa phẩm chuyên dụng, chăm sóc cá nhân cao cấp. Phân phối **Zero-Inflated Poisson/Negative Binomial** với xác suất zero $p_{zero} \in [40\%, 72\%]$, khi phát sinh giao dịch chỉ bán $1 - 3$ đơn vị.

### 3.2. Động lực học phi tuyến & Các hiệu ứng tác động
1. **Hiệu ứng cuối tuần theo ngành hàng ($m_{dow}$):**
   - Đồ uống, bánh kẹo, thịt cá tăng mạnh vào cuối tuần ($+35\% - 55\%$).
   - Gạo, gia vị, mì ăn liền tăng nhẹ ($+8\% - 18\%$).
   - Thứ Hai có xu hướng giảm nhẹ (dip $-5\% - 12\%$).
2. **Hiệu ứng mùa vụ Tết Nguyên Đán ($m_{tet}$):**
   - Mô phỏng độc lập cho cả Tết Ất Tỵ (29/01/2025) và Tết Bính Ngọ (17/02/2026).
   - Giai đoạn cao điểm 15 ngày trước Tết: Bánh kẹo tăng vọt từ $1.5x$ lên tới $3.5x$; Đồ uống tăng tới $2.7x$; Thực phẩm tích trữ tăng $1.8x$.
   - Giai đoạn Mùng 1–3 Tết: Doanh số giảm sâu ($0.15x$) do nghỉ lễ.
   - Giai đoạn sau Tết (10 ngày): Bánh kẹo và rượu bia giảm ($0.65x$) do lượng tồn dư trong gia đình.
3. **Hiệu ứng thời tiết Đà Nẵng ($m_{weather}$):**
   - Nắng nóng gay gắt ($T \ge 32^\circ\text{C}$): Đồ uống giải khát tăng $+22\% - 45\%$; Kem/sữa chua ăn tăng $+10\% - 20\%$; Thịt/rau tươi giảm nhẹ do lo ngại bảo quản.
   - Mùa mưa bão ($Rain \ge 25\text{mm}$): Lưu lượng khách đến cửa hàng giảm chung $-15\% - 25\%$; tuy nhiên mì ăn liền và đồ hộp tăng $+15\% - 30\%$.
4. **Hiệu ứng kích cầu khuyến mãi ($m_{promo}$):**
   - SKU trong thời gian khuyến mãi hưởng mức tăng trưởng $+25\% - 65\%$.
5. **Đột biến nhu cầu bất thường ($m_{spike}$):**
   - Tần suất $0.5\%$ (khoảng 3 ngày/năm cho mỗi SKU) xuất hiện đơn hàng sỉ/tổ chức với sản lượng tăng đột biến từ $2.5x - 4.2x$.

---

## 4. BÁO CÁO CHẤT LƯỢNG VÀ THỐNG KÊ PHÂN PHỐI DỮ LIỆU

Qua kiểm toán toàn diện trên 420.128 bản ghi của [sku_daily_sales.csv](file:///Users/nguyenphanvinh/RETAILSMART/ai/data/processed/vietnam_retail/sku_daily_sales.csv):

### 4.1. Thống kê tổng hợp toàn cửa hàng
- **Tổng số bản ghi:** `420.128`
- **Số lượng SKU duy nhất:** `691` (100% SKU có mặt đầy đủ)
- **Khoảng thời gian:** `2025-01-01` đến `2026-08-31` (đúng 608 ngày liên tục)
- **Số bản ghi trùng khóa `(date, sku)`:** `0`
- **Số bản ghi có sản lượng âm:** `0`
- **Vi phạm số nguyên ở DVT đếm được:** `0` (100% số lượng bán là số nguyên)
- **Tỷ lệ ngày không có doanh số (Zero-sales ratio):** `24.65%` (Phản ánh sát thực tế bán lẻ với nhóm hàng bán chậm)
- **Sản lượng bán bình quân toàn cửa hàng:** `12.20` đơn vị/SKU/ngày (tương đương ~8.430 đơn vị/ngày cho toàn bộ 691 SKU)
- **Sản lượng bán lớn nhất trong ngày (Outlier peak):** `671.0` (đạt được tại SKU bánh kẹo trong đợt cao điểm áp Tết)
- **Mức tăng trưởng bán hàng cuối tuần (Weekend Lift):** `+34.85%`
- **Mức tăng trưởng trong giai đoạn khuyến mãi:** `+115.04%`

### 4.2. Thống kê chi tiết theo từng danh mục sản phẩm (15 Categories)

| Mã danh mục | Tên danh mục | Số bản ghi | Sản lượng TB (units/ngày) | Độ lệch chuẩn (Std) | Max Peak | Tỷ lệ Zero Sales | Nhận xét phân phối |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `DM_SUA` | Sữa & Sản phẩm từ sữa | 19.456 | **17.19** | 14.22 | 170.0 | 13% | Nhu cầu cao, đều đặn, tỷ lệ zero thấp. |
| `DM_THIT_HAI_SAN` | Thịt & Hải sản tươi | 13.376 | **16.70** | 14.57 | 168.0 | 17% | Tiêu thụ nhanh, biến động mạnh cuối tuần. |
| `DM_MON_CHE_BIEN_SAN`| Món chế biến sẵn | 12.768 | **16.45** | 13.11 | 167.0 | 11% | Tỷ lệ zero thấp nhất, tiêu dùng hàng ngày. |
| `DM_DO_UONG` | Đồ uống & Giải khát | 37.696 | **16.21** | 18.06 | 449.0 | 19% | Nhạy cảm cao với nắng hè và cuối tuần. |
| `DM_BANH_KEO` | Bánh kẹo & Snack | 89.984 | **15.79** | 18.47 | **671.0** | 19% | Đột biến cực lớn trong 2 mùa Tết. |
| `DM_MI_BUN_PHO` | Mì, bún, phở ăn liền | 12.160 | **15.20** | 14.07 | 143.0 | 18% | Nhu cầu thiết yếu, tăng khi trời mưa lớn. |
| `DM_RAU_CU_TRAI_CAY` | Rau củ & Trái cây | 31.008 | **14.66** | 13.11 | 199.7 | 17% | Chứa các SKU bán theo KG (thập phân). |
| `DM_GIA_VI` | Gia vị & Dầu ăn | 49.248 | **14.55** | 13.15 | 318.0 | 15% | Ổn định, tăng tích trữ trước Tết. |
| `DM_GAO` | Gạo & Lương thực | 7.296 | **11.93** | 11.41 | 125.0 | 15% | Đơn hàng lớn, ít biến động theo ngày. |
| `DM_THUC_PHAM_KHO` | Thực phẩm khô | 14.592 | **11.57** | 10.95 | 162.0 | 16% | Tiêu thụ đều đặn. |
| `DM_THUC_PHAM_CHE_BIEN`| TP chế biến khác | 2.432 | **6.07** | 5.71 | 50.0 | 23% | Doanh số trung bình. |
| `DM_CHAM_SOC_CA_NHAN`| Chăm sóc cá nhân | 32.832 | **5.93** | 9.27 | 159.0 | 40% | Hàng bán chậm, nhu cầu gián đoạn. |
| `DM_HOA_PHAM` | Hóa phẩm tẩy rửa | 16.416 | **5.53** | 9.96 | 193.0 | 46% | Hàng chu kỳ dài, tỷ lệ zero cao. |
| `DM_GIA_DUNG` | Đồ gia dụng | 79.648 | **5.18** | 7.24 | 182.0 | 41% | Hàng bền, bán chậm, nhiều ngày zero. |
| `DM_DO_HOP` | Đồ hộp bảo quản | 1.216 | **0.58** | 1.27 | 12.0 | **73%** | Nhu cầu gián đoạn sâu (Intermittent). |

---

## 5. KẾT QUẢ KIỂM THỬ TỰ ĐỘNG (TEST SUITE RESULTS)

Bộ kiểm thử độc lập [test_synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/tests/test_synthetic_time_series_generator.py) gồm 12 test cases đã thực thi và **PASS 100%**:

```bash
$ python -m unittest ai/tests/test_synthetic_time_series_generator.py
............
----------------------------------------------------------------------
Ran 12 tests in 0.875s

OK
```

Bảng đối soát kết quả chi tiết từng test case:

| Test ID | Tên bài kiểm thử | Mục đích kiểm tra | Kết quả | Ghi chú kỹ thuật |
| :--- | :--- | :--- | :---: | :--- |
| `test_01` | `test_sku_count` | Xác minh đủ đúng 691 SKU | **PASS** | Đúng 691 mã `SP_01` đến `SP_691`. |
| `test_02` | `test_date_range_and_count` | Xác minh chuỗi 608 ngày | **PASS** | Từ `2025-01-01` đến `2026-08-31`, 0 ngày khuyết. |
| `test_03` | `test_total_records_count` | Xác minh số lượng $691 \times 608$ | **PASS** | Đúng 420.128 dòng dữ liệu. |
| `test_04` | `test_no_duplicate_keys` | Kiểm tra tính duy nhất `(date, sku)` | **PASS** | 0 bản ghi trùng lặp. |
| `test_05` | `test_no_negative_sales` | Kiểm tra không có số lượng âm | **PASS** | 100% bản ghi có `sales_units >= 0`. |
| `test_06` | `test_discrete_uom_integer_integrity` | Số nguyên cho 32 DVT rời rạc | **PASS** | 0 trường hợp vi phạm số lẻ ở DVT đếm được. |
| `test_07` | `test_continuous_uom_decimals` | Số thập phân cho 4 DVT liên tục (KG) | **PASS** | Có phần lẻ thập phân, tối đa 2 chữ số lẻ. |
| `test_08` | `test_seed_reproducibility` | Kiểm tra tính tái lập khi chạy lại | **PASS** | Chạy 2 lần với seed 42 cho kết quả giống hệt từng byte. |
| `test_09` | `test_no_unexpected_nans` | Kiểm tra không có giá trị rỗng/NaN | **PASS** | 0 giá trị NaN trên toàn bộ 12 cột. |
| `test_10` | `test_schema_and_provenance` | Kiểm tra cấu trúc cột & provenance | **PASS** | Đủ 12 cột chuẩn; nhãn `SYNTHETIC_OFFLINE_FOR_STUDY`. |
| `test_11` | `test_weather_and_holiday_alignment`| Đối soát thời tiết & ngày lễ nguồn | **PASS** | Ghép đúng từng ngày với file Đà Nẵng & Holiday. |
| `test_12` | `test_promotions_alignment` | Đối soát cờ khuyến mãi 34 chương trình | **PASS** | Bật cờ `on_promotion=1` đúng cửa sổ ngày & phạm vi. |

### Kiểm tra toàn bộ hệ thống (Regression Test Check):
Chạy toàn bộ test suite dự án:
```bash
$ python -m unittest discover -s ai/tests
Ran 127 tests in 1.985s — OK (Tất cả 115 tests cũ + 12 tests mới đều PASS)
```

---

## 6. DANH SÁCH FILE ĐÃ TẠO VÀ THAY ĐỔI

1. [synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/src/synthetic_time_series_generator.py): Module sinh dữ liệu chuỗi thời gian ngoại tuyến tái lập.
2. [test_synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/tests/test_synthetic_time_series_generator.py): Bộ kiểm thử tự động 12 test cases.
3. `ai/data/processed/vietnam_retail/sku_daily_sales.csv`: File dữ liệu thô chuẩn hóa (35.64 MB, 420.128 dòng).
4. `ai/data/processed/vietnam_retail/sku_daily_sales.csv.gz`: File dữ liệu nén chuẩn gzip (3.17 MB).
5. [AI_FINAL_01_dataset_preparation_report.md](file:///Users/nguyenphanvinh/RETAILSMART/ai/reports/AI_FINAL_01_dataset_preparation_report.md): Báo cáo kiểm toán và chuẩn bị dữ liệu Phase 1.

---

## 7. RỦI RO, GIỚI HẠN VÀ KHUYẾN NGHỊ

1. **Giới hạn về tính phản ánh thực tế:**
   - Dữ liệu được sinh bằng mô hình xác suất kết hợp quy tắc phân phối ngành hàng, không phản ánh chính xác 100% doanh số thực tế của bất kỳ siêu thị cụ thể nào.
   - Bất kỳ kết luận nào về độ chính xác dự báo (WAPE) ở Phase 2 chỉ phản ánh khả năng của mô hình LightGBM trong việc học các quy luật chuỗi thời gian, mùa vụ và ngoại sinh trong môi trường nghiên cứu.
2. **Khuyến nghị cho Phase 2 (Direct 7-Day Forecasting):**
   - Phân chia tập dữ liệu nghiêm ngặt theo thời gian (ví dụ: Train từ `2025-01-01` đến `2026-06-30`, Validation `2026-07-01` đến `2026-07-31`, Holdout `2026-08-01` đến `2026-08-31`).
   - Tuân thủ quy tắc Min Lag $\ge 7$ ngày khi tạo đặc trưng trễ để không rò rỉ dữ liệu tương lai.
   - Chỉ sử dụng lịch ngày lễ biết trước và dự báo thời tiết cho horizon 7 ngày, không dùng thời tiết thực tế tương lai.

---

## 8. SẴN SÀNG CHO AI-FINAL PHASE 2 (READINESS ASSESSMENT)

- **Trạng thái:** **HOÀN TOÀN SẴN SÀNG (READY FOR PHASE 2)**.
- Bộ dữ liệu `sku_daily_sales.csv` đã được lưu trữ an toàn, kiểm thử toàn diện, đạt độ sạch và tính nhất quán 100%.
- Không có bất kỳ dòng code backend/frontend nào bị tác động; cơ sở dữ liệu MongoDB được bảo toàn nguyên vẹn ở chế độ READ-ONLY.

---

> **DỪNG LẠI CHỜ KIỂM TOÁN:**  
> Phase 1 đã hoàn tất thành công. Hệ thống dừng lại tại đây để Người dùng và các bên liên quan kiểm toán bộ dữ liệu trước khi chuyển sang huấn luyện mô hình LightGBM (AI-Final Phase 2). Xin vui lòng gửi chỉ thị hoặc phê duyệt tiếp theo!
