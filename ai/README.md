# RETAILSMART AI MODULES (HỆ THỐNG TRÍ TUỆ NHÂN TẠO BÁN LẺ)

Kho lưu trữ mã nguồn, mô hình và báo cáo cho các mô-đun AI của hệ thống RETAILSMART (chuỗi bán lẻ một cửa hàng).

> **Cập nhật 16/11/2026 — Phase 6 · S1 (đọc trước, phần bên dưới viết cho hệ thống cũ và một số chỗ đã lỗi thời):**
> - **Nguồn dữ liệu:** DB `rsmart` (không còn `Chuoi_Ban_le`) qua `src/rsmart_data.py` — pymongo, tài khoản chỉ đọc `rsmart_ai`, tự kiểm quyền khi kết nối. `RSMART_AI_SOURCE=auto|mongo|cache|seed`; test luôn chạy trên `database/seed`.
> - **Mã hàng mới** `SP000201` ở mọi output (envelope v1.1). AI-01 **v3** (`models/lgb_retailsmart_sku_7d_v3.joblib`) lưu bảng mã SKU; v1/v2 ở `models/archive/`.
> - **Luật nghiêm F-04:** dữ liệu bán cũ hơn 2 ngày → AI-02/03/04 trả `INSUFFICIENT_DATA` (không ánh xạ dự báo theo thứ).
> - HSD còn lại khi nhận & lead time đo được: `src/catalog_facts.py`; cấu hình theo nhóm cấp 1 thật: `src/category_config.py`; quy tắc giảm giá từ `Cau_hinh`: `src/business_rules.py`.
> - Pipeline Favorita (Ecuador) cũ: `legacy/`. Lệnh và trạng thái hiện hành: CLAUDE.md §5, §13.
>
> **Cập nhật 17/11/2026 — Phase 6 · S2 (hóa đơn thật):**
> - `src/rsmart_sales_history.py`: lịch sử bán ngày × mặt hàng từ `Hoa_don` (bỏ hóa đơn hủy, đơn vị cơ bản, trả hàng ≤ 7 ngày về ngày bán gốc, ngày VN, "chưa mở bán" ≠ "không bán", ngày hết hàng ≥ 2 giờ bị kiểm duyệt). Không đọc mã khách / nhân viên; chỉ đọc 400 ngày gần nhất.
> - DB có hóa đơn → AI-01 **dự báo chính = trung bình 14 ngày (baseline MA14)**, mặt hàng cần ≥ 28 ngày lịch sử; LightGBM v3 chạy song song (`modelExpectedUnits`, `summary.shadowModel`) — chủ dự án chốt 17/11. Chưa có hóa đơn → như S1 (mô hình trên dữ liệu mô phỏng).
> - AI-05 chỉ dùng hóa đơn (`src/promotion_analytics/real_sales_provider.py`); KM thiếu 14 ngày hóa đơn trước KM → `INSUFFICIENT_BASELINE`. Không còn doanh số mô phỏng trong bản chạy.
> **Cập nhật 18/11/2026 — Phase 6 · S6:** mỗi lượt `export_ai_outputs.py` lưu envelope vào `outputs/history/<ngày>/` và ghi `outputs/ai_monitoring.json` (`src/ops_monitoring.py`: so đề xuất ngầm với thực tế — AI-02 recall/precision, AI-03 lượng bán lô, AI-04 nhập gấp; sai số dự báo theo tuần; lệch dữ liệu PSI; trạng thái huấn luyện lại). `src/retrain_real.py --if-due`: huấn luyện ứng viên trên hóa đơn thật khi đủ 90 ngày vào `models/candidates/` (không ghi đè v4); ứng viên chỉ dùng khi tốt hơn ≥ 8 tuần sau huấn luyện và quản lý bật (`Cau_hinh.ai.moHinhDuBao`). Máy chủ backend gọi hai lệnh này lúc 02:00 giờ VN.
>
> **Cập nhật 18/11/2026 — Phase 6 · S5:** AI-03 chọn mức giảm theo kỳ vọng với độ co giãn (`src/pricing/elasticity.py` — số tham khảo theo nhóm, có hóa đơn thì đo và co về nhóm; `src/pricing/markdown_optimizer.py`), thêm giờ vàng cuối ngày và tồn chậm / tồn đọng, không bán dưới sàn biên lãi; làm tròn giá số nguyên 0,5 lên (F-16). AI-05 có số liệu nền phản thực, ăn mòn, kéo cầu sớm, hàng tặng, khoảng tin cậy từ cửa sổ placebo (`src/promotion_analytics/causal.py`) — khoảng chứa 0 → INCONCLUSIVE. Envelope v1.5.
>
> **Cập nhật 17/11/2026 — Phase 6 · S4:** AI-02 / AI-04 dùng phân phối dự báo (`src/demand_distribution.py`: σ ngày từ P50/P90, tổng nhiều ngày theo gamma). AI-02: `STOCKOUT_RISK` khi P(hết hàng trước khi kịp nhập) ≥ 30%, `LOW_STOCK` khi P(hết trong chu kỳ đặt tới) ≥ 30%, cảnh báo phụ `NEAR_EXPIRY` / `DEAD_STOCK` / `LEDGER_MISMATCH`, hàng chờ nhập theo ngày giao của đơn đặt hàng nhập. AI-04: nhập tới mức Q_α(LT + R) + hết hạn dự kiến (α theo ABC-XYZ — `src/replenishment/abc_xyz.py`), hàng tươi newsvendor (hàng thừa coi như hủy), NCC chính + MOQ / quy cách / lịch giao từ `NCC_San_pham`, xếp theo lãi gộp có thể mất, tổng theo NCC. Mô phỏng chính sách: `python ai/src/replenishment/policy_simulation.py` → `reports/AI04_POLICY_SIMULATION.md` (dữ liệu mô phỏng; gate AI-04 chưa đạt). Envelope v1.4.
>
> **Cập nhật 17/11/2026 — Phase 6 · S3:** AI-01 **v4** (`models/lgb_retailsmart_sku_21d_v4.joblib`, v3 → `models/archive/`): 21 ngày, P50/P90/P95 (conformal), không dùng mã hàng làm đặc trưng, âm lịch (`src/vn_lunar.py`), KM đã lên lịch; phương pháp + khoảng dự báo `src/forecast_methods.py`; bảng điểm trên hóa đơn `src/forecast_scoreboard.py` (phương pháp đạt gate §16.3 chỉ được dùng khi quản lý bật — `Cau_hinh.ai.phuongPhapDuBao`). Huấn luyện: `python ai/src/retailsmart_train.py` (Optuna, ~2 phút) → `reports/AI_FINAL_04_lightgbm_v4_21d_report.md`. Envelope v1.3.
>
> - Envelope v1.2. Test: `tests/test_rsmart_sales_history.py` trên bộ hóa đơn mẫu 35 ngày `tests/fixtures/rsmart_hoa_don_mau.json.gz` (sinh qua API POS: `cd frontend && npm run fixtures:ai-hoa-don`).

