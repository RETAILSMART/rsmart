# CLAUDE.md — RETAILSMART

> Nền tảng quản lý bán lẻ (POS · kho · mua hàng · khuyến mại · công nợ · báo cáo) **tương đương KiotViet** cho tạp hóa / siêu thị mini / cửa hàng tiện lợi Việt Nam, cộng thêm **lớp AI vận hành**: dự báo nhu cầu 7 ngày, cảnh báo tồn kho, đề xuất nhập hàng, đề xuất giảm giá, đánh giá hiệu quả khuyến mãi.
>
> Cập nhật lần cuối: **2026-12-06** (SePay tự xác nhận tiền chuyển khoản + tự đối soát — DMC-30; Trợ lý RSMart — chat box chỉ đọc theo quyền, đợt C1 + C2 số liệu kinh doanh / AI + C3 Claude dự phòng; Phase 6 · S9: hệ số mùa vụ / lễ tết / thời tiết + Lịch mùa vụ; Phase 6 · S8: khởi động AI — lịch sử 90 ngày mô phỏng + hóa đơn khi < 28 ngày bán thật, đề xuất chạy ngầm; Đối soát chuyển khoản từ sao kê — DMC-28; Hàng combo — DMC-27; Đặt hàng giữ hàng cho khách — DMC-26; Phase 6 · S7: AI-01 v5 học thêm hóa đơn thật KiotViet của một cửa hàng khác; Phase 5 xong — B1–B6: backend + đăng nhập thật, mọi module P0 trên MongoDB, Phụ lục C trên backend, đối soát, POS bán khi mất mạng; Phase 6 · S1: AI đọc DB `rsmart`; Phase 6 · S2: AI dựng lịch sử bán từ hóa đơn; Phase 6 · S3: AI-01 v4 21 ngày + P50/P90/P95 + bảng điểm phương pháp; Phase 6 · S4: AI-02 theo xác suất hết hàng, AI-04 phân vị / newsvendor / ABC-XYZ, mô phỏng chính sách; Phase 6 · S5: AI-03 theo độ co giãn + giờ vàng + tồn chậm, AI-05 phản thực + khoảng tin cậy; Phase 6 · S6: chạy ngầm theo module, máy chủ chạy AI 02:00, theo dõi + huấn luyện lại; trước pilot: sao lưu, chế độ bán thật + tồn đầu kỳ, POS tải lại trang khi mất mạng, khách hỏi mà hết hàng F7, Báo cáo › Theo dõi chạy thử — DMC-25). Ngôn ngữ làm việc: tiếng Việt. Identifier trong code: theo quy ước hiện có (collection `Pascal_Snake` tiếng Việt không dấu, field `camelCase` tiếng Việt không dấu, code Python tiếng Anh).

---

## 0. TL;DR — đọc trước mỗi phiên làm việc

1. **AI chỉ đề xuất** (`decisionPolicy = ADVISORY_ONLY`). AI **không bao giờ ghi MongoDB**, không tự đổi giá, không tự tạo phiếu nhập/PO, không tự kích hoạt khuyến mại. Mọi đề xuất có trạng thái `CHO_PHE_DUYET`.
2. **Tiền = số nguyên VND.** Số lượng theo đơn vị tính: đơn vị rời (`choPhepSoLe=false`: LOC, HOP, CHAI…) là số nguyên; đơn vị liên tục (KG, G, L, ML) tối đa 2 chữ số thập phân.
3. **Ngày nghiệp vụ theo `Asia/Ho_Chi_Minh` (UTC+7)**, lưu thời điểm ở UTC. Không bao giờ cắt ngày bằng `toISOString().slice(0,10)`.
4. **Tồn kho là kết quả của sổ kho (ledger `The_kho`)**. Không sửa tay `Ton_kho`; mọi thay đổi tồn đi qua một chứng từ.
5. **Hàng có hạn sử dụng xuất FEFO** ở mọi luồng: bán, chuyển hàng, xuất hủy, và trong mọi mô phỏng của AI.
6. **Quy tắc giảm giá có một nguồn duy nhất: collection `Cau_hinh`** (dùng chung backend + AI; thay `config/business-rules.json` cũ). Biên gộp tối thiểu ≥ 5% (không cấu hình thấp hơn), trần giảm do quản lý cấu hình (mặc định 30%), làm tròn giá theo bội 100đ rồi kiểm tra lại biên.
7. **Không rò rỉ dữ liệu tương lai** trong feature dự báo. Mọi thay đổi feature phải qua `verify_leakage_immunity`.
8. **Dữ liệu mô phỏng không bao giờ được trình bày như số thật.** Mọi output AI mang `provenance` + `isSynthetic`.
9. **Trước khi sửa code AI, đọc §13.** S1 (16/11) đã sửa F-02, F-03, F-11, F-13, F-14 và một phần F-04/F-07/F-15; S2 (17/11) dựng lịch sử bán từ `Hoa_don` (F-01 phần pipeline — cửa hàng chưa bán thật nên DB chưa có hóa đơn). **Chủ dự án chốt 17/11:** khi có hóa đơn thật, dự báo chính của AI-01 = **baseline MA14** (mô hình LightGBM học trên dữ liệu mô phỏng chạy song song, chỉ thay khi thắng ≥ 8 tuần dữ liệu thật); mỗi mặt hàng cần ≥ 28 ngày lịch sử; AI-05 không dùng doanh số mô phỏng. **S3 (17/11):** AI-01 v4 (21 ngày, P50/P90/P95, không dùng mã hàng làm đặc trưng, âm lịch, KM đã lên lịch); mọi phương pháp được chấm điểm trên hóa đơn thật — phương pháp khác chỉ thay trung bình 14 ngày khi đạt gate §16.3 **và quản lý bật** (`Cau_hinh.ai.phuongPhapDuBao`, AI chỉ đọc). **S4 (17/11):** AI-02 / AI-04 dùng P50/P90 (`demand_distribution.py`); chủ dự án chốt: mức phục vụ theo ABC-XYZ (A-X 98% … C-Z 90%), không giới hạn ngân sách (xếp theo lãi gộp có thể mất), hàng tươi thừa coi như hủy; gate AI-04 chưa đạt trên dữ liệu mô phỏng (`ai/reports/AI04_POLICY_SIMULATION.md`). **S5 (18/11):** AI-03 chọn mức giảm theo kỳ vọng với độ co giãn (số tham khảo theo nhóm → đo trên hóa đơn), thêm giờ vàng 20:00 và tồn chậm / tồn đọng, **không bán dưới sàn biên** (chủ dự án chốt); AI-05 kết luận chỉ khi khoảng tin cậy 95% (placebo) không chứa 0. **S6 (18/11):** đề xuất AI-02/03/04 **chạy ngầm** tới khi quản lý bật từng module (`Cau_hinh.ai.cheDoHienThi`, DMC-23; chưa chọn = ngầm khi AI chạy trên hóa đơn thật); backend gọi AI 02:00 giờ VN (`backend/src/aiRunner.ts`); `ops_monitoring.py` → `ai/outputs/ai_monitoring.json`; huấn luyện lại chỉ khi đủ 90 ngày hóa đơn (`retrain_real.py`), mô hình mới chỉ dùng khi tốt hơn ≥ 8 tuần + quản lý bật (`Cau_hinh.ai.moHinhDuBao`). **S7 (19/11):** AI-01 mặc định = **v5** = bộ mô phỏng v2 + bộ **neo hóa đơn thật KiotViet của một cửa hàng khác** (`kiotviet_data.py` / `kiotviet_extend.py` / `retailsmart_train_v5.py`, báo cáo `AI_FINAL_05`); dữ liệu KiotViet + bộ dẫn xuất **không commit, không vào DB**, mô hình vẫn `isSynthetic=true`; huấn luyện lại trên hóa đơn RSMart = `v6_hd…`. **S8 (19/11) — chủ dự án ĐỔI quyết định 17/11:** khi DB có < 28 ngày hóa đơn thật, AI-01 dùng **lịch sử khởi động** 90 ngày (`rsmart_warmstart.py`: ngày trước mở bán = mô phỏng `MO_PHONG_KHOI_DONG` hiệu chỉnh theo doanh thu / nhịp thứ của hóa đơn KiotViet, từ ngày mở bán = hóa đơn thật; đủ 28 ngày thật → chỉ hóa đơn); chỉ nguồn MONGO / CACHE, không ghi DB, `isSynthetic=true`, không chấm bảng điểm, AI-02/03/04 mặc định **chạy ngầm**; AI-05 / huấn luyện lại / theo dõi vẫn chỉ hóa đơn; tắt: `RSMART_AI_KHOI_DONG=off`. **S9 (19/11):** dự báo thống kê nhân **hệ số mùa vụ / lễ tết / thời tiết** theo nhóm hàng (`seasonality.py`, bảng `ai/data/reference/mua_vu_mac_dinh.json` — ước lượng; chủ cửa hàng sửa ở AI › Lịch mùa vụ → `Cau_hinh.ai.muaVu` DMC-29, AI chỉ đọc), tương đối với 14 ngày gốc; thời tiết dự báo Open-Meteo (chỉ dữ liệu cửa hàng, tắt `RSMART_AI_THOI_TIET=off`); envelope 1.7. **Luật nghiêm F-04** (chủ dự án chốt 15/11, kể cả khi demo): dữ liệu bán cũ hơn 2 ngày → AI-02/03/04 trả `INSUFFICIENT_DATA`, không dời ngày, không ánh xạ theo thứ.
10. **Backend (`backend/`, Phase 5) chạy CHÍNH handler + service của `frontend/src/nghiep-vu/`** trên MongoDB thật (đổi bộ dữ liệu, xác thực, băm mật khẩu bằng phần cắm). Sửa nghiệp vụ ở `frontend/src/nghiep-vu/services` → đúng cho cả bản demo lẫn backend; chạy cả `cd frontend && npm run check` và `cd backend && npm run check`. **Collection lớn dần (hóa đơn, phiếu trả, sổ quỹ, ca, sổ kho, nhật ký) không đọc bằng `collection()`**: giao dịch khai báo phạm vi (`TxScope`), màn hình đọc dùng `find`/`sum`/`groupSum` theo index (Phase 5 · B4–B5). Bộ test web kiểm mọi document ghi theo `database/schema` (`frontend/src/test/schemaValidator.ts`) — field ngày (`date`) phải là ISO UTC mili giây. Chi tiết: [backend/README.md](backend/README.md).
11. **Cấu trúc thư mục (20/11, chủ dự án chốt đổi tên):** `frontend/` (giao diện, trước là `web/`), `frontend/src/nghiep-vu/` (API + nghiệp vụ dùng chung máy chủ / kiểm thử, trước là `web/src/mocks/`), `backend/`, `database/`, `ai/`; bản đồ ở [README.md](README.md). Đã xóa bộ Favorita (ai/legacy, dữ liệu Ecuador, mô hình lgb_store1_family_7d) và ai.zip.
11. **Chủ dự án chốt 19/11: ứng dụng phải HOÀN THIỆN rồi mới đưa vào dùng thật** (không "chạy thử rồi sửa dần"); **không còn bản demo cho người dùng** — một hệ thống trên máy chủ; cửa hàng không có máy quét mã vạch (POS dùng lưới chọn nhanh + tìm chữ cái đầu), chưa có máy in (in qua trình duyệt); kết nối ngân hàng tự động: **06/12 chủ dự án đổi — tích hợp SePay** (mục 15).
12. **Lộ trình thực thi nằm ở [plan.md](plan.md).** **Database đã thiết kế & kiểm chứng: [DATA_MODEL.md](DATA_MODEL.md)** (33 collection, seed 696 SKU, 0 lỗi trên 25 bất biến + 27 ca test dương/âm trên MongoDB thật; schema v2 ngày 15/11). Mọi thay đổi schema phải qua `database/scripts/` và `check_seed.py` phải trả 0 lỗi.
13. **Chủ dự án chốt 02/12: cửa hàng chạy trên MÁY CHỦ THUÊ (VPS) qua đường link HTTPS** thay cho máy Mac tại quầy — `deploy/` (Docker: `mongo` replica set có đăng nhập, `app` = giao diện + API + AI + sao lưu, `caddy` HTTPS), quản lý bằng `./deploy/rsmart.sh` (setup / init-db / khoi-phuc / up / mat-khau / cap-nhat), hướng dẫn [deploy/README.md](deploy/README.md). Máy chủ ra Internet: header bảo mật + CSP (`backend/src/app.ts`), giới hạn 1.500 yêu cầu API/phút/IP (`RSMART_RATE_LIMIT_PER_MIN`), cookie Secure + trust proxy; bản sao lưu tải về được (Thiết lập › Sao lưu › Tải về) để giữ bản ngoài VPS. Mất mạng tại quầy → POS offline (1 máy, ≤ 1 ca). **10/12 chủ dự án chọn thêm cách miễn phí: Render (gói Free, `render.yaml`) + MongoDB Atlas M0** — Neon (PostgreSQL) không dùng được; gói Free 512 MB nên `RSMART_AI=off` (Render không chạy Python; **11/12: lớp AI chạy trên Mac cửa hàng 02:00 — `npm run ai-atlas`, Python chỉ đọc Atlas bằng `rsmart_ai`, công cụ backend đẩy envelope lên collection `AI_ket_qua` (DMC-31), Render đọc từ đó**), máy ngủ sau 15 phút, không ổ đĩa (sao lưu: Sao lưu ngay → Tải về hằng tuần); chuyển dữ liệu: `./deploy/render-chuyen-du-lieu.sh`; hướng dẫn deploy/README.md §9.
14. **Trợ lý RSMart (chat box, 06/12 — đợt C1; chủ dự án chốt: tự xây + LLM tùy chọn, mọi màn hình quản lý + POS, lịch sử chỉ trên trình duyệt):** `frontend/src/tro-ly/` — hiểu câu tiếng Việt ngay trên trình duyệt (bỏ dấu, viết tắt, gõ sai, từ đồng nghĩa, hỏi tiếp "còn pepsi?" / "nó còn hạn không"), **chỉ đọc**, trả lời theo quyền người đăng nhập (thiếu quyền → từ chối, không gọi API; dữ liệu qua API GET bằng phiên người hỏi), nút "Mở màn hình" lọc theo `navigation.ts`; F1 mở / đóng; lịch sử `sessionStorage`, xóa khi đăng xuất. Đợt C1: hàng hóa (giá, tồn, lô / HSD, giá vốn, KM, danh sách hết / sắp hết hạn…) + ~40 bài hướng dẫn; **đợt C2 (06/12):** trả lời trực tiếp số liệu (`yDinh/soLieu.ts`: doanh thu + so kỳ trước, lợi nhuận, bán chạy / bán chậm, công nợ NCC, sổ quỹ, ca đang mở, đơn đặt quá hẹn, khách hỏi hết hàng; khoảng ngày `thoiGian.ts`, mặc định hôm nay / 7 / 30 ngày; ngày mô phỏng gắn nhãn) và AI (`yDinh/ai.ts`: đề xuất nhập, giảm giá, cảnh báo tồn, dự báo theo mặt hàng, hiệu quả KM, vận hành — luôn kèm giờ chạy, dữ liệu tới, nhãn mô phỏng, cảnh báo cũ; module chạy ngầm → nói "chạy ngầm"); **đợt C3 (06/12):** câu bộ hiểu câu chưa hiểu (hoặc gõ "Hỏi Claude: …") → `POST /api/v1/tro-ly/hoi` (`backend/src/troLy/`): Claude Haiku 5.5 với 14 công cụ GET chạy bằng cookie người hỏi (đúng quyền, chỉ công cụ người hỏi có quyền), không gửi tên người hỏi / SĐT / trường cá nhân, ≤ 200 câu/ngày + 5 câu/phút/người, nhãn "Claude (AI ngoài) trả lời"; tùy chọn — bật bằng `npm run tro-ly:claude` / `./deploy/rsmart.sh claude` (khóa `ANTHROPIC_API_KEY`, không commit). Đổi tên nút / menu → sửa bài `tro-ly/yDinh/huongDan.ts`.
15. **SePay — tự xác nhận tiền chuyển khoản (chủ dự án chốt 06/12: cả hỏi định kỳ lẫn webhook; POS báo xanh, thu ngân bấm Enter):** `backend/src/sepay/` — máy chủ chỉ ĐỌC giao dịch tiền vào của đúng tài khoản nhận tiền (Thiết lập › Cửa hàng) bằng API token SePay (≤ 1 lần / 3 giây cho mọi POS, giữ 3 ngày trong bộ nhớ) và / hoặc webhook (`POST /api/v1/sepay/webhook`, `Authorization: Apikey …`, chỉ VPS có HTTPS); POS (`PaymentModal.tsx`) hỏi `GET /sepay/tien-ve` 3 giây / lần khi hiện VietQR: đủ → báo xanh + con trỏ ở nút Hoàn tất; thiếu / thừa → báo vàng; chưa thấy mà bấm Hoàn tất → xác nhận thêm; mất mạng → như cũ. Tự đối soát (DMC-30): mã `RSM xxxxxxxx` + đúng số tiền → `Doi_soat_chuyen_khoan` KHOP, `nguoiTao` null, `nguon` SEPAY; khoản khác → Sổ quỹ › Đối soát › "Lấy từ SePay". Khóa: `npm run sepay:khoa` / `./deploy/rsmart.sh sepay` (nhập ẩn, `backend/.env.local` / `deploy/.env`, không commit). Bộ test / máy chủ thử không đọc khóa thật.

