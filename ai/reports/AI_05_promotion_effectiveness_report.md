# RETAILSMART — BÁO CÁO ĐÁNH GIÁ HIỆU QUẢ KHUYẾN MÃI (AI-05)

**Hệ thống:** Cửa hàng bán lẻ RETAILSMART (`CH001`)
**Ngày xuất báo cáo:** 2026-10-30 | **Môi trường:** Simulation POC (Kiểm thử có kiểm soát)
**Quyền truy cập:** MongoDB READ-ONLY 100% | **Quy chuẩn dữ liệu:** Nhãn `MO_PHONG_KIEM_THU_AI05`
**Bộ tạo dữ liệu mô phỏng:** `MockSalesHistoryProvider` (Seed cố định: 42, FEFO, Không bán âm, Không bán quá hạn)

> [!IMPORTANT]
> **THÔNG BÁO PHÂN TÁCH KIỂM TOÁN (AUDIT-02):**
> Báo cáo này phân tách tuyệt đối thành hai nhóm độc lập:
> - **Nhóm A (34 chương trình):** 34 chương trình khuyến mãi thực tế trích xuất từ MongoDB (`Khuyen_mai`), được đánh giá bằng dữ liệu bán hàng mô phỏng. Toàn bộ tỷ lệ phần trăm phân bố ở Mục 1 được tính toán dựa trên **mẫu số chuẩn xác là 34**.
> - **Nhóm B (3 kịch bản):** Các kịch bản kiểm thử giả định và biên nhân tạo (giải phóng cận hạn SP_201 từ AI-03, vi phạm trần giảm giá, sản phẩm mới có Baseline = 0). **Nhóm B không được cộng gộp vào mẫu số tỷ lệ của Nhóm A**.

---

## 1. TỔNG QUAN HIỆU QUẢ 34 CHƯƠNG TRÌNH DANH MỤC MONGODB (NHÓM A)

*(Đánh giá bằng dữ liệu bán hàng mô phỏng; Mẫu số: 34 chương trình)*

### A. Phân bố theo Trạng thái Kết luận (Outcome Status)
| Trạng thái kết luận | Số lượng | Tỷ lệ (%) (N=34) | Ý nghĩa kinh doanh & Giải pháp quản trị |
|:---|:---:|:---:|:---|
| **`HIGHLY_EFFECTIVE`** | **10** | 29.4% | Thành công vượt trội: Tăng trưởng sản lượng >= 20%, Lợi nhuận gộp tạo thêm > 0, An toàn vốn. |
| **`MODERATELY_EFFECTIVE`** | **5** | 14.7% | Đạt kỳ vọng: Tăng trưởng sản lượng 15% - 20%, Lợi nhuận gộp tạo thêm > 0, An toàn vốn. |
| **`MARGIN_DILUTION_TRAP`** | **0** | 0.0% | Bẫy pha loãng lợi nhuận: Sản lượng tăng mạnh nhưng Lợi nhuận gộp tạo thêm bị ÂM do giảm giá quá mức. |
| **`VOLUME_GROWTH_NO_PROFIT_GAIN`** | **0** | 0.0% | Sản lượng tăng nhưng Lợi nhuận gộp không đổi (Incremental GP = 0). |
| **`MIXED_RESULT`** | **6** | 17.6% | Kết quả hỗn hợp (Sản lượng tăng nhẹ hoặc lợi nhuận biến động nhẹ). |
| **`LOW_EFFECTIVE`** | **4** | 11.8% | Hiệu quả thấp: Tăng trưởng sản lượng 5% - 15%, chưa đạt ngưỡng kỳ vọng 15%. |
| **`INEFFECTIVE`** | **9** | 26.5% | Không hiệu quả: Tăng trưởng sản lượng < 5%, không kích thích được sức mua so với ngày thường. |
| **`FINANCIAL_SAFETY_VIOLATION`** | **0** | 0.0% | Vi phạm an toàn tài chính: Biên gộp < 5% hoặc Giảm giá > 30% (Quyền phủ quyết an toàn vốn). |
| **`NO_REVENUE`** | **0** | 0.0% | Không phát sinh doanh thu trong giai đoạn khuyến mãi. |
| **`INSUFFICIENT_DATA`** | **0** | 0.0% | Thiếu dữ liệu quan sát thiết yếu để phân loại hiệu quả. |
| **`INSUFFICIENT_BASELINE`** | **0** | 0.0% | Thiếu cơ sở so sánh: Sản phẩm mới có Baseline = 0, không thể kết luận hiệu quả tương đối. |
| **TỔNG CỘNG** | **34** | **100.0%** | Mẫu số tính toán độc lập của Nhóm A. |

