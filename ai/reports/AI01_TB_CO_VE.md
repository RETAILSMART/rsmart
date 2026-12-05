# AI-01 · Phương pháp “Trung bình 14 ngày co về trung bình 91 ngày” (TB_CO_VE)

> Sinh tự động bởi `ai/src/ai01_tb_co_ve_eval.py` lúc 2026-12-05 17:16 UTC (INV-13). Không có số nào là của RSMart bán thật:
> bộ v2 là mô phỏng, KiotViet là hóa đơn của một cửa hàng khác, bộ hóa đơn mẫu sinh qua API POS.
> Phương pháp chỉ là **một lựa chọn** trên bảng điểm AI-01 — mặc định vẫn là trung bình 14 ngày (chủ dự án chốt
> 17/11); quản lý chỉ bật được khi nó đạt điều kiện trên ≥ 8 tuần hóa đơn RSMart (§16.3).

## 1. Công thức

- `dự báo = (n14 × TB14 + k × TB91) / (n14 + k)` — n14 = số ngày quan sát được trong 14 ngày gần nhất (bỏ ngày
  hết hàng / chưa mở bán); TB91 = trung bình 91 ngày quan sát được.
- **k = 28**: đủ lịch sử → 33% TB14 + 67% TB91; ít ngày gần đây quan sát được → nghiêng về TB91.
- Đã thử thêm biến thể co về mức trung bình nhóm hàng (k_nhóm > 0, bảng §3): giúp khi mới có ~7 ngày lịch sử,
  nhưng khi chạy thật AI không dự báo mặt hàng < 28 ngày lịch sử (lịch sử khởi động S8 luôn đủ 90 ngày), trong
  khi trên bộ hóa đơn mẫu RSMart nó làm dự báo thấp quá ngưỡng 5% → không đưa vào.
- Hệ số mùa vụ / lễ tết (S9) áp tương đối với cửa sổ gốc trộn 14 + 91 ngày theo cùng trọng số.
- Khoảng dự báo P50/P90/P95: mượn bảng của BASELINE_MA14 (mô hình đã lưu không có bảng cho phương pháp mới; không ghi lại mô hình — INV-12); bảng điểm trên hóa đơn thay bằng bảng đo được.

## 2. Kết quả với tham số đã chọn (nhóm nhanh + vừa)

| Bộ dữ liệu | Vai trò | Phương pháp | WAPE theo ngày | Lệch | WAPE tổng 7 ngày | Độ phủ P90 |
|---|---|---|---:|---:|---:|---:|
| Mô phỏng v2 — holdout 8/2026 (4 gốc) | CHỌN | Trung bình 14 ngày (mặc định) | 68,9% | -2,1% | 31,4% | 0,89 |
| Mô phỏng v2 — holdout 8/2026 (4 gốc) | CHỌN | TB 14 ngày × hệ số thứ | 68,1% | -2,1% | 31,4% | 0,89 |
| Mô phỏng v2 — holdout 8/2026 (4 gốc) | CHỌN | TSB | 68,1% | -3,4% | 29,9% | 0,89 |
| Mô phỏng v2 — holdout 8/2026 (4 gốc) | CHỌN | TB 14 ngày co về TB 91 ngày (mới) | 67,3% | -3,0% | 27,7% | 0,90 |
| KiotViet 09/2026 — gốc 08, 10 (8–10 ngày lịch sử), 16, 23/09 | CHỌN | Trung bình 14 ngày (mặc định) | 144,7% | 24,0% | 86,5% | 0,91 |
| KiotViet 09/2026 — gốc 08, 10 (8–10 ngày lịch sử), 16, 23/09 | CHỌN | TB 14 ngày × hệ số thứ | 144,6% | 23,8% | 86,4% | 0,91 |
| KiotViet 09/2026 — gốc 08, 10 (8–10 ngày lịch sử), 16, 23/09 | CHỌN | TSB | 144,5% | 23,9% | 86,0% | 0,91 |
| KiotViet 09/2026 — gốc 08, 10 (8–10 ngày lịch sử), 16, 23/09 | CHỌN | TB 14 ngày co về TB 91 ngày (mới) | 144,5% | 23,9% | 85,8% | 0,91 |
| Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc) | CHỌN | Trung bình 14 ngày (mặc định) | 36,0% | 4,1% | 15,2% | 1,00 |
| Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc) | CHỌN | TB 14 ngày × hệ số thứ | 36,7% | 4,2% | 15,2% | 1,00 |
| Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc) | CHỌN | TSB | 33,8% | -1,0% | 11,3% | 1,00 |
| Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc) | CHỌN | TB 14 ngày co về TB 91 ngày (mới) | 34,3% | 0,7% | 12,3% | 1,00 |
| KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11) | XÁC NHẬN | Trung bình 14 ngày (mặc định) | 141,9% | 30,9% | 85,7% | 0,94 |
| KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11) | XÁC NHẬN | TB 14 ngày × hệ số thứ | 141,9% | 30,9% | 85,7% | 0,94 |
| KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11) | XÁC NHẬN | TSB | 135,8% | 24,7% | 75,7% | 0,94 |
| KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11) | XÁC NHẬN | TB 14 ngày co về TB 91 ngày (mới) | 132,1% | 18,3% | 71,8% | 0,94 |
| KiotViet 16–30/11 KHÔNG có tháng 9 — như cửa hàng mới mở | XÁC NHẬN | Trung bình 14 ngày (mặc định) | 141,9% | 30,9% | 85,7% | 0,94 |
| KiotViet 16–30/11 KHÔNG có tháng 9 — như cửa hàng mới mở | XÁC NHẬN | TB 14 ngày × hệ số thứ | 141,9% | 30,9% | 85,7% | 0,94 |
| KiotViet 16–30/11 KHÔNG có tháng 9 — như cửa hàng mới mở | XÁC NHẬN | TSB | 141,9% | 30,9% | 85,7% | 0,94 |
| KiotViet 16–30/11 KHÔNG có tháng 9 — như cửa hàng mới mở | XÁC NHẬN | TB 14 ngày co về TB 91 ngày (mới) | 141,9% | 30,9% | 85,7% | 0,94 |

