# AI-01 v4 — báo cáo huấn luyện & đánh giá (`lgb_retailsmart_sku_21d_v4`)

Sinh tự động bởi `ai/src/retailsmart_train.py` lúc 2026-11-17 19:43. Dữ liệu: **mô phỏng** `synthetic_mini_store_v2` (SHA-256 `ed2eae10b2bfe2ad…`) — kết quả chỉ chứng minh mô hình học được quy luật của bộ sinh dữ liệu, **không phải độ chính xác tại cửa hàng**. Nhãn `TRAINED_ON_SYNTHETIC_RETAILSMART_DATA`.

## 1. Thay đổi so với v3 (Phase 6 · S3 — chủ dự án chốt 17/11/2026)

- Dự báo **21 ngày** (v3: 7) — AI-04 không còn phải lặp mẫu hình tuần cho ngày 8–21.
- **Bỏ mã hàng khỏi đặc trưng**; nhóm hàng cấp 1 (13 nhóm) thay nhóm lá; bỏ giá tuyệt đối, thêm tỷ lệ giá / trung bình 28 ngày.
- Thêm âm lịch Việt Nam (ngày, tháng âm, mùng 1/rằm, số ngày tới Tết — UTC+7), tuần lương, KM đã lên lịch.
- Optuna 12 lượt + dừng sớm (145 cây; v3: 120 cây cố định — F-12).
- Khoảng dự báo P50/P90/P95 cho mọi phương pháp (split-conformal theo mức dự báo × khoảng ngày — F-05).
- Kiểm rò rỉ (`verify_leakage_immunity`): Không rò rỉ: 26 đặc trưng × 21 bước giữ nguyên khi đổi dữ liệu sau 2026-06-30.

## 2. Dữ liệu

- Huấn luyện: 166 gốc mỗi 3D từ 2025-01-29 đến 2026-06-09, 2,346,078 mẫu (mục tiêu ≤ 30/06/2026). 673 mã có lịch sử, 23 mã chưa có.
- Dừng sớm / Optuna: gốc 2026-06-30, 2026-07-03 (28,266 mẫu). Hiệu chỉnh khoảng dự báo: gốc 2026-07-06, 2026-07-09 (28,266 điểm).
- Holdout tháng 8: 4 cửa sổ tuần (18,844 điểm) + gốc 2026-07-31, 2026-08-07 21 ngày (28,266 điểm). Phân loại cầu (Syntetos–Boylan) tại gốc đầu: INTERMITTENT 429, SMOOTH 211, LUMPY 28, NO_DEMAND 5.

## 3. Holdout 7 ngày — mọi phương pháp

| Phương pháp | WAPE nhanh+vừa | Lệch nhanh+vừa | WAPE tất cả | Độ phủ P90 | Độ phủ P95 | Pinball P90 hàng gián đoạn |
|---|---:|---:|---:|---:|---:|---:|
| Trung bình 14 ngày (`BASELINE_MA14`) | 67.86% | -2.13% | 71.09% | 0.895 | 0.949 | 0.247 |
| Trung bình 14 ngày × hệ số thứ của cửa hàng (`MA14_THEO_THU`) | 67.08% | -2.13% | 70.34% | 0.893 | 0.944 | 0.246 |
| TSB (hàng bán chậm, gián đoạn) (`TSB`) | 67.07% | -3.51% | 70.33% | 0.890 | 0.940 | 0.243 |
| Mô hình LightGBM v4 (`LGBM_V4`) | 65.63% | -1.62% | 69.34% | 0.902 | 0.944 | 0.232 |
| LightGBM v4, hàng gián đoạn dùng TSB (`LGBM_TSB`) | 65.76% | -1.94% | 69.08% | 0.892 | 0.943 | 0.243 |

Tham chiếu v3 (`lgb_retailsmart_sku_7d_v3`, metadata artifact, cùng 4 cửa sổ, mọi mặt hàng): WAPE 68.40%, lệch -2.48%.

## 4. Holdout 21 ngày — WAPE nhanh+vừa theo khoảng ngày