### B. Phân bố theo An toàn Vốn & Quyền Phủ quyết Tài chính
| Trạng thái an toàn tài chính | Số lượng | Tỷ lệ (%) (N=34) | Ý nghĩa |
|:---|:---:|:---:|:---|
| **`SAFE`** | **34** | 100.0% | Biên gộp >= 5% và Giảm giá <= 30% trên toàn bộ các dòng hàng. |
| **`MARGIN_VIOLATION`** | **0** | 0.0% | Biên lợi nhuận gộp thực tế < 5.0%. |
| **`DISCOUNT_CAP_VIOLATION`** | **0** | 0.0% | Mức chiết khấu đơn giá > 30.0%. |
| **`CRITICAL_DOUBLE_VIOLATION`** | **0** | 0.0% | Vi phạm đồng thời cả biên gộp < 5% và chiết khấu > 30%. |
| **TỔNG CỘNG** | **34** | **100.0%** | Mẫu số tính toán độc lập của Nhóm A. |

---

## 2. BẢNG CHI TIẾT ĐÁNH GIÁ 34 CHƯƠNG TRÌNH DANH MỤC MONGODB (NHÓM A)

| Mã KM | Tên chương trình | Doanh thu (VND) | Biên gộp | Sản lượng Baseline | Sản lượng During | Sales Uplift | GP Uplift | Incremental GP (VND) | An toàn vốn | Kết luận hiệu quả |
|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
| `KM_CH001_001` | Tết Ất Tỵ - bánh kẹo | 216,506,800 | 28.1% | 8362.0 | 8779.0 | **+5.0%** | -12.7% | **-8,818,700** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_002` | Tết Ất Tỵ - nước giải khát | 293,901,100 | 28.9% | 7532.0 | 8215.0 | **+9.1%** | -2.3% | **-1,965,650** | `SAFE` | **`LOW_EFFECTIVE`** |
| `KM_CH001_003` | Tết Ất Tỵ - gạo | 334,131,000 | 28.5% | 2304.5 | 2693.0 | **+16.9%** | +11.4% | **+9,756,000** | `SAFE` | **`MODERATELY_EFFECTIVE`** |
| `KM_CH001_004` | Tết Ất Tỵ - gia vị | 243,431,200 | 28.8% | 6021.0 | 6981.0 | **+15.9%** | +7.0% | **+4,572,200** | `SAFE` | **`MODERATELY_EFFECTIVE`** |
| `KM_CH001_005` | Đầu năm - hóa phẩm | 641,484,700 | 28.3% | 5888.0 | 6401.0 | **+8.7%** | +3.8% | **+6,684,700** | `SAFE` | **`MIXED_RESULT`** |
| `KM_CH001_006` | Tháng 3 - sản phẩm sữa | 203,701,200 | 27.7% | 4357.0 | 5119.0 | **+17.5%** | +8.6% | **+4,467,700** | `SAFE` | **`MODERATELY_EFFECTIVE`** |
| `KM_CH001_007` | Tháng 4 - mì bún phở | 111,453,360 | 28.5% | 3910.0 | 4823.0 | **+23.4%** | +12.1% | **+3,411,860** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_008` | 30/4 - đồ uống | 203,431,100 | 29.7% | 4372.0 | 5727.0 | **+31.0%** | +21.3% | **+10,601,600** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_009` | Hè 2025 - đồ uống | 237,124,360 | 28.8% | 6473.5 | 6673.0 | **+3.1%** | -7.2% | **-5,333,640** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_010` | Hè 2025 - chăm sóc cá nhân | 539,897,690 | 29.3% | 6441.0 | 7504.0 | **+16.5%** | +11.4% | **+16,226,690** | `SAFE` | **`MODERATELY_EFFECTIVE`** |
| `KM_CH001_011` | Tựu trường 2025 - bánh kẹo | 224,564,360 | 29.4% | 8090.5 | 8908.0 | **+10.1%** | -1.4% | **-921,140** | `SAFE` | **`LOW_EFFECTIVE`** |
| `KM_CH001_012` | Quốc khánh 2025 - thịt hải s | 168,410,040 | 29.4% | 2255.0 | 2842.0 | **+26.0%** | +21.4% | **+8,738,540** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_013` | Trung thu 2025 - bánh kẹo | 194,154,200 | 28.6% | 6406.5 | 7808.0 | **+21.9%** | +3.9% | **+2,072,200** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_014` | Tháng 10 - hóa phẩm | 558,077,480 | 28.1% | 4889.5 | 5583.0 | **+14.2%** | +7.5% | **+10,939,480** | `SAFE` | **`MIXED_RESULT`** |
| `KM_CH001_015` | Tháng 11 - sữa | 196,546,920 | 27.5% | 4313.5 | 4935.0 | **+14.4%** | +5.7% | **+2,914,920** | `SAFE` | **`MIXED_RESULT`** |
| `KM_CH001_016` | Cuối năm 2025 - bánh kẹo | 215,606,500 | 27.6% | 8524.5 | 8804.0 | **+3.3%** | -16.2% | **-11,478,000** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_017` | Cuối năm 2025 - đồ uống | 246,420,090 | 29.3% | 5568.0 | 7011.0 | **+25.9%** | +12.3% | **+7,932,840** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_018` | Tết Bính Ngọ - bánh kẹo | 211,609,450 | 26.4% | 8470.0 | 8766.0 | **+3.5%** | -20.8% | **-14,683,550** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_019` | Tết Bính Ngọ - nước giải khá | 297,523,060 | 28.5% | 7875.5 | 8555.0 | **+8.6%** | -6.5% | **-5,932,940** | `SAFE` | **`LOW_EFFECTIVE`** |
| `KM_CH001_020` | Tết Bính Ngọ - gạo | 359,039,000 | 28.4% | 2338.5 | 2861.0 | **+22.3%** | +18.1% | **+15,660,000** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_021` | Tết Bính Ngọ - gia vị | 215,706,000 | 28.2% | 5991.0 | 6166.0 | **+2.9%** | -7.6% | **-4,976,000** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_022` | Tháng 3/2026 - sữa | 202,638,920 | 27.3% | 4459.5 | 5149.0 | **+15.5%** | +3.0% | **+1,590,420** | `SAFE` | **`MODERATELY_EFFECTIVE`** |
| `KM_CH001_023` | 30/4/2026 - đồ uống | 154,993,810 | 28.4% | 4333.5 | 4462.0 | **+3.0%** | -11.6% | **-5,742,690** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_024` | Hè 2026 - đồ uống | 316,766,160 | 29.0% | 9114.0 | 8924.0 | **-2.1%** | -12.3% | **-12,911,590** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_025` | Hè 2026 - kem chống nắng và  | 647,864,400 | 29.4% | 6931.0 | 9012.0 | **+30.0%** | +21.8% | **+34,090,900** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_026` | Tựu trường 2026 - đồ ăn vặt | 193,552,600 | 28.2% | 7362.5 | 7847.0 | **+6.6%** | -10.7% | **-6,557,900** | `SAFE` | **`LOW_EFFECTIVE`** |
| `KM_CH001_027` | Quốc khánh 2026 - nước giải  | 92,975,400 | 28.9% | 2521.5 | 2623.0 | **+4.0%** | -7.8% | **-2,282,100** | `SAFE` | **`INEFFECTIVE`** |
| `KM_CH001_028` | Tháng 10/2026 - hóa phẩm | 897,772,400 | 28.4% | 7781.5 | 8910.0 | **+14.5%** | +8.9% | **+20,910,900** | `SAFE` | **`MIXED_RESULT`** |
| `KM_CH001_029` | Mì ăn liền mua nhiều 2025 | 45,456,500 | 30.5% | 2083.5 | 2189.0 | **+5.1%** | +5.0% | **+663,000** | `SAFE` | **`MIXED_RESULT`** |
| `KM_CH001_030` | Rau củ cuối tuần 2025 | 28,728,840 | 32.4% | 676.4 | 962.6 | **+42.3%** | +33.0% | **+2,309,890** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_031` | Thực phẩm chế biến 2025 | 96,900,000 | 28.9% | 2149.0 | 2376.0 | **+10.6%** | +7.5% | **+1,941,000** | `SAFE` | **`MIXED_RESULT`** |
| `KM_CH001_032` | Sữa Tết 2026 | 115,057,000 | 28.6% | 2475.0 | 3062.0 | **+23.7%** | +20.8% | **+5,677,500** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_033` | Thịt hải sản cuối tuần 2026 | 53,571,000 | 30.0% | 711.0 | 882.0 | **+24.1%** | +19.8% | **+2,659,000** | `SAFE` | **`HIGHLY_EFFECTIVE`** |
| `KM_CH001_034` | Rau củ cuối hè 2026 | 21,608,720 | 32.2% | 700.5 | 715.3 | **+2.1%** | -1.3% | **-90,900** | `SAFE` | **`INEFFECTIVE`** |

