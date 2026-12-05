# Bài chấm tiến AI-01 trên hóa đơn KiotViet 16–30/11/2026

> Sinh tự động bởi `ai/src/kiotviet_forward_test.py` lúc 2026-12-05 17:19 UTC (INV-13 — không gõ tay số liệu).
> **Không phải dữ liệu RSMart**: hóa đơn của cửa hàng tiện lợi khác đã dùng ở S7, tháng 11 đến SAU khi mô hình
> v5 huấn luyện xong (19/11, chỉ học tới 30/09) nên đây là bài chấm tiến thật cho mô hình. Kết quả không thay đổi
> phương pháp dự báo mặc định (trung bình 14 ngày) — v5 vẫn chạy ngầm.

## 1. Dữ liệu

| Mục | Giá trị |
|---|---|
| Dòng hóa đơn tháng 11 | 3.353 — ghép được mã tháng 9 2.727 dòng (81,3% số dòng; 80,1% giá trị) |
| Tên hàng khác nhau | 963 — 377 tên không có ở tháng 9 (hàng mới / đổi tên → loại khỏi bài chấm) |
| Loại khi làm sạch (tháng 11) | ma_hoa_don_la 13, thuoc_la_dong 512, khong_ghep_nhom_dong 0, khong_ghep_don_vi_dong 0, so_luong_khong_duong 0 |
| Ngày tháng 11 | 15 (2026-11-16 → 2026-11-30); ghép với 30 ngày tháng 9, **không điền** 01/10–15/11 |
| Mặt hàng trong bộ chấm | 1.337 (nhanh + vừa tại gốc đầu: 362) |
| Thời tiết | OPEN_METEO_ARCHIVE (tọa độ trung tâm Đà Nẵng — giả định, chưa biết vị trí cửa hàng) |
| Gốc dự báo | 2026-11-22 → 2026-11-29 (mỗi ngày), tối đa 7 ngày, mục tiêu ≤ 2026-11-30: 46.795 dòng, nhanh + vừa 15.029 |

## 2. Kết quả (nhóm nhanh + vừa: trung bình 28 ngày tại gốc ≥ 0,6 / ngày)

| Phương pháp | WAPE theo ngày | Lệch | WAPE tổng 7 ngày (gốc 22, 23/11) | Lệch 7 ngày | Dự báo / thực cả cửa hàng | Độ phủ P90 |
|---|---:|---:|---:|---:|---:|---:|
| Trung bình 14 ngày | 141,9% | 30,9% | 85,7% | 38,3% | 1,10 | 0,94 |
| Trung bình 14 ngày × hệ số thứ của cửa hàng | 141,9% | 30,9% | 85,7% | 38,3% | 1,10 | 0,94 |
| TSB (hàng bán chậm, gián đoạn) | 135,8% | 24,7% | 75,7% | 27,7% | 1,25 | 0,94 |
| Mô hình LightGBM v5 | 136,5% | 16,7% | 80,8% | 23,2% | 0,98 | 0,94 |
| LightGBM v5, hàng gián đoạn dùng TSB | 135,1% | 19,5% | 74,3% | 21,1% | 1,20 | 0,94 |
| Trung bình 14 ngày co về trung bình 91 ngày | 132,1% | 18,3% | 71,8% | 19,8% | 1,28 | 0,94 |
| Mô hình LightGBM v4 (lưu trữ) | 133,9% | -26,1% | 88,3% | -24,4% | 0,64 | — |
| Trung bình / ngày của tháng 9 (mức cũ) | 127,7% | 9,7% | 73,6% | 9,1% | 1,42 | — |

- v5 so với **trung bình 14 ngày** (dự báo chính hiện tại): WAPE theo ngày 136,5% / 141,9% → tỷ lệ **0,96**; tổng 7 ngày 80,8% / 85,7%.
- v5 so với baseline tốt nhất trong bài (**Trung bình / ngày của tháng 9 (mức cũ)**, 127,7%): tỷ lệ **1,07**. Ngưỡng §16.3 là ≤ 0,95; ở đây chỉ để tham khảo, bài chấm chính thức cần ≥ 8 tuần hóa đơn.
- Phương pháp nhìn dài thắng phương pháp chỉ nhìn 7–14 ngày: Trung bình / ngày của tháng 9 (mức cũ) 127,7% so với trung bình 14 ngày 141,9%. Khi lịch sử gần còn ngắn và số theo ngày gồ ghề, trung bình ngắn bám theo nhiễu.
- Trung bình 14 ngày dự báo cao 30,9%: nhóm nhanh + vừa được chọn bằng chính mấy ngày tháng 11 đầu, mặt hàng lọt nhóm vì vài ngày bán cao thì những ngày sau thường thấp lại (hồi quy về trung bình). Cửa hàng mới mở cũng gặp đúng hiện tượng này.
- v4 có WAPE theo ngày thấp nhưng dự báo thiếu 26,1% (cả cửa hàng chỉ 0,64 lần thực tế): khi số liệu gồ ghề, WAPE thưởng cho dự báo thấp, nên phải đọc cùng cột lệch. Nhập hàng theo v4 sẽ thiếu hàng.
- “Trung bình 14 ngày × hệ số thứ” trùng “Trung bình 14 ngày”: hệ số thứ cần ≥ 21 ngày trong 28 ngày gần nhất,
  tháng 11 chỉ có tối đa 14 ngày.

