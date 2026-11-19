# AI-01 v5 — LightGBM học thêm từ hóa đơn thật của một cửa hàng Việt Nam (KiotViet)

_Sinh tự động bởi `ai/src/retailsmart_train_v5.py` lúc 19/11/2026 10:18 — mọi số trong báo cáo do code tính (INV-13)._

> **Phạm vi dữ liệu:** hóa đơn tháng 9/2026 của **một cửa hàng tiện lợi khác (không phải RSMart)**, file chỉ có 100 hóa đơn cuối mỗi ngày. Phần 10/2025–08/2026 là **mô phỏng neo theo mức bán thật**. Kết quả dưới đây **không phải độ chính xác tại RSMart**; khi RSMart có hóa đơn, dự báo chính vẫn là trung bình 14 ngày (chủ dự án chốt 17/11) và mô hình chỉ thay khi thắng ≥ 8 tuần trên hóa đơn RSMart.

## 1. Dữ liệu

| Mục | Giá trị |
|---|---|
| Bộ v2 (RSMart mô phỏng) | 673 mặt hàng, gốc mỗi 3 ngày (166 gốc), 2,346,078 dòng huấn luyện |
| Bộ KiotViet `kiotviet_neo_v1` | 1,336 mặt hàng × 2025-10-01 → 2026-09-30 (487,640 dòng), gốc mỗi 6 ngày (38 gốc), 1,066,128 dòng huấn luyện |
| File gốc | 7,003 dòng → 5,844 dòng sạch; bỏ: ma_hoa_don_la 14, thuoc_la_dong 1,133, khong_ghep_nhom_dong 1, khong_ghep_don_vi_dong 0, so_luong_khong_duong 0 |
| Hệ số nhân (hóa đơn thật / hóa đơn trong file) | TB 9.61 (từ 5.57 đến 10.96); ≈ 976 hóa đơn/ngày |
| Mức bán gốc cho phần kéo dài | chỉ 2026-09-01 → 2026-09-16 |
| Nhóm cấp 1 / đơn vị trong bảng mã | 13 / 32 |
| Kiểm rò rỉ | Không rò rỉ: 26 đặc trưng × 21 bước giữ nguyên khi đổi dữ liệu sau 2026-06-30. (v2) · Không rò rỉ: 26 đặc trưng × 21 bước giữ nguyên khi đổi dữ liệu sau 2026-06-30. (KiotViet) |

Giới hạn: File chỉ có 100 hóa đơn cuối mỗi ngày (≈ 22:00–24:00): nhóm bán đêm bị phóng to, không sửa được vì thiếu dữ liệu ban ngày. Số tháng 9 = số trong file × hệ số ≈ 10 → chuỗi ngày gồ ghề (bội số ≈ 10). Phần 10/2025–08/2026 là mô phỏng neo theo mức bán thật; hệ số lễ / Tết / thời tiết là POC chưa kiểm chứng.

## 2. Huấn luyện

- Tham số LightGBM lấy từ Optuna của v4 (`lgb_retailsmart_sku_21d_v4.joblib`): num_leaves 38, learning_rate 0.0640, tweedie 1.538.
- Dừng sớm trên tháng 7 của cả hai bộ (84,378 điểm): 59 cây, 14 giây.
- Khoảng P50/P90/P95 hiệu chỉnh (conformal) trên 84,378 điểm tháng 7.

## 3. (b) 17–30/09/2026 — hóa đơn THẬT KiotViet, mô hình chưa từng thấy

Gốc 2026-09-16, 2026-09-23, dự báo 7 ngày, nhóm nhanh + vừa (≥ 0,6 đơn vị/ngày). 18,704 điểm.

| Phương pháp | WAPE theo ngày | Lệch theo ngày | WAPE tổng 7 ngày / mặt hàng | Lệch 7 ngày |
|---|---:|---:|---:|---:|
| Trung bình 14 ngày | 139.69% | +14.90% | 82.56% | +14.90% |
| Trung bình 14 ngày × hệ số thứ của cửa hàng | 139.59% | +14.90% | 82.56% | +14.90% |
| TSB (hàng bán chậm, gián đoạn) | 124.94% | -4.15% | 74.61% | -4.15% |
| **Mô hình LightGBM v5** | 130.97% | -0.57% | 76.33% | -0.57% |
| LightGBM v5, hàng gián đoạn dùng TSB | 125.24% | -7.55% | 74.07% | -7.55% |
| Mô hình LightGBM v4 | 133.40% | -35.08% | 92.39% | -35.08% |

Tỷ lệ WAPE v5 / phương pháp nền mạnh nhất (trung bình 14 ngày hoặc × hệ số thứ): 0.938 (gate §16.3 cần ≤ 0,95 — chỉ là tín hiệu vì số thật đã nhân hệ số).
Độ phủ P90 trên bài này: 0.904.

## 4. (a) Holdout tháng 8 mô phỏng v2 (so trực tiếp với v4)

| Mô hình | WAPE nhanh + vừa | Lệch | WAPE mọi mặt hàng |
|---|---:|---:|---:|
| v5 | 66.09% | -2.56% | 70.04% |
| v4 | 65.63% | -1.62% | 69.34% |
| Trung bình 14 ngày | 67.86% | -2.13% | 71.09% |

## 5. (c) Bộ hóa đơn mẫu RSMart (35 ngày)

Tỷ lệ dự báo 7 ngày / mức bán 28 ngày thực, trung vị (1,00 = đúng mức):

- v5: 1.00 (từ 0.87 đến 1.14)
- v4: 0.96 (từ 0.68 đến 1.11)

## 6. Cổng dùng v5 làm mô hình mặc định (chủ dự án chốt 19/11/2026)

- (b) WAPE nhanh + vừa theo ngày của v5 thấp hơn v4: **đạt**
- (c) |1 − tỷ lệ| của v5 không quá v4 + 0.05: **đạt**
- Kết luận: **ĐẠT — đủ điều kiện thay v4**

## 7. Đặc trưng quan trọng nhất (gain)

| Đặc trưng | Gain |
|---|---:|
| sales_mean_28d_origin | 29,664,173 |
| sales_mean_14d_origin | 6,497,147 |
| sales_mean_7d_origin | 5,608,222 |
| sales_zero_ratio_14d_origin | 1,748,211 |
| cat_idx | 210,600 |
| lunar_day | 141,659 |
| unit_idx | 139,126 |
| lunar_month | 132,759 |
| days_to_tet | 125,081 |
| on_promotion | 121,194 |

_Thời gian chạy: 27 giây._