---

## 3. ĐÁNH GIÁ CÁC KỊCH BẢN KIỂM CHỨNG THỰC NGHIỆM & GIẢ ĐỊNH (NHÓM B - 3 KỊCH BẢN)

> [!NOTE]
> **Mục đích Nhóm B:** Nhóm B bao gồm các kịch bản kiểm thử giả định (Hypothetical Clearance Scenario từ AI-03) và các kịch bản biên nhân tạo (Synthetic Edge Tests) nhằm kiểm chứng các thuộc tính thuật toán:
> - Tích hợp giải phóng hàng cận hạn (Near-expiry Clearance Rate).
> - Quyền phủ quyết an toàn vốn khi vi phạm trần chiết khấu 30% và biên 5%.
> - Khả năng xử lý trường hợp Baseline bằng 0 (sản phẩm mới ra mắt).

### 3.1. Kịch bản giải phóng tồn kho cận hạn AI-03 (SP_201 & Lô LH202610_0795)
- **Nguồn kịch bản:** `HYPOTHETICAL_AI03_CLEARANCE_SCENARIO`
- **Sản phẩm:** `SP_201` (Sữa chua ăn vị dâu VinMart Good lốc 4 hộp).
- **Lô hàng mục tiêu:** `LH202610_0795`, Hạn sử dụng: `2026-11-02`.
- **Thông số giao dịch đã đối soát:**
  - Số lượng tồn cận hạn cần giải phóng: **49 lốc**.
  - Giá niêm yết ban đầu: **28.000 VND/lốc**.
  - Mức giảm giá khuyến nghị (AI-03): **3.000 VND/lốc** (~10,71%).
  - Giá bán thực tế sau giảm: **25.000 VND/lốc**.
  - Giá vốn tham khảo: **20.000 VND/lốc**.
  - Trần giảm giá theo dòng (`giamToiDaMoiDong`): Không giới hạn (đặc thù xả hàng tồn kho markdown).