---

## 1. TỔNG QUAN CÁC MÔ-ĐUN AI

| Mô-đun | Tên mô-đun | Mục tiêu chính | Trạng thái |
|:---|:---|:---|:---:|
| **AI-01** | Demand Forecasting | Dự báo nhu cầu bán hàng 7 ngày liên tiếp ($H=7$) ở cấp Nhóm hàng | **Hoàn thành** |
| **AI-02** | Inventory Alert & Stockout Risk | Mô phỏng tồn kho FEFO, phát hiện rủi ro hết hàng trong 5 ngày tới | **Hoàn thành** |
| **AI-03** | Near-Expiry Discount Optimization | Phân tích áp lực tồn kho lô cận hạn (1-7 ngày), gợi ý mức giảm giá an toàn vốn | **Hoàn thành** |
| **AI-04** | Smart Replenishment | Gợi ý đặt hàng thông minh dựa trên ROP, Order-Up-To, Shelf-Life Guard & NCC | **Hoàn thành** |
| **AI-05** | Promotion Effectiveness Analysis | Đánh giá hiệu quả khuyến mãi (Matched Baseline, Uplift, Incremental GP, Xả hàng cận hạn) | **Hoàn thành** |

---

## 2. AI-01 — DỰ BÁO NHU CẦU 7 NGÀY THEO SKU (v2, cập nhật 2026-11-10)

