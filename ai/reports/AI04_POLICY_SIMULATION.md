# AI-04 — Mô phỏng chính sách nhập hàng (Phase 6 · S4)

> Sinh tự động bởi `ai/src/replenishment/policy_simulation.py` lúc 2026-11-17T13:52:47.722Z (INV-13). **Dữ liệu MÔ PHỎNG** — không phải kết quả tại cửa hàng.

- Nguồn nhu cầu: synthetic_mini_store_v2 (MÔ PHỎNG) — chưa đủ 301 ngày hóa đơn thật
- Kỳ đo: 2026-03-03 → 2026-08-31 (26 tuần), khởi động 28 ngày từ 2026-02-03; phân loại ABC-XYZ trên 13 tuần tới 2026-02-02.
- 673 mặt hàng (A 210 · B 166 · C 297); 26 hàng tươi đi newsvendor ở chính sách mới. Dự báo: trung bình 14 ngày; σ = độ lệch chuẩn 28 ngày trước; xem xét mỗi 7 ngày.

## Kết quả

| Chỉ số | Chính sách cũ (số ngày tồn an toàn) | Chính sách S4 (phân vị + newsvendor) |
|---|---:|---:|
| Tỷ lệ đáp ứng (bán được / nhu cầu) | 83,14% | 95,40% |
| Số ngày-mặt hàng thiếu hàng | 10.765 | 3.522 |
| Giá trị hàng hủy (hết hạn) | 57.715.634đ | 134.174.553đ |
| Giá trị tồn bình quân | 242.070.775đ | 394.589.002đ |
| Lãi gộp trừ hàng hủy | 2.714.577.851đ | 3.039.755.334đ |
| Số dòng đặt hàng | 11.620 | 19.221 |

### Tỷ lệ đáp ứng theo nhóm ABC

| Nhóm | Chính sách cũ (số ngày tồn an toàn) | Chính sách S4 (phân vị + newsvendor) |
|---|---:|---:|
| A | 82,58% | 95,90% |
| A — trừ hàng HSD còn lại < 7 ngày | 92,70% | 98,09% |
| B | 84,88% | 95,25% |
| C | 82,11% | 92,75% |

### Hàng tươi (26 mặt hàng)

| Chỉ số | Chính sách cũ (số ngày tồn an toàn) | Chính sách S4 (phân vị + newsvendor) |
|---|---:|---:|
| Tỷ lệ đáp ứng | 42,43% | 62,68% |
| Giá trị hủy | 15.473.180đ | 19.226.690đ |
| Lãi gộp trừ hủy | 47.804.600đ | 88.436.420đ |

### Hàng HSD còn lại khi nhận < 7 ngày, nhập tới mức theo phân vị, đặt mỗi ngày (66 mặt hàng)

| Chỉ số | Chính sách cũ (số ngày tồn an toàn) | Chính sách S4 (phân vị + newsvendor) |
|---|---:|---:|
| Tỷ lệ đáp ứng | 47,16% | 94,54% |
| Giá trị hủy | 40.171.140đ | 111.726.270đ |
| Lãi gộp trừ hủy | 132.583.390đ | 234.569.770đ |

### Độ nhạy theo bảng mức phục vụ (chính sách mới)

| Bảng α | Đáp ứng | Đáp ứng nhóm A | Giá trị hủy | Tồn bình quân | Lãi gộp trừ hủy | Gate |
|---|---:|---:|---:|---:|---:|:---:|
| Đã chốt (A-X 98% … C-Z 90%) | 95,40% | 95,90% | 134.174.553đ | 394.589.002đ | 3.039.755.334đ | ❌ |
| Hạ 3 điểm | 94,49% | 95,07% | 120.456.933đ | 343.081.613đ | 3.020.789.324đ | ❌ |
| Hạ 5 điểm | 93,93% | 94,56% | 111.923.733đ | 321.630.077đ | 3.008.877.949đ | ❌ |
| Hạ 8 điểm | 93,09% | 93,81% | 100.439.094đ | 298.195.840đ | 2.990.556.999đ | ❌ |

## Gate §16.3 (AI-04) — CHƯA ĐẠT

Diễn giải (từ số liệu trên): chính sách cũ chỉ đáp ứng 83,14% nhu cầu nên tồn và hủy thấp vì thiếu hàng; chính sách mới đáp ứng 95,40%, lãi gộp trừ hủy tăng 325.177.483đ trong 26 tuần. Hai điều kiện so với chính sách cũ (hủy, tồn) đo mức tiết kiệm khi chính sách cũ đã đáp ứng tốt — ở đây không thỏa vì chính sách cũ thiếu hàng.

- ❌ Tỷ lệ đáp ứng nhóm A ≥ 97%: 95,90% (ngưỡng 97,00%)
- ❌ Giá trị hủy ≤ chính sách cũ: 134.174.553đ (ngưỡng 57.715.634đ)
- ❌ Tồn bình quân ≤ chính sách cũ + 5%: 394.589.002đ (ngưỡng 254.174.314đ)

## Giả định

- Thiếu hàng = mất doanh số (không bán bù); nhu cầu = lượng bán trong dữ liệu (ngày hết hàng trong dữ liệu gốc đã bị kiểm duyệt nên nhu cầu thật có thể cao hơn).
- Chính sách cũ đặt mỗi 7 ngày; chính sách mới đặt mỗi 7 ngày, riêng hàng HSD còn lại khi nhận < 7 ngày đặt mỗi ngày (FRESH_REVIEW_PERIOD_DAYS — NCC chưa khai lịch giao). Hàng về sau đúng lead time (ước lượng), không trễ.
- Chưa mô phỏng MOQ / quy cách / lịch giao (chưa có dữ liệu NCC thật); đặt theo đơn vị nguyên.
- Cùng dự báo trung bình 14 ngày cho cả hai chính sách — so sánh riêng chính sách, không so dự báo.
- Bảng mức phục vụ theo ABC-XYZ và newsvendor (hàng thừa coi như hủy) là POC, chưa hiệu chỉnh.