#### Bảng đối soát tài chính cấp dòng hàng (Line-level Invariants):
| Ngày bán | Số lượng bán (lốc) | Đơn giá gốc | Tiền giảm/lốc | Giá bán thực tế | Doanh thu dòng | Giá vốn dòng (COGS) | Lãi gộp dòng | Chiết khấu dòng |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 30/10/2026 | 20,00 | 28.000 | 3.000 | 25.000 | 500.000 VND | 400.000 VND | 100.000 VND | 60.000 VND |
| 31/10/2026 | 29,00 | 28.000 | 3.000 | 25.000 | 725.000 VND | 580.000 VND | 145.000 VND | 87.000 VND |
| 01/11/2026 | 0,00 | 28.000 | 3.000 | 25.000 | 0 VND | 0 VND | 0 VND | 0 VND |
| **TỔNG CỘNG** | **49,00** | — | — | **25.000** | **1.225.000 VND** | **980.000 VND** | **245.000 VND** | **147.000 VND** |

#### Đối soát tài chính cấp chương trình:
- **Revenue (Doanh thu thực thu):** $49 \times 25.000 = \mathbf{1.225.000\ VND}$.
- **COGS (Tổng giá vốn):** $49 \times 20.000 = \mathbf{980.000\ VND}$.
- **Gross Profit (Lợi nhuận gộp):** $1.225.000 - 980.000 = \mathbf{245.000\ VND}$.
- **Gross Margin (Biên lợi nhuận gộp):** $245.000 / 1.225.000 = \mathbf{20,00\%}$ (An toàn, vượt xa ngưỡng tối thiểu 5,0%).
- **Total Discount Cost (Tổng chiết khấu):** $49 \times 3.000 = \mathbf{147.000\ VND}$.
- **Clearance Rate (Tỷ lệ giải phóng hàng cận hạn):** $49 / 49 = \mathbf{100,0\%}$ (Vượt ngưỡng 70,0%).
- **Tồn kho còn lại tại ngày hết hạn (02/11/2026):** **0 lốc**.
- **Giá trị rủi ro tại ngày hết hạn (`estimated_at_risk_value`):** **0 VND**.
- **Kết luận hiệu quả:** **`CLEARANCE_SUCCESS`**.