### Kiến trúc & Kết quả (dữ liệu mô phỏng `synthetic_mini_store_v2`, 691 SKU)
- **Mô hình:** LightGBM toàn cục, objective **Tweedie (variance power 1.2) trên sản lượng gốc**; thời điểm gốc huấn luyện lấy mỗi 3 ngày.
- **Lý do đổi từ v1:** v1 hồi quy L2 trên log(1+y) rồi exp()-1 → dự báo thấp có hệ thống ≈ **-28%** (lệch Jensen trên dữ liệu gián đoạn). v1 được lưu tại `models/archive/`.
- **Holdout (tháng 8/2026, 4 cửa sổ):** WAPE cấp SKU **69.43%** (Seasonal Naive 91.16%, Moving Average 72.59%), Bias **-2.43%**; WAPE tổng cửa hàng **4.15%** (Seasonal Naive 4.33%).
- **Giới hạn:** dữ liệu mô phỏng, đánh giá khép kín với bộ sinh dữ liệu; chưa kiểm chứng trên hóa đơn thật (`Chi_tiet_hoa_don` đang rỗng).

### Lệnh chạy AI-01
```bash
ai/.venv/bin/python ai/src/retailsmart_train.py               # huấn luyện + báo cáo AI_FINAL_03
ai/.venv/bin/python ai/src/retailsmart_forecast_inference.py  # dự báo 7 ngày tới -> ai/outputs/ai01_demand_forecast.json
```

### Kết nối AI ↔ Backend
- `ai/src/export_ai_outputs.py` chạy chuỗi AI-01 → AI-02/03/04 (dùng dự báo AI-01 thật, không còn Mock) → AI-05 và ghi envelope JSON vào `ai/outputs/` (hợp đồng: `ai/src/ai_output_contract.py`).
- Backend đọc các file này qua API chỉ đọc `/api/v1/ai/*` (module `backend/src/modules/ai`). AI **không ghi MongoDB**; mọi kết quả có `decisionPolicy = ADVISORY_ONLY`.
- Quy tắc giảm giá dùng chung: `config/business-rules.json` (R10-10 làm tròn 100đ, R10-11 trần do quản lý cấu hình, biên gộp tối thiểu 5%).
- Kết quả cũ hơn `ai.staleAfterHours` (mặc định 36 giờ) sẽ bị gắn cảnh báo `AI_OUTPUT_STALE` → nên chạy export hằng ngày:
```bash
ai/.venv/bin/python ai/src/export_ai_outputs.py      # hoặc: cd backend && npm run ai:export
```

---

## 3. AI-02 — CẢNH BÁO TỒN KHO & NGUY CƠ HẾT HÀNG

### Kiến trúc & Quy tắc nghiệp vụ
- **Quyền truy cập CSDL:** MongoDB `Chuoi_Ban_le` ở chế độ **READ-ONLY 100%**.
- **Đối chiếu dữ liệu tồn kho:** Tự động đối chiếu giữa `Ton_kho.soLuongTon` và tổng số lượng các lô trong `Lo_hang`. Báo lỗi `INSUFFICIENT_DATA` nếu phát hiện sai lệch không nhất quán.
- **Quản lý hạn dùng FEFO (First Expired, First Out):**
  - Hàng hết hạn tại ngày $t=0$ bị loại bỏ ngay lập tức khỏi tồn khả dụng.
  - Khi mô phỏng bán hàng 7 ngày tới, xuất kho các lô cận hạn trước; tuyệt đối không trừ trùng giữa hàng đã bán và hàng hết hạn.
