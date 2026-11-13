# RETAILSMART — BÁO CÁO HUẤN LUYỆN VÀ ĐÁNH GIÁ MÔ HÌNH AI-01
**Mục tiêu:** Dự báo nhu cầu bán hàng 7 ngày tiếp theo (Multi-Step Demand Forecasting)
**Ngày thực hiện:** 2026-10-30 17:33:08
**Phạm vi:** Cấp Cửa hàng × Nhóm sản phẩm (Store 1 × 33 Families)

---

## 1. TỔNG QUAN KẾT QUẢ THỰC NGHIỆM

| Tiêu chí | Thông số thực tế | Đánh giá |
|:---|:---|:---|
| **Mô hình chính** | LightGBM Regressor (log1p transform) | Hoàn thành |
| **Mô hình đối chứng (Baseline)** | Seasonal Naive (Chu kỳ tuần: lag 7) | Hoàn thành |
| **Cửa sổ dự báo** | 7 ngày liên tiếp ($H=7$) | Đúng chuẩn multi-step |
| **Kiểm tra rò rỉ dữ liệu (Data Leakage)** | Min lag $\ge 7$, 0 lookahead bias | **ĐẠT (PASSED)** |
| **Tài nguyên sử dụng** | CPU only (4 luồng CPU, 500 boosting rounds) | Tuân thủ giới hạn |
| **Thời gian huấn luyện mô hình** | **1.40 giây** (< 15 phút quy định) | Cực nhanh, hiệu quả |
| **Tổng thời gian toàn pipeline** | **10.84 giây** | Tối ưu |

---

## 2. KẾT QUẢ ĐÁNH GIÁ TRÊN GIAI ĐOẠN KIỂM THỬ ĐỘC LẬP (HOLDOUT TEST)
**Thời gian kiểm thử:** `2017-08-09` đến `2017-08-15` (7 ngày liên tiếp cuối cùng của tập dữ liệu)

### Bảng so sánh chỉ số tổng thể (Store 1 × 33 Families):

| Chỉ số | Seasonal Naive Baseline | LightGBM AI-01 | Chênh lệch (LGB - Base) | Mức cải thiện (%) | Mô hình tốt hơn |
|:---|:---:|:---:|:---:|:---:|:---:|
| **WAPE (%)** | **27.24%** | **15.07%** | **-12.18%** | **+44.70%** | **LightGBM** |
| **MAE** | 71.3841 | 39.4783 | -31.9058 | +44.70% | **LightGBM** |
| **RMSE** | 209.4097 | 103.1169 | -106.2928 | +50.76% | **LightGBM** |

> **Nhận xét quan trọng:**
> - Mô hình **LightGBM** đạt WAPE là **15.07%**, giảm đáng kể sai số so với baseline Seasonal Naive (**27.24%**).
> - Mức cải thiện WAPE đạt **44.70%**.
> - Sai số tuyệt đối trung bình (MAE) và căn bậc hai sai số toàn phương (RMSE) đều giảm rõ rệt.

---

## 3. KẾT QUẢ KIỂM THỬ CUỘN (ROLLING BACKTESTING)
Được thực hiện trên 4 cửa sổ kiểm thử độc lập (mỗi cửa sổ 7 ngày) trước giai đoạn holdout:

| Cửa sổ | Khoảng thời gian dự báo | WAPE Baseline | WAPE LightGBM | Cải thiện WAPE (%) |
|:---|:---|:---:|:---:|:---:|
| Backtest_Window_1 | 2017-07-12 → 2017-07-18 | 9.25% | 10.10% | -9.22% |
| Backtest_Window_2 | 2017-07-19 → 2017-07-25 | 11.69% | 8.99% | +23.09% |
| Backtest_Window_3 | 2017-07-26 → 2017-08-01 | 11.08% | 6.36% | +42.64% |
| Backtest_Window_4 | 2017-08-02 → 2017-08-08 | 13.19% | 9.71% | +26.39% |
| **TRUNG BÌNH 4 CỬA SỔ** | **Toàn bộ 4 tuần backtest** | **11.30%** | **8.79%** | **+22.23%** |


### 4. Đối chứng: Mô hình toàn chuỗi (33 nhóm hàng toàn hệ thống)
- **Giai đoạn Holdout (2017-08-09 → 2017-08-15):**
  - **Seasonal Naive Baseline:** WAPE = **14.80%** | MAE = **3454.73** | RMSE = **10346.83**
  - **LightGBM:** WAPE = **11.62%** | MAE = **2712.32** | RMSE = **7550.73**
  - **Mức cải thiện WAPE toàn chuỗi:** **+21.49%**


---

## 4. ĐÁNH GIÁ CHI TIẾT THEO TỪNG NHÓM HÀNG (TOP NHÓM DOANH SỐ LỚN NHẤT)