> [!TIP]
> **ĐỐI SOÁT ĐƠN VỊ TÍNH VÀ SỐ LƯỢNG NGUYÊN (CHECK-01 VERIFICATION):**
> - **Quy tắc đơn vị tính (UOM):** Sản phẩm `SP_201` có mã đơn vị `LOC` (Lốc). Theo collection `Don_vi_tinh` của MongoDB `Chuoi_Ban_le`, các đơn vị đếm rời rạc (`LOC`, `HOP`, `CHAI`, `LON`, `THUNG`, `CAI`,...) có thuộc tính `choPhepSoLe: false`. Chỉ 4 đơn vị đo lường liên tục (`KG`, `G`, `L`, `ML`) mới có `choPhepSoLe: true`.
> - **Số lượng bán mô phỏng nguyên:** `MockSalesHistoryProvider` và `VirtualHistoricalInventory.deplete_fefo` tuân thủ nghiêm ngặt thuộc tính `choPhepSoLe`:
>   - Ngày 30/10/2026: Nhu cầu sau uplift $15.6 \times 1.28 = 19.968 \implies$ làm tròn nguyên thành **20 lốc** (không để 19,97 lốc). Xuất bán 20 lốc, tồn lô còn $49 - 20 = 29$ lốc.
>   - Ngày 31/10/2026: Nhu cầu sau uplift $29.4 \times 1.28 = 37.632 \implies$ làm tròn nguyên thành 38 lốc. Tồn kho lô còn 29 lốc $\implies$ Xuất hết **29 lốc** (không bán vượt tồn, không để 29,03 lốc).
>   - Tổng xuất bán đúng **49 lốc**, các dòng hàng đều là số nguyên rời rạc.
> - **Khớp đối soát tài chính:** Doanh thu khớp tuyệt đối **1.225.000 VND**, Giá vốn **980.000 VND**, Lãi gộp **245.000 VND**, Biên gộp **20,00%**.