- **5 Trạng thái cảnh báo (Ưu tiên không chồng chéo):**
  1. `OUT_OF_STOCK` (P1): Đã hết hàng có thể bán ngay hôm nay.
  2. `STOCKOUT_RISK` (P2): Dự kiến hết hàng trong vòng 5 ngày tới.
  3. `LOW_STOCK` (P3): Hết hàng ngày 6-7 hoặc Runway gần sát Lead Time.
  4. `NORMAL` (P4): Tồn kho an toàn đáp ứng $\ge 7$ ngày.
  5. `INSUFFICIENT_DATA` (P5): Thiếu dữ liệu dự báo hoặc tồn kho không nhất quán.

### Lệnh chạy AI-02:
```bash
# Chạy bộ kiểm thử tự động 18 test cases
python -m unittest ai/tests/test_ai02_inventory.py

# Quét tồn kho toàn cửa hàng (691 SKUs) và xuất báo cáo
python ai/src/inventory/runner.py
```

---

## 4. AI-03 — GỢI Ý GIẢM GIÁ HÀNG CẬN HẠN (SKU × LÔ HÀNG)

### Kiến trúc & Quy tắc tài chính bắt buộc
- **Phạm vi phân tích:** Cấp độ chi tiết **SKU × Lô hàng** (`maLoHang`).
- **Ngưỡng cận hạn:** Chỉ xét các lô còn **1 đến 7 ngày** trước hạn sử dụng (`1 <= days_until_expiry <= 7`).
- **Trần giảm giá an toàn vốn (`max_safe_discount`):**
  $$d_{max\_safe} = \min\left(d_{cap}, \; 1 - \frac{C}{0.95 \times P_0}\right)$$
  - $d_{cap}$ do quản lý cấu hình trong `config/business-rules.json` (mặc định 30%, R10-11).
  - Đảm bảo biên lợi nhuận gộp sau giảm giá luôn **$\ge 5.00\%$** ($GM \ge 0.05$).
  - Nếu biên gộp gốc $\le 5\%$ ($C \ge 0.95 \times P_0$), trả về `NO_SAFE_DISCOUNT` với mức giảm $0\%$.
- **Làm tròn giá bán an toàn trong VND:**
  - Làm tròn giá theo bội số 100 VND (R10-10), không vượt trần giảm giá đã cấu hình. Nếu giá làm tròn rơi xuống dưới ngưỡng an toàn tối thiểu $P_{min\_safe} = C / 0.95$, thuật toán **tự động làm tròn lên (round UP)** để bảo vệ biên gộp $\ge 5\%$.
- **Phân bổ nhu cầu theo FEFO (Không nhân bản trùng nhu cầu):**
  - Khi một SKU có nhiều lô cận hạn, nhu cầu tiêu thụ hàng ngày được ưu tiên cho lô cận hạn nhất trước. Lô sau chỉ nhận phần nhu cầu còn dư khi lô trước đã được tiêu thụ hết.
- **Xử lý khuyến mãi chồng chéo (Promotion Stacking):**
  - Rà soát khuyến mãi hiện hành trong `Khuyen_mai`.
  - Nếu `choPhepCongDon: false`: Không cộng dồn; nếu khuyến mãi hiện tại $\ge$ mức đề xuất cận hạn, báo `PROMOTION_ALREADY_ACTIVE`.
  - Nếu phát hiện khuyến mãi vi phạm an toàn hoặc xung đột nhiều chương trình có cùng mức ưu tiên, báo cảnh báo `PROMOTION_CONFLICT`.
- **Trạng thái phê duyệt:** Toàn bộ đề xuất mang trạng thái `CHO_PHE_DUYET`; hệ thống **chỉ gợi ý, tuyệt đối không tự ý đổi giá hoặc kích hoạt khuyến mãi**.

### Lệnh chạy AI-03:
```bash
# Chạy bộ kiểm thử tự động 22 test cases
python -m unittest ai/tests/test_ai03_pricing.py

# Quét lô cận hạn và xuất báo cáo tại mốc ngày hiện tại
python ai/src/pricing/runner.py

# Quét mô phỏng mốc ngày trong quá khứ (ví dụ mốc khởi tạo 2026-10-08)
python ai/src/pricing/runner.py --date 2026-10-08
```