### Tỷ lệ WAPE theo ngày: TB_CO_VE ÷ trung bình 14 ngày

| Bộ dữ liệu | Vai trò | Tỷ lệ theo ngày | Tỷ lệ tổng 7 ngày |
|---|---|---:|---:|
| Mô phỏng v2 — holdout 8/2026 (4 gốc) | CHỌN | 0,98 | 0,88 |
| KiotViet 09/2026 — gốc 08, 10 (8–10 ngày lịch sử), 16, 23/09 | CHỌN | 1,00 | 0,99 |
| Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc) | CHỌN | 0,95 | 0,81 |
| KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11) | XÁC NHẬN | 0,93 | 0,84 |
| KiotViet 16–30/11 KHÔNG có tháng 9 — như cửa hàng mới mở | XÁC NHẬN | 1,00 | 1,00 |

## 3. Độ nhạy tham số (WAPE theo ngày / lệch của TB_CO_VE)

Quy tắc (đặt trước): k_dài ≤ 28; |lệch| ≤ 5% trên bộ mô phỏng v2 và bộ hóa đơn mẫu;
trong các cặp còn lại, WAPE theo ngày trung bình thấp nhất trên các bộ CHỌN. Bộ XÁC NHẬN không dùng để chọn.

| k_dài | k_nhóm | Mô phỏng v2 | KiotViet 09/2026 | Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc) | KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11) (xác nhận) | KiotViet 16–30/11 KHÔNG có tháng 9 (xác nhận) |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 68,9% / -2,1% | 144,7% / 24,0% | 36,0% / 4,1% | 141,9% / 30,9% | 141,9% / 30,9% |
| 0 | 2 | 68,8% / -2,6% | 142,6% / 17,4% | 34,9% / -3,6% | 140,0% / 27,2% | 135,1% / 16,9% |
| 0 | 4 | 68,8% / -3,2% | 141,5% / 12,6% | 35,8% / -10,1% | 138,3% / 23,8% | 131,3% / 7,2% |
| 0 | 7 | 68,8% / -4,0% | 140,8% / 7,5% | 37,3% / -18,3% | 136,2% / 19,2% | 128,1% / -2,7% |
| 0 | 14 | 68,9% / -5,6% | 140,9% / 0,1% | 42,8% / -32,4% | 132,8% / 10,6% | 125,1% / -15,8% |
| 14 | 0 | 67,5% / -2,8% | 144,5% / 23,9% | 34,7% / 1,6% | 133,7% / 20,7% | 141,9% / 30,9% |
| 14 | 2 | 67,5% / -3,4% | 142,4% / 17,3% | 34,3% / -6,0% | 132,4% / 17,7% | 135,1% / 16,9% |
| 14 | 4 | 67,6% / -3,9% | 141,3% / 12,6% | 35,3% / -12,3% | 131,4% / 15,1% | 131,3% / 7,2% |
| 14 | 7 | 67,6% / -4,6% | 140,6% / 7,4% | 37,4% / -20,4% | 130,0% / 11,5% | 128,1% / -2,7% |
| 14 | 14 | 67,9% / -6,2% | 140,7% / 0,1% | 43,5% / -34,1% | 127,8% / 4,7% | 125,1% / -15,8% |
| 28 | 0 | 67,3% / -3,0% | 144,5% / 23,9% | 34,3% / 0,7% | 132,1% / 18,3% | 141,9% / 30,9% |
| 28 | 2 | 67,3% / -3,6% | 142,3% / 17,3% | 34,1% / -6,7% | 131,0% / 15,6% | 135,1% / 16,9% |
| 28 | 4 | 67,3% / -4,1% | 141,2% / 12,6% | 35,2% / -13,1% | 130,0% / 13,0% | 131,3% / 7,2% |
| 28 | 7 | 67,4% / -4,9% | 140,5% / 7,4% | 37,4% / -21,0% | 128,8% / 9,7% | 128,1% / -2,7% |
| 28 | 14 | 67,7% / -6,5% | 140,7% / 0,1% | 43,7% / -34,6% | 126,8% / 3,3% | 125,1% / -15,8% |
| 56 | 0 | 67,1% / -3,2% | 144,5% / 23,9% | 34,1% / 0,0% | 131,1% / 16,7% | 141,9% / 30,9% |
| 56 | 2 | 67,2% / -3,8% | 142,3% / 17,3% | 34,1% / -7,4% | 130,0% / 14,0% | 135,1% / 16,9% |
| 56 | 4 | 67,2% / -4,3% | 141,2% / 12,5% | 35,2% / -13,7% | 129,1% / 11,6% | 131,3% / 7,2% |
| 56 | 7 | 67,3% / -5,1% | 140,5% / 7,4% | 37,5% / -21,6% | 128,0% / 8,4% | 128,1% / -2,7% |
| 56 | 14 | 67,6% / -6,6% | 140,7% / 0,1% | 43,9% / -35,1% | 126,2% / 2,3% | 125,1% / -15,8% |