### 3.2. Các kịch bản kiểm thử biên nhân tạo (Synthetic Edge Tests)
| Mã kịch bản | Nguồn kịch bản | Mục đích kiểm thử | Kết quả đo lường | Phân loại & Cờ kiểm toán |
|:---|:---|:---|:---|:---|
| **`KM_TEST_DEEP_DISCOUNT`** | `SYNTHETIC_EDGE_TEST` | Kiểm thử quyền phủ quyết khi giảm giá 35% (vượt trần 30%) và biên gộp < 5% | Doanh số tăng vọt (+35%) nhưng vi phạm quy tắc an toàn vốn | **`FINANCIAL_SAFETY_VIOLATION`** (`LINE_DISCOUNT_EXCEEDS_30PCT`, `LINE_MARGIN_BELOW_5PCT`) |
| **`KM_TEST_ZERO_BASELINE`** | `SYNTHETIC_EDGE_TEST` | Kiểm thử sản phẩm mới không có lịch sử bán trước đó ($Q_{base} = 0$) | Baseline = 0, Uplift trả về `NULL` (`None`), giữ nguyên Doanh thu và Lãi gộp tuyệt đối | **`INSUFFICIENT_BASELINE`** (Cờ `BASELINE_ZERO`, không kết luận hiệu quả khi thiếu cơ sở so sánh) |

---

## 4. ĐỐI SOÁT CÁC BẤT BIẾN TÀI CHÍNH & MONGODB READ-ONLY (AUDIT-03 & AUDIT-04)

### A. Đối soát các bất biến tài chính (Financial Invariants)
1. **Bất biến Doanh thu:** $\text{Revenue} = \sum (q_i \times p_{actual,i})$ bảo đảm trên 100% dòng hàng chi tiết và 100% hóa đơn.
2. **Bất biến Giá vốn:** $\text{COGS} = \sum (q_i \times c_i)$ bảo đảm trên 100% dòng hàng theo đúng lô xuất kho FEFO.
3. **Bất biến Lợi nhuận gộp:** $\text{Gross Profit} = \text{Revenue} - \text{COGS}$ bảo đảm khớp cả cấp dòng hàng và cấp chương trình.
4. **Bất biến Biên lợi nhuận:** $\text{Gross Margin} = \text{Gross Profit} / \text{Revenue}$ khi $\text{Revenue} > 0$.
5. **Bất biến Chiết khấu:** Tổng tiền giảm giá bằng tổng chiết khấu từng dòng hàng; **không tính trùng tiền giảm giá vào chi phí vận hành chương trình**.
6. **Bất biến phi âm:** Doanh thu $\ge 0$, Giá bán $\ge 0$, không tồn tại doanh số âm.
7. **Bất biến tồn kho & xuất kho:**
   - Không bán vượt số lượng tồn kho khả dụng chưa hết hạn.
   - Không xuất bán bất kỳ sản phẩm nào có ngày bán $\ge$ ngày hết hạn.
   - Xuất kho tuân thủ nghiêm ngặt nguyên tắc FEFO (lô hết hạn trước xuất trước).
8. **Nhãn dữ liệu giá vốn:** Giá vốn trong mô phỏng được gắn nhãn **`GIA_VON_THAM_KHAO_MO_PHONG`**, không suy diễn thành số liệu kế toán thực tế đã kiểm toán độc lập.