---

## 1. Tầm nhìn sản phẩm & phạm vi

| Hạng mục | Nội dung |
|---|---|
| Khách hàng mục tiêu | Tạp hóa, siêu thị mini, cửa hàng tiện lợi đô thị VN: từ 1 cửa hàng đến chuỗi nhỏ (≤ 20 chi nhánh). |
| Cửa hàng đầu tiên (đã chốt) | **RSMart — 120 Tôn Đức Thắng, Đà Nẵng; mở 24/7; hộ kinh doanh (thuế % doanh thu); không tích điểm; không chiết khấu thùng.** Bia: giữ `hanCheDoTuoi = 18` theo Luật 44/2019/QH14, POS nhắc xác nhận 1 phím. |
| Quy mô tham chiếu (dataset hiện tại) | 691 SKU, 15 danh mục cấp 1 (44 danh mục tổng), 36 đơn vị tính, ~1.150 đơn vị bán/ngày, ~59 triệu VND/ngày, tỷ lệ ngày-SKU không bán 53,7%. |
| Đối thủ chuẩn | **KiotViet** (Citigo). Trợ lý AI **KiCi** của KiotViet trả lời câu hỏi về số liệu, gửi báo cáo định kỳ và cảnh báo hàng bán chạy sắp hết, nhưng **không công bố** dự báo nhu cầu, đề xuất số lượng nhập hay tối ưu mức giảm giá, và **không thay đổi dữ liệu**. |
| Định vị khác biệt | "AI ra quyết định vận hành có kiểm soát": đề xuất **con số cụ thể** (nhập bao nhiêu, giảm bao nhiêu %, KM nào lãi thật), kèm lý do, khoảng tin cậy và rào chắn tài chính; người quản lý duyệt. |
| Ngoài phạm vi giai đoạn này | F&B/nhà hàng, khách sạn, Serial/IMEI điện máy, hàng sản xuất nhiều công đoạn, kế toán thuế HKD đầy đủ (chỉ tích hợp/ xuất dữ liệu), sàn TMĐT (P3). |

---

## 2. Hiện trạng repo (cập nhật 2026-11-20 — đổi tên thư mục, dọn Favorita)

```
RSMart/                           ← thư mục làm việc hiện tại
├── README.md                     ← bản đồ thư mục (frontend / API & nghiệp vụ / backend / database / AI)
├── CLAUDE.md                     ← file này
├── DATA_MODEL.md                 ← thiết kế database (nguồn sự thật)
├── plan.md                       ← lộ trình thực thi
├── docs/data-model-changes.md    ← thay đổi database đề xuất, phát hiện khi xây giao diện (quyết định ở Phase 3)
├── database/                     ← schema_def.py, build/check/init scripts, schema JSON, seed, báo cáo kiểm chứng
├── frontend/                     ← giao diện React + Ant Design, chạy với backend thật (từ 19/11 không còn bản demo cho người dùng; MSW trong bộ nhớ chỉ cho kiểm thử) — xem frontend/README.md
├── backend/                      ← Node.js 26 + TS + Fastify + mongodb 7; chạy chung handler/service với frontend/src/nghiep-vu — xem backend/README.md
└── ai/                           ← lớp AI (Python, chỉ đọc DB)
    ├── requirements.txt          ← Python 3.13.7; pandas 3.0.6, numpy 2.5.4, scikit-learn 1.9.1, lightgbm 4.7.0, scipy 1.18.1, joblib 1.6.0
    ├── .env / .env.example       ← RETAILSMART_AI_MONGODB_URI (user read-only retailsmart_ai). KHÔNG in, KHÔNG commit.
    ├── src/
    │   ├── retailsmart_*.py      ← AI-01 v4 (21 ngày, không mã hàng làm đặc trưng) ← ĐANG DÙNG
    │   ├── seasonality.py        ← S9: hệ số mùa vụ / lễ tết / thời tiết dự báo theo nhóm hàng (bảng ai/data/reference/mua_vu_mac_dinh.json)
    │   ├── rsmart_warmstart.py   ← S8: lịch sử khởi động 90 ngày (mô phỏng hiệu chỉnh theo KiotViet + hóa đơn) khi < 28 ngày bán thật
    │   ├── rsmart_sales_history.py, forecast_methods.py, forecast_scoreboard.py, vn_lunar.py ← S2/S3: lịch sử từ hóa đơn, phương pháp + khoảng dự báo, bảng điểm, âm lịch
    │   ├── demand_distribution.py ← S4: phân phối nhu cầu cộng dồn từ P50/P90 (gamma) cho AI-02/AI-04
    │   ├── ops_monitoring.py, retrain_real.py ← S6: lịch sử đầu ra + so đề xuất ngầm với thực tế + PSI; huấn luyện lại trên hóa đơn
    │   ├── ai_output_contract.py ← hợp đồng envelope JSON AI ↔ backend (v1.0)
    │   ├── ai01_forecast_reader.py, business_rules.py, ai_mongo_env.py, export_ai_outputs.py
    │   ├── synthetic_time_series_generator.py ← sinh dữ liệu synthetic_mini_store_v2
    │   ├── inventory/            ← AI-02 cảnh báo tồn kho
    │   ├── pricing/              ← AI-03 giảm giá (+ elasticity.py, markdown_optimizer.py — S5)
    │   ├── replenishment/        ← AI-04 đề xuất nhập hàng (+ abc_xyz.py, policy_simulation.py — S4)
    │   ├── promotion_analytics/  ← AI-05 hiệu quả khuyến mãi (+ causal.py — phản thực, khoảng tin cậy — S5)
    ├── models/lgb_retailsmart_sku_21d_v5.joblib   ← model AI-01 v5 (đang dùng từ S7 19/11: v2 + neo KiotViet; kèm bảng mã nhóm/đơn vị + bảng khoảng dự báo)
    ├── models/archive/                            ← v1 (log1p, lệch -28%), v2, v3 (7 ngày, có mã hàng), v4 (21 ngày, chỉ mô phỏng)
    ├── data/processed/vietnam_retail/sku_daily_sales.csv ← 420.128 dòng = 691 SKU × 608 ngày (2025-01-01 → 2026-08-31)
    ├── data/processed/{inventory_snapshot,promotions_snapshot}.json ← snapshot đọc từ MongoDB (dữ liệu MO_PHONG_DO_AN)
    ├── data/processed/{danang_weather_cleaned,vietnam_holidays}.csv
    ├── outputs/ai0{1..5}_*.json + export_status.json ← envelope mà backend đọc
    ├── reports/                  ← báo cáo markdown + snapshot CSV
    ├── data/raw/kiotviet/ + data/processed/kiotviet/ ← S7: hóa đơn KiotViet 09/2026 của cửa hàng khác + bộ kéo dài (gitignore)
    └── tests/                    ← 366 test unittest (database/seed + bộ hóa đơn mẫu tests/fixtures/rsmart_hoa_don_mau.json.gz, không cần MongoDB), PASS toàn bộ (~30 giây)
```

**Đã chốt (12/11/2026): đây là một hệ thống MỚI, độc lập.** Thư mục này là gốc repo. `database/` chứa schema + seed đã kiểm chứng (xem [DATA_MODEL.md](DATA_MODEL.md)). Frontend `frontend/` (React + Ant Design) và backend `backend/` (Node.js + TypeScript, từ Phase 5 · B1 ngày 16/11) dùng chung tầng nghiệp vụ `frontend/src/nghiep-vu/`.

**Code AI cũ còn tham chiếu tới hệ thống cũ** (`~/RETAILSMART/`, không dùng nữa). Khi nối AI vào hệ thống mới, phải thay các tham chiếu này bằng DB `rsmart` (xem DATA_MODEL §11):
- `backend/`: Node.js, driver chính thức `mongodb` v6; `backend/src/config/database.js` (`connectDB`), `backend/src/config/business.rules.js`, `backend/src/shared/utils/micro.units` (`normalizeQuantities`: Decimal128 → number, "schema-contract §4"), `backend/src/modules/ai` (API chỉ đọc `/api/v1/ai/*`), script `npm run ai:export`.
- `config/business-rules.json`: nếu không tồn tại, AI dùng mặc định `{maxDiscountRate: 0.30, minGrossMarginRate: 0.05, priceRoundingUnitVnd: 100, staleAfterHours: 36}`.
- MongoDB replica set `rs_retailsmart`, database `Chuoi_Ban_le`. **`Chi_tiet_hoa_don` đang rỗng**, nên chưa có lịch sử bán thật.

> Collection/field mới chỉ được thêm qua `database/scripts/schema_def.py` (xem §7).

---

## 3. Nguyên tắc bất biến (INVARIANTS) — vi phạm = bug nghiêm trọng

| ID | Quy tắc |
|---|---|
| INV-01 | AI chỉ đọc MongoDB bằng user `rsmart_ai` (role `read` trên DB `rsmart`) qua `ai/src/rsmart_data.py`; khi kết nối AI tự kiểm quyền và **từ chối chạy nếu tài khoản có quyền ghi**. AI không gọi insert/update/delete/replace/bulkWrite/drop/createIndex. (User cũ `retailsmart_ai` trên `Chuoi_Ban_le` không còn dùng.) |
| INV-02 | Output AI = envelope JSON (§11.2) ghi nguyên tử (file tạm + rename). Backend chỉ đọc và phục vụ. Envelope cũ hơn `staleAfterHours` (36h) phải gắn cảnh báo `AI_OUTPUT_STALE` trên UI. |
| INV-03 | Mọi đề xuất AI: `approvalStatus = CHO_PHE_DUYET`. Hành động thật (đổi giá, tạo PO nháp, tạo KM) do **backend** thực hiện sau khi **người có quyền** duyệt, có audit log. |
| INV-04 | Tiền: integer VND (không float, không Decimal cho tiền). Giá sau giảm làm tròn theo `priceRoundingUnitVnd` (bội 100); nếu làm tròn phá biên 5% thì **làm tròn lên**; không vượt trần giảm. |
| INV-05 | Số lượng: lưu theo đơn vị cơ bản (Decimal128) kèm `heSoQuyDoi` trên dòng chứng từ; tính toán bằng thư viện thập phân, không dùng `number` JS. Đơn vị rời phải là số nguyên; KG/G/L/ML tối đa 3 chữ số thập phân. |
| INV-06 | Thời gian: thời điểm lưu `Date` UTC; ngày nghiệp vụ / NSX / HSD lưu chuỗi `YYYY-MM-DD` theo `Asia/Ho_Chi_Minh`. Khuyến mại "từ 15/01" bắt đầu lúc `2025-01-14T17:00:00Z`, **không phải** `2025-01-15T00:00:00Z` (xem F-14, DATA_MODEL §3). |
| INV-07 | Tồn kho = Σ ledger. `Ton_kho` là projection; mỗi giao dịch ghi `The_kho` + cập nhật `Lo_hang` + `Ton_kho` trong **một transaction** Mongo (replica set bắt buộc). |
| INV-08 | FEFO: lô hết hạn tại t=0 bị loại khỏi tồn khả dụng; xuất lô có HSD gần nhất trước; không trừ trùng giữa hàng bán, hàng giữ chỗ (`soLuongDaGiuCho`) và hàng hết hạn. |
| INV-09 | Không bán âm (trừ khi cửa hàng bật cấu hình "cho phép bán âm"; khi đó ledger ghi nhận và AI coi ngày đó là dữ liệu bị kiểm duyệt). |
| INV-10 | Feature dự báo tại origin T chỉ dùng dữ liệu ≤ T. Được dùng cho ngày tương lai: lịch, ngày lễ, âm lịch, **khuyến mại đã lên lịch trước T**, **dự báo thời tiết phát hành ≤ T**. Cấm: doanh số/thời tiết thực tế sau T. |
| INV-11 | Nhãn provenance bắt buộc: `TRAINED_ON_SYNTHETIC_RETAILSMART_DATA`, `MO_PHONG_*`, `ESTIMATED`/`MEASURED`/`CONTRACTED` (lead time), `GIA_VON_THAM_KHAO_*`. Không xóa nhãn khi chưa thay bằng dữ liệu thật. |
| INV-12 | Model mới = version mới (`lgb_retailsmart_sku_7d_vN`), bản cũ chuyển vào `models/archive/`. **Không bao giờ ghi đè** mô hình đang dùng. |
| INV-13 | Số liệu trong báo cáo phải do code sinh ra, không gõ tay (xem F-11). |
| INV-14 | Không in, log hay commit secret (`ai/.env`, `backend/.env`). Thông báo lỗi kết nối không được chứa URI. |

---

## 4. Kiến trúc mục tiêu

```
┌──────────────────────┐  ┌───────────────────────┐  ┌──────────────────┐
│ Web Admin (quản lý)  │  │ POS Web/PWA (thu ngân)│  │ Mobile (chủ shop)│
│ hàng hóa, kho, báo   │  │ offline-first,        │  │ báo cáo, duyệt   │
│ cáo, duyệt đề xuất AI│  │ IndexedDB queue       │  │ đề xuất AI       │
└──────────┬───────────┘  └──────────┬────────────┘  └────────┬─────────┘
           └──────────── REST /api/v1 (+ WebSocket thông báo) ─┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────┐
│ Backend Node.js — modular monolith (backend/src/modules/*)               │
│ auth · cua-hang · catalog · inventory · purchasing · sales · promotions  │
│ customers · finance · reports · ai (read-only) · integrations · audit    │
└───────┬──────────────────────────────────────────────┬───────────────────┘
        │ read/write (transaction)                     │ đọc ai/outputs/*.json
┌───────▼──────────────────────┐            ┌──────────┴────────────────────┐
│ MongoDB replica set          │  read-only │ AI batch (Python 3.13)        │
│ rs_retailsmart / Chuoi_Ban_le│◄───────────┤ cron 02:00 giờ VN hằng ngày   │
└──────────────────────────────┘ retailsmart│ AI-01 → AI-02/03/04 → AI-05   │
                                    _ai     │ ghi envelope nguyên tử        │
                                            └───────────────────────────────┘
```

