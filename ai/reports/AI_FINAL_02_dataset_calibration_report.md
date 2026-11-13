# RETAILSMART — BÁO CÁO HIỆU CHỈNH VÀ XÁC THỰC CHẤT LƯỢNG DATASET
**Module:** AI-Final Phase 1.2 — Synthetic Dataset Calibration & Quality Verification  
**Phiên bản Dataset mới:** `synthetic_mini_store_v2`  
**Phiên bản Dataset cũ:** `synthetic_mini_store_v1` (Tham chiếu SHA-256: `313093fee010103ab0c96c6269cb17039672da5e38ed7bb53f89fd96a1fc5253`)  
**SHA-256 Dataset V2:** `ed2eae10b2bfe2ad2e7e548e9cb47f870d56ffa5f84b89162dff6802f6788069`  
**Thời điểm thực hiện:** 2026-10-31  
**Phạm vi:** 691 SKU RETAILSMART × 608 ngày (2025-01-01 đến 2026-08-31) = 420.128 bản ghi  
**Trạng thái cơ sở dữ liệu:** READ-ONLY 100% (MongoDB không bị thay đổi, 0 writes)

---

## 1. FILES CHANGED (DANH SÁCH FILE THAY ĐỔI)

Toàn bộ công việc hiệu chỉnh được giới hạn nghiêm ngặt trong phạm vi thư mục `ai/`, tuyệt đối không tác động vào `backend/` hay `src/`:

1. [synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/src/synthetic_time_series_generator.py): Cập nhật tham số nhu cầu cơ sở phân loại ABC, bổ sung hàm chặn tương tác phi tuyến (sublinear interaction cap & promo damper), xuất metadata kiểm toán phiên bản `synthetic_mini_store_v2`.
2. [test_synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/tests/test_synthetic_time_series_generator.py): Bổ sung 4 bài kiểm thử mới (`test_13` đến `test_16`) kiểm tra cận quy mô cửa hàng [900, 1350], kiểm tra tỷ lệ zero [45%, 55%], kiểm tra trần spike $\le 60$ đơn vị, và kiểm tra tính toàn vẹn metadata.
3. `ai/data/processed/vietnam_retail/sku_daily_sales.csv`: File dữ liệu V2 đã hiệu chỉnh (35.46 MB, 420.128 dòng).
4. `ai/data/processed/vietnam_retail/sku_daily_sales.csv.gz`: File nén gzip V2 (2.91 MB).
5. `ai/data/processed/vietnam_retail/sku_daily_sales_v1.csv.gz`: Bản lưu trữ ngoại tuyến V1 (3.17 MB) phục vụ đối chứng kiểm toán.
6. `ai/data/processed/vietnam_retail/dataset_metadata.json`: File metadata mô tả chi tiết phiên bản, hash SHA-256, tham số và chính sách data leakage.
7. [AI_FINAL_02_dataset_calibration_report.md](file:///Users/nguyenphanvinh/RETAILSMART/ai/reports/AI_FINAL_02_dataset_calibration_report.md): Báo cáo kỹ thuật chi tiết Phase 1.2.

---

## 2. GENERATOR CHANGES (CÁC THAY ĐỔI TRONG THUẬT TOÁN GENERATOR)

Dựa trên kết quả kiểm toán Phase 1.1, ba nhóm tham số cốt lõi đã được tái cấu trúc:

```
[V1: HYPERMARKET SCALE]                                        [V2: CALIBRATED MINI-STORE]
- Fast: Uniform(14, 32) units/d   =====================>       - Fast: Uniform(2.5, 6.0) units/d
- Medium: Uniform(4, 14) units/d                               - Medium: Uniform(0.6, 2.0) units/d
- Slow: Uniform(0.8, 3.5) units/d                              - Slow: Uniform(0.08, 0.45) units/d
- Multiplicative unbounded compounding                         - Organic multiplier cap: min(2.8, ...)
- Promo unconditioned multiplier                               - Promo elasticity damper
- Max SKU day spike: 671 units                                 - Total composite hard ceiling: 3.8x
- Store daily mean: 8,429 units/d                              - Max SKU day spike: 41 units (Capped)
- Store daily revenue: 451 tr VND/d                            - Store daily mean: 1,151.7 units/d
                                                               - Store daily revenue: 59.3 tr VND/d
```

### Chi tiết các khối thuật toán đã hiệu chỉnh:
1. **Hiệu chỉnh Phân loại Vận tốc ABC (ABC Velocity Tiers):**
   - *Fast Mover (~25% SKU - Sữa tươi, bánh mì, thịt, rau):* `base_mean` hiệu chỉnh từ $[14.0, 32.0]$ xuống **$[2.5, 6.0]$ units/ngày**, độ phân tán $r \in [8.0, 18.0]$, tỷ lệ zero $8\% - 18\%$.
   - *Medium Mover (~45% SKU - Bánh kẹo, mì gói, đồ uống, gia vị):* `base_mean` hiệu chỉnh từ $[4.0, 14.0]$ xuống **$[0.6, 2.0]$ units/ngày**, $r \in [2.5, 6.0]$, tỷ lệ zero $25\% - 45\%$.
   - *Slow / Intermittent (~30% SKU - Gia dụng, hóa phẩm, đồ hộp):* `base_mean` hiệu chỉnh từ $[0.8, 3.5]$ xuống **$[0.08, 0.45]$ units/ngày**, $r \in [1.0, 2.5]$, tỷ lệ zero tăng lên **$65\% - 85\%$**.
2. **Cơ chế Chặn Tương tác Hữu cơ (Organic Interaction Ceiling):**
   - Thay vì nhân dồn vô hạn $m_{dow} \times m_{season} \times m_{weather}$, mã nguồn V2 áp trần công suất phục vụ thực tế của cửa hàng mini:
     ```python
     organic_mult = m_dow * m_season * m_weather
     organic_capped = min(2.8, max(0.12, organic_mult))
     ```
3. **Cơ chế Giảm độ co giãn biên Khuyến mãi (Diminishing Marginal Promotional Elasticity):**
   - Khi nhu cầu tự nhiên của mùa vụ Tết đã tăng cao ($organic \ge 2.0$), tác động kích cầu của khuyến mãi được điều chỉnh giảm dần theo quy luật hiệu suất biên giảm dần:
     ```python
     damper = 2.0 / max(2.0, organic_capped)
     m_promo_effective = 1.0 + (m_promo_raw - 1.0) * damper
     ```
4. **Trần công suất vật lý tối đa (Hard Physical Capacity Ceiling):**
   - Giới hạn hệ số nhân tổng thể không vượt quá **$3.8x$**, ngăn chặn hoàn toàn việc phát sinh các ngoại lệ phi lý như bán 671 gói bánh kẹo trong một ngày.

---

## 3. DATASET VERSIONING (QUẢN LÝ PHIÊN BẢN VÀ METADATA)

Hệ thống thiết lập truy xuất nguồn gốc hai chiều giữa V1 và V2 thông qua file [dataset_metadata.json](file:///Users/nguyenphanvinh/RETAILSMART/ai/data/processed/vietnam_retail/dataset_metadata.json):

```json
{
  "dataset_version": "synthetic_mini_store_v2",
  "provenance_tag": "SYNTHETIC_OFFLINE_FOR_STUDY",
  "generation_timestamp": "2026-10-31T14:41:16.258937",
  "random_seed": 42,
  "v1_reference_sha256": "313093fee010103ab0c96c6269cb17039672da5e38ed7bb53f89fd96a1fc5253",
  "v2_csv_sha256": "ed2eae10b2bfe2ad2e7e548e9cb47f870d56ffa5f84b89162dff6802f6788069",
  "csv_filename": "sku_daily_sales.csv",
  "gz_filename": "sku_daily_sales.csv.gz",
  "store_scale_calibration": {
    "scale_type": "URBAN_MINI_CONVENIENCE_STORE",
    "target_daily_volume_range": "900 - 1350 units/day",
    "target_zero_sales_ratio": "45% - 55%",
    "observed_daily_mean_units": 1151.7,
    "observed_zero_sales_ratio": "53.68%",
    "observed_daily_mean_revenue_vnd": 59352363
  }
}
```

---

## 4. COMPARISON V1 VS V2 (SO SÁNH CHI TIẾT ĐỊNH LƯỢNG)

Bảng đối chiếu trực tiếp giữa tập dữ liệu Phase 1 (V1) và tập dữ liệu hiệu chỉnh Phase 1.2 (V2):

| Chỉ số thống kê | Phiên bản V1 (Phase 1) | Phiên bản V2 (Phase 1.2) | Thay đổi (%) | Đánh giá so với mục tiêu nghiên cứu |
| :--- | :---: | :---: | :---: | :--- |
| **Sản lượng bán TB cửa hàng/ngày** | **8.429,4 đơn vị/ngày** | **1.151,7 đơn vị/ngày** | **-86,3%** | **ĐẠT MỤC TIÊU** (Nằm trong dải [900, 1350]). |
| **Trung vị sản lượng/ngày (Median)** | 7.714,4 đơn vị/ngày | 1.107,7 đơn vị/ngày | -85,6% | Phân phối chuẩn hóa, ổn định quanh mức 1.100. |
| **Phân vị P90 sản lượng/ngày** | 10.251,7 đơn vị/ngày | 1.370,0 đơn vị/ngày | -86,6% | Phản ánh đúng các dịp cuối tuần bận rộn. |
| **Phân vị P95 sản lượng/ngày** | 11.328,9 đơn vị/ngày | 1.477,4 đơn vị/ngày | -87,0% | Phản ánh đúng các dịp nghỉ lễ lớn. |
| **Phân vị P99 sản lượng/ngày** | 19.316,8 đơn vị/ngày | 2.033,3 đơn vị/ngày | -89,5% | Phản ánh tuần áp Tết Nguyên Đán. |
| **Sản lượng ngày cao nhất (Max)** | **25.087,5 đơn vị/ngày** | **2.529,2 đơn vị/ngày** | **-89,9%** | Rơi vào ngày 27 tháng Chạp năm Bính Ngọ. |
| **Sản lượng ngày thấp nhất (Min)** | 1.310,6 đơn vị/ngày | 163,5 đơn vị/ngày | -87,5% | Rơi vào Mùng 1 Tết (cửa hàng đóng cửa sớm). |
| **Doanh thu trung bình/ngày** | **451,4 triệu VND/ngày** | **59,35 triệu VND/ngày** | **-86,9%** | Phù hợp doanh thu cửa hàng tiện lợi mini. |
| **Doanh thu ngày cao nhất (Max)** | 1,23 TỶ VND/ngày | 120,86 triệu VND/ngày | -90,2% | Đạt được vào ngày cao điểm mua sắm Tết. |
| **Tổng doanh thu 608 ngày** | 274,4 TỶ VND | 36,09 TỶ VND | -86,9% | Quy mô doanh số 1 cửa hàng trong 20 tháng. |
| **Sản lượng TB/SKU/ngày** | 12,20 đơn vị/SKU/ngày | 1,67 đơn vị/SKU/ngày | -86,3% | Phản ánh đúng mức tiêu thụ bán lẻ từng mặt hàng. |
| **Ngoại lệ lớn nhất của 1 SKU (Spike)**| **671,0 đơn vị/ngày** | **41,0 đơn vị/ngày** | **-93,9%** | Triệt tiêu hoàn toàn ngoại lệ phi lý. |
| **Tỷ lệ Zero Sales toàn tập** | **24,65%** | **53,68%** | **+29,03%** | **ĐẠT MỤC TIÊU** (Nằm trong dải [45%, 55%]). |
| **Mức tăng trưởng cuối tuần (Lift)** | +34,85% | +24,73% | -10,12% | Thực tế hơn với giỏ hàng mua sắm cuối tuần. |
| **Mức tăng trưởng khuyến mãi** | +115,04% | +73,92% | -41,12% | Đã loại bỏ hiện tượng nhân dồn vô lý. |

---

## 5. BUSINESS REALISM METRICS (ĐỐI CHIẾU MÔ HÌNH VẬN HÀNH THỰC TẾ)

Kiểm toán lại tính khả thi vật lý và thương mại của dataset V2 đối với một cửa hàng mini WinMart+:

1. **Khả năng phục vụ của quầy thu ngân (POS Throughput):**
   - Với mức trung bình **1.151,7 đơn vị bán/ngày**, giả định giỏ hàng trung bình 3,5 – 4,0 món:
     $$\text{Số lượt khách/ngày} = \frac{1.151,7}{3,8} \approx \mathbf{303 \text{ lượt khách/ngày}}$$
   - Trong 16 giờ mở cửa (960 phút):
     $$\text{Thông lượng thực tế} = \frac{303 \text{ khách}}{960 \text{ phút}} \approx \mathbf{1 \text{ khách hàng mỗi 3,1 phút}}$$
   - **Đánh giá:** Một nhân viên thu ngân hoàn toàn có thể xử lý thoải mái thông lượng này trong thực tế (trung bình 3 phút tính tiền cho 1 khách hàng).
2. **Quy mô Doanh thu & Chi phí:**
   - Doanh thu **59,35 triệu VND/ngày** tương đương doanh số khoảng **1,78 tỷ VND/tháng**, nằm ở phân khúc các cửa hàng tiện lợi hoạt động tốt tại các trục đường đô thị hoặc chân tòa nhà chung cư tại Đà Nẵng.
3. **Phân phối theo 15 Danh mục Sản phẩm trong V2:**

```
+-------------------------------------------------------------------------------------------------------------+
|                                    CƠ CẤU DOANH SỐ THEO DANH MỤC TRONG V2                                   |
+--------------------------+------------+-----------------+------------------+---------------+----------------+
| Mã danh mục              | Số bản ghi | Sản lượng TB/ngày| Độ lệch chuẩn    | Max Peak ngày | Tỷ lệ Zero     |
+--------------------------+------------+-----------------+------------------+---------------+----------------+
| DM_SUA (Sữa tươi, chua)  | 19.456     | 2,59 units/d    | 2,96             | 22 units      | 37%            |
| DM_THIT_HAI_SAN (Tươi)   | 13.376     | 2,46 units/d    | 2,97             | 23 units      | 40%            |
| DM_MON_CHE_BIEN_SAN      | 12.768     | 2,40 units/d    | 2,78             | 18 units      | 38%            |
| DM_MI_BUN_PHO            | 12.160     | 2,25 units/d    | 2,94             | 26 units      | 46%            |
| DM_RAU_CU_TRAI_CAY (KG)  | 31.008     | 2,23 units/d    | 2,73             | 27 units      | 38%            |
| DM_DO_UONG (Nước, bia)   | 37.696     | 2,15 units/d    | 3,06             | 32 units      | 47%            |
| DM_GIA_VI (Dầu ăn, mắm)  | 49.248     | 2,14 units/d    | 2,74             | 28 units      | 43%            |
| DM_BANH_KEO (Tết surge)  | 89.984     | 2,07 units/d    | 2,93             | 41 units      | 47%            |
| DM_THUC_PHAM_KHO         | 14.592     | 1,53 units/d    | 2,23             | 18 units      | 50%            |
| DM_GAO (Bao 5kg)         | 7.296      | 1,49 units/d    | 2,30             | 22 units      | 51%            |
| DM_HOA_PHAM (Tẩy rửa)    | 16.416     | 0,74 units/d    | 1,87             | 17 units      | 77% (Bán chậm) |
| DM_CHAM_SOC_CA_NHAN      | 32.832     | 0,71 units/d    | 1,68             | 19 units      | 74% (Bán chậm) |
| DM_THUC_PHAM_CHE_BIEN    | 2.432      | 0,64 units/d    | 1,09             | 7 units       | 65%            |
| DM_GIA_DUNG (Chảo, chổi) | 79.648     | 0,58 units/d    | 1,29             | 15 units      | 74% (Bán chậm) |
| DM_DO_HOP (Canned food)  | 1.216      | 0,04 units/d    | 0,22             | 2 units       | 96% (Cực thưa) |
+--------------------------+------------+-----------------+------------------+---------------+----------------+
```

---

## 6. DATA PROVENANCE (TÍNH NGUYÊN BẢN VÀ XUẤT XỨ DỮ LIỆU)

- **Nhãn xuất xứ trên 100% dòng dữ liệu:** `SYNTHETIC_OFFLINE_FOR_STUDY`.
- **Ranh giới an toàn cơ sở dữ liệu:**
  - Collection `Hoa_don` (5.100 bản ghi), `Chi_tiet_hoa_don` (0 bản ghi), `Ton_kho` (691 bản ghi), `Lo_hang` (1.000 bản ghi) trong MongoDB `Chuoi_Ban_le` **được bảo toàn tuyệt đối**.
  - Không có bất kỳ lệnh `insertOne`, `updateOne`, `deleteMany` hay migration nào phát sinh vào database.
- **Tính khoa học của dữ liệu:** Dataset V2 là một giả lập thống kê phục vụ nghiên cứu và kiểm thử đồ án; các kết luận từ việc huấn luyện trên dataset này là bằng chứng về khả năng xử lý thuật toán, không phải xác nhận số liệu thực tế của chuỗi siêu thị WinMart.

---

## 7. DATA QUALITY TESTS (KẾT QUẢ KIỂM THỬ TỰ ĐỘNG GENERATOR)

Bộ kiểm thử [test_synthetic_time_series_generator.py](file:///Users/nguyenphanvinh/RETAILSMART/ai/tests/test_synthetic_time_series_generator.py) được mở rộng lên **16 test cases** chuyên sâu và đạt **16/16 PASS (100%)**:

```bash
$ python -m unittest ai/tests/test_synthetic_time_series_generator.py
................
----------------------------------------------------------------------
Ran 16 tests in 0.913s

OK
```

Bảng đối soát 16 bài kiểm thử chi tiết:

| Mã test | Tên test case | Nội dung kiểm tra | Kết quả thực tế | Trạng thái |
| :--- | :--- | :--- | :---: | :---: |
| `test_01` | `test_sku_count` | Đủ đúng 691 SKU | 691 SKU | **PASS** |
| `test_02` | `test_date_range_and_count` | 608 ngày liên tục (01/01/2025 -> 31/08/2026) | 608 ngày | **PASS** |
| `test_03` | `test_total_records_count` | Kích thước đúng $691 \times 608 = 420.128$ dòng | 420.128 dòng | **PASS** |
| `test_04` | `test_no_duplicate_keys` | Duy nhất khóa `(date, sku)` | 0 bản ghi trùng | **PASS** |
| `test_05` | `test_no_negative_sales` | Không có sản lượng âm | 0 bản ghi âm | **PASS** |
| `test_06` | `test_discrete_uom_integer_integrity` | Số nguyên tuyệt đối cho 32 DVT đếm được | 0 vi phạm | **PASS** |
| `test_07` | `test_continuous_uom_decimals` | Số thập phân hợp lệ $\le 2$ chữ số lẻ cho `KG` | 100% hợp lệ | **PASS** |
| `test_08` | `test_seed_reproducibility` | Tái lập 100% giống nhau từng bit với seed 42 | Khớp hoàn toàn | **PASS** |
| `test_09` | `test_no_unexpected_nans` | Không có giá trị rỗng/NaN trên toàn bộ 12 cột | 0 giá trị NaN | **PASS** |
| `test_10` | `test_schema_and_provenance` | Đúng 12 cột chuẩn & nhãn provenance | Đạt chuẩn | **PASS** |
| `test_11` | `test_weather_and_holiday_alignment`| Khớp đúng thời tiết Đà Nẵng và ngày lễ VN | Khớp 100% | **PASS** |
| `test_12` | `test_promotions_alignment` | Bật cờ `on_promotion=1` đúng cửa sổ 34 KM | Khớp 100% | **PASS** |
| `test_13` | `test_store_scale_calibration_bounds`| Sản lượng TB cửa hàng nằm trong $[900, 1350]$ | **1.151,7 units/d** | **PASS** |
| `test_14` | `test_zero_sales_ratio_bounds` | Tỷ lệ zero sales nằm trong $[45\%, 55\%]$ | **53,68%** | **PASS** |
| `test_15` | `test_extreme_spike_bounded` | Không có SKU nào vượt quá 60 units/ngày | **Max = 41 units** | **PASS** |
| `test_16` | `test_dataset_metadata_consistency`| Metadata tồn tại, đúng phiên bản & SHA-256 | Đầy đủ metadata | **PASS** |

---

## 8. REGRESSION TEST RESULTS (KIỂM TRA HỒI QUY TOÀN BỘ DỰ ÁN)

Thực thi kiểm tra hồi quy toàn diện trên toàn bộ test suite dự án tại thư mục `ai/tests/`:

```bash
$ python -m unittest discover -s ai/tests
Ran 131 tests in 1.987s

OK
```

- **Kết quả:** **131/131 tests PASS (100%)**.
  - 115 tests gốc của AI-01 đến AI-05: **115/115 PASS**.
  - 16 tests mới của Generator Phase 1.2: **16/16 PASS**.
  - Không có bất kỳ hồi quy (regression) hay xung đột logic nào xảy ra.

---

## 9. REMAINING RISKS (RỦI RO CÒN LẠI & NGUYÊN TẮC CHO PHASE 2)

Trước khi chuyển sang Phase 2 (Huấn luyện LightGBM trực tiếp 7 ngày), hệ thống ghi nhận 2 nguyên tắc an toàn dữ liệu cần tuân thủ:

1. **Rào chắn chống rò rỉ thời tiết (Weather Leakage Guardrail):**
   - Trong `sku_daily_sales.csv`, cột `temperature` và `rainfall` là thời tiết thực tế đã diễn ra.
   - Khi xây dựng Feature Engineering cho mô hình dự báo tại thời điểm $T$, **tuyệt đối không dùng thời tiết thực tế của các ngày $T+1 \dots T+7$ làm feature đầu vào**.
   - Phải sử dụng đặc trưng trễ (`temperature_lag7`, `rainfall_lag7`, `temp_rolling_mean_7_lag7`) hoặc mô phỏng dự báo thời tiết có sai số ngẫu nhiên $\pm 2.0^\circ\text{C}$ để phản ánh đúng thực tế vận hành.
2. **Quy tắc phân chia dữ liệu theo thời gian (Strict Temporal Split):**
   - Tuyệt đối không dùng `train_test_split(shuffle=True)`.
   - Bắt buộc chia tuần tự theo thời gian:
     - Tập huấn luyện (Train): `2025-01-01` đến `2026-06-30` (18 tháng, 546 ngày).
     - Tập thẩm định (Validation): `2026-07-01` đến `2026-07-31` (1 tháng, 31 ngày).
     - Tập kiểm thử độc lập (Final Holdout): `2026-08-01` đến `2026-08-31` (1 tháng, 31 ngày).

---

## 10. FINAL READINESS DECISION (KẾT LUẬN NGHIỆM THU)

```
+---------------------------------------------------------------------------------------------------+
| KẾT QUẢ NGHIỆM THU AI-FINAL PHASE 1.2:                                                            |
|                                                                                                   |
|                                         [✓]  PASS  [✓]                                            |
|                       (ĐẠT TOÀN DIỆN MỌI TIÊU CHÍ NGHIỆM THU DATASET)                             |
+---------------------------------------------------------------------------------------------------+
| 1. Chuẩn hóa quy mô bán lẻ mini-mart (Store Scale)     : PASS (1.151,7 units/d, trong [900, 1350])|
| 2. Tỷ lệ hàng bán chậm / gián đoạn (Zero Ratio)        : PASS (53,68%, trong [45%, 55%])         |
| 3. Chặn triệt để ngoại lệ phi lý (Spike Ceiling)       : PASS (Max 41 units, V1 từng là 671)      |
| 4. Doanh thu hợp lý theo giá niêm yết (Store Revenue)  : PASS (59,3 tr VND/d, 36 tỷ VND/608d)     |
| 5. Kiểm thử độc lập Generator (Generator Tests)        : PASS (16/16 tests pass)                  |
| 6. Kiểm tra hồi quy toàn hệ thống (Regression Tests)   : PASS (131/131 tests pass)                 |
| 7. Quản lý phiên bản & Metadata (Dataset Versioning)   : PASS (dataset_metadata.json hoàn chỉnh)  |
| 8. An toàn cơ sở dữ liệu (Database Safety)             : PASS (MongoDB read-only 100%, 0 writes)  |
+---------------------------------------------------------------------------------------------------+
```

---

> **DỪNG LẠI CHỜ KIỂM TOÁN:**  
> Phase 1.2 đã hoàn thành trọn vẹn và đạt trạng thái **PASS**.  
> Theo chỉ thị, hệ thống **DỪNG LẠI TẠI ĐÂY** để Người dùng và các bên liên quan kiểm toán bộ dữ liệu `synthetic_mini_store_v2` và file metadata trước khi bước vào Phase 2 (Huấn luyện LightGBM 7 ngày).  
> Sau khi hoàn thiện toàn bộ phần AI, hệ thống sẽ tiếp tục dừng lại để thảo luận các chức năng Backend của RETAILSMART. Kính mời Người dùng đánh giá và chỉ đạo bước tiếp theo!