---

## 5. AI-04 — GỢI Ý NHẬP HÀNG THÔNG MINH (SMART REPLENISHMENT)

### Kiến trúc & Quy tắc nghiệp vụ bắt buộc
- **Mô phỏng FEFO tồn kho dự kiến tại ngày nhận hàng ($I_{arr}$):**
  - Mô phỏng tiêu thụ dòng hàng qua từng ngày từ $t_0$ đến $t_0 + LT$.
  - Khấu trừ hàng đã giữ chỗ (`soLuongDaGiuCho`) từ các lô cận hạn nhất trước tại $t_0$ và **không trừ trùng hai lần**.
  - Loại trừ các lô hàng hết hạn trong thời gian chờ giao hàng ($Q_{expired\_lead\_time}$).
  - Chỉ cộng các lô hàng đang chờ nhập (`soLuongDatHangChoNhap`) vào đúng ngày dự kiến giao đã xác nhận.
- **Điểm đặt hàng lại (ROP) & Mức tồn kho tối đa (Order-Up-To Level):**
  $$SS = d_{avg} \times Buffer\_Days$$
  $$LTD = d_{avg} \times LT$$
  $$ROP = LTD + SS$$
  $$S = d_{avg} \times (LT + R) + SS$$
- **Bộ lọc hạn sử dụng (Shelf-Life Guard — Tránh nhập dư hàng nhanh hỏng):**
  $$S_{capped} = \min(S, \; d_{avg} \times Shelf\_Life\_Days \times 0.75)$$
  $$Q_{raw} = \max(0, \; S_{capped} - I_{effective})$$
  - Hệ số $\alpha = 0.75$ được sử dụng như giả định thử nghiệm POC để khống chế trần nhập cho sản phẩm hạn dùng ngắn (bánh mì, sữa), bảo đảm lượng hàng không vượt quá sức tiêu thụ trong hạn sử dụng.
- **Ràng buộc MOQ & Quy cách đóng gói (Pack Size):**
  - Khi $Q_{raw} = 0 \to Q_{order} = 0$ (tuyệt đối không kích hoạt đặt hàng MOQ khi không có nhu cầu).
  - Khi $Q_{raw} > 0$: Số lượng đặt được làm tròn lên theo bội số của `PackSize` và đạt tối thiểu `MOQ`.
  - Nếu việc làm tròn đẩy lượng hàng đặt vượt quá ngưỡng Shelf-Life Guard ($> S_{capped} \times 1.30$), hệ thống chuyển trạng thái sang **`REQUIRES_MANAGER_REVIEW`** thay vì tự động đề xuất số lượng không an toàn.
- **6 Mức ưu tiên không chồng chéo (Mutually Exclusive Priorities):**
  1. `URGENT_REORDER` (P1): Đã hết hàng hoặc cạn kho trước khi hàng về ($Runway \le LT$).
  2. `REORDER_NOW` (P2): Tồn kho khi hàng về sẽ chạm hoặc thấp hơn tồn an toàn ($I_{arr} \le SS$).
  3. `REORDER_SOON` (P3): Tồn an toàn khi hàng về, nhưng chạm ROP trong chu kỳ review 7 ngày tới.
  4. `NO_REORDER` (P4): Tồn kho an toàn hoặc hàng chờ nhập đã đủ bao phủ nhu cầu (`INCOMING_COVERS_DEMAND`).
  5. `OVERSTOCK_RISK` (P5): Tồn kho quá cao ($Runway > 30$ ngày).
  6. `INSUFFICIENT_DATA` (P6): Lỗi đối chiếu dữ liệu kho hoặc thiếu thông tin nhà cung cấp hợp lệ.