**Quyết định kiến trúc (ADR tóm tắt)**
- **Modular monolith** cho backend; không tách microservice khi chưa có nhu cầu scale thật.
- **MongoDB replica set bắt buộc** vì hóa đơn + ledger + lô + tồn phải ghi nguyên tử.
- **AI dạng batch** đọc DB và ghi file. Backend không import Python. Giai đoạn sau có thể thêm AI service (FastAPI) cho truy vấn "what-if" theo yêu cầu, nhưng vẫn giữ INV-01.
- **POS bán khi mất mạng** (Phase 5 · B6, phạm vi chốt 17/11: 1 máy, tối đa 1 ca): hóa đơn lưu hàng đợi trên máy (`frontend/src/pages/pos/offline.ts`, mã tạm TAM…), gửi lại `POST /hoa-don` với `banOffline` + `thoiDiemBan` + `idempotencyKey` (server dedupe); máy chủ kiểm giá/KM theo lúc bán, thiếu tồn → tự kiểm kê thừa. **Tải lại trang khi mất mạng (18/11):** chạy bản build `cd frontend && npm run build:may-chu` do backend phục vụ cùng địa chỉ với API (`RSMART_WEB_DIR`, mặc định `frontend/dist-may-chu`) — Service Worker `frontend/public/pos-sw.js` giữ mã giao diện, `frontend/src/app/offlineCache.ts` lưu phiên / cửa hàng / cấu hình / nhóm hàng / đơn vị / ca / KM đang áp dụng tối đa 24 giờ (xóa khi đăng xuất). `npm run dev` (Vite) không có Service Worker.

**Tech stack**

| Lớp | Lựa chọn | Ghi chú |
|---|---|---|
| Backend | **Node.js LTS + TypeScript** (đã chốt), driver chính thức `mongodb` | Validator nằm ở DB (`$jsonSchema`) + validate input ở biên API. Transaction cho mọi chứng từ. |
| Database | **MongoDB replica set** (đã chốt), DB `rsmart` | Schema & index: [DATA_MODEL.md](DATA_MODEL.md). |
| Frontend | **React + TypeScript + Vite + Ant Design** (đã chốt) | Nhận diện: **nền trắng chủ đạo, xanh lá (màu chính) + cam (điểm nhấn)**; font hỗ trợ tiếng Việt. |
| POS | PWA, IndexedDB, Service Worker, in qua máy in nhiệt ESC/POS (qua app cầu nối/WebUSB) | Quét mã vạch dạng keyboard-wedge. |
| AI | Python 3.13, pandas 3, LightGBM 4.7, scikit-learn 1.9 (đã ghim) | Đề xuất thêm: `statsforecast`, `mapie`, `optuna`, `pymongo` (§14). |
| Thanh toán | VietQR (mã QR động theo số tiền + nội dung = mã hóa đơn) | Đối soát qua webhook ngân hàng (P2). |

---

## 5. Lệnh thường dùng

> Chạy từ **gốc repo**. `ai/.venv` không được giải nén từ zip (đã loại); tạo lại trước khi dùng.

```bash
# MongoDB phát triển của RSMart (127.0.0.1:27020, replica set rs_rsmart, có đăng nhập) — hướng dẫn: database/HUONG_DAN_KHOI_TAO_MONGODB.md
./database/local/rsmart-mongo.sh setup | init-db [--force | --ban-that] | start | stop | status | shell [admin|app|ai] | uri | destroy
# init-db --ban-that: sao lưu → tạo lại → bỏ tồn / lô / KM mô phỏng (chế độ bán thật); rồi nhập ở Hàng hóa › Tồn đầu kỳ (.xlsx / .csv)
# KHÔNG dùng localhost:27017/27018 — đó là MongoDB của hệ thống cũ và container Docker.
```

```bash
# Giao diện web (Phase 0+) — chi tiết: frontend/README.md
cd frontend && npm install && npm run dev      # http://127.0.0.1:5173 — gọi backend thật (cần backend chạy); npm run dev:kiem-thu = bộ dữ liệu trong bộ nhớ, chỉ cho kiểm thử
npm run check                             # typecheck + lint + format + test + build — chạy trước mỗi commit
npm run e2e                               # Playwright trên Chromium thật, chụp màn hình vào frontend/screenshots/
```

```bash
# Backend (Phase 5) — chi tiết: backend/README.md. Cần MongoDB phát triển đang chạy (trên)
cd backend && npm install
npm run tai-khoan:dat-mat-khau            # lần đầu: chủ cửa hàng đặt mật khẩu cho chu_cua_hang (nhập ẩn)
npm run dev                               # http://127.0.0.1:3001; giao diện: cd frontend && npm run dev
npm run thu                               # máy chủ THỬ: MongoDB tạm trong RAM + seed + 4 tài khoản thử (không đụng DB thật)
npm run sao-luu                           # sao lưu ngay (mã hóa; máy chủ tự chạy 01:30) · npm run khoi-phuc -- <file.rsmb> (vào DB mới)
npm run doi-soat                          # đối soát CHỈ ĐỌC: sổ kho = tồn lô = tồn kho; công nợ NCC, hàng chờ nhập (mã thoát 1 nếu lệch)
npm run check                             # typecheck + format + 260 test trên MongoDB thật (replica set tạm, gồm đo 30.000 hóa đơn)
cd frontend && npm run build:may-chu && cd ../backend && npm start   # CHẠY TẠI CỬA HÀNG: giao diện + API cùng http://127.0.0.1:3001 (POS tải lại trang khi mất mạng được)
./deploy/rsmart.sh setup <tên-miền> | init-db [--ban-that] | khoi-phuc <file.rsmb> | up | mat-khau | cap-nhat | status | logs   # MÁY CHỦ VPS (Docker) — deploy/README.md
npm run tu-khoi-dong -- bat | trang-thai | tat   # macOS: MongoDB + máy chủ tự chạy khi đăng nhập Mac, tự chạy lại khi thoát lỗi, giữ máy thức khi cắm sạc (LaunchAgent vn.rsmart.*)
cd frontend && npm run e2e:backend             # e2e với backend thật: spec riêng + spec UI-1…UI-4 của bản demo chạy lại trên backend
cd frontend && npm run e2e:may-chu             # e2e bản build do máy chủ phục vụ: mất mạng → tải lại trang → vẫn bán offline
```

```bash
# Môi trường AI
python3.13 -m venv ai/.venv && ai/.venv/bin/pip install -r ai/requirements.txt

# Toàn bộ test AI (366 test, ~20s, tự đọc database/seed + bộ hóa đơn mẫu). Đặt output ra thư mục tạm để test không ghi đè ai/outputs
RETAILSMART_AI_OUTPUT_DIR=/tmp/ai_out ai/.venv/bin/python -m unittest discover -s ai/tests
ai/.venv/bin/python -m unittest ai/tests/test_retailsmart_forecast.py      # 1 file

# AI-01: huấn luyện v4 (Optuna + dừng sớm, ~2 phút; báo cáo AI_FINAL_04) và dự báo 21 ngày
ai/.venv/bin/python ai/src/retailsmart_train.py          # v4 (lưu trữ: chỉ ghi models/archive/…v4)
# S7: AI-01 v5 = v2 + neo hóa đơn KiotViet (cần ai/data/raw/kiotviet/hoa_don_chi_tiet_2026-09.xlsx) — báo cáo AI_FINAL_05
ai/.venv/bin/python ai/src/kiotviet_extend.py && ai/.venv/bin/python ai/src/retailsmart_train_v5.py
ai/.venv/bin/python ai/src/retailsmart_forecast_inference.py [--origin YYYY-MM-DD] [--date YYYY-MM-DD]

# Chuỗi đầy đủ AI-01 → 02/03/04 → 05, ghi envelope vào ai/outputs/. Nguồn: --source auto|mongo|cache|seed
# (auto = MongoDB rsmart bằng rsmart_ai → bản cache gần nhất; seed = dữ liệu demo, cho test/CI)
ai/.venv/bin/python ai/src/export_ai_outputs.py [--date YYYY-MM-DD] [--only AI-01 AI-02] [--source mongo]

# AI-04: mô phỏng chính sách nhập 26 tuần (cũ vs phân vị / newsvendor + độ nhạy bảng α) → ai/reports/AI04_POLICY_SIMULATION.md
ai/.venv/bin/python ai/src/replenishment/policy_simulation.py [--weeks 26] [--source auto|mongo|cache|seed]

# S6: huấn luyện lại AI-01 trên hóa đơn thật (chỉ khi đủ 90 ngày; ứng viên vào models/candidates/, không ghi đè v4).
# Backend tự gọi lúc 02:00 giờ VN (RSMART_AI_SCHEDULE, `off` để tắt; thứ Hai chạy thêm lệnh này) — màn AI › Vận hành AI.
ai/.venv/bin/python ai/src/retrain_real.py --if-due [--source mongo]

# Từng module (báo cáo markdown/CSV trong ai/reports/)
ai/.venv/bin/python ai/src/inventory/runner.py           [--date YYYY-MM-DD]
ai/.venv/bin/python ai/src/pricing/runner.py             [--date YYYY-MM-DD] [--sku SP_201]
ai/.venv/bin/python ai/src/replenishment/runner.py       [--date YYYY-MM-DD] [--sku SP_201]
ai/.venv/bin/python ai/src/promotion_analytics/runner.py [--promo-id KM_...] [--clearance-only]
```

Lưu ý (từ 16/11, F-13): AI đọc Mongo bằng `pymongo` (`ai/src/rsmart_data.py`) — chuỗi kết nối lấy từ `RSMART_AI_MONGODB_URI` (env hoặc `ai/.env`), mặc định `MONGODB_URI_AI` của `database/local/.env.local`. Đọc xong ghi cache `ai/data/processed/rsmart_snapshot.json` (gitignore). Biến cũ `RETAILSMART_AI_MONGODB_URI` (hệ thống cũ) bị bỏ qua có chủ đích. Giao diện web: hệ thống thật hiện `ai/outputs` (đầu ra thật); test/e2e dùng bộ đầu ra cố định 12/11 (`frontend/scripts/ai-frozen/`, `RSMART_AI_FIXTURES=frozen`).

---

## 6. Bản đồ chức năng KiotViet → RETAILSMART

Ưu tiên: **P0** = MVP bắt buộc (sinh dữ liệu thật cho AI) · **P1** = sau MVP · **P2** = mở rộng · **P3** = tùy chọn.
Cột "Dữ liệu cho AI" là các field **phải ghi lại từ ngày đầu**, nếu không AI không train được.

### 6.1 Bán hàng (POS)
| Chức năng (theo KiotViet) | Ưu tiên | Yêu cầu chính | Dữ liệu cho AI |
|---|---|---|---|
| Bán nhanh tại quầy, nhiều tab hóa đơn, quét mã vạch, tìm theo tên/mã | P0 | < 300ms thêm 1 dòng; phím tắt; cân điện tử (KG) | `thoiDiemBan`, dòng hàng, đơn vị bán |
| Chọn lô tự động FEFO, đổi lô thủ công | P0 | Gợi ý lô HSD gần nhất; cảnh báo lô hết hạn (đỏ), sắp hết hạn (vàng) | `maLoHang` trên từng dòng |
| Thanh toán: tiền mặt, chuyển khoản/VietQR, thẻ, ví; nhiều phương thức/1 hóa đơn | P0 | Tiền thừa, làm tròn | `thanhToan[]` |
| Giảm giá dòng / hóa đơn (theo quyền) | P0 | Trần giảm theo vai trò | `giamGiaDong`, `giamGiaHoaDon`, `nguoiDuyetGiam` |
| Áp khuyến mại tự động / chọn KM | P1 | Engine KM (§8.7) | `maKhuyenMai[]` trên dòng và hóa đơn |
| Khách hàng trên hóa đơn, tích điểm, đổi điểm | P1 | Tìm theo SĐT | `maKhachHang` (ẩn danh hóa khi train) |
| Trả hàng (theo hóa đơn / không hóa đơn) | P0 | Hoàn tiền theo giá đã giảm (phân bổ giảm giá hóa đơn) | `Tra_hang`, lô nhập lại |
| Đặt hàng (giữ hàng cho khách) — ✅ 19/11 | P1 | Giữ chỗ → `soLuongDaGiuCho` theo mặt hàng; giá chốt lúc đặt; cọc → sổ quỹ; POS "Lấy đơn đặt" (hàng khóa, không KM, trừ cọc); hủy hoàn cọc / quản lý giữ cọc; quá hẹn chỉ nhắc (chuông, Tổng quan, POS) — DMC-26 | đơn đặt, ngày hẹn (`Dat_hang`), tồn khả dụng đã trừ giữ chỗ cho AI-02/04 |
| Kết ca, bàn giao tiền | P0 | Tiền đầu ca/cuối ca, chênh lệch | `maCa` |
| In hóa đơn (mẫu in tùy biến) — in tem mã vạch đã BỎ 20/11 (cửa hàng không dùng mã vạch; POS lưới chọn nhanh) | P0 | In qua trình duyệt 58/80mm (chưa có máy in) | — |
| Bán offline, đồng bộ lại | P1 | `idempotencyKey`; xung đột tồn được ghi nhận | cờ `banOffline` |
| Ghi nhận **khách hỏi mà hết hàng** (lost sales) — ✅ 18/11 | P1 | **F7** / nút trên POS: hàng hết, không đủ số khách cần, hoặc hàng chưa kinh doanh (mô tả); chống bấm lặp 60 giây; báo cáo riêng + ô Tổng quan | `Nhu_cau_bi_mat` → AI coi ngày đó bị kiểm duyệt (không cộng số khách nói vào cầu), lý do AI-02/04 ghi số lần 7 ngày |

### 6.2 Hàng hóa & kho
| Chức năng | Ưu tiên | Yêu cầu chính | Dữ liệu cho AI |
|---|---|---|---|
| Hàng hóa thường, nhiều mã vạch, nhiều đơn vị tính quy đổi (thùng/lốc/chai) | P0 | `heSoQuyDoi`; giá theo từng đơn vị | đơn vị cơ bản |
| Danh mục 3 cấp, thương hiệu, thuộc tính/biến thể | P0 | Danh mục đã có 44 mã | `maDanhMuc` |
| Hàng **Lô – Hạn sử dụng** | P0 | Bật/tắt theo SKU (`theoDoiHanSuDung`); `deHong` | `ngaySanXuat`, `hanSuDung` → **HSD thực tế cho AI-04** |
| Hàng Combo — ✅ 19/11 (đóng gói sẵn có tồn riêng: để sau) | P1 | Combo 2–20 thành phần, giá riêng, giá vốn tự tính, có thể bán = số bộ ghép được; bán / trả nguyên bộ / hủy / đặt combo trừ hoặc giữ kho từng thành phần FEFO; thành phần ngừng KD → combo ngừng bán — DMC-27 | phân rã về SKU thành phần (`chiTiet[].thanhPhan`: lô, định mức, giá vốn, doanh thu phân bổ theo giá lẻ); AI-01 cộng nhu cầu combo vào thành phần |
| Hàng dịch vụ (không tồn kho) | P2 | — | loại khỏi AI |
| Thiết lập giá, bảng giá theo chi nhánh / nhóm KH / thời gian | P0 (giá chung) · P1 (bảng giá) | **Lịch sử giá** bắt buộc | `Lich_su_gia` → độ co giãn giá (AI-03) |
| Kiểm kho (theo lô) | P0 | Phiếu tạm → cân bằng kho → ledger điều chỉnh | chênh lệch kiểm kê (hao hụt) |
| Xuất hủy (chọn đúng lô, lý do) | P0 | Lý do: `HET_HAN`, `HONG`, `MAT`, `KHAC` | **lượng hủy theo lý do → đo hiệu quả AI-03/04** |
| Xuất dùng nội bộ | P2 | — | loại khỏi cầu |
| Chuyển hàng giữa chi nhánh (FEFO) | P2 | Trạng thái: đang chuyển / đã nhận | — |
| Cảnh báo tồn min/max | P0 (rule) → AI-02 | `mucTonToiThieu`, `mucTonToiDa` (hiện đều `null`) | baseline chính sách để so sánh với AI-04 |

### 6.3 Mua hàng
| Chức năng | Ưu tiên | Yêu cầu chính | Dữ liệu cho AI |
|---|---|---|---|
| Nhà cung cấp, công nợ NCC | P0 | — | — |
| **Bảng NCC–Sản phẩm**: giá nhập, MOQ, quy cách thùng, lead time, lịch giao | P0 | Hiện chưa có. AI-04 đang hard-code `pack_size=1, moq=0` | MOQ/pack/lead time thật |
| Đặt hàng nhập (PO) | P1 | Nháp ← từ đề xuất AI-04 (sau khi duyệt) | `ngayDatHang`, `ngayDuKienGiao` |
| Nhập hàng (tạo lô, HSD, giá nhập, chi phí nhập phân bổ) | P0 | Cập nhật giá vốn bình quân (§8.2) | `ngayNhan` − `ngayDatHang` = **lead time đo được** |
| Trả hàng nhập | P1 | Chọn lô | — |
| Hóa đơn đầu vào / VAT nhập | P2 | — | — |