- Cặp tốt nhất theo quy tắc trên: k_dài = 28, k_nhóm = 0 (WAPE trung bình các bộ chọn 82,0%).
- Code đang dùng k_dài = 28, không co về nhóm hàng — **khớp** quy tắc.

## 4. Giới hạn

1. Không có số liệu RSMart bán thật; KiotViet chỉ giữ 100 hóa đơn cuối mỗi ngày (số theo ngày gồ ghề).
2. Ý tưởng đến từ bài chấm tiến tháng 11 (`AI01_FORWARD_TEST_KIOTVIET_2026-11.md`) → phần xác nhận tháng 11 không
   hoàn toàn độc lập, dù tham số chọn trên bộ khác.
3. Trung bình dài phản ứng chậm hơn khi mức bán đổi thật (mặt hàng mới nổi, đổi giá, đổi trưng bày); hệ số mùa
   vụ S9 bù phần mùa / lễ. Bảng điểm hằng tuần trên hóa đơn RSMart là nơi quyết định.
4. Bộ mô phỏng v2 dùng nhóm lá (category_id), KiotViet và RSMart dùng nhóm cấp 1.

## 5. Kết luận

- TB_CO_VE tốt hơn trung bình 14 ngày trên 4/5 bộ dữ liệu theo WAPE theo ngày; không tệ hơn ở bộ nào.
- Khi chưa có lịch sử dài hơn 14 ngày (cửa hàng mới, tháng 11 không có tháng 9), TB91 = TB14 nên hai phương pháp cho cùng kết quả — lợi ích chỉ đến khi có đủ vài tháng hóa đơn.
- Đã thêm vào bảng điểm AI-01 như một lựa chọn (`Cau_hinh.ai.phuongPhapDuBao = TB_CO_VE`); không đổi mặc định.
- Khi cửa hàng mới bán (< 28 ngày hóa đơn), AI vẫn dùng lịch sử khởi động (S8) và trung bình 14 ngày.