- **Định danh nhà cung cấp ứng viên (Candidate Supplier):**
  - Tự động truy xuất nhà cung cấp của lô hàng nhập gần đây nhất (`ngayNhap` mới nhất) đang hoạt động (`dangKinhDoanh: true`).
  - Được gắn nhãn **`NHA_CUNG_CAP_UNG_VIEN`** (không khẳng định là nhà cung cấp tối ưu hợp đồng).
  - Lead time được gán nhãn **`ESTIMATED`**.
- **Nguồn gốc dữ liệu & Phê duyệt:**
  - Nhu cầu mô phỏng gắn nhãn **`MO_PHONG_KIEM_THU_AI04`**. Không dùng mô hình Kaggle Ecuador.
  - Toàn bộ đề xuất mang trạng thái **`CHO_PHE_DUYET`**; **tuyệt đối không tự tạo phiếu nhập kho hoặc đơn đặt hàng**.

### Lệnh chạy AI-04:
```bash
# Chạy bộ kiểm thử tự động 29 test cases
python -m unittest ai/tests/test_ai04_replenishment.py

# Chạy phân tích gợi ý nhập hàng toàn bộ 691 SKUs tại ngày hiện tại
python ai/src/replenishment/runner.py

# Chạy phân tích tại mốc ngày cụ thể
python ai/src/replenishment/runner.py --date 2026-10-30

# Chạy phân tích cho 1 SKU cụ thể (ví dụ SP_201)
python ai/src/replenishment/runner.py --sku SP_201
```

---

## 6. AI-05 — ĐÁNH GIÁ HIỆU QUẢ CHƯƠNG TRÌNH KHUYẾN MÃI (PROMOTION EFFECTIVENESS)

### Kiến trúc & Quy tắc nghiệp vụ bắt buộc
- **Phương pháp đối chứng:** Mô hình đối chứng cùng kỳ chuẩn hóa theo ngày trong tuần (**Matched-period Day-of-Week Baseline**) loại bỏ yếu tố khác biệt giữa ngày thường và cuối tuần.
- **Xử lý Zero Baseline (FIX-01 & Kiểm toán phân loại):** Khi $Q_{base} = 0$, không tính % uplift, trả về `None`, gắn nhãn `BASELINE_ZERO` và gán trạng thái `INSUFFICIENT_BASELINE`; tuyệt đối không kết luận chương trình hiệu quả hay kém hiệu quả khi thiếu cơ sở so sánh, đồng thời bảo toàn trọn vẹn doanh thu và lợi nhuận gộp tuyệt đối.
- **Kiểm tra độ đầy đủ dữ liệu (FIX-02):** Kiểm tra đầy đủ quan sát Before/During/After trước khi phân loại; thiếu dữ liệu thiết yếu trả về `INSUFFICIENT_DATA`.
- **Phân loại thứ bậc không mâu thuẫn (FIX-03):**
  - An toàn tài chính có **quyền phủ quyết tối cao**: Nếu biên gộp $< 5\%$ hoặc giảm giá $> 30\%$, lập tức gán `FINANCIAL_SAFETY_VIOLATION` bất kể sản lượng tăng bao nhiêu.
  - Phân định rõ: `HIGHLY_EFFECTIVE`, `MODERATELY_EFFECTIVE`, `MARGIN_DILUTION_TRAP`, `VOLUME_GROWTH_NO_PROFIT_GAIN`, `MIXED_RESULT`, `LOW_EFFECTIVE`, `INEFFECTIVE`, `NO_REVENUE`, `INSUFFICIENT_BASELINE`, `INSUFFICIENT_DATA`.
- **Nhất quán mô phỏng lịch sử (FIX-04):** `VirtualHistoricalInventory` bảo đảm FEFO, ngày nhập $\le$ ngày bán, ngày bán $<$ ngày hết hạn, không bán âm, không bán vượt tồn.
- **Đánh giá giải phóng cận hạn (FIX-05 & Tích hợp AI-03):**
  - Khi tồn cận hạn ban đầu $= 0 \implies$ Clearance Rate $= \text{None}$, trạng thái `NOT_APPLICABLE`.
  - Khi có tồn cận hạn $\implies$ đo lường $CR$, hàng tồn còn lại khi hết hạn và giá trị rủi ro (`estimated_at_risk_value`).
  - Kiểm thử thực nghiệm kịch bản `SP_201 / LH202610_0795` (HSD 02/11/2026) với nhãn `HYPOTHETICAL_AI03_CLEARANCE_SCENARIO`.