### 6.4 Đối tác, tài chính, nhân sự
| Chức năng | Ưu tiên | Ghi chú |
|---|---|---|
| Khách hàng, nhóm khách hàng, công nợ KH | P0 | SĐT là khóa tìm kiếm; dữ liệu cá nhân → §17 |
| Sổ quỹ (phiếu thu/chi, tiền mặt/ngân hàng) | P0 | Tự sinh từ hóa đơn/phiếu nhập/trả |
| Nhân viên, phân quyền theo vai trò + theo nhóm hàng + theo chi nhánh | P0 | Vai trò mẫu: `CHU_CUA_HANG`, `QUAN_LY`, `THU_NGAN`, `THU_KHO` |
| Chấm công, hoa hồng, tính lương | P3 | — |

### 6.5 Khuyến mại & chăm sóc khách hàng
| Chức năng | Ưu tiên | Ghi chú |
|---|---|---|
| Khuyến mại theo **Hóa đơn / Hàng hóa / Hóa đơn + Hàng hóa**, 10 hình thức: giảm giá hóa đơn, tặng hàng, giảm giá hàng, tặng điểm, tặng voucher, mua hàng giảm giá hàng, mua hàng tặng hàng, mua hàng tặng điểm, giá theo số lượng mua, mua hàng tặng voucher | P1 | Lịch theo ngày/tháng/thứ/**giờ** (giờ vàng), phạm vi chi nhánh/người bán/nhóm KH, giới hạn lượt/khách, áp dụng gộp, tự động áp dụng |
| Voucher, Coupon | P2 | Mã đơn lẻ / theo đợt |
| Tích điểm | P1 | Quy đổi điểm → tiền |
| Tin nhắn ZNS/SMS/Zalo OA | P3 | — |

### 6.6 Báo cáo & phân tích
| Báo cáo (theo KiotViet) | Ưu tiên | Ghi chú |
|---|---|---|
| Cuối ngày (bán hàng, thu chi, theo phương thức thanh toán) | P0 | Theo ca / nhân viên |
| Bán hàng (doanh thu, trả hàng, doanh thu thuần, số đơn) theo thời gian / chi nhánh | P0 | Biểu đồ + bảng |
| Hàng hóa: bán hàng, lợi nhuận, giá trị kho, **xuất nhập tồn**, **hạn sử dụng** | P0 | Gộp theo nhóm hàng |
| Khách hàng (hàng bán theo KH, công nợ), Nhà cung cấp (hàng nhập, công nợ) | P1 | — |
| Kênh bán hàng, Tài chính (kết quả kinh doanh) | P2 | — |
| **Theo dõi chạy thử** (Phase 7, DMC-25) — ✅ 18/11: thời gian bán 5 món (POS đo từ món đầu tiên), lệch tồn kiểm kê, % mặt hàng có giao dịch, số ngày bán thật, hủy hàng, khách hỏi hết hàng, phản hồi đề xuất AI theo tuần | P0 | Mục tiêu sửa được (`Cau_hinh.chayThu`); `Hoa_don.thoiGianBanGiay` |
| **Dashboard AI**: dự báo tuần tới, cảnh báo tồn, đề xuất nhập, đề xuất giảm giá, scorecard KM | P1 | Đọc `/api/v1/ai/*`; hiện `isSynthetic`, `generatedAt`, cảnh báo stale |
| Trợ lý hỏi đáp số liệu (tương tự KiCi) | P3 | LLM chỉ đọc, gọi các API báo cáo có sẵn; không ghi dữ liệu |

### 6.7 Tích hợp
| Tích hợp | Ưu tiên | Ghi chú |
|---|---|---|
| **Import dữ liệu từ KiotViet** (Excel + Public API) | P1 | Giúp chuyển đổi khách hàng và **lấy hóa đơn thật để train AI** (§15.2) |
| VietQR / đối soát ngân hàng | P2 | ✅ 18/11 VietQR động (Thiết lập › Cửa hàng; POS chuyển khoản, sinh trên máy, `domain/vietqr.ts`); ✅ 19/11 đối soát từ file sao kê (Sổ quỹ › Đối soát chuyển khoản, mã `RSM xxxxxxxx` tự khớp, DMC-28); ✅ 06/12 SePay tự xác nhận tiền về trên POS + tự đối soát (API + webhook, DMC-30) |
| Hóa đơn điện tử (HĐĐT) / máy tính tiền | P2 | Kết nối nhà cung cấp HĐĐT; xác minh văn bản pháp luật hiện hành (NĐ 123/2020 và các nghị định sửa đổi) trước khi làm |
| Public API + Webhook của RETAILSMART | P2 | Mô phỏng theo KiotViet: OAuth2 client credentials, phân trang `pageSize ≤ 100` + `currentItem`, đồng bộ tăng dần `lastModifiedFrom` + `removedIds` |

### 6.8 Lộ trình sản phẩm
| Giai đoạn | Nội dung | Điều kiện xong |
|---|---|---|
| **Phase 0 — Nền tảng** | Auth/RBAC, cửa hàng, danh mục, đơn vị tính, sản phẩm, bảng giá chung, audit log | Seed 691 SKU từ snapshot |
| **Phase 1 — MVP POS** | POS bán/trả, hóa đơn, nhập hàng theo lô, ledger, kiểm kho, xuất hủy, KH/NCC, công nợ, sổ quỹ, kết ca, báo cáo P0 | Cửa hàng pilot bán thật ≥ 2 tuần, lệch tồn ≤ 2% |
| **Phase 2 — Khuyến mại + AI dashboard** | Engine KM, tích điểm, bảng NCC–SP, PO nháp; AI-02/AI-04 chạy trên tồn thật (dự báo vẫn mô phỏng, có nhãn) | Đề xuất hiển thị kèm feedback duyệt/sửa/từ chối |
| **Phase 3 — AI trên dữ liệu thật** | ≥ 90 ngày hóa đơn thật → retrain AI-01, AI-03 có độ co giãn giá, AI-05 trên hóa đơn thật | Qua quality gates §16.3 |
| **Phase 4 — Mở rộng** | Chuyển hàng đa chi nhánh, HĐĐT, VietQR đối soát, Public API/Webhook, import KiotViet | — |

---

## 7. Mô hình dữ liệu → xem [DATA_MODEL.md](DATA_MODEL.md)

**Nguồn sự thật của database là `DATA_MODEL.md` + `database/scripts/schema_def.py`.** Không định nghĩa lại field ở file này.
- MongoDB replica set, DB `rsmart`, 1 cửa hàng `CH001`, 33 collection, `$jsonSchema` strict + `additionalProperties: false`.
- Tiền = int VND; số lượng = Decimal128; tỷ lệ cấu hình = int %; thời điểm = Date UTC; ngày nghiệp vụ / NSX / HSD = chuỗi `YYYY-MM-DD` giờ VN.
- Mã: `SP000201` (mã cũ `SP_201` lưu trong `maSKUCu`), lô `LH{YYYYMM}_{4 số}`, chứng từ `HD/PN/TH/DHN/THN/KK/XH/PT/PC` + 6 số (cấp từ `Bo_dem`).
- Ledger `The_kho` là nguồn sự thật tồn kho; mọi tồn đều nằm trong `Lo_hang`; dòng chứng từ nhúng trong chứng từ (`Hoa_don.chiTiet[]`, không còn `Chi_tiet_hoa_don`).
- Quy tắc kinh doanh nằm trong collection `Cau_hinh` (thay `config/business-rules.json`).
- Đổi schema: sửa `schema_def.py` → `python3 database/scripts/build_seed.py` → `python3 database/scripts/check_seed.py` (phải 0 lỗi) → áp bằng `apply_schema.js`.
- Khởi tạo DB: `MONGODB_URI=... DB_NAME=rsmart ./database/scripts/init_db.sh` (tự kiểm chứng bằng `verify_db.js`, có test âm).

## 8. Quy trình nghiệp vụ cốt lõi

### 8.1 Bán hàng (một Mongo transaction)
1. Validate giá/giảm giá theo quyền người bán + `business-rules`.
2. Với mỗi dòng: quy đổi về đơn vị cơ bản; chọn lô FEFO (hoặc lô thu ngân chọn); kiểm tra không âm (INV-09).
3. Ghi `Hoa_don` với `chiTiet[]` nhúng (kèm `giaVonDonVi`, `khuyenMai[]`, `lo[]`, phân bổ giảm giá hóa đơn xuống dòng theo tỷ lệ thành tiền) — chi tiết DATA_MODEL §6–7.
4. Ghi `The_kho` (một bản ghi cho mỗi lô bị trừ), cập nhật `Lo_hang.soLuongTon`, `Ton_kho`.
5. Ghi `So_quy` (phiếu thu) / công nợ KH nếu nợ.
6. Nếu tồn khả dụng về 0, mở `Su_kien_het_hang`.
7. Commit, rồi in hóa đơn. Lỗi thì rollback toàn bộ.

### 8.2 Nhập hàng & giá vốn
- Tạo lô mới (`ngaySanXuat`, `hanSuDung` bắt buộc với SKU `theoDoiHanSuDung`).
- **Giá vốn bình quân gia quyền di động** (mặc định, như cách KiotViet tính):
  `giaVonMoi = (tonHienTai × giaVonCu + soLuongNhap × giaNhapThucTe) / (tonHienTai + soLuongNhap)`, với `giaNhapThucTe` đã gồm chi phí nhập phân bổ và chiết khấu NCC. Làm tròn VND ở bước lưu.
- Ghi `ngayNhan` để đo lead time thật cho AI-02/AI-04.

### 8.3 Trả hàng
Hoàn tiền theo **giá thực trả** (đã trừ KM và phần giảm giá hóa đơn phân bổ). Nhập lại đúng lô gốc (hoặc đưa vào xuất hủy nếu hàng hỏng). Khi build dữ liệu cầu cho AI: trừ trả hàng vào **ngày bán gốc** nếu trả trong 7 ngày; quá 7 ngày thì bỏ qua.

### 8.4 Kiểm kho
Phiếu tạm → nhập số thực tế (theo lô) → "Cân bằng kho" sinh `The_kho` loại `KIEM_KHO`. Chênh lệch âm lặp lại nhiều lần là tín hiệu hao hụt/mất cắp (báo cáo riêng).

### 8.5 Xuất hủy
Bắt buộc chọn lô và lý do. `HET_HAN` + `HONG` là **chỉ số waste**, KPI chính để đánh giá AI-03/AI-04.

### 8.6 Engine khuyến mại (P1)
- Thứ tự đánh giá: lọc theo hiệu lực (ngày/thứ/giờ theo giờ VN) → phạm vi (chi nhánh, nhóm KH, người bán) → điều kiện (SL tối thiểu, giá trị đơn tối thiểu) → giới hạn lượt → `uuTienApDung` → `choPhepCongDon`.
- Không cộng dồn: chọn KM có lợi nhất cho khách trong nhóm cùng ưu tiên. Nếu xung đột ngang nhau, chọn deterministic (mã nhỏ nhất) và log.
- Mỗi dòng ghi `maKhuyenMai[]` + số tiền giảm do từng KM. Thiếu field này thì AI-05 không đo được.
- KM do AI-03 đề xuất, sau khi duyệt, được tạo như KM thường với `nguonDeXuat: 'AI-03'` và `maLoHangApDung` (giảm giá theo lô cận hạn).

### 8.7 Công nợ, sổ quỹ, kết ca
Phiếu thu/chi sinh tự động từ chứng từ; thu/chi khác nhập tay theo nhóm. Kết ca: tiền mặt thực đếm − (đầu ca + thu − chi) = chênh lệch, cần người duyệt.

---

## 9. Quy ước API (backend)

- Base: `/api/v1`. Tài nguyên số nhiều, kebab-case: `/san-pham`, `/hoa-don`, `/phieu-nhap`, `/ai/forecast`.
- Response thành công: `{ data, meta? }`. Lỗi: `{ error: { code: "TON_KHO_KHONG_DU", message: "…tiếng Việt…", details? } }`, HTTP status chuẩn.
- Phân trang: `?pageSize=20&currentItem=0&orderBy=ngayTao&orderDirection=desc` (`pageSize ≤ 100`), giống Public API của KiotViet để dễ tích hợp.
- Đồng bộ tăng dần: `?lastModifiedFrom=ISO` và trả `removedIds`.
- Ghi chứng từ: header `Idempotency-Key` bắt buộc với POS.
- AI (đã có, chỉ đọc): `/api/v1/ai/*` trả envelope (§11.2). API duyệt đề xuất (`POST /api/v1/ai/de-xuat/{moduleId}/{recordKey}/duyet`) thuộc backend: ghi `AI_phan_hoi` và thực thi hành động nghiệp vụ.
- Phân quyền kiểm tra ở service layer, không chỉ ở route.

## 10. Quy ước UI/POS

- Định dạng: tiền `1.225.000 ₫` (dấu chấm phân cách nghìn), ngày `dd/MM/yyyy`, giờ 24h. Số lượng KG hiển thị 2 chữ số thập phân.
- POS dùng được hoàn toàn bằng bàn phím. Phím tắt (đề xuất của RETAILSMART): `F2` tìm hàng, `F4` khách hàng, `F6` giảm giá, `F8` tab hóa đơn mới, `F9` thanh toán, `Esc` hủy dòng.
- Lô sắp hết hạn: nền vàng; hết hạn: nền đỏ và chặn bán (trừ khi có quyền).
- Mọi màn hình AI hiển thị: thời điểm sinh (`generatedAt`), dữ liệu tới ngày (`dataAsOf`), huy hiệu **"Dữ liệu mô phỏng"** khi `isSynthetic=true`, cảnh báo stale, và lý do (`reason`) bằng tiếng Việt cho từng đề xuất.

---

## 11. Lớp AI — kiến trúc chung

### 11.1 Luồng chạy hằng ngày (02:00 giờ VN)
```
Mongo (read-only) ──► build features ──► AI-01 dự báo (T+1..T+H, mean + quantile)
                                              │
              ┌───────────────┬───────────────┼────────────────┐
              ▼               ▼               ▼                ▼
          AI-02 cảnh báo  AI-03 giảm giá  AI-04 nhập hàng  AI-05 đánh giá KM (dùng AI-01 làm baseline)
              └───────────────┴───────┬───────┴────────────────┘
                                      ▼
                       ai/outputs/*.json (envelope, ghi nguyên tử) ──► backend /api/v1/ai/*
                                      ▲
                 AI_phan_hoi (backend ghi) ──► đo adoption + tín hiệu train lại
```
Thứ tự module và trạng thái chạy: `export_ai_outputs.py` → `outputs/export_status.json`.

### 11.2 Envelope contract v1.7 (`ai/src/ai_output_contract.py`)
`contractVersion, moduleId (AI-01..AI-05), moduleName, generatedAt (UTC), evaluationDate (ngày VN), dataAsOf, modelVersion, datasetVersion, provenance, isSynthetic, decisionPolicy="ADVISORY_ONLY", warnings[], summary{}, recordCount, records[]`.
- Thêm field = tăng minor (`1.1`), đổi/xóa field = tăng major và cập nhật `backend/src/modules/ai` cùng PR.
- v1.1 (16/11/2026): khóa SKU = mã rsmart (`SP000201`); AI-04 thêm `shelfLifeDays/shelfLifeStatus`; summary thêm `dataSource`, `coldStartSkus`, `inventoryReadAt`; `dataAsOf` của AI-02/03/04 = ngày bán cuối mà dự báo dựa vào.
- v1.2 (17/11/2026, S2): AI-01 summary thêm `salesHistory`, `insufficientHistoryDays/Count`, `censoredHistorySkus`, `forecastMethod` (`BASELINE_MA14` | `LGBM`), `shadowModel`; record AI-01 thêm `forecastMethod`, `modelExpectedUnits` (chế độ hóa đơn thật); AI-05 có `dataAsOf` + `summary.salesHistory`; `isSynthetic` của AI-02/03/04 = dự báo mô phỏng hoặc DB còn lô `MO_PHONG`.
- v1.3 (17/11/2026, S3): AI-01 21 ngày; record thêm `p50/p90/p95`, `demandClass`; summary thêm `methodScoreboard` (bảng điểm trên hóa đơn), `configuredMethod`, `methodLabels`, `intervalSource`, `demandClassCounts`.
- v1.4 (17/11/2026, S4): AI-02 record thêm `riskMethod`, `protectionDays`, `stockoutProbability(Cycle)`, `secondaryAlerts[]`; summary `byRiskMethod`, `bySecondaryAlert`, `riskPolicy`. AI-04 record thêm `policy`, `abcXyz(Source)`, `serviceLevel`, `criticalRatio`, `reviewPeriodDays`, `demandQuantile`, `expectedExpiryInWindow`, `stockoutProbabilityBeforeArrival`, `expectedShortageUnits`, `priorityScoreVnd`, `packSize/moq(+Source)`, `purchaseUnit(+Factor)`, `purchaseQty`; summary `byPolicy`, `byAbcXyz`, `abcXyzSource`, `byNcc`, `serviceLevelByClass`, `policySimulation`.
- v1.6 (18/11/2026): AI-02 / AI-04 record thêm `lostSalesCount7d` (số lần khách hỏi mà hết hàng 7 ngày qua, > 0 thì lý do thêm câu); summary `lostSales {windowDays, records, skus}`; lịch sử bán coi ngày có khách hỏi mà hết là ngày bị kiểm duyệt (chủ dự án chốt: không cộng số lượng khách nói vào cầu).
- v1.5 (18/11/2026, S5): AI-03 record thêm `recordType` (NEAR_EXPIRY / GOLDEN_HOUR / SLOW_MOVING), `recordKey` (mã lô / mã hàng — khóa duyệt), `method`, `elasticityUsed/Source/Weight`, `expectedSellThrough(NoDiscount)`, `expectedWasteUnits(NoDiscount)`, `expectedGrossProfitImpact`, `cannibalizationCost`, `freedCapitalVnd`, `runwayDaysBefore/After`, `promoStart/End`, `timeWindowFrom/To`, `confidence`, `discountLadder[]` (tồn chậm: `batchId` rỗng, `expiryDate` null); AI-05 record thêm `baselineMethod`, `counterfactual*`, `cannibalization*`, `pullForward*`, `giftCost`, `netIncrementalGrossProfit`, `netCiLow/High`, `placeboWindows`, `conclusionBasis`, kết luận `INCONCLUSIVE`; summary AI-03 `byRecordType`, `elasticity`, `goldenHour`, `slowMoving`, AI-05 `placebo`.
- v1.7 (19/11/2026, S9): AI-01 record thêm `baseExpectedUnits`, `seasonalFactor`; summary `seasonality` {apDung, lyDo, nguon, bang, macDinh, lich 60 ngày, thoiTiet}.
- File: `ai01_demand_forecast.json`, `ai02_inventory_alerts.json`, `ai03_markdown_recommendations.json`, `ai04_replenishment_recommendations.json`, `ai05_promotion_effectiveness.json`.

### 11.3 Quy tắc chung cho mọi module AI
- Không chắc thì nói không chắc: trả `INSUFFICIENT_DATA` / `INSUFFICIENT_BASELINE` / `INCONCLUSIVE` thay vì đoán.
- Phân loại trạng thái **loại trừ lẫn nhau**, có thứ tự ưu tiên rõ ràng (pattern đã dùng ở AI-02/04/05, giữ nguyên).
- Mọi ngưỡng heuristic nằm trong `config.py` của module, có comment "POC heuristic, chưa kiểm chứng" cho tới khi được hiệu chỉnh trên dữ liệu thật.
- Quy tắc tài chính chỉ đọc qua `business_rules.load_business_rules()`. Không hard-code 0.30/0.05/100 ở module (xem F-07).
- Mã danh mục, HSD, lead time: ưu tiên **dữ liệu đo được** (lô, phiếu nhập, NCC–SP) → cấu hình theo danh mục → mặc định. Field `*Status`/`*Provenance` phải nói rõ đã dùng nguồn nào.

---

## 12. Đặc tả 5 chức năng AI (hiện trạng → mục tiêu)

### AI-01 · Dự báo nhu cầu 7 ngày (cấp SKU)
**Hiện trạng (v5, 19/11/2026 — Phase 6 · S7, mô hình mặc định):** cùng bộ đặc trưng / tham số Optuna của v4, học thêm **hóa đơn thật tháng 9/2026 của một cửa hàng tiện lợi Việt Nam khác** (KiotViet; file chỉ có 100 hóa đơn cuối mỗi ngày ≈ 10% → nhân hệ số số hóa đơn, bỏ thuốc lá, ẩn danh) kéo dài thành 01/10/2025–30/09/2026 (mức bán từ 01–16/09; 17–30/09 giữ làm bài chấm). Kết quả (`AI_FINAL_05`, sinh từ code): trên 17–30/09 thật, lệch v5 −0,6% so với v4 −35%, WAPE nhanh+vừa theo ngày 131% / v4 133% / MA14 140% (số gồ ghề do lấy mẫu — tín hiệu, không phải độ chính xác RSMart); bộ hóa đơn mẫu RSMart tỷ lệ dự báo/thực 1,00 (v4 0,96); holdout mô phỏng tháng 8: 66,09% (v4 65,63%). Khóa phương pháp vẫn `LGBM_V4` (nhãn "LightGBM v5"). **Bài chấm tiến (05/12):** hóa đơn 16–30/11 của cùng cửa hàng (đến sau khi v5 huấn luyện) — `ai/src/kiotviet_forward_test.py` → `ai/reports/AI01_FORWARD_TEST_KIOTVIET_2026-11.md` (sinh từ code; chỉ ngày thật, không điền 01/10–15/11; tên hàng ghép về mã tháng 9): v5 hơn trung bình 14 ngày nhưng thua trung bình dài (mức tháng 9) → giữ MA14 làm dự báo chính, v5 chạy ngầm. **06/12 — thêm phương pháp `TB_CO_VE`** (trung bình 14 ngày co về trung bình 91 ngày, k = 28; `forecast_methods.tb_co_ve`, báo cáo `AI01_TB_CO_VE.md` sinh bởi `ai01_tb_co_ve_eval.py`: tốt hơn MA14 trên 4/5 bộ, không tệ hơn bộ nào; chỉ là lựa chọn trên bảng điểm, mặc định vẫn MA14; khoảng dự báo mượn bảng MA14 — nguồn `MUON_BASELINE_MA14:…`; hệ số mùa vụ theo cửa sổ gốc trộn 14 + 91 ngày; AI-05 dùng được). Hiệu chỉnh khởi động S8 tính từ hóa đơn KiotViet 09 + 11/2026 (45 ngày, `theoThang`).

**Trước đó (v4, 17/11/2026 — Phase 6 · S3):** LightGBM toàn cục Tweedie, dự báo trực tiếp **1–21 ngày**, 26 đặc trưng **không có mã hàng** (nhóm cấp 1, đơn vị, tỷ lệ giá/28 ngày, lịch + **âm lịch VN** UTC+7, tuần lương, **KM đã lên lịch trước gốc T**, độ trễ cùng thứ luôn ≤ T), Optuna 12 lượt + dừng sớm (145 cây). **P50/P90/P95** cho mọi phương pháp bằng split-conformal theo mức dự báo × khoảng ngày (độ phủ P90 holdout 0,902). Phân loại Syntetos–Boylan + TSB cho hàng gián đoạn. Holdout 8/2026 (báo cáo `AI_FINAL_04…md`, sinh từ code): WAPE nhanh+vừa **65,63%** so với baseline mạnh nhất (MA14 × hệ số thứ) 67,08% → tỷ lệ 0,978, **chưa đạt** ≤ 0,95; mọi mặt hàng 69,34% (v3: 68,40% — đổi lại, trên 35 ngày hóa đơn mẫu tỷ lệ dự báo/thực tế trung vị 0,96, v3 có mã chỉ 0,18). **Toàn bộ đánh giá trên dữ liệu mô phỏng.** Trên hóa đơn thật: dự báo chính = phương pháp quản lý bật (mặc định trung bình 14 ngày), `forecast_scoreboard.py` chấm mọi phương pháp theo tuần.

(v3, 16/11 — lưu trữ `models/archive/`:) LightGBM toàn cục, objective Tweedie (p=1.2) trên sản lượng gốc, 23 feature (lịch, cờ KM 0/1, lag cùng thứ w1–w4, mean 7/14/28, std7, zero-ratio14, thời tiết quá khứ 7 ngày, `sku_idx/cat_idx/unit_idx`, giá), origin mỗi 3 ngày, 120 cây cố định. **Khóa SKU = mã rsmart, bảng mã lưu trong artifact (F-03)**: 673 mã có lịch sử, 23 mã cold-start. Holdout tháng 8/2026 (`ai/reports/AI_FINAL_03…md`, sinh từ code): WAPE SKU **68,40%** so với MA14 71,09% (chỉ hơn 3,78%, **chưa đạt** ngưỡng ≤ 0,95 × baseline mạnh nhất của §16.3) và Seasonal Naive 89,92%; bias −2,48%. **Toàn bộ trên dữ liệu mô phỏng.**

**S2 (17/11/2026) — chạy trên hóa đơn thật:** DB có hóa đơn → lịch sử bán dựng từ `Hoa_don` (`rsmart_sales_history.py`), **không ghép** với lịch sử mô phỏng. Mặt hàng < 28 ngày lịch sử → `summary.insufficientHistoryDays` (không dự báo). **Dự báo chính = baseline MA14** (trung bình 14 ngày, bỏ ngày bị kiểm duyệt; < 7 ngày còn hàng → 28 ngày) cho mọi mặt hàng đủ 28 ngày, kể cả mã mô hình chưa biết; LightGBM v3 chạy song song → `modelExpectedUnits` + `summary.shadowModel` (độ lệch so với baseline). Lý do (chạy thử trên 35 ngày hóa đơn mẫu): mô hình nhớ mức bán của từng mã trong dữ liệu mô phỏng — nước khoáng bán thật ~9,9/ngày bị dự báo 1,8. Envelope chế độ này `isSynthetic=false`, `provenance = BASELINE_MA14:RSMART_HOA_DON+SHADOW:…`. Chưa có hóa đơn → giữ nguyên hành vi mô hình trên dữ liệu mô phỏng.

**S8 (19/11/2026) — khởi động:** dữ liệu cửa hàng thật (MONGO / CACHE) có < 28 ngày hóa đơn → lịch sử 90 ngày = mô phỏng `MO_PHONG_KHOI_DONG` trước ngày mở bán (mức theo mặt hàng từ bộ v2, tổng doanh thu + nhịp thứ từ hóa đơn KiotViet `ai/data/reference/khoi_dong_hieu_chinh.json`, lễ / tuần lương / rằm / thời tiết, nhiễu cố định theo mặt hàng × ngày) + hóa đơn thật; dự báo chính vẫn MA14, `isSynthetic=true`, không bảng điểm, `summary.recentHistory` cho màn dự báo; đủ 28 ngày thật → hành vi S2.

**Mục tiêu:**
1. **Pipeline dữ liệu thật** `build_sku_daily_sales.py`: từ `Hoa_don.chiTiet[]` (loại hóa đơn hủy, quy đổi về đơn vị cơ bản, trừ trả hàng theo §8.3), cắt ngày theo giờ VN, điền 0 cho ngày SKU **đang kinh doanh** (phân biệt "chưa mở bán" với "không bán được"), gắn cờ `isCensored` cho ngày có `Su_kien_het_hang` (cửa hàng 24/7: tính theo số giờ hết hàng trong ngày, ví dụ ≥ 2 giờ thì là ngày bị kiểm duyệt). Ngày bị kiểm duyệt: loại khỏi loss hoặc khôi phục cầu ẩn (cách làm của FreshRetailNet-50K).
2. **Lưu encoder trong artifact** (`sku→idx`, `cat→idx`, `unit→idx`); SKU lạ đi nhánh cold-start, không được tái đánh chỉ số (sửa F-03).
3. **Feature bổ sung** (đều hợp lệ theo INV-10): độ sâu giảm giá thực tế (%), loại KM, tỷ lệ giá `p/p_base` (từ `Lich_su_gia`); **KM đã lên lịch cho ngày tương lai** (thay vì đặt 0); **âm lịch** (ngày âm, cờ mùng 1/rằm cho nhóm hoa, trái cây, nhang, đồ cúng; số ngày tới Tết); ngày lương (1–5, 25–cuối tháng); dự báo thời tiết cho ngày mục tiêu (Open-Meteo forecast); tỷ lệ ngày còn hàng 7/28 ngày qua; số ngày từ khi mở bán; mean 56/91 ngày, EWMA; số hóa đơn/ngày của cửa hàng (traffic) dạng lag; mean cấp danh mục.
4. **Dự báo xác suất:** P50/P80/P90/P95 bằng LightGBM `objective=quantile` hoặc conformal (MAPIE / split-conformal trên residual backtest, phân tầng theo velocity). AI-02/AI-04 dùng quantile, không dùng mean.
5. **Hàng bán chậm/gián đoạn:** phân loại Syntetos–Boylan (ADI ≥ 1,32 và/hoặc CV² ≥ 0,49 → intermittent/lumpy). Nhóm này ensemble với TSB/ADIDA/Croston (statsforecast) và đánh giá bằng MASE/pinball, không bằng WAPE.
6. **Horizon 14–21 ngày** cho AI-04 (LT + R). Bỏ cách "ánh xạ theo thứ trong tuần" đang dùng cho ngày 8–21.
7. **Huấn luyện:** rolling-origin, early stopping trên validation, Optuna (ngân sách nhỏ); champion/challenger: model mới chỉ thay model cũ khi tốt hơn trên 8 tuần gần nhất và |bias| ≤ 5%.
8. **Cold-start** (< 28 ngày lịch sử): profile danh mục × bậc giá, hoặc Chronos-2 zero-shot; gắn `coldStart=true`.
9. **Output record:** `sku, forecastDate, horizon, expectedUnits, p50, p90, p95, operationalUnits, coldStart, censoredHistoryRatio, demandClass (SMOOTH/ERRATIC/INTERMITTENT/LUMPY)`.

### AI-02 · Cảnh báo tồn kho
**Hiện trạng (S4, 17/11/2026):** 5 mức loại trừ nhau như cũ; có P50/P90 của AI-01 → `STOCKOUT_RISK` khi P(hết hàng trong max(lead time, 3) ngày) ≥ 30%, `LOW_STOCK` khi P(hết trong cửa sổ đó + 7 ngày) ≥ 30% (gamma của tổng nhu cầu, vị thế = tồn khả dụng + hàng chờ nhập về trong cửa sổ theo `Dat_hang_nhap.ngayDuKienGiao` − hết hạn dự kiến FEFO); không có khoảng dự báo → mô phỏng FEFO 7 ngày theo trung bình như trước. Cảnh báo phụ `secondaryAlerts`: `NEAR_EXPIRY` (lô 1–7 ngày), `DEAD_STOCK` (còn tồn, không bán 30 ngày — chỉ từ hóa đơn thật), `LEDGER_MISMATCH`. Ngưỡng ở `inventory/config.py` (POC). Chưa có: snooze theo người dùng (chủ dự án: để sau), lead time đo được cần ≥ 3 lần nhập theo đơn.

**Mục tiêu:**
- Tính **xác suất hết hàng** trong lead time từ phân phối dự báo (P90/P95): `STOCKOUT_RISK` khi `P(hết hàng trước khi hàng về) ≥ 30%` (cấu hình được).
- Lead time **đo được** từ `Phieu_nhap` (median `ngayNhan − ngayDatHang` theo NCC–SKU, cần ≥ 3 lần nhập) → `leadTimeStatus = MEASURED`.
- Thêm loại cảnh báo: `DEAD_STOCK` (tồn > 0, không bán 30 ngày), `NEAR_EXPIRY` (lô 1–7 ngày, liên kết sang AI-03), `NEGATIVE_OR_MISMATCH` (lệch ledger).
- Chống "bội thực cảnh báo": gộp theo SKU, snooze theo người dùng, chỉ đẩy notification cho P1/P2.

### AI-04 · Đề xuất nhập hàng
**Hiện trạng (S4, 17/11/2026):** có P50/P90 → `S = Q_α(D[LT + R]) + hết hạn dự kiến`, `Q = S − (tồn khả dụng + hàng chờ nhập về trong kỳ)`, trần tồn khi hàng về ≤ d × HSD còn lại × 0,75; α theo ABC-XYZ (`SERVICE_LEVEL_BY_CLASS`, phân loại theo hóa đơn 13 tuần → theo dự báo AI-01 khi chưa đủ 28 ngày hóa đơn); hàng tươi (HSD còn lại ≤ LT + R) newsvendor CR = (p − c)/p (s = 0, chủ dự án chốt); R = 7 ngày, hàng HSD < 7 ngày không có lịch giao → 1 ngày (giả định chờ duyệt), có `lichGiao` → theo lịch; NCC chính + MOQ / quy cách / đơn vị nhập từ `NCC_San_pham` (DB hiện null hết); URGENT khi P(hết trước khi hàng về) ≥ 30%, trong cùng mức xếp theo lãi gộp có thể mất (không giới hạn ngân sách — chủ dự án chốt), tổng theo NCC ở `summary.byNcc`. Không có khoảng dự báo → chính sách cũ `SS = d × buffer_days`. Mô phỏng 26 tuần trên dữ liệu mô phỏng (`policy_simulation.py`): đáp ứng 83,1% → 95,4%, lãi gộp trừ hủy +12%, nhưng hủy ×2,3 và tồn +63% so với chính sách cũ (vốn thiếu hàng) → gate §16.3 AI-04 **chưa đạt**.

**Mục tiêu:**
- **Order-up-to theo quantile:** `S = Q_α(D[t0, t0+LT+R]) + kỳ vọng hàng hết hạn trong kỳ`; `Q = max(0, S − I_effective)`. `α` theo lớp **ABC–XYZ** (ví dụ A-X 98%, B-Y 95%, C-Z 90%; cấu hình, cần hiệu chỉnh).
- Nếu chưa có quantile: `SS = z_α × σ_LT`, với `σ_LT` lấy từ residual backtest cộng dồn trên LT (không dùng buffer_days cố định); khi lead time biến động: `SS = z·√(LT·σ_d² + d²·σ_LT²)`.
- **Hàng tươi (HSD ≤ LT + R): newsvendor.** `Q* = F⁻¹(CR)`, với `CR = Cu/(Cu+Co)`, `Cu = p − c` (lãi mất khi thiếu), `Co = c − s` (s = giá trị thu hồi khi giảm giá cuối hạn, ≈ 0 nếu hủy). Trần: `Q ≤ d × shelfLifeConLaiKhiNhan × α_guard`.
- **HSD thật:** median(`hanSuDung − ngaySanXuat`) của các lô theo SKU → theo danh mục → mặc định. Tính **HSD còn lại khi nhận hàng**, không dùng tổng HSD (sửa F-02).
- **Ràng buộc NCC thật** từ `NCC_San_pham`: MOQ, quy cách, giá trị đơn tối thiểu, lịch giao (ví dụ NCC sữa chỉ giao thứ 2/5 → R thực tế = khoảng cách giữa 2 lần giao).
- **Gom thành PO nháp theo NCC**, có trần ngân sách/ngày; thứ tự ưu tiên = rủi ro hết hàng × biên lợi nhuận.
- **Đánh giá bằng mô phỏng trên ledger lịch sử:** fill rate, số ngày hết hàng, lượng hủy, giá trị tồn bình quân, so với chính sách min/max hiện tại.

### AI-03 · Đề xuất giảm giá
**Hiện trạng (S5, 18/11/2026):** 3 loại đề xuất — lô cận hạn 1–7 ngày, **giờ vàng** (lô `DM_MON_CHE_BIEN_SAN` / `DM_BANH_MI_NGOT` ngày bán cuối, KM 20:00–23:59; tỷ lệ bán sau 20:00 đo từ hóa đơn hoặc 25%), **tồn chậm / tồn đọng** (hàng không dễ hỏng: đủ bán > 60 ngày → mức thấp nhất đưa về ≤ 60 ngày sau 30 ngày KM, báo lãi gộp thay đổi + vốn giải phóng; 30 ngày không bán → thử 15% cho tối đa 20 mặt hàng giam nhiều vốn nhất). Mức giảm chọn theo kỳ vọng (`markdown_optimizer.py`): thang 0–30% ≤ trần an toàn, D(d) = D₀(1 − d)^ε với phân phối từ P50/P90, lô: tối đa doanh thu thu hồi − ăn mòn lô mới (50% lượng bán thêm, POC). ε (`elasticity.py`): số tham khảo theo nhóm cấp 1 (chủ dự án chốt) → đo trên hóa đơn (Poisson, ≥ 56 ngày, ≥ 7 ngày giảm giá) co về nhóm. Không bán dưới sàn biên (chủ dự án chốt) — lô không bán hết ở trần ghi số dự kiến hủy. Làm tròn số nguyên 0,5 lên (F-16). Bảng ngưỡng IPR chỉ còn khi gọi không có độ co giãn (test cũ). Chưa có: chế độ thanh lý dưới giá vốn (chủ dự án: không làm), shadow 4 tuần trên dữ liệu thật.

**Mục tiêu:**
- **Mở rộng phạm vi:** (a) lô cận hạn 1–7 ngày; (b) **tồn chậm/overstock** (runway > 60 ngày hoặc không bán 30 ngày, hàng không hỏng); (c) **giảm giá giờ vàng cuối ngày** cho món chế biến sẵn / bánh mì (HSD ≤ 1 ngày; engine KM hỗ trợ khung giờ).
- **Độ co giãn giá:** `log(q) = α_sku + ε_cat·log(p/p_base) + controls(thứ, lễ, KM khác, thời tiết)`, co về danh mục → toàn cục (hierarchical shrinkage). Khi có confounding thì dùng DML (EconML). Chưa đủ dữ liệu thật: dùng prior từ dataset ngoài (M5, dunnhumby, FreshRetailNet) với nhãn `ELASTICITY_PRIOR_EXTERNAL`.
- **Tối ưu kỳ vọng thay vì bảng ngưỡng:** chọn `d` trong thang `{0, 5, 10, 15, 20, 25, 30}% ≤ maxSafe` để tối đa `E[doanh thu thu hồi] − chi phí hủy`, với `D(d) = D0·(1−d)^ε` và lượng bán = `min(D(d), Q_lô)` theo FEFO. **Tính cả ăn mòn cầu của lô mới cùng SKU**: giảm giá lô cũ lấy mất cầu của lô mới. Giá vốn của hàng đã nhập là chi phí chìm, nhưng ràng buộc biên ≥ 5% vẫn là chính sách mặc định.
- **Chế độ thanh lý** (bán dưới giá vốn): chỉ khi vai trò `QUAN_LY` bật, quy trình duyệt riêng, output gắn `CLEARANCE_BELOW_COST`.
- **Output:** `proposedDiscount, discountedPrice, expectedSellThrough, expectedWasteUnits (có/không giảm), expectedGrossProfitImpact, elasticityUsed, elasticitySource, confidence`.
- **Vòng học:** sau khi duyệt và chạy, AI-05 đo sell-through thực, rồi cập nhật ε.

### AI-05 · Đánh giá hiệu quả khuyến mãi
**Hiện trạng (S5, 18/11/2026):** thêm lớp phản thực `causal.py` — số liệu nền = phương pháp AI-01 đang dùng lập từ ngày trước KM (mô hình → TB 14 ngày × hệ số thứ); lãi ròng = lãi tăng thêm − ăn mòn hàng cùng nhóm lá không KM − kéo cầu sớm 14 ngày sau − giá vốn hàng tặng; khoảng tin cậy 95% từ ≥ 20 cửa sổ không KM (26 tuần trước KM); khoảng chứa 0 hoặc thiếu cửa sổ → `INCONCLUSIVE`; tỷ lệ phát hiện nhầm placebo toàn cục ở `summary.placebo`. Trạng thái ưu tiên (vi phạm tài chính, thiếu số liệu nền, chưa kết thúc…) giữ nguyên. Chưa có: ROI theo chi phí marketing, halo hàng bổ trợ ngoài nhóm.

(S2, 17/11/2026:) baseline = trung bình theo thứ của 14 ngày trước KM; uplift, incremental GP, post-promo dip 14 ngày; phân loại thứ bậc với quyền phủ quyết tài chính. **Doanh số = dòng hóa đơn thật** (`promotion_analytics/real_sales_provider.py`: đơn vị cơ bản, doanh thu sau giảm giá hóa đơn phân bổ, giá vốn ghi trên dòng, trả hàng ≤ 7 ngày). KM thiếu 14 ngày hóa đơn trước KM → `INSUFFICIENT_BASELINE`; KM chưa kết thúc → `NOT_EVALUABLE`; KM nháp bỏ qua. Bỏ hẳn doanh số mô phỏng và các kịch bản giả định khỏi bản chạy (chủ dự án chốt 17/11); `MockSalesHistoryProvider` chỉ còn trong test thuật toán. Báo cáo markdown sinh hoàn toàn từ kết quả (INV-13).

**Mục tiêu:**
- **Baseline phản thực** = dự báo AI-01 với feature KM tắt, sinh **as-of ngày trước khi KM bắt đầu** (không dùng dữ liệu trong kỳ KM). Phương án đối chứng: CausalImpact (BSTS) với chuỗi kiểm soát là SKU cùng danh mục không KM / chi nhánh không chạy KM.
- **Chỉ số đầy đủ:** incremental units/revenue/GP; **ăn mòn nội bộ (cannibalization)** = Σ(baseline − thực tế) của SKU cùng danh mục không KM; **halo** (hàng bổ trợ); **kéo cầu sớm (pull-forward)** = thiếu hụt sau KM 14 ngày; **Net incremental GP** = ΔGP_SKU KM − GP mất do ăn mòn − GP mất do kéo cầu sớm − chi phí KM (tiền giảm, hàng tặng, voucher, điểm). Chỉ tính ROI khi có chi phí marketing.
- **Bất định:** khoảng tin cậy bằng bootstrap residual; chỉ kết luận HIỆU QUẢ/KHÔNG HIỆU QUẢ khi CI không chứa 0, nếu chứa 0 thì `INCONCLUSIVE`. Bỏ nhãn gán cứng `SIMULATED_HIGH_CONFIDENCE`.
- **Placebo test:** chạy trên cửa sổ không có KM; tỷ lệ "phát hiện nhầm" phải ≤ 10%.
- Đọc quy tắc từ `business-rules.json` (sửa F-07).
- **Phản hồi:** uplift ước lượng theo loại KM × danh mục trở thành prior cho AI-01 (feature KM tương lai) và AI-03 (độ co giãn).

---

## 13. Đánh giá thư mục `ai/` (review ngày 2026-11-12)

### 13.1 Kết luận
**Phù hợp về khung kiến trúc và rào chắn nghiệp vụ, CHƯA phù hợp để vận hành thật.** Hợp đồng AI↔backend, nguyên tắc read-only/advisory, FEFO, rào chắn tài chính và kiểm toán leakage đều ở mức tốt. Ngược lại, mọi model và kết luận đều dựa trên dữ liệu do chính dự án sinh ra (đánh giá khép kín), và có 4 lỗi CRITICAL làm sai đề xuất ngay cả khi có dữ liệu thật.

| Module | Kiến trúc & guardrails | Dữ liệu | Thuật toán | Sẵn sàng production |
|---|:---:|:---:|:---:|:---:|
| AI-01 Dự báo | 4/5 | 1/5 | 3/5 | 2/5 |
| AI-02 Cảnh báo tồn | 4/5 | 2/5 | 3/5 | 3/5 |
| AI-03 Giảm giá | 4/5 | 2/5 | 2/5 | 2/5 |
| AI-04 Nhập hàng | 4/5 | 2/5 | 3/5 | 1,5/5 (F-02) |
| AI-05 Hiệu quả KM | 3,5/5 | 1/5 | 2,5/5 | 1,5/5 |

### 13.2 Điểm mạnh (giữ nguyên khi refactor)
- Envelope contract có `provenance`, `isSynthetic`, `ADVISORY_ONLY`, ghi nguyên tử, cảnh báo stale.
- `verify_leakage_immunity`: sửa dữ liệu tương lai thành giá trị cực đoan rồi kiểm tra feature không đổi. Đây là thực hành rất tốt.
- Chẩn đoán đúng lỗi v1 (L2 trên log1p → lệch −28% do bất đẳng thức Jensen) và chuyển sang Tweedie.
- Mô phỏng FEFO kỹ: giữ chỗ, hết hạn trong lead time, hàng chờ nhập đúng ngày, không trừ trùng.
- Rào chắn tài chính: trần giảm cấu hình được, biên ≥ 5% với sàn cứng, làm tròn lên để bảo vệ biên; không kích hoạt MOQ khi `Q_raw = 0`.
- Trạng thái loại trừ lẫn nhau + `INSUFFICIENT_*` thay vì đoán; báo cáo nêu rõ giới hạn.
- Test unittest PASS toàn bộ (316 sau combo, 19/11).

### 13.3 Lỗi đã xác minh (ID dùng trong commit/PR)
| ID | Mức | Vấn đề | Bằng chứng | Hướng sửa |
|---|---|---|---|---|
| **F-01** ◐ 17/11 | CRITICAL | Không có dữ liệu bán thật. AI-01 train trên `synthetic_mini_store_v2`, AI-05 dùng một bộ mô phỏng **khác** (`MockSalesHistoryProvider`). Hai nguồn mô phỏng không nhất quán với nhau. | `Chi_tiet_hoa_don` rỗng; warning trong envelope AI-01/AI-05 | Phase 1 POS sinh hóa đơn thật; import từ KiotViet (§15.2); pipeline §12 AI-01.1 — **Một phần (S2):** `ai/src/rsmart_sales_history.py` dựng lịch sử ngày × mặt hàng từ `Hoa_don` (bỏ hóa đơn hủy, đơn vị cơ bản, trả hàng ≤ 7 ngày về ngày bán gốc, ngày VN, "chưa mở bán" ≠ "không bán", kiểm duyệt hết hàng ≥ 2 giờ); có hóa đơn → AI-01 dự báo chính = baseline MA14 (mô hình chạy song song), AI-05 chỉ hóa đơn (thiếu → INSUFFICIENT_BASELINE). Còn: cửa hàng bán thật; import KiotViet (chủ dự án: chưa có dữ liệu — để sau). |
| **F-02** ✅ 16/11 | CRITICAL | Mã danh mục trong config AI-02/AI-04 (`DM_BANH_MI`, `DM_THUC_PHAM`, `DM_DAU_AN`) **không tồn tại** trong `San_pham`. 98 SKU tươi sống (`DM_RAU_CU_TRAI_CAY` 51, `DM_THIT_HAI_SAN` 22, `DM_MON_CHE_BIEN_SAN` 21, `DM_THUC_PHAM_CHE_BIEN` 4) rơi về mặc định HSD 180 ngày, nên shelf-life guard **vô hiệu**. | Output AI-04: các nhóm này có `shelfLifeCap/dailyAvgDemand = 11,5 ngày`, trong khi HSD thật từ `Lo_hang` có median **6 ngày** (rau củ, thịt) và **3 ngày** (món chế biến sẵn), nên chắc chắn gây hủy hàng. Ngược lại `DM_SUA` cấu hình 25 ngày nhưng lô thật có median 194 ngày, nên đặt thiếu. | HSD từ lô (§12 AI-04); test bắt buộc: mọi `maDanhMuc` của SKU `deHong=true` phải có HSD đo được hoặc cấu hình tường minh — **Đã sửa (S1):** HSD còn lại khi nhận đo từ lô → median nhóm lá/cấp 1 → cấu hình nhóm cấp 1 thật (`category_config.py`, `catalog_facts.py`); test: không SKU dễ hỏng nào rơi về mặc định, mọi khóa cấu hình có trong `Danh_muc`. |
| **F-03** ✅ 16/11 | CRITICAL | `sku_idx/cat_idx/unit_idx` được tạo lại từ danh sách SKU **có trong dữ liệu inference** (sort) và **không lưu trong artifact**. Thêm/xóa 1 SKU làm lệch chỉ số của mọi SKU đứng sau, nên model dự báo sai mà không báo lỗi. SKU mới không có đường cold-start. | `RetailsmartFeaturePipeline.__init__`; metadata joblib không có mapping | Lưu encoder trong artifact; SKU lạ → cold-start; test "thêm 1 SKU không đổi dự báo SKU khác" — **Đã sửa (S1):** model v3 lưu `sku_encoder`; inference dùng lại bảng mã, SKU lạ → `coldStartSkus`; test thêm/bớt 1 SKU không đổi dự báo SKU khác; model không có bảng mã bị từ chối. |
| **F-04** ◐ 16/11 | CRITICAL | Dự báo cũ: `dataAsOf = 2026-08-31`, ngày đánh giá 2026-11-12 (lệch 73 ngày). AI-02/03/04 "ánh xạ theo thứ trong tuần", tức dùng dự báo tuần 01–07/09 cho tháng 11, bỏ qua mùa vụ, lễ và KM. | `summary.dataGapDays = 73`; warning AI-02 "4837 ngày-SKU dùng dự báo ánh xạ" | Pipeline dữ liệu thật hằng ngày; nếu gap > 2 ngày thì AI-02/04 trả `INSUFFICIENT_DATA` thay vì ánh xạ — **Một phần (S1):** dữ liệu bán cũ > 2 ngày → AI-02/03/04 trả `INSUFFICIENT_DATA` kèm lý do (không ánh xạ theo thứ, không dời ngày — chủ dự án chốt 15/11); hết hàng vẫn xác định từ tồn kho. Còn: pipeline dữ liệu bán thật hằng ngày (S2). |
| F-05 ✅ 17/11 | HIGH | Không có dự báo xác suất. AI-04 dùng `SS = d_avg × buffer_days` cố định; Z = 1,65 khai báo mà không dùng. Nhóm slow mover (≈ 1/3 SKU) có WAPE 156%, nên dự báo điểm vô nghĩa với nhóm này. | `replenishment/config.py`, báo cáo AI_FINAL_03 §8.2 | Quantile/conformal + Syntetos–Boylan (§12 AI-01.4–5) — **Một phần (S3, 17/11):** AI-01 có P50/P90/P95 (conformal, độ phủ P90 0,90) + phân loại Syntetos–Boylan + TSB; **Đã sửa (S4):** AI-02 xác suất hết hàng, AI-04 nhập tới mức theo phân vị / newsvendor từ P50/P90; `buffer_days` chỉ còn khi dự báo không có khoảng. |
| F-06 ✅ 18/11 | HIGH | AI-03 chỉ là bảng ngưỡng IPR: không có độ co giãn, không biết giảm X% bán thêm bao nhiêu, IPR tính trên cầu chưa giảm giá. Chỉ xử lý cận hạn, trong khi 428 SKU `OVERSTOCK_RISK` không có đề xuất giảm giá nào. | `pricing/discount_engine.py`; output 1 bản ghi | §12 AI-03 — **Đã sửa (S5):** tối ưu kỳ vọng theo độ co giãn (số tham khảo theo nhóm → đo trên hóa đơn), giờ vàng, tồn chậm / tồn đọng; còn hiệu chỉnh trên hóa đơn thật. |
| F-07 ✅ 18/11 | HIGH | AI-05 hard-code `MAX_DISCOUNT_RATE=0.30`, `MIN_GROSS_MARGIN=0.05`, `PRICE_ROUNDING_UNIT=500` (business rules là 100). Nếu quản lý nâng trần lên 40%, AI-03 đề xuất 40% nhưng AI-05 lại gắn nhãn vi phạm. Baseline = trung bình 14 ngày trước, nên lệch với KM Tết/mùa vụ; không có cannibalization, không có CI. | `promotion_analytics/config.py`, `financial_guardrails.py` | Dùng `business_rules`; §12 AI-05 — **Một phần (S1):** AI-05 đọc cùng quy tắc với AI-03 từ `Cau_hinh` (làm tròn 100đ, trần/sàn theo cấu hình); test trần 30% và 40%. **Đã sửa (S5):** số liệu nền phản thực AI-01 as-of trước KM, ăn mòn, kéo cầu sớm, hàng tặng, khoảng tin cậy placebo, INCONCLUSIVE. |
| F-08 ◐ 17/11 | HIGH | `on_promotion` chỉ là cờ 0/1 (không có độ sâu/loại KM). Inference đặt `on_promotion=0` cho mọi ngày tương lai dù `Khuyen_mai` có lịch, nên dự báo thấp trong tuần có KM. Thời tiết chỉ dùng quá khứ. | `retailsmart_forecast_inference.py` warnings | Feature KM đã lên lịch + độ sâu; dự báo thời tiết — **Một phần (S3):** cờ KM ngày tương lai từ lịch `Khuyen_mai` (chỉ KM tạo ≤ gốc T); âm lịch, tuần lương. **Thêm (S9, 19/11):** dự báo thời tiết Open-Meteo 16 ngày (phát hành ≤ T) + mùa vụ / lễ tết phủ lên dự báo thống kê. Còn: độ sâu / loại KM. |
| F-09 ◐ 17/11 | HIGH | `pack_size=1`, `moq=0` hard-code; lead time theo danh mục (29/34 NCC chưa xác minh), nên logic MOQ/pack chưa từng chạy với dữ liệu thật. | `replenishment/inventory_reader.py:160-161` | Collection `NCC_San_pham` — **Một phần (S4):** AI-04 đọc NCC chính, MOQ, quy cách (hoặc hệ số đơn vị nhập), lịch giao, đơn vị nhập từ `NCC_San_pham`; hàng chờ nhập theo ngày giao của `Dat_hang_nhap`. Còn: dữ liệu thật (DB null cả 909 dòng — chủ cửa hàng nhập ở Đối tác › điều kiện mua). |
| F-10 ✅ 17/11 | MEDIUM | Lợi thế so với baseline mạnh nhất nhỏ: WAPE 69,43% so với MA14 72,59% (−4,4% tương đối). Báo cáo nhấn mạnh "+23,8%" so với Seasonal Naive (baseline yếu). Cấp cửa hàng chỉ hơn SN 0,18 điểm. | AI_FINAL_03 §6, §8.4 | Gate so với baseline mạnh nhất (§16.3) — **Đã sửa (S3):** báo cáo v4 và bảng điểm trên hóa đơn so với baseline mạnh nhất (MA14, MA14 × hệ số thứ), gate §16.3 tính bằng code. |
| F-11 ✅ 16/11 | MEDIUM | Báo cáo có text gõ cứng sai: "73 origin cách 7 ngày / 353.101 mẫu" trong khi code dùng bước `3D`; nói `lag_same_dow_w1` chi phối mạnh nhưng nó không nằm trong top 12 gain; bảng 8.3 trống. | `retailsmart_train.py:518-521` | Sinh mọi con số từ code (INV-13) — **Đã sửa (S1):** số origin, bước, số mẫu, top đặc trưng, bảng nhóm hàng sinh từ code; so với baseline mạnh nhất MA14; bỏ đường dẫn tuyệt đối. |
| F-12 ✅ 17/11 | MEDIUM | Không tuning, không early stopping (`n_estimators=120` cố định), không ensemble. | `retailsmart_forecast_config.py` | Optuna + early stopping — **Đã sửa (S3):** Optuna 12 lượt + dừng sớm (`retailsmart_train.py`); ensemble = phương pháp `LGBM_TSB`. |
| F-13 ✅ 16/11 | MEDIUM | Python đọc Mongo bằng cách sinh script `node -e` trong `backend/`, rồi đọc snapshot JSON: giòn, khó test, phụ thuộc cấu trúc backend. | `*/db_reader.py` | `pymongo` với user read-only, hoặc endpoint export chỉ đọc của backend — **Đã sửa (S1):** `ai/src/rsmart_data.py` (pymongo 4.19, `rsmart_ai`), kiểm quyền chỉ đọc khi kết nối, nguồn seed cho test; bỏ `node -e`. |
| F-14 ✅ 16/11 | HIGH | Quy ước ngày lẫn lộn. `Khuyen_mai.ngayBatDau = "…T00:00:00.000Z"`, tức 07:00 giờ VN, nên KM lệch 7 giờ. `Lo_hang` dùng giờ 15:00Z/17:00Z/19:00Z/23:00Z: **445/820 `hanSuDung` (54%) có ngày UTC khác ngày giờ VN**, mà AI cắt `[:10]` nên đọc HSD lệch 1 ngày. | `promotions_snapshot.json`, `inventory_snapshot.json`; plan.md Phụ lục A (D-04) | INV-06; parse ngày theo `Asia/Ho_Chi_Minh` trong mọi `db_reader`; migration M1 (plan.md) — **Đã sửa:** DB `rsmart` lưu ngày nghiệp vụ dạng chuỗi giờ VN; bộ đọc AI đổi Date → ngày VN (`vn_date`), test KM "15/01" có hiệu lực 15/01 không phải 14/01. |
| F-15 ◐ 16/11 | LOW | Vệ sinh repo: `ai.zip` chứa `.env` có mật khẩu Mongo, `.venv` (58k file), Favorita trùng 2 bản (~244 MB), notebook rỗng; pipeline Favorita legacy lẫn với code production. | Danh sách file zip | Đổi mật khẩu `retailsmart_ai`; `.gitignore`; chuyển legacy sang `ai/legacy/`; dữ liệu lớn đưa vào storage/DVC — **Một phần (S1):** pipeline Favorita chuyển sang `ai/legacy/`; AI dùng tài khoản mới `rsmart_ai` (biến cũ bị bỏ qua). **20/11:** đã xóa `ai.zip` (chứa `.env` cũ) và toàn bộ Favorita (code legacy, dữ liệu, mô hình). Còn: chủ dự án đổi mật khẩu `retailsmart_ai` ở hệ thống cũ. |
| F-16 ✅ 18/11 | MEDIUM | AI-03 (`round_discounted_price_safely`) làm tròn giá sau giảm bằng `round()` của Python trên số thực. `round()` làm tròn kiểu ngân hàng (0,5 về số chẵn), trong khi quy tắc hệ thống (DATA_MODEL §7) là 0,5 lên. Ở đúng điểm giữa, giá AI đề xuất khác giá hệ thống sẽ áp khi tạo KM: 25.000đ giảm 15% → AI 21.200đ, hệ thống 21.300đ; 13.000đ giảm 15% → 11.000đ so với 11.100đ. Cả hai giá vẫn qua rào chắn biên, nhưng số trên màn hình duyệt sẽ lệch số thực thi. | `frontend/src/domain/pricing.test.ts`: 13 ca sinh từ chính code Python khớp, 2 ca điểm giữa lệch (13/11/2026) | Python tính bằng số nguyên (VND × bps) và làm tròn 0,5 lên như `frontend/src/domain/pricing.ts`; thêm 2 ca điểm giữa vào test AI-03 — **Đã sửa (S5):** số nguyên 0,5 lên; `ai/tests/test_ai_s5.py` chạy cùng 15 ca với web. |

---

## 14. Lộ trình nâng cấp AI

| Sprint | Việc | Sửa lỗi |
|---|---|---|
| **S1: Sửa lỗi chặn** (1 tuần) | HSD/lead time từ lô + phiếu nhập; chuẩn hóa map danh mục theo `Danh_muc` thật; lưu encoder trong artifact; AI-05 đọc `business_rules`; gap > 2 ngày → `INSUFFICIENT_DATA`; sửa báo cáo sinh tự động; đổi mật khẩu, `.gitignore` | F-02, F-03, F-04 (một phần), F-07 (một phần), F-11, F-15 |
| **S2: Dữ liệu thật** (2 tuần, song song Phase 1 POS) — ✅ 17/11 (trừ KiotViet) | `build_sku_daily_sales.py` từ hóa đơn (→ `rsmart_sales_history.py`); cờ kiểm duyệt từ `Su_kien_het_hang`; ETL import KiotViet (để sau — chưa có dữ liệu); `pymongo` read-only (S1) | F-01, F-13 |
| **S3: Dự báo xác suất** (2 tuần) — ✅ 17/11 (trừ dự báo thời tiết — để sau) | Quantile/conformal; phân loại Syntetos–Boylan + statsforecast cho intermittent; horizon 21 ngày; feature KM tương lai + âm lịch + thời tiết dự báo; Optuna + early stopping; champion/challenger | F-05, F-08, F-10, F-12 |
| **S4: Tồn kho & nhập hàng** (2 tuần) — ✅ 17/11 (gate AI-04 chưa đạt trên dữ liệu mô phỏng; snooze để sau) | AI-02 xác suất hết hàng + cảnh báo phụ; AI-04 quantile order-up-to + newsvendor + ABC-XYZ + `NCC_San_pham` + tổng theo NCC; mô phỏng chính sách 26 tuần | F-05, F-09 |
| **S5: Giá & KM** (3 tuần) — ✅ 18/11 (độ co giãn = số tham khảo theo nhóm tới khi có hóa đơn; không thanh lý dưới giá vốn) | Độ co giãn (prior ngoài → dữ liệu thật); AI-03 tối ưu kỳ vọng + overstock + giờ vàng; AI-05 baseline AI-01 + cannibalization/pull-forward + CI + placebo; làm tròn giá bằng số nguyên 0,5 lên | F-06, F-07, F-16 |
| **S7: Neo hóa đơn thật** — ✅ 19/11 | Bộ huấn luyện từ hóa đơn KiotViet của một cửa hàng VN khác (làm sạch, ẩn danh, nhân hệ số, kéo dài 1 năm); AI-01 v5 thay v4 qua cổng (bài chấm thật 17–30/09 + bộ hóa đơn mẫu RSMart) | F-01 (bổ trợ) |
| **S8: Khởi động AI** — ✅ 19/11 | Lịch sử 90 ngày cho AI-01 khi < 28 ngày hóa đơn thật (mô phỏng hiệu chỉnh theo hóa đơn KiotViet + hóa đơn RSMart, tự bỏ dần); đề xuất chạy ngầm; không ghi DB, nhãn mô phỏng | F-01 (bổ trợ) |
| **S9: Mùa vụ & lễ tết** — ✅ 19/11 | Hệ số mùa (nóng / mưa / lạnh), 16 sự kiện âm / dương lịch, thời tiết dự báo Open-Meteo phủ lên dự báo thống kê; màn Lịch mùa vụ + chủ cửa hàng sửa bảng (DMC-29) | F-08 (thời tiết dự báo) |
| **S6: Vận hành** — ✅ 18/11 (số liệu chỉ có khi bán thật) | Shadow mode → advisory (công tắc từng module, DMC-23); đo adoption từ `AI_phan_hoi`; drift monitoring (PSI feature, WAPE theo tuần); retrain hằng tuần khi đủ 90 ngày; backend hẹn giờ 02:00 | — |

Thư viện đề xuất thêm (ghim version khi thêm): `statsforecast`, `mlforecast` (tùy chọn, thay feature pipeline tự viết), `mapie`, `optuna`, `pymongo`; tùy chọn `chronos-forecasting` (cold-start), `tfp-causalimpact`, `econml`.

---

## 15. Dữ liệu huấn luyện & tài liệu tham khảo

### 15.1 Dataset công khai (pretrain, lấy prior, benchmark; **không thay thế dữ liệu thật**)
| Dataset | Dùng cho | Ghi chú |
|---|---|---|
| **FreshRetailNet-50K** (HF `Dingdong-Inc/FreshRetailNet-50K`, code `Dingdong-Inc/frn-50k-baseline`, arXiv 2505.16319) | Hàng tươi, **cầu bị kiểm duyệt do hết hàng** (nhãn stockout theo giờ), giảm giá, thời tiết → AI-01 (khôi phục cầu ẩn), AI-03 (prior độ co giãn hàng tươi) | 50.000 chuỗi cửa hàng–SKU, 898 cửa hàng, 863 SKU tươi, dữ liệu theo giờ 03–06/2024; CC BY 4.0 |
| **M5 Forecasting** (Kaggle, Walmart; code giải top: `github.com/Mcompetitions/M5-methods`) | Cầu gián đoạn cấp SKU, giá bán theo tuần (prior độ co giãn), benchmark LightGBM Tweedie (cách tiếp cận phổ biến của nhóm dẫn đầu) | Theo điều khoản cuộc thi |
| **Corporación Favorita** (đã xóa khỏi repo 20/11 — tải lại từ Kaggle nếu cần) | `onpromotion`, ngày lễ, số giao dịch → pretrain hiệu ứng KM/lễ cấp nhóm hàng | Ecuador, cấp store×family |
| **dunnhumby: Breakfast at the Frat** (dunnhumby.com/source-files) | Giá kệ vs giá gốc, display/feature/TPR theo tuần → AI-05 (tách hiệu ứng giảm giá và trưng bày), độ co giãn | 156 tuần, 4 nhóm hàng |
| **dunnhumby: The Complete Journey** | Giao dịch theo hộ + chiến dịch/coupon → hiệu quả voucher/tích điểm | — |
| **Rossmann Store Sales** (Kaggle) | Hiệu ứng KM/lễ cấp cửa hàng | — |
| **Open-Meteo** (historical + forecast API, miễn phí) | Thời tiết quá khứ + **dự báo** cho ngày mục tiêu | `danang_weather_cleaned.csv` đang dùng tên cột theo Open-Meteo |
| **Âm lịch Việt Nam** (thuật toán Hồ Ngọc Đức, múi giờ +7) | Mùng 1/rằm, Tết, đồ cúng | Tính sẵn vào `vietnam_holidays.csv`; không dùng lịch âm Trung Quốc (UTC+8) vì có năm lệch ngày |

### 15.2 Nguồn tốt nhất: dữ liệu thật
1. **POS RETAILSMART** (Phase 1): cần ≥ 90 ngày cho AI-01, ≥ 6 tháng để thấy mùa vụ.
2. **Cửa hàng pilot đang dùng KiotViet**: lấy lịch sử qua **KiotViet Public API** khi chủ cửa hàng đồng ý bằng văn bản.
   - Xác thực: OAuth2 client credentials, `POST https://id.kiotviet.vn/connect/token` (`scopes=PublicApi.Access`), token hết hạn sau 86.400 giây; mọi request kèm header `Retailer` + `Authorization: Bearer`.
   - Endpoint: `/products` (gồm `inventories`, `productBatchExpires`, `units`, `conversionValue`), `/categories`, `/invoices` (`invoiceDetails`: `productId, quantity, price, discount, discountRatio`), `/purchaseorders` (`productBatchExpire`), `/cashflow`; base `https://public.kiotapi.com`.
   - Giới hạn: GET 5.000 request/giờ; `pageSize ≤ 100`, `currentItem`; đồng bộ tăng dần bằng `lastModifiedFrom`.
   - ETL: map KiotViet → schema §7 (SKU = `code`, đơn vị qua `conversionValue`), ẩn danh hóa khách hàng, gắn `loaiDuLieu = NHAP_TU_KIOTVIET`.