### Theo gốc dự báo (WAPE theo ngày, nhanh + vừa)

| Gốc | Số ngày tới | Dòng | Trung bình 14 ngày | v5 | v4 | Mức tháng 9 |
|---|---:|---:|---:|---:|---:|---:|
| 2026-11-22 | 7 | 2534 | 149,9% | 142,4% | 135,8% | 126,6% |
| 2026-11-23 | 7 | 2772 | 144,4% | 138,7% | 133,8% | 127,1% |
| 2026-11-24 | 6 | 2550 | 142,8% | 137,9% | 134,9% | 127,5% |
| 2026-11-25 | 5 | 2305 | 141,9% | 136,9% | 134,7% | 128,2% |
| 2026-11-26 | 4 | 1932 | 139,1% | 134,2% | 133,7% | 130,8% |
| 2026-11-27 | 3 | 1491 | 137,0% | 132,2% | 132,8% | 129,9% |
| 2026-11-28 | 2 | 976 | 126,9% | 124,3% | 130,0% | 123,6% |
| 2026-11-29 | 1 | 469 | 129,0% | 123,9% | 126,3% | 128,1% |

## 3. Cửa hàng thay đổi từ tháng 9 sang tháng 11

| Chỉ số | Tháng 9 | Tháng 11 |
|---|---:|---:|
| Hóa đơn / ngày (ước tính từ mã hóa đơn) | 976 | 870 |
| Hóa đơn / ngày có trong file | 103 | 99 |
| Hệ số nhân trung bình | 9,61 | 8,80 |
| Giá trị trung bình 1 hóa đơn trong file (gồm VAT) | 62.302 ₫ | 60.767 ₫ |
| Đơn vị bán / ngày (mặt hàng ghép được, đã nhân hệ số) | 3.094 | 2.310 |
| Mặt hàng có bán | 1336 | 540 (cả hai tháng: 539) |

- Mức bán / ngày tháng 11 ÷ tháng 9 của 105 mặt hàng bán ≥ 5 đơn vị / ngày ở tháng 9 (tính cả mặt hàng không bán trong tháng 11: 24, có thể đã đổi tên): trung vị **0,59**, khoảng tứ phân vị 0,10–0,95.
- Lấy mức tháng 9 dự báo tổng 15 ngày tháng 11 (mặt hàng nhanh + vừa ở một trong hai tháng): WAPE 86,8%, lệch 28,6% — đo mức “mặt hàng tự đổi” sau 2 tháng; lý do phương pháp phải học lại từ hóa đơn gần nhất.

## 4. Giới hạn — đọc trước khi dùng số

1. **Cửa hàng khác, không phải RSMart.** Chỉ là tín hiệu cho câu hỏi “mô hình có chuyển được sang hóa đơn thật
   không”, không phải độ chính xác tại RSMart.
2. **File chỉ giữ 100 hóa đơn cuối mỗi ngày** (khoảng 22–24 giờ): mức bán cả ngày = mẫu × hệ số số hóa đơn,
   nên số theo ngày rất gồ ghề — WAPE theo ngày cao ở mọi phương pháp; tổng 7 ngày ổn định hơn. Ngưỡng nhanh +
   vừa 0,6 / ngày sau nhân hệ số (~8,8 lần) chỉ là khoảng 0,07 / ngày trong mẫu.
3. **Khoảng trống 46 ngày** (01/10–15/11 không có dữ liệu): tại gốc 22/11 các phương pháp chỉ thấy 7 ngày
   tháng 11; trung bình 14 / 28 ngày thực chất là trung bình của số ngày tháng 11 đã có.
4. 19% dòng tháng 11 là tên hàng không có ở tháng 9 (hàng mới / đổi tên) → không chấm.
5. Không có khuyến mại / hết hàng trong file → mọi ngày coi như quan sát được; thời tiết là trung tâm Đà Nẵng.
6. Tám gốc chồng nhau (mục tiêu dùng chung) — không phải 8 phép thử độc lập.
7. “Mức tháng 9” không phải phương pháp của RSMart (RSMart không có tháng cũ để mượn); nó chỉ cho thấy một
   trung bình dài, ít nhiễu, làm tốt đến đâu.

## 5. Kết luận cho RSMart

- v5 chưa hơn baseline tốt nhất trong bài (tỷ lệ 1,07), dù hơn trung bình 14 ngày (tỷ lệ 0,96). Giữ trung bình 14 ngày làm dự báo chính, v5 chạy ngầm: phù hợp quyết định 17/11 của chủ dự án (đổi phương pháp chỉ khi thắng trên ≥ 8 tuần hóa đơn RSMart và quản lý bật).
- Không thay mô hình, không đổi cấu hình; số liệu chi tiết ở `ai/data/processed/kiotviet/` (ngoài git).