| Nhóm hàng (Family) | Tổng doanh số (7 ngày) | WAPE Baseline | WAPE LightGBM | MAE LightGBM | RMSE LightGBM |
|:---|:---:|:---:|:---:|:---:|:---:|
| PRODUCE | 14833.7 | 21.21% | 10.84% | 229.72 | 310.11 |
| GROCERY I | 14077.0 | 25.75% | 12.93% | 260.00 | 338.09 |
| BEVERAGES | 12299.0 | 27.13% | 14.43% | 253.55 | 311.53 |
| DAIRY | 3961.0 | 24.69% | 12.54% | 70.96 | 84.47 |
| CLEANING | 3482.0 | 32.80% | 20.39% | 101.44 | 125.78 |
| BREAD/BAKERY | 2017.7 | 24.16% | 13.98% | 40.31 | 53.94 |
| MEATS | 1770.5 | 43.79% | 24.13% | 61.04 | 73.39 |
| POULTRY | 1655.5 | 31.51% | 19.03% | 45.01 | 54.84 |
| PERSONAL CARE | 1128.0 | 38.48% | 26.80% | 43.18 | 58.02 |
| HOME CARE | 899.0 | 36.48% | 31.16% | 40.02 | 50.62 |
| EGGS | 808.0 | 20.17% | 11.35% | 13.10 | 15.99 |
| DELI | 745.8 | 28.57% | 17.00% | 18.11 | 19.82 |
| FROZEN FOODS | 739.8 | 39.73% | 19.38% | 20.48 | 26.79 |
| LIQUOR,WINE,BEER | 627.0 | 37.64% | 24.47% | 21.92 | 26.88 |
| PREPARED FOODS | 356.9 | 47.55% | 37.81% | 19.28 | 20.52 |

---

## 5. TOP 10 ĐẶC TRƯNG QUAN TRỌNG NHẤT (FEATURE IMPORTANCE)

| Thứ hạng | Tên đặc trưng | Tầm quan trọng (Gain) | Số lần phân tách (Split) | Ý nghĩa nghiệp vụ |
|:---:|:---|:---:|:---:|:---|
| 1 | `sales_lag_7` | 1605956.38 | 916 |
| 2 | `sales_rolling_mean_7_lag7` | 728364.11 | 880 |
| 3 | `sales_lag_14` | 143950.20 | 576 |
| 4 | `sales_rolling_mean_60_lag7` | 45116.25 | 1182 |
| 5 | `sales_rolling_mean_14_lag7` | 40959.79 | 670 |
| 6 | `sales_lag_21` | 28980.01 | 547 |
| 7 | `cos_doy` | 12991.33 | 1091 |
| 8 | `day_of_week` | 12088.28 | 474 |
| 9 | `sales_lag_28` | 11898.24 | 576 |
| 10 | `day` | 11849.11 | 961 |

---

## 6. KIỂM TOÁN RÒ RỈ DỮ LIỆU (DATA LEAKAGE AUDIT)
- **Phương pháp kiểm toán:**
  1. Mọi đặc trưng độ trễ (`sales_lag_*`) và cửa sổ trượt (`sales_rolling_*`) đều tuân thủ độ trễ tối thiểu $\ge 7$ ngày.
  2. Tại thời điểm chốt dự báo ngày $T$, mô hình **tuyệt đối không sử dụng bất kỳ doanh số thực tế nào từ ngày $T+1$ đến $T+7$**.
  3. Giá dầu WTI chỉ sử dụng giá quá khứ (`oil_price_lag7`), không nội suy hay điền ngược từ tương lai.
  4. Lịch khuyến mãi `onpromotion` chỉ sử dụng kế hoạch đã lên lịch trước.
  5. Thời tiết Đà Nẵng và ngày lễ Việt Nam được **cô lập hoàn toàn**, không ghép nối với dữ liệu Ecuador.
- **Kết luận kiểm toán:** **ĐẠT 100% — HOÀN TOÀN KHÔNG RÒ RỈ DỮ LIỆU**.

---

## 7. CÁC HẠN CHẾ CỦA MÔ HÌNH
1. **Nhóm hàng có nhu cầu gián đoạn (Intermittent demand):** Các nhóm như `BOOKS`, `BABY CARE`, `LAWN AND GARDEN` có nhiều ngày doanh số bằng 0, độ biến động ngẫu nhiên cao khiến WAPE ở các nhóm này cao hơn nhóm thực phẩm thiết yếu.
2. **Sự kiện đột biến bất thường:** Mô hình phụ thuộc vào chu kỳ tuần và kế hoạch khuyến mãi; các đợt sốc kinh tế hoặc thiên tai cực đoan có thể làm lệch dự báo nếu không có cờ sự kiện đột xuất.
3. **Môi trường ứng dụng:** Mô hình được huấn luyện trên dữ liệu bán lẻ chuỗi siêu thị Ecuador (Kaggle Favorita). Khi đưa vào hệ thống thực tế tại Việt Nam, cần nạp dữ liệu lịch sử hóa đơn thực tế của cửa hàng RETAILSMART.

---

## 8. HƯỚNG DẪN CHẠY LẠI MÔ HÌNH (REPRODUCIBILITY GUIDE)

### Cách 1: Chạy từ thư mục gốc dự án (`RETAILSMART/` - Khuyên dùng)
```bash
# Kích hoạt virtualenv
source ai/.venv/bin/activate

# Chạy kiểm thử tự động
python -m unittest ai/tests/test_pipeline.py

# Huấn luyện mô hình và xuất báo cáo
python ai/src/train.py --store 1 --chainwide
```

### Cách 2: Chạy từ bên trong thư mục `ai/`
```bash
cd ai
source .venv/bin/activate

# Chạy kiểm thử tự động
python -m unittest tests/test_pipeline.py

# Huấn luyện mô hình và xuất báo cáo
python src/train.py --store 1 --chainwide
```

### 3. Vị trí các tệp đầu ra:
- Mô hình đã lưu: `ai/models/lgb_store1_family_7d.joblib`
- Bảng kết quả dự báo chi tiết: `ai/reports/forecast_results_store1.csv`
- Báo cáo đánh giá: `ai/reports/AI_01_forecast_evaluation_report.md`