3. **Field POS bắt buộc phải ghi** (nếu thiếu, AI không học được; đã có trong schema DATA_MODEL): `chiTiet[].giaVonDonVi`, `chiTiet[].khuyenMai[]` (mã + số tiền giảm), `maLoHang`, `Lich_su_gia`, `Su_kien_het_hang`, `Nhu_cau_bi_mat`, xuất hủy có lý do, `ngayDatHang/ngayNhan` của phiếu nhập.

### 15.3 Mã nguồn tham khảo trên GitHub
| Repo | Dùng để |
|---|---|
| `Nixtla/statsforecast` | Croston/TSB/ADIDA/IMAPA cho cầu gián đoạn, AutoETS làm baseline mạnh |
| `Nixtla/mlforecast` | LightGBM toàn cục với lag/rolling tự động (đối chiếu/ thay feature pipeline tự viết) |
| `Nixtla/hierarchicalforecast` | Đồng bộ dự báo SKU → danh mục → cửa hàng (MinT) |
| `amazon-science/chronos-forecasting` (Chronos-2, arXiv 2510.15821) | Zero-shot cho SKU mới; hỗ trợ covariate tương lai; dùng làm challenger/benchmark |
| `google-research/timesfm` | Foundation model thay thế để benchmark |
| `Mcompetitions/M5-methods` | Code các giải top M5 (feature, objective, ensemble) |
| `Dingdong-Inc/frn-50k-baseline` | Khôi phục cầu ẩn khi hết hàng |
| `google/tfp-causalimpact` (hoặc `willianfuks/tfcausalimpact`) | Baseline phản thực cho AI-05 |
| `py-why/EconML`, `py-why/dowhy` | Ước lượng độ co giãn giá có kiểm soát nhiễu (DML) |
| `scikit-learn-contrib/MAPIE` | Khoảng dự báo conformal |
| `LarrySnyder/stockpyl` | Đối chiếu chính sách tồn kho (base-stock, (s,S), newsvendor) cho AI-04 |

