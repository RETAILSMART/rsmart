# RETAILSMART — BÁO CÁO KIỂM TRA VÀ LÀM SẠCH DỮ LIỆU AI

## Phương pháp

Mỗi file được xử lý tuần tự: **(1) kiểm tra file gốc → (2) làm sạch bảo toàn dữ liệu → (3) đọc lại và kiểm tra → (4) hoàn thiện → (5) file tiếp theo**.
Tệp gốc **không bị sửa**. Nếu file đã sạch, giữ nguyên byte thay vì xuất lại gây rủi ro đổi dữ liệu.
Các giá trị không có căn cứ (doanh số ngày vắng, giá dầu 2013-01-01, ngày nghỉ cửa hàng) **không được tự tạo**.

## Kết quả từng file (theo thứ tự thực hiện)

| STT | File nguồn | Dòng trước → sau | Thao tác | Kiểm tra lại |
|---:|---|---:|---|---|
| 1 | `train.csv` | 3,000,888 → 3,000,888 | Giữ nguyên dữ liệu | ĐẠT |
| 2 | `test.csv` | 28,512 → 28,512 | Giữ nguyên dữ liệu | ĐẠT |
| 3 | `transactions.csv` | 83,488 → 83,488 | Giữ nguyên dữ liệu | ĐẠT |
| 4 | `stores.csv` | 54 → 54 | Giữ nguyên dữ liệu | ĐẠT |
| 5 | `holidays_events.csv` | 350 → 350 | Giữ nguyên dữ liệu | ĐẠT |
| 6 | `oil_cleaned.csv` | 1,218 → 1,218 | Giữ nguyên dữ liệu | ĐẠT |
| 7 | `sample_submission.csv` | 28,512 → 28,512 | Giữ nguyên dữ liệu | ĐẠT |
| 8 | `danang_weather(1).csv` | 2,490 → 2,490 | Chuẩn hóa cấu trúc | ĐẠT |
| 9 | `vietnam_holidays_sources(2).csv` | 163 → 163 | Chuẩn hóa cấu trúc | ĐẠT |
| 10 | `vietnam_holidays(2).csv` | 2,922 → 2,922 | Chuẩn hóa cấu trúc | ĐẠT |

## Nhật ký chi tiết

### 1. train.csv
- **Kiểm tra đầu vào:** 3,000,888 dòng, 6 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bản gốc đã đạt kiểm tra cấu trúc: giữ nguyên byte, không sửa giá trị.
- **Kiểm tra lại:** 3,000,888 dòng, 6 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/train.csv`

### 2. test.csv
- **Kiểm tra đầu vào:** 28,512 dòng, 5 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bản gốc đã đạt kiểm tra cấu trúc: giữ nguyên byte, không sửa giá trị.
- **Kiểm tra lại:** 28,512 dòng, 5 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/test.csv`

### 3. transactions.csv
- **Kiểm tra đầu vào:** 83,488 dòng, 3 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bản gốc đã đạt kiểm tra cấu trúc: giữ nguyên byte, không sửa giá trị.
- **Kiểm tra lại:** 83,488 dòng, 3 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/transactions.csv`

### 4. stores.csv
- **Kiểm tra đầu vào:** 54 dòng, 5 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bản gốc đã đạt kiểm tra cấu trúc: giữ nguyên byte, không sửa giá trị.
- **Kiểm tra lại:** 54 dòng, 5 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/stores.csv`

### 5. holidays_events.csv
- **Kiểm tra đầu vào:** 350 dòng, 6 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bản gốc đã đạt kiểm tra cấu trúc: giữ nguyên byte, không sửa giá trị.
- **Kiểm tra lại:** 350 dòng, 6 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/holidays_events.csv`

### 6. oil_cleaned.csv
- **Kiểm tra đầu vào:** 1,218 dòng, 3 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Giữ 1 giá dầu chưa biết (2013-01-01) và cờ thiếu; KHÔNG điền bằng giá của ngày tương lai.
- **Kiểm tra lại:** 1,218 dòng, 3 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/oil_cleaned.csv`

### 7. sample_submission.csv
- **Kiểm tra đầu vào:** 28,512 dòng, 2 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bản gốc đã đạt kiểm tra cấu trúc: giữ nguyên byte, không sửa giá trị.
- **Kiểm tra lại:** 28,512 dòng, 2 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/favorita/sample_submission.csv`

### 8. danang_weather(1).csv
- **Kiểm tra đầu vào:** 2,490 dòng, 8 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bỏ 3 dòng metadata; đổi time→date và tên cột; sunshine_duration (s)→sunshine_duration_hours (/3600). Không sửa giá trị đo.
- **Kiểm tra lại:** 2,490 dòng, 8 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/danang_weather_cleaned.csv`