### B. Kiểm toán MongoDB READ-ONLY & Đề xuất Cấu hình Phân quyền (CHECK-02)
1. **Thư viện MongoDB thực tế:** Module AI-05 sử dụng driver chính thức `mongodb` cho Node.js (phiên bản 6.x) thông qua tiến trình con gọi `backend/src/config/database.js` trong hàm `fetch_mongodb_promotions_via_node()`.
2. **Cách kết nối và truy vấn:**
   - Kết nối: Gọi `connectDB()` từ file cấu hình chuẩn của backend (`backend/src/config/database.js`).
   - Truy vấn: Sử dụng con trỏ đọc danh sách `.find({}).toArray()` trên 6 collection: `Khuyen_mai`, `San_pham`, `Danh_muc`, `Lo_hang`, `Ton_kho`, và `Don_vi_tinh`.
3. **Xác minh không có thao tác ghi dữ liệu:**
   - Hoàn toàn KHÔNG gọi bất kỳ phương thức làm biến đổi dữ liệu nào: không thêm, sửa, xóa, thay thế hoặc thay đổi index trong database.
   - Được kiểm chứng tự động bởi kiểm thử `test_case_35_zero_mongodb_writes` và `test_case_38_mongodb_read_only_code_inspection`.
4. **Vòng đời truy xuất dữ liệu (MongoDB vs JSON Cache):**
   - **Khi nào dùng MongoDB:** Khi khởi chạy runner (`get_promotion_catalog_data()`), hệ thống ưu tiên gọi `fetch_mongodb_promotions_via_node()` để đồng bộ snapshot mới nhất từ MongoDB `Chuoi_Ban_le` vào `promotions_snapshot.json` và `inventory_snapshot.json`.
   - **Khi nào dùng JSON cache:** Khi MongoDB không phản hồi, mạng ngoại tuyến, hoặc khi chạy các unit test độc lập nhanh chóng (`load_cached_data()`).
5. **Đề xuất cấu hình tài khoản READ-ONLY cho DBA (Không tự ý sửa đổi):**
   - Để tuân thủ nguyên tắc đặc quyền tối thiểu (Least Privilege), quản trị viên cơ sở dữ liệu có thể tạo một người dùng chuyên dụng chỉ có quyền đọc trên cơ sở dữ liệu `Chuoi_Ban_le` bằng lệnh MongoDB:
     ```javascript
     use Chuoi_Ban_le;
     db.createUser({
       user: "retailsmart_ai_reader",
       pwd: "<STRONG_PASSWORD_FROM_SECRETS_VAULT>",
       roles: [
         { role: "read", db: "Chuoi_Ban_le" }
       ]
     });
     ```
   - Antigravity tuân thủ quy tắc an toàn: tuyệt đối không tự ý chạy lệnh tạo người dùng hoặc phân quyền trên hệ thống thực tế; mọi thao tác cấu hình do DBA phụ trách thực hiện.

---

## 5. NGUỒN GỐC DỮ LIỆU & GIỚI HẠN THỰC THI (DATA PROVENANCE & POC DISCLAIMER)

- **Nguồn gốc dữ liệu bán hàng:** Dữ liệu bán hàng được sinh bởi bộ mô phỏng `MockSalesHistoryProvider` với nhãn **`MO_PHONG_KIEM_THU_AI05`** phục vụ thử nghiệm thuật toán POC.
- **Tuyên bố quan hệ nhân quả (Causality vs Association):** Mức tăng trưởng sản lượng (Sales Uplift) là chênh lệch toán học so với mô hình đối chứng chuẩn hóa theo thứ trong tuần (Matched-period Baseline), **tuyệt đối không được diễn giải là hiệu quả kinh doanh đã được chứng minh trong thực tế**.
- **Chỉ số tài chính:** Sử dụng **`Incremental Gross Profit Contribution`** (Đóng góp lợi nhuận gộp gia tăng), **không sử dụng Promotion ROI** do hệ thống chưa có dữ liệu chi phí Marketing và chi phí vận hành thực tế.
- **Trạng thái phê duyệt:** Toàn bộ kết quả đánh giá mang trạng thái **`CHO_PHE_DUYET`**; hệ thống hỗ trợ ra quyết định cho nhà quản lý, không tự động kích hoạt hoặc can thiệp chính sách giá.