Tài liệu nền: Syntetos & Boylan (2005) về phân loại cầu; kết quả M5 Accuracy (International Journal of Forecasting, 2022); Brodersen et al. (2015) về CausalImpact; bài báo FreshRetailNet-50K (2025).

---

## 16. Kiểm thử & quality gates

### 16.1 Test hiện có
`ai/tests/`: 366 test unittest (TB_CO_VE + hiệu chỉnh khởi động 2 tháng; bài chấm tiến KiotViet 16–30/11: ghép tên → mã, chỉ ngày thật; mùa vụ / lễ tết / thời tiết — S9; khởi động AI: chỉ dữ liệu cửa hàng, cửa sổ 90 ngày, chạy lại cùng kết quả, chuyển hẳn sang hóa đơn ở ngày 28, chuỗi AI có nhãn mô phỏng — S8; bộ KiotViet: ghép nhóm / đơn vị có thật, làm sạch + ẩn danh, hệ số nhân, kéo dài không rò rỉ từ ngày chấm, file ngoài git — S7; AI-01 pipeline/forecast + F-03, AI-02, AI-03, AI-04, AI-05, đọc rsmart/HSD/lead time/F-07/F-14, synthetic generator, backend bridge, lịch sử bán từ hóa đơn + chuỗi AI trên hóa đơn mẫu — S2; âm lịch, đặc trưng v4, phương pháp/khoảng dự báo, bảng điểm, phương pháp quản lý bật — S3; phân phối nhu cầu, AI-02 xác suất + cảnh báo phụ, hàng chờ nhập có ngày, AI-04 phân vị / newsvendor / lịch giao / MOQ / ABC-XYZ, mô phỏng chính sách — S4; làm tròn F-16, độ co giãn, tối ưu kỳ vọng, giờ vàng, tồn chậm, phản thực + khoảng tin cậy AI-05 — S5; lịch sử đầu ra, so đề xuất ngầm với thực tế, PSI, huấn luyện lại — S6; khách hỏi mà hết hàng → ngày bị kiểm duyệt + lý do AI-02/04 — 18/11). Bộ hóa đơn mẫu sinh qua API POS: `cd frontend && npm run fixtures:ai-hoa-don` (test web báo khi file lệch nghiệp vụ). Chạy trước và sau mọi thay đổi AI (§5).