### 9. vietnam_holidays_sources(2).csv
- **Kiểm tra đầu vào:** 163 dòng, 6 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bỏ BOM nếu có, chuẩn hóa khoảng trắng, sắp xếp ngày/tên; giữ trống notes hợp lệ và 3 ngày có nhiều sự kiện.
- **Kiểm tra lại:** 163 dòng, 6 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/reference/vietnam_holidays_sources.csv`

### 10. vietnam_holidays(2).csv
- **Kiểm tra đầu vào:** 2,922 dòng, 9 cột; kiểm tra schema, khóa/ngày, giá trị thiếu, miền hợp lệ (tùy loại file).
- **Làm sạch:** Bỏ BOM, chuẩn hóa khoảng trắng, sắp xếp ngày; giữ trống ngày thường; đối chiếu 160 ngày có sự kiện với 163 bản ghi nguồn và 4 cờ.
- **Kiểm tra lại:** 2,922 dòng, 9 cột; xác nhận giá trị/khóa và các bất biến dữ liệu; SHA256 được lưu trong `audit_metrics.json`.
- **File kết quả:** `ai/data/processed/vietnam_holidays.csv`

## Kiểm tra liên kết giữa các file

- 54 mã cửa hàng trong `stores.csv` bao phủ các mã cửa hàng của train/test/transactions.
- Các `family` trong test nằm trong train; ID của `sample_submission.csv` khớp 100% với test.
- Dữ liệu ngày lễ: **163 sự kiện nguồn → 160 ngày có sự kiện**; các trường tên, loại, trạng thái, URL khớp từng ngày. Ba ngày có hai sự kiện được giữ lại.
- `is_weekend` của 2.922 ngày trùng với thứ Bảy/Chủ nhật theo lịch.
- File thời tiết: giữ 2.490 ngày liên tục, không có giá trị thiếu; phép đổi giây sang giờ được kiểm tra ngược.

## Các lưu ý còn tồn tại / không tự sửa

1. oil_cleaned.csv: 2013-01-01 has no observed oil price; keep NaN and missing indicator; do NOT backfill from future (2013-01-02). LightGBM supports missing values.
2. train.csv: four missing dates (Dec 25, 2013–2016) are not synthesized or assumed to have zero sales.
3. transactions.csv: transaction records are not available for every store-day; do not fill absent records with zero without evidence.
4. train.csv: sales includes fractional quantities; do not round (weighted goods). onpromotion is a COUNT, not a binary indicator.
5. holidays_events.csv: duplicate calendar dates are legitimate multi-event entries; transferred and locale need proper modeling.
6. Favorita Ecuador (2013–2017) must NOT be date-joined with Da Nang weather (2020–2026) or Vietnam holidays as if they describe the same market.
7. Vietnam holidays: verification_status is metadata from supplied sources; not every one of the 20 unique URLs was independently reviewed. Legal holidays are not a store closing calendar.
8. 2027 is future relative to Oct 2026: cultural/lunar dates and future policy can change; check official announcements before deployment.
9. 2027 Tet: is_holiday (statutory Tet) and is_tet_break (full announced public-sector break) are different concepts; private retailers may use a different schedule.

## Gợi ý sử dụng trong dự án

- `ai/data/processed/favorita/`: mô hình thử nghiệm Favorita Ecuador. **Không ghép thời tiết/holiday Việt Nam vào dữ liệu Ecuador**.
- `ai/data/processed/danang_weather_cleaned.csv`: dữ liệu thời tiết Đà Nẵng, dùng khi có dữ liệu bán hàng Việt Nam trùng ngày.
- `ai/data/processed/vietnam_holidays.csv`: đặc trưng ngày lễ/sự kiện Việt Nam. `is_holiday` **không có nghĩa** cửa hàng đóng cửa.
- `ai/data/reference/vietnam_holidays_sources.csv`: bảng chứng cứ, không phải tập huấn luyện.
- Cần kiểm tra lịch sử hóa đơn/SKU và tồn kho trong MongoDB trước khi huấn luyện mô hình hoạt động cho RETAILSMART.

## Nguồn tham khảo kiểm chứng bổ sung (ngoài file đính kèm)

- Thông báo Chính phủ về kỳ nghỉ Tết 2027 và Quốc khánh 2027: https://baochinhphu.vn/nghi-tet-am-lich-2027-keo-dai-7-ngay-nghi-quoc-khanh-4-ngay-102261010095648278.htm
- Phương án nghỉ Ngày Văn hóa Việt Nam năm 2026: https://baochinhphu.vn/pho-thu-tuong-quyet-dinh-phuong-an-nghi-ngay-van-hoa-tet-am-lich-quoc-khanh-10226100217552059.htm
- Các URL còn lại là **nguồn do file đính kèm cung cấp**, chưa được xác minh độc lập toàn bộ.