- **Ràng buộc an toàn từng dòng hàng (FIX-06):** Kiểm tra trần giảm 30%, biên gộp 5% và trần giảm tối đa từng dòng (`giamToiDaMoiDong`) trên từng `SalesLineItem` trước khi tổng hợp cấp chương trình.
- **Chỉ số tài chính:** Sử dụng **`Incremental Gross Profit Contribution`** ($\Delta GP_{inc} = GP_{during} - GP_{base}$), tuyệt đối không dùng Promotion ROI khi thiếu chi phí Marketing.

- **Phân tách nhóm kiểm toán (AUDIT-02):** Tách bạch rõ rệt giữa Nhóm A (34 chương trình thực tế từ MongoDB `Khuyen_mai`, mẫu số tính phân bố là 34) và Nhóm B (3 kịch bản kiểm thử giả định và biên nhân tạo: xả hàng SP_201, vi phạm trần giảm giá, sản phẩm mới có Baseline = 0).
- **Tuân thủ đơn vị tính & Số lượng nguyên (CHECK-01):** Tuân thủ định nghĩa collection `Don_vi_tinh`: các đơn vị tính đếm rời rạc (`LOC`, `HOP`, `CHAI`, `LON`, `THUNG`, `CAI`,...) có thuộc tính `choPhepSoLe: false` bắt buộc số lượng bán là số nguyên. Chỉ các đơn vị đo lường liên tục (`KG`, `G`, `L`, `ML`) mới cho phép số thập phân. Kịch bản SP_201 bán chính xác 20 lốc ngày 30/10 và 29 lốc ngày 31/10 (tổng 49 lốc nguyên, Doanh thu = 1.225.000 VND, Giá vốn = 980.000 VND, Lãi gộp = 245.000 VND, Biên gộp = 20.00%).
- **Kiểm toán MongoDB READ-ONLY (CHECK-02):** AI-05 sử dụng driver chính thức `mongodb` cho Node.js (v6) qua `backend/src/config/database.js` và chỉ thực hiện `.find({}).toArray()`. Tuyệt đối không gọi insert, update, delete, replace, bulk write, drop hay index changes. Đề xuất cấp quyền `read` role trên `Chuoi_Ban_le` cho DBA quản lý.

### Lệnh chạy AI-05:
```bash
# Chạy bộ kiểm thử tự động 40 test cases AI-05
python -m unittest ai/tests/test_ai05_promotion_analytics.py

# Chạy toàn bộ 115 unit tests từ AI-01 đến AI-05
python -m unittest discover -s ai/tests -v

# Chạy phân tích toàn bộ 34 khuyến mãi + kịch bản SP_201 và xuất báo cáo
python ai/src/promotion_analytics/runner.py

# Chạy phân tích riêng kịch bản xả hàng cận hạn AI-03
python ai/src/promotion_analytics/runner.py --clearance-only
```

---

## 7. CẤU TRÚC THƯ MỤC `ai/`