### 16.2 Test bắt buộc phải thêm
- **F-02:** mọi `maDanhMuc` của SKU `deHong=true` có HSD đo được (từ lô) hoặc cấu hình tường minh; fallback thì test fail.
- **F-03:** thêm/xóa 1 SKU trong dữ liệu inference → dự báo các SKU khác không đổi.
- **Business rules:** AI-03 và AI-05 cho cùng kết luận an toàn với cùng một `business-rules.json` (tham số hóa cap 0,30 và 0,40).
- **Timezone:** KM "15/01" có hiệu lực lúc 00:30 ngày 15/01 giờ VN, và không có hiệu lực lúc 23:30 ngày 14/01.
- **Leakage:** giữ `verify_leakage_immunity`, mở rộng cho feature mới (KM tương lai, thời tiết dự báo).
- **Backend:** transaction bán hàng (rollback khi thiếu tồn), FEFO chọn lô, idempotency khi POS đồng bộ lại, giá vốn bình quân, đối soát ledger.

### 16.3 Quality gates trước khi bật AI cho người dùng thật
| Gate | Ngưỡng |
|---|---|
| Dữ liệu | ≥ 90 ngày hóa đơn thật; lệch ledger ↔ `Ton_kho` ≤ 2%; ≥ 70% SKU đang kinh doanh có giao dịch |
| AI-01 | Backtest rolling ≥ 8 tuần: WAPE (fast + medium) ≤ 0,95 × WAPE của **baseline mạnh nhất** (MA14/ETS); \|bias\| ≤ 5%; độ phủ P90 ∈ [0,85; 0,95]; slow mover chấm bằng MASE/pinball |
| AI-02 | Recall của `STOCKOUT_RISK` với hết hàng thực tế ≥ 80%, precision ≥ 50% (backtest trên ledger) |
| AI-04 | Mô phỏng: fill rate nhóm A ≥ 97%; giá trị hủy ≤ chính sách hiện tại; giá trị tồn bình quân ≤ chính sách hiện tại + 5% |
| AI-03 | Shadow mode 4 tuần: lượng hủy dự kiến giảm, biên gộp không vi phạm sàn |
| AI-05 | Tỷ lệ dương tính giả trong placebo ≤ 10% |
| Triển khai | Shadow (tính nhưng không hiển thị) → advisory có feedback → đo adoption và lý do sửa/từ chối |