| Phương pháp | 1–7 | 8–14 | 15–21 | Độ phủ P90 (21 ngày) |
|---|---:|---:|---:|---:|
| Trung bình 14 ngày | 67.42% | 67.95% | 68.36% | 0.898 |
| Trung bình 14 ngày × hệ số thứ của cửa hàng | 66.75% | 67.19% | 67.58% | 0.895 |
| TSB (hàng bán chậm, gián đoạn) | 66.65% | 67.11% | 67.75% | 0.891 |
| Mô hình LightGBM v4 | 65.68% | 65.78% | 66.00% | 0.904 |
| LightGBM v4, hàng gián đoạn dùng TSB | 65.87% | 65.90% | 66.05% | 0.894 |

## 5. Quality gate §16.3 cho LightGBM v4 (trên dữ liệu mô phỏng — tham khảo)

| Tiêu chí | Kết quả | Số liệu |
|---|---|---|
| WAPE nhanh+vừa ≤ 0,95 × baseline mạnh nhất | CHƯA ĐẠT | 65.63% / 67.08% (Trung bình 14 ngày × hệ số thứ của cửa hàng) = 0.978 |
| |Lệch| ≤ 5% | ĐẠT | -1.62% |
| Độ phủ P90 ∈ [0,85; 0,95] | ĐẠT | 0.902 |

Trên hóa đơn thật, dự báo chính vẫn là trung bình 14 ngày cho tới khi một phương pháp thắng ≥ 8 tuần **và** quản lý bật trong Thiết lập (chủ dự án chốt 17/11/2026).

## 6. Kiểm trên bộ hóa đơn mẫu 35 ngày (sinh qua API POS)

Mặt hàng bán ≥ 20 đơn vị trong 28 ngày: dự báo trung bình 7 ngày của v4 / mức bán trung bình 28 ngày. Trung vị 0.96, thấp nhất 0.68, cao nhất 1.11.

| Mã hàng | Bán TB 28 ngày | v4 dự báo TB | Tỷ lệ |
|---|---:|---:|---:|
| SP000001 | 2.29 | 2.47 | 1.08 |
| SP000013 | 3 | 2.96 | 0.99 |
| SP000041 | 1.79 | 1.71 | 0.96 |
| SP000043 | 1.46 | 1.32 | 0.9 |
| SP000048 | 1 | 1.06 | 1.06 |
| SP000067 | 3.18 | 2.78 | 0.87 |
| SP000086 | 0.86 | 0.92 | 1.07 |
| SP000089 | 3.07 | 2.99 | 0.97 |
| SP000178 | 1.14 | 1.02 | 0.89 |
| SP000193 | 8.29 | 5.63 | 0.68 |
| SP000196 | 9.11 | 7.39 | 0.81 |
| SP000197 | 4.04 | 3.86 | 0.96 |
| SP000233 | 2.21 | 2.46 | 1.11 |

## 7. Đặc trưng quan trọng nhất (gain)

| # | Đặc trưng | Gain |
|---:|---|---:|
| 1 | `sales_mean_28d_origin` | 14,180,216 |
| 2 | `sales_mean_14d_origin` | 3,107,340 |
| 3 | `sales_mean_7d_origin` | 2,680,876 |
| 4 | `sales_zero_ratio_14d_origin` | 854,724 |
| 5 | `cat_idx` | 124,734 |
| 6 | `on_promotion` | 115,850 |
| 7 | `day_of_week` | 105,718 |
| 8 | `lunar_day` | 104,596 |
| 9 | `unit_idx` | 103,515 |
| 10 | `lunar_month` | 93,899 |
| 11 | `month` | 69,844 |
| 12 | `is_holiday` | 68,429 |

## 8. Siêu tham số (Optuna)

```json
{
 "boosting_type": "gbdt",
 "colsample_bytree": 0.6586350371943406,
 "learning_rate": 0.06403917924743228,
 "max_depth": -1,
 "metric": "mae",
 "min_child_samples": 35,
 "n_estimators": 1500,
 "n_jobs": 4,
 "num_leaves": 38,
 "objective": "tweedie",
 "random_state": 42,
 "reg_lambda": 0.003613272118980101,
 "subsample": 0.6985290169422372,
 "subsample_freq": 1,
 "tweedie_variance_power": 1.5382216548074432
}
```

Thời gian: Optuna 109s, huấn luyện 11s, tổng 127s (4 luồng).