```
ai/
├── requirements.txt            # Danh sách thư viện Python đã ghim
├── README.md                   # Tài liệu hướng dẫn sử dụng
├── tests/
│   ├── test_pipeline.py        # 5 unit tests cho AI-01
│   ├── test_ai02_inventory.py  # 18 unit tests cho AI-02
│   ├── test_ai03_pricing.py    # 22 unit tests cho AI-03
│   ├── test_ai04_replenishment.py # 30 unit tests cho AI-04
│   └── test_ai05_promotion_analytics.py # 40 unit tests cho AI-05 (Tổng cộng 115 tests - 100% PASS)
├── src/
│   ├── config.py               # Cấu hình AI-01
│   ├── data_loader.py          # Nạp dữ liệu Favorita AI-01
│   ├── feature_engineering.py  # Sinh đặc trưng độ trễ >= 7 cho AI-01
│   ├── models.py               # Seasonal Naive & LightGBM Forecaster
│   ├── evaluate.py             # Tính toán MAE, RMSE, WAPE
│   ├── backtest.py             # Rolling Backtest AI-01
│   ├── train.py                # Pipeline runner AI-01
│   ├── inventory/              # Mô-đun AI-02 (Cảnh báo tồn kho & hết hàng)
│   ├── pricing/                # Mô-đun AI-03 (Gợi ý giảm giá cận hạn)
│   ├── replenishment/          # Mô-đun AI-04 (Gợi ý nhập hàng thông minh)
│   └── promotion_analytics/    # Mô-đun AI-05 (Đánh giá hiệu quả khuyến mãi)
│       ├── __init__.py
│       ├── config.py           # Tham số Uplift (5%, 15%, 20%), Margin (5%), Discount (30%)
│       ├── schemas.py          # Enums & Dataclasses (GrowthTier, FinancialSafety, Outcome)
│       ├── db_reader.py        # Đọc Khuyen_mai, San_pham, Lo_hang Read-Only & AI-03 snapshot
│       ├── mock_sales_provider.py # VirtualHistoricalInventory (FEFO, seed 42, không bán quá hạn)
│       ├── baseline_estimator.py  # Matched-period Day-of-Week Baseline & Duration scaling
│       ├── financial_guardrails.py# Kiểm tra an toàn vốn từng dòng và toàn chương trình
│       ├── effectiveness_analyzer.py # Lõi phân loại thứ bậc không mâu thuẫn & xả hàng cận hạn
│       └── runner.py           # CLI quét 34 khuyến mãi + SP_201, xuất CSV & báo cáo
├── models/
│   └── lgb_store1_family_7d.joblib   # Trọng số mô hình AI-01
└── reports/
    ├── AI_01_forecast_evaluation_report.md     # Báo cáo đánh giá AI-01
    ├── forecast_results_store1.csv            # Bảng dự báo 7 ngày AI-01
    ├── AI_02_inventory_alert_report.md         # Báo cáo cảnh báo tồn kho AI-02
    ├── inventory_alerts_snapshot.csv          # Danh sách cảnh báo 691 SKUs AI-02
    ├── AI_03_near_expiry_discount_report.md    # Báo cáo gợi ý giảm giá AI-03
    ├── near_expiry_discounts_snapshot.csv     # Bảng gợi ý chi tiết từng lô AI-03
    ├── AI_04_replenishment_recommendation_report.md # Báo cáo gợi ý nhập hàng AI-04
    ├── replenishment_recommendations_snapshot.csv # Bảng gợi ý nhập hàng 691 SKUs AI-04
    ├── AI_05_promotion_effectiveness_report.md # Báo cáo đánh giá hiệu quả khuyến mãi AI-05
    └── promotion_effectiveness_snapshot.csv   # Bảng snapshot chi tiết 37 kịch bản AI-05
```

---

## 8. TỔNG HỢP LỆNH CHẠY KIỂM THỬ TOÀN BỘ HỆ THỐNG

Từ thư mục gốc dự án (`RETAILSMART/`):
```bash
# 1. Kích hoạt môi trường
source ai/.venv/bin/activate

# 2. Chạy toàn bộ 110 Unit Tests (AI-01 + AI-02 + AI-03 + AI-04 + AI-05)
python -m unittest discover -s ai/tests

# 3. Chạy báo cáo tồn kho AI-02
python ai/src/inventory/runner.py

# 4. Chạy báo cáo giảm giá hàng cận hạn AI-03
python ai/src/pricing/runner.py

# 5. Chạy báo cáo gợi ý nhập hàng thông minh AI-04
python ai/src/replenishment/runner.py

# 6. Chạy báo cáo đánh giá hiệu quả khuyến mãi AI-05
python ai/src/promotion_analytics/runner.py

# 7. Chạy lại dự báo AI-01 (khi cần)
python ai/src/train.py --store 1 --chainwide
```