---

## 17. Bảo mật, dữ liệu cá nhân & vận hành

- **Ngay lập tức:** đổi mật khẩu user `retailsmart_ai` (đã nằm trong `ai/.env` bên trong `ai.zip`). Không đóng gói `.env`/`.venv` vào zip hoặc repo.
- `.gitignore` tối thiểu: `.env`, `**/.venv/`, `**/__pycache__/`, `ai/data/raw/`, `ai/data/processed/**/*.csv`, `ai/outputs/`, `*.joblib` (model lưu ở artifact store, có checksum), `.DS_Store`.
- Dữ liệu cá nhân khách hàng (SĐT, tên): tuân thủ Nghị định 13/2023/NĐ-CP và Luật Bảo vệ dữ liệu cá nhân (hiệu lực 01/01/2026; xác minh văn bản hiện hành). Dữ liệu xuất cho AI phải ẩn danh hóa/băm `maKhachHang`; không đưa PII vào log hay prompt LLM.
- RBAC tối thiểu: thu ngân không xem giá vốn/lợi nhuận; chỉ `QUAN_LY`/`CHU_CUA_HANG` duyệt đề xuất AI và giảm giá vượt ngưỡng.
- Vận hành AI (S6): backend hẹn giờ 02:00 giờ VN gọi lớp AI (`backend/src/aiRunner.ts`); `export_status.json` báo `ok=false` / đầu ra cũ / lệch dữ liệu → chuông thông báo cho người duyệt AI; màn AI › Vận hành AI (đề xuất ngầm so với thực tế, PSI, WAPE theo tuần, tỷ lệ chấp nhận, huấn luyện lại). Lịch 01:30 / 02:00 theo giờ thực (`backend/src/lichHangNgay.ts` — máy ngủ không làm trễ) và **chạy bù** khi máy chủ chạy lại (sao lưu: bản mới nhất > 24 giờ; AI: chưa chạy từ 02:00 gần nhất). Tự khởi động trên Mac: `npm run tu-khoi-dong -- bat` (LaunchAgent `vn.rsmart.mongodb` + `vn.rsmart.may-chu`, nhật ký `~/Library/Logs/RSMart/`; không đụng LaunchAgent `com.retailsmart.*` của hệ thống cũ). Sao lưu MongoDB: backend 01:30 giờ VN, mã hóa AES-256-GCM (`RSMART_BACKUP_KEY`), chép ra `RSMART_BACKUP_COPY_DIR`, giữ 14 ngày + 8 Chủ nhật (`backend/src/backup.ts`, Thiết lập › Sao lưu dữ liệu, `npm run sao-luu` / `npm run khoi-phuc`).

---

## 18. Thuật ngữ

| Tiếng Việt (field) | Tiếng Anh | Ghi chú |
|---|---|---|
| Tồn kho (`soLuongTon`) | On-hand | Tồn vật lý |
| Tồn khả dụng | Available | = tồn − giữ chỗ − hết hạn |
| Giữ chỗ (`soLuongDaGiuCho`) | Reserved/Allocated | Từ đơn đặt hàng |
| Hàng chờ nhập (`soLuongDatHangChoNhap`) | On-order / In-transit | |
| Lô hàng (`Lo_hang`), HSD (`hanSuDung`) | Batch/Lot, Expiry | |
| FEFO | First Expired, First Out | |
| Thời gian giao hàng | Lead time (LT) | ESTIMATED / MEASURED / CONTRACTED |
| Chu kỳ xem xét | Review period (R) | Mặc định 7 ngày |
| Tồn an toàn | Safety stock (SS) | |
| Điểm đặt hàng lại (`diemDatHangLai`) | Reorder point (ROP) | |
| Số ngày đủ bán | Runway / Days of supply | |
| Giảm giá hàng cận hạn | Markdown / Clearance | |
| Độ co giãn giá | Price elasticity (ε) | ε < 0 |
| Ăn mòn nội bộ | Cannibalization | |
| Kéo cầu sớm | Pull-forward / Post-promo dip | |
| Lãi gộp tăng thêm | Incremental gross profit | |
| Cầu bị kiểm duyệt | Censored demand | Bán = 0 do hết hàng, không phải do không có cầu |
| Sổ kho (`The_kho`) | Inventory ledger | |

---

## 19. Quy ước làm việc cho Claude

**Luôn làm**
- Chạy test AI trước và sau khi sửa (`RETAILSMART_AI_OUTPUT_DIR` trỏ ra thư mục tạm để không ghi đè `ai/outputs/`).
- Ghi ID lỗi (F-xx) trong commit/PR khi sửa lỗi ở §13. Sửa xong thì cập nhật bảng §13.3 (đánh dấu ✅ + ngày).
- Khi đổi envelope: cập nhật `ai_output_contract.py`, test bridge và `backend/src/modules/ai` cùng một thay đổi.
- Khi thêm ngưỡng/heuristic: đặt trong `config.py`, ghi rõ "POC heuristic" và nguồn gốc.
- Khi báo cáo kết quả model: so sánh với **baseline mạnh nhất**, nêu rõ dữ liệu mô phỏng hay thật.
- Đọc file dữ liệu lớn bằng `head`/pandas có giới hạn dòng; không `cat` CSV 37 MB / 122 MB.

**Không bao giờ**
- Ghi vào MongoDB từ code AI; dùng user backend (read-write) cho AI.
- In/log nội dung `ai/.env` hoặc URI kết nối.
- Ghi đè model đang chạy mà không bump version.
- Gõ tay số liệu vào báo cáo; trình bày kết quả trên dữ liệu mô phỏng như độ chính xác tại cửa hàng.
- Thêm cấu hình theo mã danh mục mà không kiểm tra mã đó có trong `Danh_muc`/`San_pham`.
- Dùng doanh số hoặc thời tiết thực tế sau origin T làm feature.
- Cho AI tự kích hoạt hành động nghiệp vụ (đổi giá, tạo PO, tạo KM): đó là việc của backend sau khi người dùng duyệt.
