# RETAILSMART — BÁO CÁO GỢI Ý GIẢM GIÁ HÀNG CẬN HẠN (AI-03)
**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)<br>
**Ngày đánh giá:** 2026-10-30 (ĐÁNH GIÁ THỰC TẾ (LIVE_DATE))<br>
**Thời điểm quét:** 2026-10-30 22:00:57 | **Thời gian xử lý:** 0.45 giây<br>
**Quyền truy cập:** MongoDB READ-ONLY 100% | **Phạm vi phân tích:** Cấp độ `SKU × Lô hàng`

---

## 1. TỔNG QUAN KẾT QUẢ ĐÁNH GIÁ (2 LÔ CẬN HẠN 1–7 NGÀY)

| Phân loại đề xuất | Số lượng lô | Tỷ lệ (%) | Ý nghĩa nghiệp vụ |
|:---|:---:|:---:|:---|
| **`SUGGESTED`** | **1** | 50.0% | Đề xuất mức giảm giá hợp lệ để kích cầu, giải phóng hàng tồn trước HSD. |
| **`NO_DISCOUNT_NEEDED`** | **1** | 50.0% | Nhu cầu dự kiến đủ tiêu thụ hết hàng (IPR ≤ 0.70); giữ nguyên giá bán. |
| **`NO_SAFE_DISCOUNT`** | **0** | 0.0% | Biên gộp ban đầu ≤ 5%; không thể giảm giá mà vẫn bảo đảm lãi tối thiểu. |
| **`PROMOTION_ALREADY_ACTIVE`** | **0** | 0.0% | Đang có khuyến mãi bao phủ hoặc vượt mức đề xuất cận hạn. |
| **`PROMOTION_CONFLICT`** | **0** | 0.0% | Xung đột khuyến mãi hoặc chương trình hiện hành vi phạm an toàn. |
| **Loại trừ khác** | **0** | 0.0% | Lô hỏng, tồn kho = 0, hàng ngừng kinh doanh hoặc thiếu dữ liệu. |

> **Quy tắc an toàn tài chính bắt buộc:**
> - Mọi mức giảm giá đều bị khống chế tối đa **30%** (`MAX_DISCOUNT_RATE`).
> - Biên lợi nhuận gộp sau giảm giá và sau khi làm tròn giá VND luôn bảo đảm **≥ 5,00%** (`MIN_GROSS_MARGIN`).
> - Mọi đề xuất mang trạng thái **`CHO_PHE_DUYET`**; hệ thống **tuyệt đối không tự động thay đổi giá bán hoặc áp dụng khuyến mãi** trong cơ sở dữ liệu.

---

## 2. DANH SÁCH CHI TIẾT CÁC LÔ HÀNG ĐƯỢC ĐỀ XUẤT GIẢM GIÁ

| Mã SKU | Mã lô | Tên sản phẩm | HSD (Còn lại) | Tồn lô | Giá gốc (VND) | Mức giảm | Giá sau giảm (VND) | Biên gộp | Rủi ro | Trạng thái |
|:---|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
| `SP_201` | `LH202610_0795` | Sữa chua ăn vị dâu VinMart | 2026-11-02 (3d) | **49** | 28,000 | **10.7%** | **25,000** | 20.0% | `MEDIUM` | `SUGGESTED` |
| `SP_202` | `LH202610_0796` | Sữa chua ăn nha đam VinMar | 2026-11-04 (5d) | **34** | 28,000 | **0.0%** | **28,000** | 28.6% | `LOW` | `NO_DISCOUNT_NEEDED` |

---

## 3. PHÂN TÍCH QUY TRÌNH KỸ THUẬT VÀ TOÁN HỌC

### A. Công thức trần giảm giá an toàn vốn (`max_safe_discount`)
```
d_max_safe = min(30%, 1 - C / (0.95 * P_0))
```
- Bảo đảm giá bán sau giảm $P_d = P_0 \times (1 - d)$ luôn thỏa mãn:
```
GM = (P_d - C) / P_d >= 5.00%
```

### B. Cơ chế làm tròn giá VND an toàn
- Giá bán sau giảm được làm tròn theo bội số 500 VND.
- Khi giá làm tròn candidate rơi xuống dưới ngưỡng giá an toàn tối thiểu $P_{min\_safe} = C / 0.95$, thuật toán **tự động làm tròn lên (round UP)** để triệt tiêu nguy cơ vi phạm biên lợi nhuận 5%.

### C. Phân bổ nhu cầu theo FEFO (Không trừ trùng nhu cầu giữa các lô)
- Khi một SKU có nhiều lô hàng cận hạn khác nhau, nhu cầu tiêu thụ hàng ngày được phân bổ ưu tiên cho lô có HSD cận nhất trước theo nguyên tắc **FEFO (First Expired, First Out)**.
- Chỉ khi lô cận hơn được tiêu thụ hết, phần nhu cầu còn dư mới chuyển tiếp sang các lô tiếp theo. Tuyệt đối không dùng toàn bộ nhu cầu SKU để nhân bản độc lập cho từng lô.

---

## 4. NGUỒN GỐC DỮ LIỆU & GIỚI HẠN THỰC THI (DATA PROVENANCE)

- **Nguồn gốc dữ liệu nhu cầu:** Sử dụng `MockNearExpiryDemandProvider` gắn nhãn **`MO_PHONG_KIEM_THU_AI03`** phục vụ kiểm thử thuật toán và quy tắc nghiệp vụ. **Tuyệt đối không sử dụng mô hình Kaggle Ecuador của AI-01**.
- **Nguồn gốc giá bán & giá vốn:**
  - Giá bán trích xuất từ `San_pham.giaBanHienTai` (gắn nhãn `MO_PHONG_TU_FILE_GOC`).
  - Giá vốn trích xuất từ `Lo_hang.giaNhapMoiDonVi` (gắn nhãn `GIA_VON_THAM_KHAO_TU_SAN_PHAM`, chưa phải giá vốn kiểm toán thực tế).
- **Mốc thời gian đánh giá:** ĐÁNH GIÁ THỰC TẾ (LIVE_DATE). Khi chạy mô phỏng mốc ngày trong quá khứ trên snapshot hiện tại, số liệu mang tính chất minh họa kịch bản, không đại diện cho sổ cái tồn kho lịch sử.

---

## 5. HƯỚNG DẪN TÁI LẬP & KIỂM THỬ (REPRODUCIBILITY GUIDE)

```bash
# Kích hoạt môi trường ảo
source ai/.venv/bin/activate

# Chạy toàn bộ bài kiểm thử tự động của AI-03
python -m unittest ai/tests/test_ai03_pricing.py

# Chạy phân tích giảm giá tại mốc ngày hiện tại
python ai/src/pricing/runner.py

# Chạy phân tích giảm giá tại mốc ngày cụ thể (ví dụ: mốc khởi tạo cơ sở dữ liệu 2026-10-08)
python ai/src/pricing/runner.py --date 2026-10-08
```
