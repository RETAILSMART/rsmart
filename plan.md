# PLAN.md — Lộ trình xây dựng RETAILSMART

> **Chiến lược:** *UI-first, contract-driven.* Dựng giao diện click được trước (tham khảo bố cục và luồng nghiệp vụ của KiotViet Web), chạy trên **dữ liệu thật của dự án**: 691 SKU, 1.000 lô, 34 khuyến mại, 5 file output AI. Chủ dự án nhìn và chỉnh cho tới khi hài lòng, **sau đó** mới chuẩn hóa database và viết backend theo đúng hợp đồng mà giao diện đã chốt.
>
> Lập ngày: 2026-11-12 · Quy tắc nền tảng: [CLAUDE.md](CLAUDE.md) · Đánh giá database: [Phụ lục A](#phụ-lục-a--đánh-giá-database-chuoi_ban_le-2026-11-12)
>
> Cách dùng file này: đánh dấu `[x]` khi xong một việc; mỗi phase chỉ được bắt đầu khi **Gate** của phase trước đã đạt.

---

## 0. Tóm tắt điều hành

| Câu hỏi | Trả lời ngắn |
|---|---|
| Database đã ổn chưa? | **Đã thiết kế lại & kiểm chứng (12/11/2026): xem [DATA_MODEL.md](DATA_MODEL.md)** — 32 collection, seed 696 SKU, 0 lỗi trên 24 bất biến, test âm trên MongoDB thật. Đánh giá DB cũ (lý do phải làm lại) giữ ở Phụ lục A. Bản đánh giá gốc: **Chưa.** Dùng làm *dữ liệu mẫu cho AI* thì đạt: toàn vẹn tham chiếu 100%, không trùng khóa, tiền VND nguyên, tồn kho khớp lô 691/691. Dùng cho *hệ thống bán lẻ kiểu KiotViet* thì chưa đạt: thiếu ~70% collection nghiệp vụ, không có mã vạch, không có đa đơn vị tính, quy ước ngày lệch (54% hạn sử dụng bị đọc lệch 1 ngày), cây danh mục không nhất quán, trùng SKU. Chi tiết 17 mục ở Phụ lục A. |
| Vì sao chưa sửa DB ngay? | Giao diện sẽ cho thấy chính xác cần field/collection nào (form đa đơn vị, mã vạch, khuyến mại…). Sửa DB **sau khi chốt UI** thì chỉ migrate một lần. Trong lúc đó, script tạo fixture sẽ chuẩn hóa dữ liệu cho giao diện mà **không đụng DB thật**. |
| Prototype có bị vứt đi không? | **Không.** Code giao diện viết trên stack thật (React + TypeScript), gọi API qua một lớp client có kiểu dữ liệu. Ở giai đoạn đầu, API được giả lập bằng MSW (Mock Service Worker). Phần type và mock handler **chính là hợp đồng API** để backend làm theo. Khi backend xong module nào thì tắt mock module đó. |
| Bao lâu? (1 dev full-time + Claude Code) | Phase 0–3 (giao diện tới khi chốt): **~5–6 tuần**. Phase 4 (database): ~1,5 tuần. Phase 5 (backend MVP): ~6–8 tuần. AI chạy song song từ Phase 4. Pilot: 2–4 tuần. |

---

## 1. Nguyên tắc thực thi

1. **UI-first nhưng contract-driven.** Mọi màn hình lấy dữ liệu qua `frontend/src/api/*` (fetch `/api/v1/...`). Không import thẳng file JSON vào component.
2. **Dữ liệu prototype là dữ liệu thật của dự án**, được chuẩn hóa trong `frontend/scripts/build-fixtures`. Không dùng lorem ipsum. Dữ liệu sinh thêm (hóa đơn, khách hàng) được gắn nhãn *mô phỏng*.
3. **Không đổi MongoDB trong Phase 0–3.** Mọi nhu cầu field mới ghi vào `docs/data-model-changes.md`.
4. **Logic nghiệp vụ mock phải đúng như thật.** Các luật FEFO, làm tròn 100đ, biên ≥ 5%, đơn vị rời là số nguyên, ngày theo giờ VN (xem CLAUDE.md §3) nằm trong các hàm thuần TypeScript có unit test. Sau này backend dùng lại các hàm này hoặc dùng chúng làm đặc tả.
5. **Tham khảo KiotViet về bố cục và luồng nghiệp vụ; nhận diện là của riêng mình.** Tên, logo, màu thương hiệu, icon và hình ảnh đều tự làm. Không chụp/copy asset, không dùng tên "KiotViet" trong sản phẩm.
6. **Mỗi bước có Definition of Done đo được.** Chưa demo được bước này thì chưa sang bước sau.
7. **Commit nhỏ, mỗi bước một nhánh.** Thư mục hiện tại chưa phải git repo, nên đó là việc đầu tiên của Phase 0.

---

## 2. Quyết định cần chốt trước khi code

| # | Quyết định | Đề xuất | Lý do | Chốt |
|---|---|---|---|---|
| Q1 | Cấu trúc repo | **Hệ thống mới, độc lập.** Thư mục này là gốc repo: `frontend/`, `backend/`, `database/`, `ai/`, `docs/` | Một nguồn sự thật; AI, backend và web dùng chung `config/business-rules.json` | ✅ 12/11 |
| Q2 | Stack giao diện | React + TypeScript + Vite; **Ant Design 5** (bảng/form dày, có sẵn locale `vi_VN`); React Router; TanStack Query; Zustand (giỏ hàng POS); **MSW** (giả lập API); dayjs (+ `utc`, `timezone`, locale `vi`); ECharts cho biểu đồ | Phù hợp kiểu giao diện quản trị nhiều bảng như KiotViet; MSW cho phép giữ nguyên code fetch khi backend thật xuất hiện | ✅ React + Ant Design |
| Q3 | Nếu repo đầy đủ đã có frontend | Không áp dụng (hệ thống mới, không có frontend cũ) | Tránh 2 frontend song song | ✅ |
| Q4 | POS | Cùng app, route `/ban-hang` với layout toàn màn hình riêng; PWA/offline ở Phase 5 | Dùng chung type, API client, component | ✅ áp dụng (route `/ban-hang`, layout riêng) |
| Q5 | Ngôn ngữ giao diện | Chỉ tiếng Việt, chưa làm i18n | YAGNI; đối tượng là cửa hàng VN | ✅ áp dụng |
| Q6 | Nhận diện | Tên **RetailSmart / RSMart**; **nền trắng chủ đạo, xanh lá = màu chính (nút, menu active, trạng thái tốt), cam = điểm nhấn (CTA "Bán hàng", khuyến mại, cảnh báo sắp hết hạn)**; đỏ chỉ cho lỗi/hết hạn; font Be Vietnam Pro hoặc Inter | Khác biệt với KiotViet | ✅ trắng + xanh lá + cam |
| Q7 | Màn hình mục tiêu | Quản trị: desktop ≥ 1366×768. POS: 1366×768 và 1920×1080. Mobile: chỉ xem báo cáo (sau) | Thực tế quầy thu ngân | ✅ áp dụng (kiểm 1366 & 1920 bằng Playwright) |
| Q8 | "Ngày hệ thống" của demo | `VITE_DEMO_TODAY` **tùy chọn** (mặc định = đồng hồ, giờ VN). Lịch sử bán demo dời sang Phase 2 (dashboard/AI) để khớp sổ kho | Dữ liệu bán dừng ở 31/08. Dịch bội số 7 ngày thì giữ đúng thứ trong tuần | ✅ điều chỉnh khi duyệt Phase 0 |
| Q9 | Thương hiệu WinMart trong dữ liệu | Đổi toàn bộ WinMart/VinMart → **RSMart** ngay trong database seed (`TH_RSMART_GOOD/HOME/COOK/CARE`) | 59% SKU mang nhãn riêng của WinMart, dễ bị hiểu là có liên kết (D-15) | ✅ đã làm (0 lần còn lại) |

---

## 3. Kiến trúc thư mục `frontend/`

```
frontend/
├── index.html
├── package.json                 # scripts: dev, build, test, lint, fixtures
├── scripts/
│   └── build-fixtures.mjs       # đọc ai/data/processed/*.json + ai/outputs/*.json → src/nghiep-vu/fixtures/*.json
└── src/
    ├── app/                     # router.tsx, providers.tsx (AntD ConfigProvider vi_VN, QueryClient), theme.ts
    ├── layouts/
    │   ├── AdminLayout.tsx      # header + menu ngang + nội dung
    │   └── PosLayout.tsx        # toàn màn hình cho thu ngân
    ├── pages/                   # 1 thư mục / module, route tiếng Việt không dấu (Phụ lục B)
    │   ├── tong-quan/  hang-hoa/  giao-dich/  doi-tac/  khuyen-mai/
    │   ├── so-quy/  bao-cao/  ai/  thiet-lap/  ban-hang/
    ├── components/              # ListPage, FilterPanel, DetailTabs, MoneyText, QtyText, DateText,
    │                            # ExpiryBadge, StatusTag, ProvenanceBanner, RoleGate, HotkeyHint…
    ├── api/
    │   ├── types.ts             # ★ HỢP ĐỒNG DỮ LIỆU (đặt tên field khớp MongoDB: maSKU, soLuongTon…)
    │   ├── client.ts            # fetch wrapper: envelope {data, meta} / {error}, pageSize/currentItem
    │   └── endpoints/*.ts       # sanPham.ts, loHang.ts, hoaDon.ts, ai.ts…
    ├── domain/                  # ★ LOGIC NGHIỆP VỤ THUẦN, có unit test
    │   ├── money.ts             # VND integer, làm tròn 100đ, format "1.225.000 ₫"
    │   ├── date.ts              # Asia/Ho_Chi_Minh: businessDate(), daysUntilExpiry()
    │   ├── uom.ts               # choPhepSoLe, quy đổi đơn vị
    │   ├── fefo.ts              # chọn lô, trừ tồn theo lô
    │   ├── pricing.ts           # maxSafeDiscount, roundDiscountedPriceSafely (khớp ai/src/pricing)
    │   └── promotion.ts         # đánh giá KM cho giỏ hàng (P1)
    ├── mocks/
    │   ├── browser.ts           # MSW worker; độ trễ giả 200–600ms; công tắc giả lỗi
    │   ├── db.ts                # kho dữ liệu trong bộ nhớ, lưu IndexedDB, nút "Reset dữ liệu demo"
    │   ├── handlers/*.ts        # 1 file / module, dùng domain/* để cập nhật tồn khi bán/nhập/hủy
    │   └── fixtures/*.json      # do build-fixtures sinh ra (không sửa tay)
    ├── stores/posCart.ts
    └── test/                    # Vitest + Testing Library
```

**Lệnh dự kiến** (sau Phase 0):
```bash
cd frontend
npm install
npm run fixtures     # sinh lại fixture từ ai/data + ai/outputs (deterministic, seed 42)
npm run dev          # http://localhost:5173
npm test             # unit test domain/* + component
npm run lint && npm run build
```

---

## 4. Lộ trình tổng thể

| Phase | Nội dung | Thời lượng | Sản phẩm bàn giao | Gate để qua phase |
|---|---|---|---|---|
| **0** | Chuẩn bị: repo, quyết định, scaffold, fixture | 1–2 ngày | `frontend/` chạy được, fixture sinh tự động | `npm run dev` lên khung trống; fixture deterministic |
| **1** | Khung ứng dụng và component dùng chung | 3 ngày | Layout kiểu KiotViet Web, ListPage mẫu, MSW, phân vai | Đi được mọi menu; danh sách 691 SKU lọc được |
| **2** | Màn hình nghiệp vụ (4 sprint UI) | 3–4 tuần | ~30 màn hình click được, dữ liệu liên thông | Kịch bản "Một ngày ở cửa hàng" (Phụ lục C) chạy trọn vẹn |
| **3** | Review và chốt giao diện | 1 tuần (lặp) | `ui-feedback.md`, **UI freeze**, `api-contract`, `data-model-changes.md` | Chủ dự án ký duyệt danh sách màn hình và luồng |
| **4** | Chuẩn hóa database — **v1 đã làm sớm theo yêu cầu (DATA_MODEL.md)**; phase này chỉ còn bổ sung field phát sinh từ UI freeze | 1–1,5 tuần → ~2–3 ngày | Script migration, validator, index, seed mới | Audit chạy lại = 0 lỗi blocking; 163+ test AI PASS |
| **5** | Backend MVP theo hợp đồng | 6–8 tuần | API thật thay mock từng module | Contract test + e2e PASS; UI không còn mock ở module P0 |
| **6** | AI trên dữ liệu chuẩn hóa/thật | song song từ Phase 4 | Sửa F-01…F-15 (CLAUDE.md §13–14) | Quality gates CLAUDE.md §16.3 |
| **7** | Pilot tại 1 cửa hàng | 2–4 tuần | Vận hành thật, AI ở shadow mode | Lệch tồn ≤ 2%, bán 1 hóa đơn 5 món < 30 giây |

---

## 5. Chi tiết từng phase

### Phase 0 — Chuẩn bị (1–2 ngày)

- [x] **0.1 Repo & bảo mật** — ✅ 13/11: `git init` (nhánh `main`), `.gitignore` chặn `.env*`, `database/local/.env.local`, `ai.zip` (bỏ qua bằng gitignore, không xóa), Favorita lớn, `node_modules`. ⚠️ Đổi mật khẩu MongoDB cũ là việc của chủ dự án (nếu còn dùng hệ thống cũ).
  - `git init`; `.gitignore`: `.env`, `**/.venv/`, `**/__pycache__/`, `node_modules/`, `ai/data/raw/`, `ai/outputs/`, `*.zip`, `.DS_Store`.
  - Đổi mật khẩu user Mongo `retailsmart_ai` (mật khẩu cũ nằm trong `ai.zip`). Chuyển `ai.zip` ra ngoài repo.
  - Quyết định Q1: hợp nhất với `~/RETAILSMART/` hay dùng thư mục này làm gốc.
- [x] **0.2 Chốt Q1–Q9** — ✅ xem bảng mục 2.
- [x] **0.3 Scaffold** `frontend/` — ✅ Vite 8 + React 19 + TypeScript 6 (strict) + Ant Design 6 (`vi_VN`) + React Router 8 + TanStack Query 5 + MSW 3 + dayjs `vi`; ESLint, Prettier, Vitest, Playwright. Khác plan: **không dùng alias `@/`** — dùng đường dẫn tương đối có đuôi `.ts` để cùng file chạy được trong Vite lẫn Node.
- [x] **0.4 Design tokens** — ✅ `app/brand.ts` (nguồn duy nhất) + `app/theme.ts`: xanh lá `#15803D`, cam `#C2410C`; hết hạn = đỏ, **sắp hết hạn = cam** (theo bộ màu đã duyệt, thay cho vàng), còn hạn = xanh; font Be Vietnam Pro đóng gói kèm app; mọi cặp chữ/nền ≥ 4.5:1 có test tự động.
- [x] **0.5 `build-fixtures`** — ✅ `scripts/build-fixtures.ts`: 20 collection, 2,31 MB, deterministic, có test đối chiếu seed. **Lịch sử bán & hóa đơn demo dời sang Phase 2** (đã nêu khi duyệt). Ghi chú gốc: đọc **`database/seed/*.json`** (đã chuẩn hóa: ngày giờ VN, mã vạch EAN-13, đơn vị quy đổi, RSMart, nhóm lá — các dòng D-xx bên dưới **đã xử lý trong seed**), chỉ còn sinh lịch sử bán & hóa đơn demo:
  | Việc | Lý do (mã lỗi DB) |
  |---|---|
  | Quy mọi ngày (`hanSuDung`, `ngaySanXuat`, `ngayNhap`, `ngayBatDau/KetThuc`) về ngày theo giờ VN dạng `YYYY-MM-DD` | D-04 |
  | Sinh **mã vạch nội bộ EAN-13** tiền tố `2xx` (dải GS1 dành cho lưu hành nội bộ), có check digit đúng; mã hiển thị `SP000201` (giữ `maSKU` làm khóa) | D-02, D-13 |
  | Sinh **đơn vị quy đổi mẫu** cho nhóm đồ uống/sữa/mì (thùng = 24 lon, lốc = 4 hộp…) | D-03 |
  | Lô đã hết hạn còn tồn → trạng thái hiển thị "Hết hạn – chờ xuất hủy" | D-09 |
  | Gắn cờ 10 cặp SKU trùng tên | D-07 |
  | Đổi nhãn thương hiệu WinMart sang nhãn hư cấu (nếu chốt Q9) | D-15 |
  | **Sinh lịch sử bán** từ `sku_daily_sales.csv` (dịch +70 ngày): aggregate ngày × SKU cho 90 ngày (báo cáo); **hóa đơn chi tiết chỉ 7 ngày gần nhất** (~1.500 hóa đơn, giỏ 3–6 món, seed 42) để giữ fixture nhỏ | Báo cáo/POS cần dữ liệu |
  | Sinh 26 nhà cung cấp (theo mã NCC trong `Lo_hang`), ~300 khách hàng giả (tên/SĐT giả, gắn `MO_PHONG`) | D-01 |
  | Copy nguyên 5 envelope `ai/outputs/*.json` | AI Center |
  - **DoD:** chạy lại 2 lần cho kết quả giống hệt; kích thước tổng fixture < 15 MB; có test kiểm tra check digit EAN-13 và quy đổi ngày (ví dụ `2027-03-02T19:00:00Z` → `2027-03-03`).

### Phase 1 — Khung ứng dụng & component dùng chung (3 ngày) — ✅ 13/11/2026

- [x] **1.1 `AdminLayout`** (bố cục tham khảo KiotViet Web): ✅ header 2 tầng (đã duyệt ở Phase 0) + **ô tìm nhanh hàng hóa** (phím `/`, gõ không dấu, quét mã vạch; chọn gợi ý → trang chi tiết, Enter → danh sách đã lọc) + menu tài khoản. Menu ngang **lọc theo quyền**; nút "Bán hàng" chỉ hiện khi có quyền `BAN_HANG`. Khác plan: chưa có ô chọn chi nhánh (đã chốt 1 cửa hàng); tìm hóa đơn/khách hàng thêm khi có màn hình đó; chuông thông báo bật ở UI-4 (cảnh báo AI-02 mức P1/P2 + đề xuất chờ duyệt).
  - Header: logo RetailSmart · chọn chi nhánh (`CH001`) · ô tìm nhanh toàn cục (hàng hóa/hóa đơn/khách hàng) · chuông thông báo (đếm cảnh báo AI-02 P1/P2) · menu tài khoản.
  - Menu ngang: **Tổng quan · Hàng hóa ▾ · Giao dịch ▾ · Đối tác ▾ · Khuyến mại · Sổ quỹ · Báo cáo ▾ · AI ▾ · Thiết lập**. Nút nổi bật **"Bán hàng"** mở POS ở tab mới.
- [x] **1.2 `ListPage` template** (`frontend/src/components/list/`), dùng cho mọi trang danh sách: ✅ panel lọc trái thu gọn được (nhớ theo người xem), thanh công cụ, chọn cột hiển thị (nhớ theo người xem), **bấm dòng mở chi tiết dạng tab ngay dưới dòng**, thanh tổng hợp, phân trang `pageSize/currentItem`; bộ lọc/trang/sắp xếp lưu trên URL (gửi link được). Khác plan: không ảo hóa bảng (API phân trang tối đa 100 dòng/trang nên không cần); "dòng tổng" đặt thành thanh tổng hợp phía trên và tính trên **toàn bộ kết quả lọc**, không chỉ trang đang xem.
  - Panel lọc bên trái (thu gọn được): cây nhóm hàng, khoảng thời gian, trạng thái…
  - Thanh công cụ: tìm kiếm, `+ Thêm mới`, `Import`, `Xuất file`, chọn cột hiển thị.
  - Bảng AntD (ảo hóa khi > 200 dòng), **click dòng để mở chi tiết dạng tab ngay dưới dòng** (kiểu KiotViet), dòng tổng (tổng tồn, tổng giá trị), phân trang `pageSize/currentItem`.
- [x] **1.3 Component nền:** ✅ `MoneyText`, `QtyText`, `DateText`, `ExpiryTag` (= ExpiryBadge), `BrandTag` (= StatusTag), `HsdCell`, `ProvenanceBanner` (dữ liệu mô phỏng + cảnh báo cũ hơn N giờ), `RoleGate`, `RequirePermission`, `EmptyState`, `QueryError`, `useHotkey`.
- [x] **1.4 MSW + API client + TanStack Query**; độ trễ giả; ✅ công tắc **"Giả lập lỗi máy chủ"** trong menu tài khoản (mọi API dữ liệu trả 500 `LOI_MAY_CHU_GIA_LAP`, có banner nhắc và nút tắt).
- [x] **1.5 Bộ chuyển vai trò (chỉ khi chạy API giả lập):** ✅ Chủ cửa hàng / Quản lý / Thu ngân / Thủ kho, quyền lấy từ `Vai_tro` trong database. **API giả lập tự ẩn giá vốn, giá nhập, giá trị thẻ kho** khi vai trò không có `GIA_VON_XEM` (đúng nguyên tắc "quyền thật kiểm ở backend"); menu và trang lọc theo quyền (không có quyền → trang 403; "/" → trang đầu tiên được phép). Đổi vai trò xóa sạch bộ nhớ đệm dữ liệu.
- [x] **1.6 `domain/*` + unit test:** ✅ `money`, `date`, `uom`, `decimal` (cộng/trừ chính xác), `fefo` (lô còn bán được, thứ tự xuất, tồn khả dụng, phân bổ), `pricing` (giá an toàn, trần, sàn biên, làm tròn). `pricing` khớp `ai/src/pricing/discount_engine.py` trên **13 ca** sinh từ chính code Python; 2 ca điểm giữa khác do Python làm tròn kiểu ngân hàng → ghi **F-16** (CLAUDE.md §13.3). Độ phủ `src/domain`: 100% dòng.
- **DoD:** ✅ đi được mọi menu (trang chưa làm hiển thị placeholder); ✅ trang Hàng hóa hiển thị đủ **696 SKU** (seed sau khi gộp 18 cặp trùng và thêm 23 sản phẩm), lọc theo nhóm hàng (gồm nhóm con) và tìm theo tên/mã/mã vạch; ✅ đổi vai trò thì cột giá vốn ẩn/hiện đúng (kiểm bằng test ở cả API lẫn giao diện).
- **Làm sớm từ Sprint UI-1 (phần xem):** lọc theo tồn kho / hạn sử dụng / thương hiệu / trạng thái, cột "Có thể bán" và "HSD gần nhất" tính theo FEFO, xuất CSV; trang chi tiết `/hang-hoa/:maSKU` với 5 tab (Thông tin · Đơn vị & mã vạch · Tồn kho & lô · Thẻ kho · Lịch sử giá). Còn lại cho UI-1: form thêm/sửa, lọc theo định mức tồn (định mức hiện đều `null`), tab AI.

### Phase 2 — Màn hình nghiệp vụ (4 sprint UI, mỗi sprint ~1 tuần)

> Thứ tự theo giá trị: dữ liệu lõi (hàng hóa/kho) → bán hàng → mua hàng/đối tác → tổng quan/báo cáo/AI.
> **Liên thông là bắt buộc:** bán ở POS làm tồn kho, thẻ kho, báo cáo cuối ngày thay đổi ngay. Giao diện phải phản ánh hệ thống thật, không phải ảnh tĩnh.

#### Sprint UI-1 — Hàng hóa & kho — ✅ 13/11/2026
- [x] **2.1 Danh sách hàng hóa:** ✅ (Phase 1) + lọc **dưới / vượt định mức tồn** (dưới = có thể bán < tối thiểu; vượt = tồn kho > tối đa) + nút "Thêm mới". Cột: mã hàng, mã vạch, tên, nhóm, giá bán, giá vốn (theo vai trò), tồn, có thể bán, HSD gần nhất.
- [x] **2.2 Chi tiết hàng hóa (tab):** ✅ Thông tin · Đơn vị & mã vạch · Lô/HSD (FEFO) · Thẻ kho · Lịch sử giá + nút **Sửa**. Khác plan: **tab AI dời sang UI-4** — ✅ đã làm cùng AI Center.
- [x] **2.3 Form thêm/sửa hàng hóa:** ✅ ngăn kéo bên phải; nhiều đơn vị quy đổi (hệ số, giá, mã vạch), mã hàng + mã vạch nội bộ EAN-13 tự sinh (`200…`, `201…`), mã vạch phụ, nhóm hàng chỉ chọn nhóm lá, theo dõi HSD / dễ hỏng / bảo quản / cảnh báo HSD riêng, định mức tồn, PLU cho hàng KG, bia tự giới hạn 18 tuổi. Lỗi hiện ngay tại ô nhập bằng cùng bộ quy tắc với API (`domain/sanPhamRules.ts`). Sửa có chống ghi đè (409 khi người khác vừa sửa), không đổi đơn vị cơ bản / theo dõi HSD khi đã có lô. Các điểm database cần đổi: **`docs/data-model-changes.md`**.
- [x] **2.4 Thiết lập giá:** ✅ sửa từng giá (mỗi SKU × đơn vị một dòng), điều chỉnh hàng loạt theo % hoặc số tiền (làm tròn 0,5 lên về bội 100), xem trước biên lãi, chặn biên < 5% và giá đơn vị quy đổi > giá lẻ × hệ số; lưu một lần (tất cả hợp lệ mới lưu), ghi lịch sử giá; hỏi lại khi rời trang còn thay đổi chưa lưu.
- [x] **2.5 Kiểm kho:** ✅ phiếu tạm → cân bằng kho; thêm hàng bằng tìm/quét mã vạch hoặc **cả nhóm hàng**; nhập số đếm theo lô; tồn hệ thống tính lại lúc cân bằng; chỉ dòng lệch sinh thẻ kho `KIEM_KHO`; chặn đếm vượt số đã nhập của lô (B-04, xem DMC-02); hủy phiếu tạm.
- [x] **2.6 Xuất hủy:** ✅ chọn lý do (1 lý do/phiếu theo schema); "Thêm tất cả lô hết hạn" gợi ý đủ **209 lô**; lý do "Hết hạn" chỉ nhận lô đã hết hạn; "Khác" bắt buộc ghi chú; tổng giá trị theo giá vốn bình quân; hoàn thành → thẻ kho `XUAT_HUY`, mở sự kiện hết hàng nếu hết hàng bán được.
- **Hạ tầng:** API giả lập **ghi được** (giao dịch nguyên tử; lỗi giữa chừng không ghi gì); lớp dịch vụ `frontend/src/nghiep-vu/services/` (ghi sổ kho dùng chung, cùng thứ tự với DATA_MODEL §6) để backend Phase 5 port lại; thay đổi demo lưu trong trình duyệt, có mục "Khôi phục dữ liệu demo gốc".
- **DoD sprint:** ✅ tạo SKU mới có 2 đơn vị và mã vạch; ✅ hủy lô hết hạn làm tồn và thẻ kho cập nhật; ✅ kiểm kho lệch sinh điều chỉnh. Kiểm bằng test hợp đồng (bất biến sổ kho kiểm lại trên toàn bộ dữ liệu sau mỗi thao tác) và test Chromium.
- **Để sau:** tải trang theo nhu cầu (route lazy-loading) để giảm JS tải lần đầu (Ant Design ≈ 300 KB gzip); quản lý thương hiệu (DMC-03).

#### Sprint UI-2 — Bán hàng (POS) & hóa đơn — ✅ 13/11/2026
- [x] **2.7 Màn hình POS** (`/ban-hang`): ✅ phải **mở ca** (tiền đầu ca) mới bán; ô tìm luôn sẵn sàng cho máy quét (gõ mã + Enter; **mã vạch thùng → đơn vị thùng**; quét lại cùng hàng thì cộng số lượng); tối đa 10 tab hóa đơn (F8), giỏ hàng lưu trong trình duyệt (tải lại trang không mất); giỏ hàng: đơn vị (đổi đơn vị đổi giá), số lượng (hàng rời chặn số lẻ, KG cho số lẻ), giảm giá dòng theo quyền, cảnh báo thiếu hàng tại dòng; **lô FEFO tự động, đổi lô** (chỉ hiện lô còn bán được; lô hết hạn chặn bán với mọi vai trò); bia hỏi **xác nhận đủ 18 tuổi** 1 phím; giảm giá hóa đơn (F6); thanh toán (F9): tiền mặt (gợi ý mệnh giá, tiền thừa), chuyển khoản (**QR minh họa**, không quét trả tiền được — xem DMC-08), thẻ, ví, kết hợp; **in hóa đơn 80 mm** (in bằng trình duyệt). Máy chủ tự tính lại toàn bộ tiền; giá vừa đổi → POS cập nhật giá và yêu cầu thanh toán lại; gửi lại cùng `idempotencyKey` không ghi trùng. Khác plan: chọn khách hàng (F4) & khuyến mại tự áp dụng làm ở UI-3 (chưa có dữ liệu khách hàng, engine KM thuộc UI-3).
- [x] **2.8 Trả hàng:** ✅ chọn hóa đơn gốc → số lượng trả từng dòng → hoàn theo giá **khách thực trả** (đã trừ giảm giá dòng & phần giảm giá hóa đơn phân bổ; trả nốt thì hoàn đúng phần dư — DMC-06) → nhập lại **đúng lô đã bán** (hoặc không nhập nếu hàng hỏng); phiếu chi `TRA_HANG_KHACH`, trừ tiền mặt trong ca.
- [x] **2.9 Danh sách hóa đơn:** ✅ lọc thời gian (hôm nay / hôm qua / 7 ngày / tháng này / khoảng ngày), trạng thái, phương thức; tổng doanh thu chỉ tính hóa đơn hoàn thành; chi tiết dòng kèm lô FEFO + HSD, thanh toán, phiếu trả; in lại; **hủy hóa đơn** (quyền `HOA_DON_HUY`, bắt buộc lý do, bút toán đảo đúng lô; chỉ khi ca còn mở và chưa có trả hàng).
- [x] **2.10 Kết ca:** ✅ tổng hợp ca (số hóa đơn, doanh thu theo phương thức, tiền mặt thu/chi), tiền mặt dự kiến = đầu ca + thu − chi, nhập tiền đếm thực tế; lệch ≠ 0 bắt buộc ghi lý do, thu ngân cần quản lý duyệt (bản demo chọn người duyệt; Phase 5 yêu cầu mật khẩu/PIN).
- **DoD sprint:** ✅ bán hóa đơn nhiều món hoàn toàn bằng bàn phím (quét/Enter, F9, Enter); ✅ tồn, thẻ kho, sổ quỹ, tiền mặt trong ca cập nhật đúng (test hợp đồng kiểm lại toàn bộ bất biến sau mỗi thao tác); ✅ không bán được lô hết hạn. "Báo cáo cuối ngày" thuộc UI-4 — số liệu đã có trong ca & danh sách hóa đơn. Đo "5 món < 30 giây" để ở Phase 3 (thử với người dùng thật).

#### Sprint UI-3 — Mua hàng, đối tác, khuyến mại, sổ quỹ — ✅ 14/11/2026
> Quyết định của chủ dự án (13/11): ~300 khách hàng mô phỏng (chỉ trong dữ liệu demo web, gắn nhãn); KM "mua X tặng Y" **nhân bội**, đếm theo từng SKU; **chưa cho ghi nợ khách**; tiền trả/nhận của NCC **luôn qua quỹ chung** (không đụng két ca). Không tích điểm, không "giá theo số lượng" (cửa hàng đã chốt).
- [x] **2.11 Nhà cung cấp:** ✅ danh sách (lọc hợp tác / còn nợ, tổng công nợ), thêm/sửa; chi tiết dạng tab: **Sản phẩm cung cấp** (`NCC_San_pham`: giá nhập gần nhất, đơn vị nhập, MOQ, bội số đóng gói, lead time có **nguồn**, lịch giao, NCC chính — tối đa 1/SKU), **Công nợ** (sổ công nợ lũy kế + trả nợ từ quỹ chung), lịch sử nhập. Khác plan: bảng NCC–SP **đã có trong DB** (909 dòng seed, MOQ/lịch giao "chưa biết").
- [x] **2.12 Đặt hàng nhập:** ✅ tạo thủ công, gợi ý "thêm hàng đang hết của NCC này", giá dự kiến = giá nhập gần nhất, ngày giao gợi ý theo lead time; nháp → **gửi NCC** (tăng "hàng chờ nhập") → nhận một phần / hoàn thành / kết thúc đơn / hủy. Khác plan: **tạo từ đề xuất AI-04 làm ở UI-4** cùng AI Center.
- [x] **2.13 Nhập hàng:** ✅ phiếu tạm → hoàn thành; mỗi dòng **một lô mới** (NSX, HSD bắt buộc với hàng theo dõi HSD, số lô NSX), đơn vị quy đổi (thùng → lon), giảm giá dòng/phiếu, chi phí nhập **phân bổ theo tỷ lệ thành tiền**; xem trước **giá nhập thực & giá vốn BQ mới** từng dòng, cảnh báo giá bán dưới sàn biên với giá vốn mới; trả NCC ngay (quỹ chung) + ghi nợ; nhập theo đơn đặt hàng (điền sẵn phần chưa nhận). Phiếu đã hoàn thành không hủy — điều chỉnh bằng trả hàng nhập (DMC-16).
- [x] **2.14 Trả hàng nhập:** ✅ chọn NCC (+ phiếu nhập gốc tùy chọn), chỉ lô nhập từ NCC đó, đơn giá trả mặc định = giá nhập lô; NCC hoàn tiền ngay (quỹ chung) và/hoặc trừ công nợ; giá vốn BQ giữ nguyên.
- [x] **2.15 Khách hàng & nhóm khách hàng:** ✅ danh sách (tìm tên không dấu / SĐT, lọc nhóm, sắp theo chi tiêu), thêm/sửa (SĐT duy nhất), nhóm khách, lịch sử mua; **POS chọn khách bằng F4** + thêm nhanh khách mới. Không ghi nợ, không tích điểm (đã chốt). Khách mô phỏng có nhãn (DMC-09).
- [x] **2.16 Khuyến mại:** ✅ danh sách (34 KM mô phỏng đã kết thúc, lọc tình trạng/hình thức) + form **4 hình thức**: giảm % dòng, giảm tiền dòng, giảm giá hóa đơn, mua X tặng Y — DB **đã có cấu trúc** cho cả 4 (sửa ghi chú cũ "DB chưa có"). Lịch theo ngày/thứ/**khung giờ** (vắt qua nửa đêm được), phạm vi nhóm hàng (gồm nhóm con, loại trừ nhóm)/SKU, nhóm khách, cộng dồn, ưu tiên, giới hạn lượt/khách & tổng lượt. **Xem trước phạm vi & biên lãi** (rào chắn B-11 ở tình huống xấu nhất, mọi đơn vị bán; nút "loại trừ các nhóm vi phạm"); vi phạm sàn thì **không kích hoạt được**, vẫn lưu nháp. **POS tự áp dụng** bằng cùng engine với máy chủ (`domain/promotion.ts`), dòng quà tặng tự thêm, hóa đơn ghi `khuyenMai[]` từng dòng + `khuyenMaiHoaDon`, đếm lượt dùng (hủy hóa đơn trả lượt). KM theo lô (AI-03) để UI-4 (DMC-14).
- [x] **2.17 Sổ quỹ:** ✅ phiếu thu/chi tự sinh từ hóa đơn, trả hàng, nhập hàng, trả hàng nhập, trả nợ NCC + **thu/chi khác lập tay** (hủy được, phiếu theo chứng từ thì không); lọc kỳ/quỹ (tiền mặt — két ca + quỹ chung / ngân hàng, thẻ, ví)/loại; **quỹ đầu kỳ – thu – chi – tồn cuối kỳ**. Chênh lệch kết ca được ghi thành phiếu thu/chi của ca (DMC-12).
- **DoD sprint:** ✅ nhập 1 lô sữa có HSD làm tồn và giá vốn BQ đổi đúng (79 hộp × 35.000 + 816.000 → 103 hộp, BQ 34.767); ✅ KM "giảm 10% bánh kẹo" tự áp dụng ở POS và ghi `maKhuyenMai` trên dòng hóa đơn. Kiểm bằng test hợp đồng (bất biến sổ kho + công nợ NCC + hàng chờ nhập + chi tiêu khách + lượt KM kiểm lại trên toàn bộ dữ liệu) và Playwright (Chromium).
- **Để sau:** tạo đơn/KM từ đề xuất AI (UI-4); KM theo lô cận hạn (UI-4, DMC-14); đo lead time thật từ phiếu nhập (`MEASURED`, cần ≥ 3 lần nhập — Phase 5/6).

#### Sprint UI-4 — Tổng quan, báo cáo, AI Center, thiết lập — ✅ 14/11/2026
> Quyết định của chủ dự án (14/11): lịch sử bán demo = số liệu **ngày × mặt hàng** của 90 ngày trước 12/11, lấy từ `sku_daily_sales.csv` dời +77 ngày, **gắn nhãn mô phỏng**; không phải hóa đơn, không đụng tồn kho (KPI hôm nay, Cuối ngày, Xuất nhập tồn chỉ dùng chứng từ thật). Người dùng & vai trò = **xem ma trận quyền** (4 vai trò hệ thống chỉ xem) + quản lý người dùng. KM theo lô của AI-03 **tự áp cho phần số lượng FEFO lấy từ lô đó**.
- [x] **2.18 Tổng quan:** ✅ KPI hôm nay (doanh thu, số đơn, trả hàng, doanh thu thuần, lãi gộp — so với hôm qua), biểu đồ doanh thu 7/30 ngày (SVG tự vẽ theo skill dataviz: cột thật xanh lá, cột mô phỏng xanh dương **có vân chéo**, chú giải, tooltip, chế độ xem bảng), top 10 bán chạy 7 ngày, khối cảnh báo (hết hàng, lô sắp hết hạn, lô hết hạn chờ hủy), khối **"Việc AI cần bạn duyệt"**. Chuông thông báo trên header bật: số cảnh báo AI-02 mức P1/P2 + đề xuất chờ duyệt.
- [x] **2.19 Báo cáo:** ✅ Cuối ngày (KPI, theo phương thức thanh toán, theo ca kèm chênh lệch kết ca, theo nhân viên, hàng bán, thu chi sổ quỹ) · Bán hàng (theo ngày/tuần/tháng, khoảng ngày tùy chọn, biểu đồ + bảng, nguồn thật/mô phỏng từng kỳ) · Hàng hóa: bán hàng & lợi nhuận (sắp theo doanh thu/số lượng/lãi gộp), **xuất nhập tồn** tính từ thẻ kho (tồn đầu + nhập − bán + khách trả − trả NCC − hủy ± kiểm = tồn cuối, khớp tồn kho hiện tại), **hạn sử dụng** theo nhóm ngày còn lại. Mỗi báo cáo có **Xuất Excel** (CSV UTF-8 có BOM, chống chèn công thức). Lãi gộp / giá trị theo giá vốn chỉ hiện khi có quyền.
- [x] **2.20 AI Center:** ✅ đọc 5 envelope thật trong `ai/outputs/` (chỉ đọc), đổi mã cũ `SP_201` → `SP000201`, 2 mã cũ trùng một mặt hàng thì giữ đề xuất ưu tiên cao hơn (DMC-17).
  - **AI-01:** chọn SKU → lịch sử 28 ngày (mô phỏng) + dự báo 7 ngày, mặc định tổng cửa hàng; chừa chỗ dải P10–P90.
  - **AI-02:** lọc theo mức, runway, lead time kèm nguồn, lý do + khuyến nghị, so tồn lúc AI chạy với tồn hiện tại; lối tắt "Tạo đề xuất nhập" sang AI-04.
  - **AI-04:** gom theo NCC, sửa SL (kiểm số lẻ theo đơn vị), tiền dự kiến (khi có quyền giá vốn); duyệt nhiều dòng một lần → mỗi NCC một **Đặt hàng nhập NHÁP** (`nguonDeXuat = AI-04`); từ chối bắt buộc lý do; NCC ngừng hợp tác / chưa có NCC thì không duyệt được.
  - **AI-03:** theo lô; sửa % trong trần an toàn, xem trước giá sau giảm & biên theo quy tắc hiện tại; duyệt → **KM NHÁP theo lô** (hiệu lực tới trước HSD), kích hoạt qua rào chắn B-11 như KM thường; **POS tự áp cho phần lấy từ lô** (DMC-14).
  - **AI-05:** scorecard 37 chương trình (34 KM của cửa hàng + 3 kịch bản giả định của AI), cảnh báo vi phạm an toàn tài chính.
  - Mọi màn hình: banner mô phỏng + `generatedAt`/`dataAsOf`/model + cảnh báo cũ > 36 giờ (theo `Cau_hinh.ai`) + cảnh báo của module; phản hồi ghi `AI_phan_hoi` đúng schema (`DUYET`/`SUA`/`TU_CHOI`, `giaTriDeXuat`/`giaTriCuoi`, `maChungTuTao`); AI chạy lại giữa chừng → 409 `DE_XUAT_DA_CU`. **Tab AI trong chi tiết hàng hóa** (dời từ UI-1).
- [x] **2.21 Thiết lập:** ✅ Cửa hàng (tên, địa chỉ, SĐT, MST, giờ mở cửa / 24-7) · Người dùng (thêm/sửa/khóa; không tự khóa, không tự đổi vai trò; tài khoản bị khóa → phiên bị từ chối) + ma trận quyền 4 vai trò (chỉ xem, DMC-19) · **Quy tắc kinh doanh** (trần giảm, biên tối thiểu **khóa sàn 5%**, làm tròn 100/500/1.000, cảnh báo HSD, ngừng bán trước HSD, giờ cảnh báo AI cũ; nâng sàn/hạ trần khi còn giá hoặc KM vi phạm → từ chối kèm danh sách) · Mẫu in (khổ 58/80 mm, nội dung, xem trước; lưu theo máy — DMC-18) · Thương hiệu (DMC-03).
- **DoD sprint:** ✅ duyệt 1 đề xuất AI-04 tạo Đặt hàng nhập nháp; ✅ duyệt 1 đề xuất AI-03 tạo KM nháp theo lô, kích hoạt rồi bán ở POS chỉ giảm phần lấy từ lô; ✅ Tổng quan khớp Báo cáo cuối ngày (cùng một hàm tính; test hợp đồng so toàn bộ KPI, Playwright so số trên 2 màn hình).
- **Để sau:** dải P10–P90 (AI sprint S3); lead time đo được (`MEASURED`); mẫu in dùng chung (DMC-18); vai trò tùy chỉnh (DMC-19).

### Phase 3 — Review & chốt giao diện (1 tuần, lặp đến khi đạt) — ✅ Gate đạt 15/11/2026

- [x] **3.1 Demo theo kịch bản** "Một ngày ở cửa hàng" (Phụ lục C). ✅ Chạy trọn 11 bước trên Chromium thật bằng `frontend/e2e/demo-mot-ngay.spec.ts` (đổi vai trò Chủ cửa hàng ↔ Thu ngân như thật, ảnh từng bước `demo-…`), **đối chiếu chéo**: KPI Tổng quan = Báo cáo cuối ngày, tổng thu Sổ quỹ = doanh thu, tồn cuối kỳ Xuất nhập tồn = tồn kho trên trang hàng hóa, tồn Betagen tăng đúng số nhập. Khác kịch bản: thêm bước **08:30 nhập rau củ** vì seed không còn lô hàng cân nào bán được (FB-15); con số ở bước 1 và 7 theo dữ liệu thật (FB-07).
- [x] **3.2 Ghi nhận phản hồi** vào [`docs/ui-feedback.md`](docs/ui-feedback.md): lượt tự review đầu tiên có 17 mục (FB-01 → FB-17); **14 mục đã sửa** — 8 mục ngày 14/11 (biểu đồ, tràn ngang, cột bị đè, 403 khi đổi vai trò, màu dòng chọn, lỗi thanh toán POS…) và 6 mục chủ dự án duyệt 15/11 (FB-07 kịch bản theo dữ liệu thật, FB-08 lọc ưu tiên + chọn nhanh "Nhập gấp", FB-10 tên KM ngắn, FB-12 lý do 2 dòng, FB-14 áp cùng HSD, FB-17 Enter sang dòng đếm kế); 1 xử lý trong kịch bản (FB-15), 1 để sau (FB-11 VietQR), 1 giữ nguyên theo thiết kế (FB-09). Phản hồi của chủ dự án ghi tiếp vào file này.
- [ ] **3.3 Thử với người dùng thật** (1 thu ngân + 1 chủ cửa hàng), 5 tác vụ, đo thời gian. Đã soạn sẵn kịch bản & bảng ghi: [`docs/thu-nghiem-nguoi-dung.md`](docs/thu-nghiem-nguoi-dung.md) — **cần chủ dự án tổ chức** (gồm đo "bán 5 món < 30 giây" dời từ UI-2). Kịch bản cập nhật 20/11: chạy trên máy chủ thử (không còn bản demo), không máy quét / máy in, thời gian bán đo tự động, tác vụ 6–9 (F7, VietQR, Lịch mùa vụ, Chọn nhanh). Chủ dự án duyệt Gate 15/11 khi mục này còn mở: làm khi có người thử, kết quả ghi vào `ui-feedback.md`; muộn nhất trước Phase 7 (pilot).
- [x] **3.4 UI freeze.** ✅ Đã xuất 3 tài liệu:
  1. [`docs/api-contract.md`](docs/api-contract.md) — **sinh tự động** từ handler MSW + service + `hooks.ts` + `types.ts` (`npm run contract`): 100 endpoint / 14 nhóm, quyền, query, body, phản hồi, mã lỗi, phụ lục 118 kiểu. Test `scripts/api-contract.test.ts` chặn tài liệu lệch mã nguồn, chặn giao diện gọi endpoint không có, chặn endpoint không kiểm quyền.
  2. [`docs/data-model-changes.md`](docs/data-model-changes.md): 19 mục DMC + bảng tình trạng, liên kết Phụ lục A. 13 mục chờ quyết định → **chủ dự án duyệt theo đề xuất 15/11**, áp ở Phase 4.
  3. [`docs/screens/`](docs/screens/README.md) — 60 ảnh / 29 màn hình (`npm run e2e && npm run screens`), **đã duyệt 15/11**.
- **Gate:** ✅ **15/11/2026 chủ dự án "duyệt theo đề xuất"**: danh sách màn hình, luồng nghiệp vụ, hai tài liệu trên, 5 mặc định UI-2, 7 mặc định UI-3, 6 phản hồi FB và 13 mục DMC chờ quyết định. Từ mốc này, mọi thay đổi UI lớn đi qua `ui-feedback.md`.

### Phase 4 — Chuẩn hóa database — ✅ 15/11/2026

> Thiết kế lại v1 ([DATA_MODEL.md](DATA_MODEL.md), 12/11) đã xử lý toàn bộ M1–M12 của đánh giá DB cũ (Phụ lục A). Phase 4 chỉ còn áp các thay đổi phát sinh từ UI freeze ([docs/data-model-changes.md](docs/data-model-changes.md)). **Chủ dự án chốt 15/11:** nối AI vào DB `rsmart` (mục 4.3 cũ) **chuyển sang Phase 6 · S1** vì dùng chung code với F-02/F-03/F-04/F-13; kiểm kho đếm vượt số đã nhập của lô → **tự lập phiếu nhập kiểm kê thừa khi cân bằng**.

- [x] **4.1 Audit** thay cho script đo `Chuoi_Ban_le`: `check_seed.py` (offline, **25 bất biến**, thêm I-25 cho quy tắc có điều kiện) + `verify_db.js` (MongoDB thật, **27 ca** dương/âm, thêm 11 ca cho schema v2).
- [x] **4.2 Migration.** M1–M12 đã nằm trong v1: ngày nghiệp vụ/HSD là chuỗi `YYYY-MM-DD` giờ VN (M1), sản phẩm chỉ gắn nhóm lá (M2), gộp SKU trùng (M3), mã vạch + đa đơn vị (M4), `Ton_kho` không còn field phụ thuộc "hôm nay" (M5), trạng thái lô tách nhãn nguồn (M6), 22 collection nghiệp vụ (M7), phiếu nhập tồn đầu kỳ + bút toán mở đầu (M8), **209 lô hết hạn giữ làm dữ liệu demo cho Xuất hủy** (M9, Phụ lục C bước 4), KM có cấu trúc (M10), nhãn RSMart (M11), validator + 69 index (M12). Phase 4 thêm **schema v2** (`rsmart_seed_v2`) — 13 mục DMC chủ dự án duyệt + field DMC-08:
  | Mục | Thay đổi |
  |---|---|
  | DMC-01, 10 | Phiếu tạm được để trống số đếm kiểm kho / mã lô phiếu nhập; chốt phiếu thì bắt buộc |
  | DMC-02 | `Phieu_nhap.loaiPhieu = KIEM_KE_THUA` + `maPhieuKiemKho`; `Phieu_kiem_kho.maPhieuNhapThua`, `chiTiet[].maLoHangThua` |
  | DMC-07 | `Cau_hinh.quyTacGiamGia.nguongGiamGiaThuNganPhanTram` (ngưỡng giảm tay ở POS, tách khỏi trần giảm KM/AI) |
  | DMC-08 | `Cua_hang.taiKhoanNhanTien` (null; VietQR động ở Phase 5+) |
  | DMC-09 | `Khach_hang.loaiDuLieu` |
  | DMC-11 | `Hoa_don.chiTiet[].laHangTang`; mô tả "mua X tặng Y" nhân bội theo SKU |
  | DMC-12 | `So_quy.nhomThuChi = CHENH_LECH_KET_CA` |
  | DMC-13 | Bỏ `Nhom_khach_hang.phanTramGiamMacDinh` |
  | DMC-16 | Bỏ `HUY_PHIEU_NHAP` khỏi enum sổ kho (phiếu nhập hoàn thành không hủy) |
  | DMC-18 | `Cau_hinh.mauIn` — mẫu in dùng chung cả cửa hàng |
  | DMC-06, 15, 17 | Chỉ đổi mô tả field (DATA_MODEL §7) |
- [x] **4.3 → Phase 6 · S1** (chủ dự án chốt 15/11). AI vẫn đọc snapshot DB cũ; không ảnh hưởng vì AI không ghi DB.
- [x] **4.4 Seed idempotent:** `./database/local/rsmart-mongo.sh init-db --force` (build → check → tạo DB → nạp → verify), deterministic (2 lần build cùng SHA-256). Đã áp lên MongoDB dev `127.0.0.1:27020` sau khi `mongodump` ra `~/rsmart-backup-2026-11-15-seed-v1`.
- [x] **Giao diện theo schema v2:** kiểm kho (lưu tạm còn dòng trống, phần đếm thừa thành lô mới qua phiếu nhập kiểm kê thừa, liên kết 2 chiều), phiếu nhập loại "Kiểm kê thừa", POS ghi `laHangTang`, kết ca ghi `CHENH_LECH_KET_CA`, ô "Ngưỡng giảm tay của thu ngân", Mẫu in lưu cho cả cửa hàng (`PUT /cau-hinh/mau-in`). Bất biến dữ liệu giả lập (`src/test/invariants.ts`) thêm đúng các quy tắc I-25.
- **Gate:** ✅ audit 0 lỗi (check_seed 0/25, verify_db 27/27); ✅ fixture web sinh lại từ seed v2, `npm run check` + `npm run e2e` đạt; ✅ test AI (163) đạt — AI chưa đọc DB mới; "export AI chạy trên DB mới" chuyển thành điều kiện của Phase 6 · S1.

### Phase 5 — Backend MVP theo hợp đồng (6–8 tuần)

Chủ dự án duyệt 16/11/2026: **6 sprint B1–B6**; mật khẩu: chủ cửa hàng tự đặt mật khẩu ban đầu bằng công cụ trên máy chủ, rồi đặt **mật khẩu tạm** cho nhân viên trong màn Người dùng (nhân viên bắt buộc đổi ở lần đăng nhập đầu); **POS offline làm trong Phase 5 (B6)**.

**Kiến trúc đã chọn (B1):** backend Node.js 26 + TypeScript (`backend/`, Fastify 5, driver `mongodb` 7) **chạy CHÍNH các handler + service của bản demo** (`frontend/src/nghiep-vu/handlers`, `frontend/src/nghiep-vu/services`) — một nguồn logic nghiệp vụ, một hợp đồng API. Phần thay được: bộ dữ liệu (`DataDriver`: bộ nhớ ↔ MongoDB, mỗi thao tác ghi = 1 transaction snapshot/majority), xác thực (header demo ↔ cookie phiên ký HMAC), nguồn đầu ra AI (fixture ↔ file `ai/outputs`), băm mật khẩu (demo ↔ argon2id). 300+ test nghiệp vụ của web vì vậy kiểm luôn logic của backend; test đối chiếu (cùng request qua bản demo và qua backend + MongoDB thật phải trả giống hệt) kiểm lớp chuyển BSON.
- Khác kế hoạch ban đầu: **không cần cờ `VITE_MOCK_MODULES`** — backend phục vụ mọi module ngay từ B1 (cùng handler); giao diện chọn cả khối bằng `VITE_USE_MOCK=false` (`npm run dev:backend`). Các sprint B2–B5 kiểm từng mảng trên MongoDB thật (test đối chiếu + test ghi đồng thời + hiệu năng) và làm phần chỉ backend có.

| Sprint | Nội dung | Trạng thái |
|---|---|---|
| **B1** | Nền tảng backend, đăng nhập/phân quyền, mật khẩu tạm, đọc danh mục hàng hóa | ✅ 16/11/2026 |
| **B2** | Kho: lô, FEFO, kiểm kho, xuất hủy, sổ kho trên MongoDB, đối soát kho | ✅ 16/11/2026 |
| **B3** | Mua hàng & đối tác: đặt hàng nhập, nhập hàng (giá vốn BQ), trả hàng nhập, NCC/KH, công nợ | ✅ 16/11/2026 |
| **B4** | POS: bán/trả hàng, `Idempotency-Key`, sổ quỹ, kết ca; **thay đọc cả collection Hoa_don/Tra_hang/So_quy trong giao dịch bằng truy vấn có điều kiện** | ✅ 17/11/2026 |
| **B5** | Khuyến mại, báo cáo, AI (đọc envelope + duyệt), thiết lập | ✅ 17/11/2026 |
| **B6** | POS offline (hàng đợi trên máy, đồng bộ lại), kịch bản Phụ lục C trên backend, đối soát ledger = tồn = lô | ✅ 17/11/2026 |

#### B1 — Nền tảng + đăng nhập/phân quyền + đọc hàng hóa — ✅ 16/11/2026
- [x] **Backend** `backend/`: `npm run dev|start` (cổng 3001, MongoDB `rsmart` bằng user `rsmart_app`), cấu hình không in bí mật (khóa ký phiên tự sinh vào `backend/.env.local`, chmod 600); `npm run check` = typecheck + format + test.
- [x] **Đăng nhập:** `POST /phien` (cookie `rsmart_phien` HttpOnly, SameSite=Lax, 12 giờ, ký HMAC; thông báo sai chung; sai 5 lần/15 phút theo tên + IP → tạm khóa 15 phút), `DELETE /phien`, `POST /tai-khoan/doi-mat-khau` (đổi xong mọi phiên cũ mất hiệu lực). Tài khoản khóa/chưa kích hoạt bị từ chối ở mọi request. Header demo bị backend xóa. Yêu cầu ghi khác nguồn → 403.
- [x] **Mật khẩu tạm:** `POST /nguoi-dung/:ma/mat-khau-tam` (quyền `NGUOI_DUNG_QUAN_LY`; kích hoạt tài khoản chờ; phiên cũ của nhân viên mất hiệu lực); đang dùng mật khẩu tạm → mọi API khác trả 403 `CAN_DOI_MAT_KHAU`. Mật khẩu: ≥ 8 ký tự, không chứa tên đăng nhập, không dễ đoán (luật dùng chung `frontend/src/domain/password.ts`).
- [x] **Công cụ máy chủ:** `npm run tai-khoan:dat-mat-khau` (chủ cửa hàng đặt mật khẩu ban đầu / cứu hộ; nhập ẩn 2 lần; không in mật khẩu, hash, chuỗi kết nối). **Máy chủ thử** `npm run thu`: backend + MongoDB tạm trong RAM nạp seed, 4 tài khoản thử — không đụng DB thật.
- [x] **Nhật ký:** đăng nhập, tạm khóa do dò mật khẩu, đặt mật khẩu tạm, đổi mật khẩu; mọi thao tác ghi lưu IP người thao tác (`Audit_log.diaChiIP`).
- [x] **Giao diện:** trang Đăng nhập, Đổi mật khẩu (bắt buộc khi dùng mật khẩu tạm), menu tài khoản (Đổi mật khẩu, Đăng xuất), nút "Đặt mật khẩu tạm" trong Thiết lập › Người dùng; hết phiên giữa chừng → về trang đăng nhập và quay lại đúng trang. Bản demo giữ nguyên (đổi vai trò, không đăng nhập).
- [x] **Kiểm chứng:** backend 58 test trên MongoDB thật (replica set tạm, validator + index thật): 33 ca đối chiếu demo ↔ backend giống hệt (hàng hóa, lô, thẻ kho, lịch sử giá, cấu hình, người dùng, lỗi), 14 ca đăng nhập/phiên, 7 ca ghi (kiểu BSON, hủy giao dịch khi lỗi, ghi đồng thời không trùng), 4 ca công cụ dòng lệnh. Web 334 test; e2e bản demo 20/20; **e2e với backend thật** (`npm run e2e:backend`, Chromium + proxy Vite + máy chủ thử) 1/1.
- **Giới hạn đã biết (để các sprint sau):** phiên không lưu ở máy chủ → đăng xuất xóa cookie ở trình duyệt nhưng cookie bị đánh cắp vẫn dùng được tới khi hết 12 giờ hoặc khi đổi mật khẩu/khóa tài khoản; bộ đếm tạm khóa đăng nhập nằm trong bộ nhớ (khởi động lại backend là mất — đủ cho 1 máy chủ); dữ liệu đọc theo cả collection (ổn ở quy mô 1 cửa hàng, tối ưu ở B4).
- **Chủ dự án duyệt báo cáo B1 (16/11, "tiếp tục công việc"):** bỏ cờ `VITE_MOCK_MODULES`; phiên 12 giờ, mật khẩu ≥ 8 ký tự; phiên không lưu ở máy chủ; bộ đếm tạm khóa trong bộ nhớ.
- **Chủ dự án cần làm:** bật MongoDB (`./database/local/rsmart-mongo.sh start`) → `cd backend && npm run tai-khoan:dat-mat-khau` (đặt mật khẩu cho `chu_cua_hang`) → `npm run dev` → `cd frontend && npm run dev:backend` → đăng nhập, đặt mật khẩu tạm cho nhân viên.

#### B2 — Kho trên MongoDB — ✅ 16/11/2026
- [x] **Lỗi chặn tìm thấy & sửa:** mọi thao tác cấp mã chứng từ (kho, nhập hàng, bán hàng…) trả 500 trên MongoDB vì bộ đếm `Bo_dem` dùng `_id` dạng chuỗi mà bộ ghi luôn ép thành ObjectId → bộ ghi lấy `_id` theo schema. B1 không bắt được vì các thao tác ghi thử ở B1 không cấp mã.
- [x] **Đối chiếu chuỗi ghi demo ↔ backend** (`backend/test/b2-kho.test.ts`): xuất hủy (hoàn thành ngay, phiếu tạm → sửa → hoàn thành, hủy), kiểm kho (còn dòng chưa đếm, cân bằng thiếu + thừa vượt số nhập → phiếu nhập kiểm kê thừa + lô mới), các lỗi (vượt tồn, sửa phiếu đã chốt, không có quyền, lô không thuộc hàng) → 26 phản hồi giống hệt; bất biến dữ liệu của web đúng trên MongoDB.
- [x] **Đồng thời** (`b2-dong-thoi.test.ts`, chạy lặp không chập chờn): hai người xuất cùng một lô vượt tồn → đúng một phiếu được ghi, không âm kho; cùng chốt một phiếu tạm → ghi sổ kho đúng một lần; 6 phiếu cùng lúc → mã phiếu và `thuTu` sổ kho liền mạch; kiểm kho chen giữa xuất hủy → kết quả đúng với một thứ tự tuần tự.
- [x] **Sổ kho đọc theo index:** thẻ kho của một mặt hàng chỉ đọc bút toán của mặt hàng đó (`find` theo `maCuaHang + maSKU`), không đọc cả `The_kho` đang lớn dần.
- [x] **Đối soát kho** `npm run doi-soat` (chỉ đọc, `--json` cho cron): lô = Σ sổ kho, Ton_kho = Σ lô = Σ sổ kho, tồn sau giao dịch lũy kế, bút toán đúng lô, bộ đếm không lùi; mã thoát 1 khi lệch. Seed: 1.000 lô · 696 mặt hàng · 1.000 bút toán, 0 chênh lệch.
- [x] **E2E bản demo chạy lại trên backend:** `e2e/ui1.spec.ts` (thêm hàng hóa, thiết lập giá, kiểm kho, kiểm kê thừa, xuất hủy hơn 100 lô hết hạn) 5/5 trên backend thật; máy chủ thử có lệnh khôi phục DB tạm cho e2e (chỉ máy chủ thử).
- [x] **Kiểm chứng:** backend 93 test; web 334 test; e2e bản demo (UI-1 + smoke) 10/10; e2e với backend 6/6. Thời gian một thao tác ghi kho trên máy dev ~75 ms; đọc danh sách hàng/lô ~40 ms.
- **Để sau:** báo cáo còn đọc cả `The_kho` (B5); nạp cả `Hoa_don`/`Tra_hang`/`So_quy` trong giao dịch bán (B4).

#### B3 — Mua hàng & đối tác trên MongoDB — ✅ 16/11/2026
Chủ dự án duyệt báo cáo B2 (16/11): thao tác kho xếp hàng tuần tự qua bộ đếm sổ kho; đối soát chỉ báo, không tự sửa; lệnh khôi phục chỉ ở máy chủ thử.
- [x] **Đối chiếu chuỗi ghi demo ↔ backend** (`backend/test/b3-mua-hang.test.ts`, 31 thao tác ghi + 27 lần đọc giống hệt): đặt hàng nhập (nháp → sửa + gửi, đơn đã gửi không sửa, hủy cần lý do), nhập hàng (nhận một phần đơn có HSD → lô mới, giá vốn BQ, công nợ; phiếu tạm theo thùng có chiết khấu dòng + phiếu + chi phí nhập; thiếu HSD; trả quá tổng; phiếu đã nhập kho không hủy được), kết thúc đơn, trả hàng nhập, trả nợ NCC (quá dư nợ / không còn nợ), NCC + điều kiện mua theo SKU, khách hàng (trùng SĐT), nhóm khách. Danh sách trạng thái từng bước được khẳng định trong test.
- [x] **Dữ liệu giống bản demo:** máy chủ thử và test đối chiếu nạp cùng 300 khách mô phỏng của web (`loadDemoCustomers`, không dùng cho DB thật).
- [x] **Đồng thời** (`b3-dong-thoi.test.ts`, chạy lặp ổn định): hai phiếu nhập cùng mặt hàng → tồn cộng đủ, giá vốn BQ đúng một thứ tự tuần tự (không mất cập nhật); hai phiếu cùng nhận một đơn → đơn HOAN_THANH, hàng chờ nhập về 0; hai lần trả nợ vượt dư nợ → một lần được ghi, một phiếu chi; hai phiếu trả hàng một lô → một phiếu; hai người thêm khách cùng SĐT → một khách.
- [x] **Bất biến mua hàng** (`assertPurchaseInvariants` của web: công nợ NCC = sổ công nợ, hàng chờ nhập, lô ↔ phiếu nhập, KH/KM) chạy trên MongoDB sau mọi chuỗi B2/B3.
- [x] **Đối soát mở rộng:** `npm run doi-soat` thêm phiếu nhập (số học, lô ↔ phiếu), công nợ NCC theo chứng từ, hàng chờ nhập theo đơn; seed khớp (26 phiếu nhập, 26 NCC).
- [x] **Hiệu năng:** danh sách NCC đọc lại 2 collection cho từng dòng (~290 ms trên MongoDB) → đọc một lần cho cả trang (17 ms). Test mới `hieu-nang.test.ts` đo **mọi API đọc** (lấy từ bộ sinh hợp đồng) — hiện tất cả < 100 ms trên seed, ngưỡng 200 ms. Ghi phiếu nhập ~100 ms.
- [x] **E2E bản demo chạy lại trên backend:** thêm `e2e/ui3.spec.ts` (nhập lô sữa có HSD + giá vốn BQ + công nợ; KM tự áp ở POS + chọn khách F4; màn NCC/KH/đặt hàng/sổ quỹ) → backend 9/9 (UI-1 5 + UI-3 3 + đăng nhập 1).
- [x] **Kiểm chứng:** backend 135 test; web 334 test; e2e demo UI-3 3/3.
- **Chờ quyết định:** DMC-20 — SĐT máy bàn 11 số (`02…`) bị từ chối ở NCC/cửa hàng/khách/nhân viên (luật 10 số ở cả schema) → [data-model-changes.md](docs/data-model-changes.md).

#### B4 — POS, trả hàng, sổ quỹ, kết ca trên MongoDB — ✅ 17/11/2026
Chủ dự án duyệt báo cáo B3 và DMC-20 theo đề xuất (17/11): SĐT máy bàn 11 số cho NCC / cửa hàng / nhân viên — đã áp (commit riêng, `rsmart-mongo.sh apply-schema` cho DB phát triển).
- [x] **Giao dịch chỉ nạp document liên quan** (`TxScope` trong `frontend/src/nghiep-vu/db.ts`; `phamVi*` trong `services/banHang.ts`, `soQuy.ts`): bán = hóa đơn cùng `idempotencyKey` + hóa đơn của khách (giới hạn lượt KM) + ca đang mở; hủy / trả = chính hóa đơn, phiếu trả, phiếu thu của nó; sổ quỹ chỉ ghi thêm; mua hàng chỉ ghi thêm sổ quỹ. Bản demo lọc **y hệt** MongoDB → 342 test web xác nhận phạm vi đủ cho nghiệp vụ. Màn hình đọc theo mã / ngày / khách dùng `find` (index) — chi tiết hóa đơn, ca, khách, sổ quỹ (tồn đầu kỳ cộng bằng aggregation `sum`), công nợ NCC, phiếu nhập.
- [x] **Đo với ~1 năm dữ liệu** (`backend/test/khoi-luong.test.ts`: 30.000 hóa đơn + 30.000 phiếu thu): **thanh toán 1.245 ms → 50 ms**, mở khách hàng 1.585 → 17 ms, hóa đơn theo mã 820 → 4 ms, ca hiện tại 704 → 3 ms; trả hàng 57 ms, hủy hóa đơn 52 ms, sổ quỹ trong ngày 29 ms. Ngưỡng của test: < 400 ms.
- [x] **Đối chiếu chuỗi ghi demo ↔ backend** (`b4-ban-hang.test.ts`, 28 thao tác ghi + 24 lần đọc giống hệt): chưa mở ca, mở ca, bán tiền mặt có khách (tiền thừa), gửi lại cùng `idempotencyKey`, bán theo thùng + giảm giá dòng + thanh toán tách, giá POS cũ, sai tổng tiền, bia chưa xác nhận tuổi, vượt tồn, trả hàng (gửi lại, quá số đã mua), hủy hóa đơn (đã có trả / không quyền / thiếu lý do / đã hủy), thu chi tay, kết ca lệch tiền.
- [x] **Đồng thời** (`b4-dong-thoi.test.ts`, chạy lặp ổn định): POS gửi lại một hóa đơn 4 lần cùng lúc → 1 hóa đơn, mọi phản hồi cùng mã (trùng khóa → giao dịch chạy lại một lần, thấy hóa đơn kia); hai quầy bán nốt hàng cuối → một hóa đơn; hai lần trả hết một dòng → một phiếu. **Lỗi tìm thấy & sửa:** hủy hóa đơn đúng lúc đang trả hàng của nó → cả hai cùng thành công (hoàn tiền hai lần) vì hai giao dịch ghi khác document; nay cả hai tăng bộ đếm dùng chung `Bo_dem._id = DC_HOA_DON` (tạo khi cần, như bộ đếm lô) → luôn xếp hàng tuần tự (`serialize` trong `services/core.ts`).
- [x] **Kết ca lệch tiền: người duyệt nhập mật khẩu của chính họ tại quầy** (plan 2.10 hẹn Phase 5): `KetCaBody.matKhauNguoiDuyet`; sai 5 lần / 15 phút → tạm khóa xác thực người duyệt đó (429); người có quyền duyệt tự kết ca của mình không cần nhập lại; bản demo không có mật khẩu → bỏ qua. Giao diện: ô "Mật khẩu người duyệt" khi chạy với máy chủ (FB-22). Test `b4-ket-ca.test.ts` + e2e `e2e-backend/ket-ca.spec.ts`.
- [x] **E2E:** thêm `e2e/ui2.spec.ts` (POS trọn vẹn, bia) chạy lại trên backend → backend 12/12. E2E bản demo cố định "hôm nay" 13/11/2026 (đồng hồ trình duyệt — trước đây chạy theo ngày thật nên từ 17/11 lô cận hạn trong bộ AI cố định hết hạn, 2 bài lỗi ở cả commit cũ) → 20/20.
- [x] **Kiểm chứng:** backend 176 test; web 342 test; e2e demo 20/20; e2e backend 12/12.
- **Giới hạn còn lại:** danh sách hóa đơn chọn "Tất cả" (không lọc ngày) vẫn đọc mọi hóa đơn; khách hàng, lô, hàng hóa nạp đầy đủ trong giao dịch (theo danh mục — lớn chậm); hóa đơn chỉ chuyển khoản ghi đúng lúc ca đang kết có thể vào ca vừa kết (tiền mặt không ảnh hưởng). Báo cáo còn đọc cả collection (B5).

#### B5 — Khuyến mại, báo cáo, AI, thiết lập trên MongoDB — ✅ 17/11/2026
Chủ dự án duyệt báo cáo B4 (17/11, "tiếp tục lộ trình"): mật khẩu người duyệt kết ca = mật khẩu đăng nhập, khóa 5 lần / 15 phút; hủy ↔ trả xếp hàng tuần tự.
- [x] **Báo cáo theo khoảng ngày:** chỉ nạp hóa đơn / phiếu trả / sổ quỹ trong khoảng báo cáo (+ hóa đơn gốc của phiếu trả); doanh thu 30 ngày của Tổng quan và **xuất nhập tồn cộng theo nhóm ở MongoDB** (`groupSum` — aggregation, Decimal128 chính xác; bản demo cộng chuỗi thập phân, cùng hàm). Đo với 30.000 hóa đơn: Tổng quan 1.469 → 144 ms, Cuối ngày 1.372 → 31 ms, Bán hàng / Hàng hóa 30 ngày ~1.250 → ~200 ms, Xuất nhập tồn từ ngày khởi tạo 1.359 → 57 ms, Hạn sử dụng 1.315 → 32 ms.
- [x] **Đối chiếu chuỗi ghi demo ↔ backend** (`b5-km-ai-thiet-lap.test.ts`, 29 thao tác ghi + 38 lần đọc giống hệt, có bộ đầu ra AI cố định 12/11): KM (xem trước, tạo & kích hoạt, POS tự áp, POS tính thiếu KM → 409, không sửa khi đã dùng, tạm dừng, vi phạm sàn biên ở bia), duyệt AI-04 → đơn nháp theo NCC, từ chối cần lý do, AI-03 → KM nháp theo lô (vượt trần an toàn, đã xử lý), thiết lập (cửa hàng, quy tắc kinh doanh dưới sàn, người dùng thêm / trùng / khóa), báo cáo (13 biến thể khoảng ngày, nhóm, lọc nhóm hàng).
- [x] **Lỗi tìm thấy & sửa:** (1) **duyệt đề xuất AI trả 500 trên MongoDB** — mã hành động nhật ký `DUYET_DE_XUAT_AI04` có chữ số, schema `Audit_log` không cho → đổi `DUYET_DE_XUAT_NHAP_HANG` / `…_GIAM_GIA`, `TU_CHOI_DE_XUAT_…`; (2) **phản hồi AI không khớp lại lần chạy** khi đọc từ MongoDB (envelope ghi `…19.418385+00:00`, MongoDB lưu Date mili giây) → đề xuất đã duyệt có thể bị duyệt lại → so sánh / lưu theo dạng chuẩn ISO (`canonicalRun`).
- [x] **Chặn hệ thống loại lỗi trên:** bộ test của web giờ kiểm **mọi document bản demo ghi** theo đúng `$jsonSchema` của MongoDB (`frontend/src/test/schemaValidator.ts`, bọc bộ nhớ trong `test/setup.ts`) — 344 test đều qua.
- [x] **E2E:** thêm `e2e/ui4.spec.ts` chạy lại trên backend (máy chủ thử đọc bộ AI cố định `RSMART_THU_AI=frozen`, "hôm nay" 13/11 như bản demo) → backend 16/16; bản demo 20/20.
- [x] **Kiểm chứng:** backend 216 test; web 344 test; e2e demo 20/20; e2e backend 16/16.
- **Giới hạn:** báo cáo Bán hàng / Hàng hóa vẫn nạp hóa đơn trong khoảng (tỷ lệ với độ dài khoảng: ~200 ms / 30 ngày với ~250 hóa đơn/ngày, khoảng 1 năm ~2–3 s) — cộng nhóm cả giá vốn theo dòng để sau nếu cần.

#### B6 — Phụ lục C trên backend, đối soát, POS offline — ✅ 17/11/2026
Chủ dự án duyệt báo cáo B5 (17/11, "tiếp tục"); chốt phạm vi POS offline (17/11): **1 máy, tối đa 1 ca**; thanh toán **tiền mặt + thẻ / chuyển khoản** (thu ngân tự xác nhận đã nhận tiền); **giá & KM theo lúc bán**; **thiếu tồn khi gửi → tự ghi kiểm kê thừa**.
- [x] **Phụ lục C chạy trên backend thật** (`e2e/demo-mot-ngay.spec.ts`, 11 bước, số liệu các màn hình khớp nhau): đổi vai trò = đăng nhập tài khoản (`e2e/batDau.ts › doiNguoiDung`), mã hóa đơn đọc từ phản hồi API.
- [x] **Đối soát mở rộng** (`npm run doi-soat`): thêm bán hàng — số học hóa đơn / phiếu trả, hóa đơn ↔ phiếu thu, phiếu trả ↔ phiếu chi, tiền mặt trong ca, chênh lệch kết ca ↔ phiếu chênh lệch, chi tiêu khách, lượt dùng KM (đọc bằng con trỏ + aggregation).
- [x] **Máy chủ nhận hóa đơn bán offline** (`HoaDonBody.banOffline` + `thoiDiemBan`, cùng `POST /hoa-don`, dịch vụ dùng chung): thời điểm bán phải trong ca đang mở (lệch đồng hồ ≤ 5 phút), không ở tương lai, không quá 24 giờ (400 `THOI_DIEM_BAN_KHONG_HOP_LE`); giá kiểm theo `Lich_su_gia` **tại lúc bán** (giá đổi sau lúc bán vẫn nhận; khác → 409 `GIA_KHONG_KHOP_LUC_BAN` kèm giá đúng), KM / HSD / ngày nghiệp vụ / sổ quỹ / sổ kho theo lúc bán; thiếu tồn → **tự lập phiếu kiểm kho cân bằng** cộng phần thiếu vào lô HSD xa nhất còn dùng được (vượt số đã nhập → phiếu nhập kiểm kê thừa, DMC-02) rồi ghi hóa đơn, phản hồi kèm lưu ý "cần kiểm kho thực tế"; không còn lô nào còn hạn → 409. Hóa đơn mang `banOffline = true` (field có sẵn trong schema), nhật ký `GHI_HOA_DON_OFFLINE`; gửi lại cùng `idempotencyKey` → hóa đơn cũ. Giao dịch thêm phạm vi lịch sử giá theo SKU, phiếu kiểm kho / phiếu nhập chỉ ghi thêm.
- [x] **POS khi mất mạng** (`frontend/src/pages/pos/offline.ts`, `useOffline.ts`, `OfflinePanel.tsx`): lỗi mạng khi thanh toán (hoặc trình duyệt báo mất mạng) → hóa đơn vào **hàng đợi trên máy** (theo người dùng, lưu localStorage — tải lại trang khi có mạng không mất), mã tạm `TAM0001…`, in **hóa đơn tạm** ghi rõ "bán khi mất mạng"; banner trạng thái + danh sách "Hóa đơn offline" (chờ gửi / cần xử lý kèm lý do → Gửi lại / Bỏ; đối chiếu mã tạm ↔ mã HD); **tự gửi** khi có mạng lại / mỗi 15 giây, lần lượt theo thứ tự bán (lỗi mạng → dừng; hết phiên → dừng, đăng nhập lại gửi tiếp; lỗi nghiệp vụ → cần xử lý); tìm hàng / quét mã trên **danh mục tải về máy** (tải khi mở POS, làm mới 5 phút, không lưu giá vốn; cùng hàm khớp với máy chủ `sanPhamSearchText`); chọn khách bị khóa khi mất mạng; **kết ca bị chặn** khi còn hóa đơn offline; cảnh báo hóa đơn chưa gửi ≥ 8 giờ hoặc > 300 hóa đơn, hoặc không lưu được xuống máy. Danh sách hóa đơn gắn nhãn **Offline** (FB-23).
- [x] **E2E** `e2e-backend/ban-offline.spec.ts` (Chromium tắt mạng thật): bán 2 hóa đơn offline trong lúc "máy khác" bán gần hết hàng → có mạng: hóa đơn 1 ghi được kèm phiếu kiểm kho tự động, hóa đơn 2 (chỉ còn lô hết hạn) cần xử lý → kết ca bị chặn → Bỏ → danh sách hóa đơn có nhãn Offline. E2E chế độ backend đặt đồng hồ trình duyệt theo giờ của máy chủ thử (trước đây cố định 08:00 trong khi máy chủ chạy giờ thật).
- [x] **Kiểm chứng:** backend 228 test (thêm song sinh bán offline `b6-offline.test.ts` + bất biến + đối soát); web 355 test (bán offline qua API, hàng đợi, tìm hàng trên máy khớp máy chủ, giao diện POS mất mạng); e2e demo 20/20; e2e backend 18/18.
- **Giới hạn đã biết:** ~~chưa có Service Worker → tải lại trang khi đang mất mạng không mở được POS~~ (đã làm 18/11 — xem "POS tải lại trang khi mất mạng" bên dưới); hàng đợi nằm trong trình duyệt của máy đó (xóa dữ liệu trình duyệt khi còn hóa đơn chưa gửi = mất hóa đơn → banner luôn hiện số hóa đơn chưa gửi); KM theo lô cận hạn (AI-03) với hàng vừa thêm khi mất mạng không tính trước được → máy chủ có thể báo lệch tổng → cần xử lý. Phiếu kiểm kho tự động ghi theo lúc gửi, hóa đơn theo lúc bán → hóa đơn thiếu tồn gửi sang ngày hôm sau thì báo cáo xuất nhập tồn của riêng ngày bán thấy xuất vượt tồn phần thiếu (sổ kho, tồn, đối soát vẫn đúng).

- Bắt buộc từ đầu (CLAUDE.md §3, §8): transaction Mongo cho bán/nhập/hủy, `Idempotency-Key` cho POS, ledger `The_kho`, ngày theo giờ VN, tiền VND nguyên.
- **Chủ dự án duyệt báo cáo B6 (17/11, "tiếp tục công việc"):** hàng đợi offline lưu localStorage; hóa đơn cần xử lý chỉ Gửi lại / Bỏ (thu ngân được Bỏ — tiền thành chênh lệch kết ca cần quản lý duyệt); kiểm kê tự động vào lô HSD xa nhất còn dùng được; danh mục trên máy làm mới 5 phút, không lưu giá vốn; đồng hồ trình duyệt e2e backend theo giờ máy chủ thử.
- **Gate Phase 5 — ĐẠT 17/11/2026:** (1) các module P0 chạy trên backend thật — mọi màn hình dùng chung handler/service, test song sinh B1–B6 (demo ↔ MongoDB giống hệt), e2e UI-1…UI-4 chạy lại trên backend; (2) kịch bản Phụ lục C chạy trên backend thật (e2e 11 bước); (3) đối soát ledger = tồn = lô (+ mua hàng, bán hàng, sổ quỹ) 0 chênh lệch sau mọi chuỗi test và trên seed. Việc còn của chủ dự án trước khi bán thật: đặt mật khẩu `chu_cua_hang`, `apply-schema` cho DB phát triển, test người dùng 3.3.

### Phase 6 — AI (song song từ Phase 4)
Thực hiện các sprint S1–S6 trong **CLAUDE.md §14**. Cột mốc: AI Center trên web chuyển từ đọc file mô phỏng sang output chạy trên DB đã chuẩn hóa.

#### S1 — Sửa lỗi chặn + nối AI vào DB `rsmart` — ✅ 16/11/2026
Chủ dự án chốt 15/11: nối AI vào DB mới (mục 4.3 cũ) làm trong S1; **luật nghiêm F-04 kể cả khi demo** (không dời ngày lịch sử mô phỏng).
- [x] **AI đọc DB `rsmart` chỉ đọc** (F-13): `ai/src/rsmart_data.py` — pymongo 4.19, tài khoản `rsmart_ai`; khi kết nối kiểm quyền, có quyền ghi → từ chối (đã thử bằng tài khoản admin: bị chặn). Nguồn `auto` (MongoDB → cache), `seed` cho test. `rsmart_adapter.py` chuyển sang dạng engine (mã mới, ngày VN, KM bung nhóm lá). Quy tắc giảm giá đọc `Cau_hinh`.
- [x] **F-02:** HSD còn lại khi nhận đo từ lô (495 SKU đo trực tiếp, 21 theo median nhóm, 1 theo cấu hình, 179 không theo dõi HSD, **0 hàng dễ hỏng rơi về mặc định**); lead time đo được (≥ 3 lần nhập) → `NCC_San_pham` → nhóm cấp 1; cấu hình theo mã nhóm thật (`category_config.py`).
- [x] **F-03:** AI-01 **v3** huấn luyện theo mã rsmart (673 mã; 23 mã cold-start), bảng mã lưu trong artifact; v2 vào `ai/models/archive/`. Holdout 8/2026: WAPE 68,40% (MA14 71,09% → **chưa đạt** ngưỡng 0,95 × baseline mạnh nhất; dữ liệu mô phỏng).
- [x] **F-04 (luật nghiêm):** dữ liệu bán cũ > 2 ngày → AI-02/03/04 trả "Thiếu dữ liệu" kèm lý do; hết hàng vẫn báo từ tồn kho. Hiện tại (dữ liệu tới 31/08): AI-02 123 hết hàng + 573 thiếu dữ liệu, AI-03/AI-04 0 đề xuất. Pipeline dữ liệu bán thật: S2.
- [x] **F-07 (một phần):** AI-05 dùng chung quy tắc với AI-03 (test trần 30% / 40%). **F-11:** báo cáo AI-01 sinh số từ code. **F-14:** ngày VN trong mọi bộ đọc. **F-15 (một phần):** pipeline Favorita → `ai/legacy/`.
- [x] **Gate:** export AI chạy được trên DB mới (`export_ai_outputs.py --source mongo` → ok, nguồn `RSMART_MONGO:rsmart`); 178 test AI + 5 test legacy; envelope v1.1.
- [x] **Giao diện:** `npm run dev` hiện đầu ra AI thật (trống đề xuất kèm hướng dẫn xem cảnh báo); trạng thái AI-04 "Thiếu dữ liệu" không duyệt được; test/e2e dùng bộ đầu ra cố định 12/11 (`frontend/scripts/ai-frozen/`) để kiểm luồng duyệt. Kịch bản Phụ lục C bước 2 và 7 cần đề xuất AI → trước khi có hóa đơn thật chỉ demo được bằng `RSMART_AI_FIXTURES=frozen npm run dev`.
- **Chủ dự án cần làm:** đổi mật khẩu user `retailsmart_ai` ở hệ thống cũ (mật khẩu đã lộ trong `ai.zip`, F-15).

#### S2 — Lịch sử bán từ hóa đơn thật — ✅ 17/11/2026
Chủ dự án duyệt báo cáo B6 (17/11, "tiếp tục công việc") và chốt cho S2: (1) có hóa đơn thật → dùng làm lịch sử, mỗi mặt hàng cần **≥ 28 ngày**; (2) AI-05: KM thiếu hóa đơn thật → "Thiếu số liệu nền", **bỏ hẳn doanh số mô phỏng**; (3) nhập dữ liệu KiotViet: **chưa có — để sau**. Sau khi chạy thử thấy mô hình dự báo thấp hàng bán chạy, chủ dự án chốt thêm (4): **dự báo chính = baseline MA14**, mô hình chạy song song, chỉ thay khi thắng ≥ 8 tuần dữ liệu thật.
- [x] **Bộ đọc AI** thêm `Hoa_don`, `Tra_hang` (không mã khách / nhân viên, chỉ 400 ngày gần nhất theo `ngayNghiepVu`), `Su_kien_het_hang`, `Lich_su_gia`.
- [x] **Lịch sử bán** `ai/src/rsmart_sales_history.py` (CLAUDE.md §12 AI-01.1): hóa đơn hoàn thành theo đơn vị cơ bản, ngày nghiệp vụ VN, trả hàng ≤ 7 ngày trừ vào ngày bán gốc (phiếu sau ngày dữ liệu cuối không dùng), ngày dữ liệu cuối = min(hóa đơn cuối, ngày đánh giá − 1), "chưa mở bán" (trước lô còn hạn đầu tiên / lần bán đầu) ≠ "không bán được" (0), **ngày bị kiểm duyệt** khi hết hàng ≥ 2 giờ trong ngày VN, giá theo lịch sử giá.
- [x] **AI-01 trên hóa đơn:** dự báo chính = trung bình 14 ngày bỏ ngày hết hàng (< 7 ngày còn hàng → 28 ngày) cho mọi mặt hàng đủ 28 ngày (cả mã mô hình chưa biết); LightGBM v3 = `modelExpectedUnits` + thống kê lệch `summary.shadowModel`; mặt hàng < 28 ngày → `insufficientHistoryDays`, hết hàng suốt 28 ngày → `censoredHistorySkus`; AI-02/03/04 trả "Thiếu dữ liệu" kèm lý do. Envelope v1.2; `isSynthetic` theo đầu vào thật (AI-01 trên hóa đơn = false; AI-02/03/04/05 vẫn true khi DB còn lô mô phỏng).
- [x] **AI-05 trên hóa đơn** (`promotion_analytics/real_sales_provider.py`): KM thiếu 14 ngày hóa đơn trước KM → `INSUFFICIENT_BASELINE`, KM chưa kết thúc → `NOT_EVALUABLE`; bỏ kịch bản giả định / kiểm thử biên khỏi bản chạy; báo cáo markdown sinh từ kết quả (bỏ văn bản gõ sẵn — INV-13).
- [x] **Bộ hóa đơn mẫu 35 ngày** sinh qua đúng API POS (`frontend/src/test/aiHoaDonMau.ts`, `npm run fixtures:ai-hoa-don`; test web báo khi file lệch nghiệp vụ): bán theo nhu cầu, 1 hóa đơn hủy, trả hàng sau 2 và 10 ngày, bán theo thùng, hóa đơn qua nửa đêm VN, đổi giá, KM, bán offline, 2 đợt hết hàng, mặt hàng mở bán giữa kỳ. Phát hiện khi làm: kịch bản lùi về tháng 10 cấp trùng mã lô `LH202610_…` của seed (bộ đếm seed chỉ có tháng 11) — chỉ xảy ra khi lùi ngày, vận hành thật không gặp.
- [x] **Web:** màn Dự báo + tab AI của hàng hóa vẽ lịch sử 28 ngày từ hóa đơn khi AI-01 chạy trên hóa đơn (nhãn "Đã bán (hóa đơn)", phương pháp "trung bình 14 ngày", cột "Mô hình AI (so sánh)"); thêm nhãn tiếng Việt cho mọi trạng thái AI-05 / an toàn tài chính.
- [x] **Kiểm chứng:** AI 201 test (+23: lịch sử bán, quy tắc kiểm duyệt / trả hàng / mở bán, AI-01 baseline + mô hình song song, chuỗi AI-01 → AI-05 trên hóa đơn mẫu) + 5 legacy; web 358 test; backend 228 test. Trên hóa đơn mẫu: KM "giảm 10% trà xanh" được đánh giá từ hóa đơn (uplift +62%), 34 KM cũ "thiếu số liệu nền".
- **Chủ dự án duyệt báo cáo S2 (17/11, "tiếp tục công việc"):** ngưỡng kiểm duyệt 2 giờ; quà tặng tính vào lượng bán; MA14 phẳng (thứ / lễ / KM ở S3), < 7 ngày còn hàng → 28 ngày; KM nháp bỏ qua; AI-02…05 gắn nhãn mô phỏng khi DB còn lô mô phỏng.
- **Còn lại / chủ dự án:** cửa hàng bán thật để có hóa đơn; nhập KiotViet khi có dữ liệu; dữ liệu thời tiết sau 25/10/2026 chưa có (chỉ ảnh hưởng mô hình chạy song song); dự báo theo thứ / lễ / KM tương lai và dự báo xác suất là S3.

#### S3 — Dự báo xác suất, 21 ngày, bảng điểm phương pháp — ✅ 17/11/2026
Chủ dự án duyệt báo cáo S2 (17/11, "tiếp tục công việc") và chốt phạm vi S3: (1) mô hình v4 **bỏ mã hàng khỏi đặc trưng**; (2) khi một phương pháp thắng trung bình 14 ngày đủ 8 tuần trên hóa đơn thật → **chỉ báo, quản lý bật mới dùng**; (3) dự báo thời tiết: **để sau**.
- [x] **Âm lịch Việt Nam** `ai/src/vn_lunar.py` (Hồ Ngọc Đức, UTC+7; kiểm Tết 1985 / 2007 khác lịch Trung Quốc, Trung thu, tháng nhuận): ngày / tháng âm, mùng 1 – rằm, số ngày tới Tết; tuần lương.
- [x] **Đặc trưng v4** (21 bước, không mã hàng, nhóm cấp 1, tỷ lệ giá / 28 ngày; độ trễ cùng thứ y(T + h − 7·⌈h/7⌉) luôn ≤ T; KM đã lên lịch — chỉ KM tạo ≤ gốc T); `verify_leakage_immunity` kiểm đủ 21 bước, cả giá.
- [x] **Mô hình v4** `lgb_retailsmart_sku_21d_v4.joblib` (v3 → `models/archive/`, INV-12): Optuna 12 lượt + dừng sớm (145 cây, ~2 phút trên máy 8 GB). Báo cáo `ai/reports/AI_FINAL_04_lightgbm_v4_21d_report.md` sinh từ code: holdout 7 ngày WAPE nhanh+vừa 65,63% (MA14 67,86%, MA14 × hệ số thứ 67,08% → tỷ lệ 0,978, **chưa đạt** 0,95), lệch −1,62%, độ phủ P90 0,902; 21 ngày ổn định (65,7 → 66,0%); trên 35 ngày hóa đơn mẫu tỷ lệ dự báo / thực tế trung vị 0,96 (v3: nước khoáng 0,18). Tất cả trên dữ liệu mô phỏng.
- [x] **Phương pháp + khoảng dự báo** `forecast_methods.py`: trung bình 14 ngày, × hệ số thứ, TSB, LightGBM v4, LightGBM + TSB cho hàng gián đoạn; phân loại Syntetos–Boylan; P50/P90/P95 split-conformal theo mức dự báo × khoảng ngày cho MỌI phương pháp.
- [x] **Bảng điểm trên hóa đơn** `forecast_scoreboard.py`: mỗi tuần đã qua dự báo lại bằng từng phương pháp (chỉ dữ liệu trước tuần đó), WAPE nhóm nhanh + vừa, lệch, độ phủ P90; "đạt điều kiện" theo gate §16.3 (≥ 8 tuần, ≤ 0,95 × trung bình 14 ngày, |lệch| ≤ 5%, P90 0,85–0,95). Đủ 4 tuần → hiệu chỉnh khoảng dự báo từ phần dư thật (từng ô đủ mẫu, ô khác giữ bảng mô phỏng).
- [x] **AI-01** dự báo 21 ngày + P50/P90/P95 + nhóm cầu; hóa đơn thật → phương pháp quản lý bật (mặc định trung bình 14 ngày), LightGBM luôn ghi kèm; envelope v1.3. AI-04 không còn lặp mẫu hình tuần cho ngày 8–21.
- [x] **DMC-22** `Cau_hinh.ai.phuongPhapDuBao / ngayDoiPhuongPhap / nguoiDoiPhuongPhap` (tùy chọn) + `PUT /cau-hinh/phuong-phap-du-bao` (quyền duyệt AI; máy chủ kiểm bảng điểm AI-01 mới nhất; nhật ký); Thiết lập › Quy tắc kinh doanh có ô chọn phương pháp (phương pháp chưa đạt bị khóa); màn Dự báo AI-01 có bảng điểm và mức P90 (FB-24).
- [x] **Kiểm chứng:** AI 217 test (+16: âm lịch, đặc trưng v4, phương pháp, khoảng dự báo, bảng điểm, phương pháp quản lý bật, KM tạo sau gốc không được dùng) + 5 legacy; web 362 test; backend 230 test (song sinh đổi phương pháp trên MongoDB); e2e UI-4 demo 4/4, backend 4/4.
- **Chủ dự án duyệt báo cáo S3 (17/11, "tiếp tục công việc"):** Optuna 12 lượt; tầng conformal 0,5 / 2 / 5 × 3 khoảng ngày; hiệu chỉnh khoảng từ hóa đơn khi ≥ 4 tuần; nhóm nhanh + vừa = MA28 ≥ 0,6; bảng điểm tối đa 26 tuần; nhãn mô phỏng khi phương pháp chính là mô hình; quyền đổi phương pháp = duyệt AI.
- **Còn lại:** AI-02 / AI-04 dùng P90 / P95 (S4); độ sâu KM, dự báo thời tiết (để sau); mô hình vẫn chưa qua gate trên dữ liệu mô phỏng — trên hóa đơn thật bảng điểm sẽ quyết định.

#### S4 — Tồn kho & nhập hàng theo phân phối dự báo — ✅ 17/11/2026
Chủ dự án duyệt báo cáo S3 (17/11, "tiếp tục công việc") và chốt phạm vi S4: (1) mức phục vụ **theo nhóm ABC-XYZ** (A-X 98% … C-Z 90%, cấu hình được, chưa kiểm chứng); (2) **không giới hạn ngân sách** — AI xếp hạng theo rủi ro × biên, tổng theo NCC, quản lý bỏ bớt dòng; (3) hàng tươi thừa **không thu hồi — coi như hủy** (newsvendor s = 0); (4) hoãn cảnh báo theo người dùng: **để sau**.
- [x] **Phân phối nhu cầu cộng dồn** `ai/src/demand_distribution.py`: σ ngày từ P50/P90 của AI-01 (không có → Poisson), tổng N ngày theo gamma — phân vị, xác suất cầu vượt tồn, thiếu hàng kỳ vọng.
- [x] **AI-02 theo xác suất:** STOCKOUT_RISK khi P(hết hàng trong max(lead time, 3) ngày) ≥ 30%, LOW_STOCK khi P(hết trong cửa sổ đó + 7 ngày) ≥ 30%; vị thế = tồn khả dụng + hàng chờ nhập về trong cửa sổ − hết hạn dự kiến (FEFO). Không có khoảng dự báo → quy tắc theo trung bình như cũ. Cảnh báo phụ (không loại trừ mức chính): **NEAR_EXPIRY** (lô 1–7 ngày, nối AI-03), **DEAD_STOCK** (còn tồn, không bán 30 ngày — chỉ từ hóa đơn thật), **LEDGER_MISMATCH**.
- [x] **Hàng chờ nhập có ngày** `catalog_facts.pending_receipts`: dòng `Dat_hang_nhap` đã gửi / nhận một phần, còn lại = đặt − đã nhận, về đúng `ngayDuKienGiao` (trễ hạn → hôm nay; đơn không ghi ngày → ngày đặt + lead time). AI-02 trước đây bỏ qua, AI-04 coi mọi hàng chờ về hôm nay.
- [x] **AI-04 nhập tới mức theo phân vị:** S = Q_α(nhu cầu LT + R) + hết hạn dự kiến, Q = S − (tồn khả dụng + hàng chờ nhập về trong kỳ); trần hạn dùng: tồn khi hàng về ≤ d × HSD còn lại × 0,75. **Hàng tươi** (HSD còn lại khi nhận ≤ LT + R): newsvendor CR = (giá bán − giá vốn) / giá bán. **R:** 7 ngày; hàng HSD còn lại < 7 ngày mà NCC chưa khai lịch giao → đặt mỗi ngày (`FRESH_REVIEW_PERIOD_DAYS` — giả định mới, chờ chủ dự án duyệt); có `lichGiao` → hàng về ngày giao đầu tiên ≥ hôm nay + LT, R = khoảng tới lần giao sau. Ưu tiên: URGENT khi P(hết trước khi hàng về) ≥ 30%; trong cùng mức xếp theo **lãi gộp có thể mất nếu không nhập** (thiếu kỳ vọng × biên).
- [x] **ABC-XYZ** `replenishment/abc_xyz.py`: theo hóa đơn thật 13 tuần (cửa hàng ≥ 28 ngày hóa đơn; mặt hàng < 28 ngày → mức mặc định 95%), chưa đủ → theo dự báo AI-01 (doanh thu dự báo, CV tuần từ khoảng dự báo). Không dùng trực tiếp doanh số mô phỏng.
- [x] **Điều kiện mua NCC (F-09):** NCC = NCC chính trong `NCC_San_pham` (còn hợp tác) → NCC lô gần nhất; MOQ, quy cách (`quyCachDongGoi`, hoặc hệ số đơn vị nhập > 1), lịch giao lấy từ `NCC_San_pham`; số lượng theo đơn vị nhập. DB hiện chưa có MOQ / quy cách / lịch giao (null cả 909 dòng) → đặt lẻ theo đơn vị cơ bản, envelope ghi rõ "quy cách biết 0/696".
- [x] **Mô phỏng chính sách** `replenishment/policy_simulation.py` → `ai/reports/AI04_POLICY_SIMULATION.md` (+ JSON, sinh từ code, INV-13), 26 tuần gần nhất, cùng dự báo trung bình 14 ngày cho hai chính sách, có bảng độ nhạy theo bảng α. Trên **dữ liệu mô phỏng**: đáp ứng 83,14% → 95,40%; nhóm A 82,58% → 95,90% (A trừ hàng HSD < 7 ngày: 92,70% → 98,09%); lãi gộp trừ hủy +325 triệu / 26 tuần; nhưng giá trị hủy 57,7 → 134,2 triệu và tồn bình quân 242 → 395 triệu → **gate §16.3 AI-04 CHƯA ĐẠT** (chính sách cũ thiếu hàng nên hủy / tồn thấp). Hạ bảng α 3–8 điểm giảm tồn nhưng giảm lãi và vẫn chưa đạt — giữ bảng đã chốt (lãi cao nhất).
- [x] **Envelope v1.4** (`ai_output_contract.py`): AI-02 record + `riskMethod, protectionDays, stockoutProbability(Cycle), secondaryAlerts[]`, summary `byRiskMethod, bySecondaryAlert, riskPolicy`; AI-04 record + `policy, abcXyz(Source), serviceLevel, criticalRatio, reviewPeriodDays, demandQuantile, expectedExpiryInWindow, stockoutProbabilityBeforeArrival, expectedShortageUnits, priorityScoreVnd, packSize, moq, purchaseUnit, purchaseQty…`, summary `byPolicy, byAbcXyz, byNcc, serviceLevelByClass, policySimulation`.
- [x] **Giao diện (FB-25):** Cảnh báo tồn kho — cột "Khả năng hết hàng" (cửa sổ + chu kỳ), nhãn cảnh báo phụ, lọc "Cảnh báo phụ" kèm số đếm. Đề xuất nhập — cột "Nhóm · mức phục vụ" (AX 98% / hàng tươi tỷ lệ 30%, giải thích chính sách), "Hết trước khi về", số theo đơn vị nhập, "mất lãi ~" và "Lãi có thể mất" theo NCC (chỉ người xem được giá vốn); NCC xếp theo mức ưu tiên rồi lãi có thể mất. Envelope cũ vẫn đọc được (mặc định theo trung bình / số ngày tồn an toàn).
- [x] **Kiểm chứng:** AI 258 test (+41: phân phối, AI-02 xác suất + cảnh báo phụ, hàng chờ nhập có ngày, AI-04 phân vị / newsvendor / lịch giao / MOQ / quy cách / ABC-XYZ, mô phỏng không rò rỉ tương lai, chuỗi xuất trên hóa đơn mẫu) + 5 legacy; web 368 test (+6); backend 230 test; e2e UI-4 + Phụ lục C demo 5/5.
- **Chủ dự án duyệt báo cáo S4 (17/11, "tiếp tục"):** hàng HSD còn lại < 7 ngày không có lịch giao → đặt mỗi ngày; cửa sổ bảo vệ AI-02 ≥ 3 ngày; ngưỡng 30% cho nguy cơ hết hàng / tồn thấp / nhập gấp; mức 95% cho hàng chưa phân loại; quy cách = hệ số đơn vị nhập khi NCC chưa ghi; đơn quá ngày giao coi như về hôm nay; giữ bảng α đã chốt. Gate AI-04 chạy lại trên hóa đơn thật.
- **Còn lại / chủ dự án:** nhập MOQ / quy cách / lịch giao thật ở Đối tác › điều kiện mua; gate AI-04 cần chạy lại mô phỏng trên hóa đơn thật (≥ 301 ngày) hoặc chủ dự án quyết cách so sánh; hoãn cảnh báo theo người dùng, PO nháp gộp tự động theo lịch giao (để sau).

#### S5 — Giá & khuyến mại — ✅ 18/11/2026
Chủ dự án duyệt báo cáo S4 (17/11, "tiếp tục") và chốt phạm vi S5: (1) độ co giãn khi chưa có hóa đơn thật = **số tham khảo theo nhóm hàng** (cấu hình, nhãn chưa kiểm chứng), có hóa đơn đủ ngày giảm giá thì học từ số thật và co dần về số đo; (2) AI-03 mở rộng **tồn chậm / tồn đọng** và **giờ vàng cuối ngày** (từ 20:00, quản lý sửa trong KM nháp); (3) **không bán dưới giá vốn** — luôn giữ biên ≥ 5%, AI chỉ báo dự kiến hủy.
- [x] **F-16:** AI-03 làm tròn giá bằng số nguyên (VND × bps), 0,5 lên — trùng `frontend/src/domain/pricing.ts` ở cả 15 ca (gồm 2 điểm giữa 21.300đ / 11.100đ).
- [x] **Độ co giãn** `pricing/elasticity.py`: số tham khảo theo 13 nhóm cấp 1 (`ELASTICITY_PRIOR_BY_CATEGORY`, −1,0 … −2,2); có hóa đơn → hồi quy Poisson lượng bán ~ giá thực trả / giá niêm yết + thứ (≥ 56 ngày, ≥ 7 ngày giảm ≥ 3%), co về nhóm rồi về số tham khảo với w = n_giảm / (n_giảm + 21). Nhãn nguồn trên từng đề xuất.
- [x] **Tối ưu kỳ vọng** `pricing/markdown_optimizer.py` (thay bảng ngưỡng IPR — F-06): thang 0 / 5 / … / 30% ≤ trần an toàn; cầu D(d) = D₀(1 − d)^ε theo phân phối từ P50/P90 của AI-01; lô: tối đa doanh thu thu hồi − ăn mòn lô mới cùng mặt hàng (50% lượng bán thêm, POC); các mức cách nhau < 1% → mức thấp hơn. Lô không bán hết ở trần an toàn → ghi số dự kiến hủy.
- [x] **Giờ vàng:** lô nhóm `DM_MON_CHE_BIEN_SAN` / `DM_BANH_MI_NGOT` ở ngày bán cuối → KM khung 20:00–23:59; nhu cầu khung giờ = tỷ lệ bán sau 20:00 đo từ hóa đơn (≥ 14 ngày) hoặc 25% (cấu hình).
- [x] **Tồn chậm / tồn đọng** (hàng không dễ hỏng, không có lô cận hạn): đủ bán > 60 ngày → mức thấp nhất đưa số ngày đủ bán từ hôm nay về ≤ 60 sau 30 ngày KM, kèm lãi gộp thay đổi và vốn giải phóng; 30 ngày không bán, không đo được cầu → đề xuất **thử** 15% (≤ trần an toàn) cho tối đa 20 mặt hàng giam ≥ 300.000đ vốn nhiều nhất (còn lại: cảnh báo AI-02). Trên hóa đơn mẫu 35 ngày: 530 mặt hàng tồn đọng → 20 đề xuất thử.
- [x] **AI-05 phản thực** `promotion_analytics/causal.py` (F-07 phần còn lại): số liệu nền = dự báo phương pháp AI-01 đang dùng lập từ ngày trước KM (mô hình → TB 14 ngày × hệ số thứ); lãi ròng = lãi tăng thêm − ăn mòn hàng cùng nhóm lá − kéo cầu sớm 14 ngày sau − hàng tặng; khoảng tin cậy 95% từ ≥ 20 cửa sổ không KM (placebo, 26 tuần trước KM); chỉ kết luận khi khoảng không chứa 0, ngược lại **INCONCLUSIVE**; tỷ lệ phát hiện nhầm placebo tính toàn cục (gate ≤ 10%). Bỏ nhãn `SIMULATED_HIGH_CONFIDENCE`.
- [x] **Envelope v1.5:** AI-03 `recordType` (NEAR_EXPIRY / GOLDEN_HOUR / SLOW_MOVING), `recordKey`, độ co giãn, bán / hủy có–không giảm, hiệu quả, vốn giải phóng, khung giờ, `discountLadder`; AI-05 phản thực, ăn mòn, kéo cầu sớm, hàng tặng, lãi ròng, khoảng tin cậy, `placeboWindows`, `conclusionBasis`; summary `placebo`.
- [x] **Giao diện (FB-26):** Đề xuất giảm giá — nhãn Cận hạn / Giờ vàng / Tồn chậm / Tồn đọng — thử, "cả mặt hàng", cột "Bán / hủy dự kiến", "Hiệu quả dự kiến" (người xem giá vốn), độ co giãn + độ tin cậy; duyệt giờ vàng → KM nháp theo lô + khung giờ; duyệt tồn chậm → KM nháp cả mặt hàng tới ngày AI đề xuất. Hiệu quả KM — cột "Lãi ròng tăng thêm" + khoảng tin cậy, chi tiết ăn mòn / kéo cầu sớm / hàng tặng. Envelope cũ vẫn đọc được.
- [x] **Kiểm chứng:** AI 286 test (+28: F-16, độ co giãn đo lại được ε = −2, co về nhóm, tối ưu kỳ vọng, giờ vàng, tồn chậm / tồn đọng, phản thực + khoảng tin cậy trên dữ liệu tổng hợp, KM không hiệu quả hiếm khi bị kết luận nhầm, dữ liệu sau gốc không lọt vào số liệu nền, hàng tặng, chuỗi xuất trên hóa đơn mẫu) + 5 legacy; web 376 test (+8); backend 230 test; e2e UI-4 + Phụ lục C demo 5/5.
- **Chủ dự án duyệt báo cáo S5 (18/11, "tiếp"):** bảng độ co giãn tham khảo theo nhóm; ăn mòn lô mới 50%; giờ vàng 25% nhu cầu sau 20:00 khi chưa đo; tồn chậm mục tiêu 60 ngày / KM 30 ngày; tồn đọng thử 15%, tối đa 20 mặt hàng ≥ 300.000đ; khoảng tin cậy cần ≥ 20 cửa sổ trong 26 tuần.
- **Còn lại / chủ dự án:** số tham khảo độ co giãn và tỷ lệ ăn mòn 50% cần hiệu chỉnh khi có hóa đơn; gate AI-03 (shadow 4 tuần) và AI-05 (placebo ≤ 10%) chỉ đo được trên hóa đơn thật; chi phí marketing / ROI KM (để sau).

#### S6 — Vận hành AI — ✅ 18/11/2026
Chủ dự án duyệt báo cáo S5 (18/11, "tiếp") và chốt phạm vi S6: (1) đề xuất AI-02/03/04 **chạy ngầm**, quản lý bật "hiện" **từng module**, màn AI có bảng so đề xuất ngầm với thực tế; (2) **máy chủ backend** gọi AI lúc 02:00 giờ VN, một lượt một lúc, nút "Chạy AI ngay"; (3) **chấm điểm hằng tuần + theo dõi lệch dữ liệu; huấn luyện lại chỉ khi đủ 90 ngày** hóa đơn, mô hình mới chỉ dùng khi tốt hơn ≥ 8 tuần và quản lý bật; (4) cảnh báo qua **chuông trong ứng dụng**.
- [x] **DMC-23** `Cau_hinh.ai.cheDoHienThi` (ai02/ai03/ai04 ∈ NGAM, HIEN) + `moHinhDuBao` (tùy chọn). Chưa ai chọn: **ngầm** khi AI đã chạy trên hóa đơn thật, **hiện** khi còn mô phỏng (bản demo giữ nguyên). Bộ sinh schema bỏ `required` rỗng.
- [x] **Chạy ngầm:** đề xuất vẫn tính và lưu; chỉ người duyệt AI xem (nhân viên: danh sách rỗng), duyệt / từ chối trả 409 `AI_DANG_CHAY_NGAM`, chuông và Tổng quan không đếm. `PUT /cau-hinh/che-do-ai` (quyền `AI_DUYET`, nhật ký `DOI_CHE_DO_AI`).
- [x] **Lịch sử + theo dõi** `ai/src/ops_monitoring.py` (gọi cuối mỗi lượt xuất): envelope vào `ai/outputs/history/<ngày>/` (giữ 120 ngày); so đề xuất ngầm với thực tế trên hóa đơn / sự kiện hết hàng thật chỉ khi cửa sổ đã qua — AI-02 recall / precision (gate §16.3 80% / 50%, ≥ 14 ngày), AI-03 lượng bán dự kiến của lô so với thực bán, AI-04 tỷ lệ "nhập gấp" thật sự hết hàng; sai số WAPE theo tuần của dự báo đã hiển thị; PSI (28 ngày so với 56 ngày trước: lượng bán / ngày-mặt hàng, tỷ trọng nhóm, tỷ lệ ngày KM; ≥ 0,1 vừa, ≥ 0,25 lớn; cần 84 ngày); cảnh báo: lệch lớn, sai số tuần > 1,25 × trung vị 4 tuần, AI-02 đạt điều kiện bật, mô hình mới đạt → `ai/outputs/ai_monitoring.json`.
- [x] **Huấn luyện lại** `ai/src/retrain_real.py --if-due`: đủ 90 ngày hóa đơn → ứng viên `models/candidates/lgb_retailsmart_sku_21d_v5_hd<ngày>.joblib` (tham số của mô hình đang dùng, dừng sớm; không ghi đè v4 — INV-12); so với mô hình đang dùng CHỈ trên các tuần sau ngày huấn luyện; đạt khi ≥ 8 tuần, WAPE thấp hơn, |lệch| ≤ 5% → quản lý "Dùng mô hình mới" (`PUT /cau-hinh/mo-hinh-du-bao`, chặn khi chưa đạt) → suy luận dùng `Cau_hinh.ai.moHinhDuBao`.
- [x] **Máy chủ chạy AI** `backend/src/aiRunner.ts`: hẹn giờ `RSMART_AI_SCHEDULE` (mặc định 02:00 giờ VN, `off` để tắt) gọi `export_ai_outputs.py --source mongo`; thứ Hai chạy thêm `retrain_real.py --if-due`; một lượt một lúc; nhật ký giữ phần cuối, xóa chuỗi kết nối (INV-14). `POST /ai/chay` (quyền `AI_DUYET`; bản demo báo không chạy được), `GET /ai/van-hanh`.
- [x] **Tỷ lệ chấp nhận** từ `AI_phan_hoi` (duyệt / sửa / từ chối, 28 ngày và toàn bộ, 5 lý do từ chối nhiều nhất).
- [x] **Giao diện (FB-27):** màn "Vận hành AI"; nhãn "Đang chạy ngầm" + khóa duyệt trên AI-02/03/04; chuông hiện cảnh báo vận hành cho người duyệt AI.
- [x] **Kiểm chứng:** AI 300 test (+14: lưu / dọn lịch sử, recall–precision AI-02, lượng bán lô AI-03, nhập gấp AI-04, sai số tuần, PSI ổn định / lệch, cảnh báo lệch, chưa đủ 90 ngày không huấn luyện, ứng viên không ghi đè v4, so sánh chỉ sau ngày huấn luyện, chuỗi xuất ghi theo dõi) + 5 legacy; web 386 test (+10); backend 236 test (+6: song sinh chế độ / mô hình / vận hành trên MongoDB, giờ chạy VN, một lượt một lúc, xóa chuỗi kết nối); e2e UI-4 + Phụ lục C demo 5/5.
- **Chủ dự án duyệt báo cáo S6 (18/11, "tiếp tục đi"):** chưa chọn = ngầm khi bán thật / hiện khi mô phỏng; lịch sử 120 ngày; PSI 0,1 / 0,25 cần 84 ngày; cảnh báo sai số tuần > 1,25 × trung vị; gợi ý bật AI-02 sau ≥ 14 ngày đạt §16.3; ứng viên dùng tham số mô hình hiện tại; cảnh báo vận hành chỉ cho người duyệt AI. Tiếp: sao lưu MongoDB hằng ngày.
- [x] **Sao lưu MongoDB hằng ngày (§17) — 18/11/2026.** Chủ dự án chốt: thư mục trên máy + chép sang ổ ngoài / thư mục đồng bộ; **mã hóa AES-256** bằng khóa tự sinh (`RSMART_BACKUP_KEY` trong `backend/.env.local`, mất khóa là không khôi phục được); **01:30** mỗi đêm, giữ **14 ngày + 8 Chủ nhật**. `backend/src/backup.ts` (mongodump → AES-256-GCM `.rsmb`, ghi tạm rồi đổi tên, quyền 600, chuỗi kết nối qua file tạm), Thiết lập › Sao lưu dữ liệu (`GET/POST /sao-luu`, quyền `CAU_HINH_SUA`), chuông báo lỗi / quá 26 giờ / chưa chép ra ngoài, `npm run sao-luu`, `npm run khoi-phuc` (kiểm trọn vẹn trước khi ghi, mặc định vào database mới). Kiểm chứng: backend 243 test (+7: sao lưu → khôi phục trùng khớp, sai khóa / file bị sửa bị từ chối trước khi ghi, không lộ chuỗi kết nối, giữ 14 + 8, ổ ngoài chưa cắm), web 389 (+3), e2e UI-4 4/4.
- **Chủ dự án duyệt sao lưu (18/11, "tiếp tục công việc"):** thư mục `database/local/backups/`; khôi phục mặc định vào database mới; cảnh báo quá 26 giờ; "Sao lưu ngay" quyền sửa cấu hình.
- **Còn lại / chủ dự án:** `./database/local/rsmart-mongo.sh apply-schema` (DMC-23); khởi động backend (`npm start`) trên máy để lịch 02:00 chạy — máy phải bật lúc đó; số so sánh / lệch / huấn luyện lại chỉ có khi cửa hàng bán thật; sao lưu MongoDB: đã làm (mục dưới).

#### S7 — AI-01 học thêm hóa đơn thật của một cửa hàng Việt Nam (KiotViet) — ✅ 19/11/2026
Chủ dự án cung cấp (19/11) file "Danh sách chi tiết hóa đơn" KiotViet tháng 9/2026 của **một cửa hàng tiện lợi khác** và yêu cầu kết hợp với dữ liệu huấn luyện cũ để AI đáng tin hơn; AI sẽ nâng cấp tiếp bằng hóa đơn RSMart. Mặc định (chờ duyệt): kéo dài 11 tháng + 1 tháng thật, bỏ thuốc lá, v5 chỉ thay v4 khi tốt hơn trên số thật và không kém trên bộ hóa đơn mẫu.
- [x] **Phát hiện:** file chỉ có **100 hóa đơn cuối mỗi ngày** (≈ 22:10–24:00); mã hóa đơn cho thấy ≈ 976 hóa đơn/ngày → hệ số ≈ 9,6. Có tên nhân viên → không đọc cột cá nhân, file dời vào `ai/data/raw/kiotviet/` (gitignore).
- [x] `ai/src/kiotviet_data.py`: làm sạch (bỏ 14 hóa đơn mã lạ, 1.133 dòng thuốc lá, 1 dòng nhóm lạ), mã `KV_…`, nhóm con → nhóm cấp 1 RSMart, ĐVT → mã đơn vị (trống → theo nhóm), giá gồm VAT, sản lượng ngày × hệ số số hóa đơn → 1.336 mặt hàng.
- [x] `ai/src/kiotviet_extend.py`: 01/10/2025–31/08/2026 sinh theo Poisson–Gamma từ mức bán 01–16/09 × nhịp thứ (hóa đơn thật) × Tết / lễ / thời tiết Đà Nẵng (POC); 01–30/09 giữ số thật; nhãn `MO_PHONG_NEO_KIOTVIET` / `KIOTVIET_THAT_NHAN_HE_SO` → `ai/data/processed/kiotviet/` (gitignore, có SHA trong metadata).
- [x] `ai/src/retailsmart_train_v5.py`: ma trận v2 (y hệt v4) + KiotViet (gốc mỗi 6 ngày), bảng mã hợp, tham số Optuna của v4, dừng sớm + conformal trên tháng 7 của cả hai; chấm (a) holdout tháng 8 v2, (b) 17–30/09 thật KiotViet, (c) bộ hóa đơn mẫu RSMart; báo cáo `ai/reports/AI_FINAL_05_lightgbm_v5_kiotviet_report.md`. **Cổng đạt:** (b) WAPE theo ngày 130,97% < v4 133,40% (MA14 139,69%), lệch −0,57% (v4 −35,08%); (c) tỷ lệ 1,00 (v4 0,96). (a) v5 66,09% / v4 65,63%.
- [x] **Mô hình mặc định = v5** (`MODEL_OUTPUT_PATH`), v4 → `models/archive/`; `retailsmart_train.py` (v4) chỉ ghi vào archive; nhãn nguồn `TRAINED_ON_SYNTHETIC_RETAILSMART_DATA+KIOTVIET_ANCHORED` lấy từ metadata mô hình; ứng viên huấn luyện lại trên hóa đơn RSMart đổi tên `v6_hd…` (sửa kèm lỗi cũ: `save()` ghi đè `model_version` của ứng viên bằng hằng số); nhãn "LightGBM v5" ở AI + web (khóa `LGBM_V4` giữ nguyên).
- [x] **Kiểm chứng:** AI 315 test (+9: mã đích có trong Danh_muc / Don_vi_tinh, làm sạch + ẩn danh, hệ số, kéo dài giữ số thật + nhãn, đổi số 17–30/09 không đổi phần sinh, mùa Tết, SHA + không cột cá nhân, file ngoài git); chuỗi AI trên DB thật OK (AI-01 dùng v5); web `npm run check` 440 test.
- **Giới hạn:** nhóm bán đêm bị phóng to; tháng 9 gồ ghề do lấy mẫu; phần kéo dài là mô phỏng → không phải độ chính xác tại RSMart. Khi có hóa đơn RSMart: dự báo chính vẫn trung bình 14 ngày; huấn luyện lại (90 ngày) chỉ dùng hóa đơn RSMart. File xuất đầy đủ (mọi hóa đơn, ≥ 3 tháng) sẽ cho bài chấm sạch hơn.

#### Rà luồng nghiệp vụ trên hệ thống thật — 20/11/2026
Chủ dự án duyệt (20/11): rà từng luồng thường ngày trên bản build thật (máy chủ thử, MongoDB tạm) + toàn bộ e2e trên backend.
- [x] e2e backend 20/20 (sau sửa). Rà ảnh chụp: Tổng quan, Nhập hàng, Kiểm kho, Xuất hủy, Báo cáo cuối ngày / hàng hóa, Sổ quỹ, Theo dõi chạy thử, Lịch mùa vụ (dữ liệu AI thật) — không có lỗi máy chủ / lỗi trình duyệt.
- [x] **Sửa:** POS chọn khách (F4) — gõ nhanh rồi Enter trước khi danh sách kịp tìm thì không chọn được (e2e lỗi 2/3 lần) → Enter tự tìm đúng chữ vừa gõ rồi chọn kết quả đầu; ô khoảng ngày ở cột lọc (Hóa đơn, Sổ quỹ) bị cắt chữ → dd/MM/yy; Lịch mùa vụ: cột sự kiện hiện hệ số RIÊNG của dịp đó (trước đây lẫn mùa / thời tiết của ngày).

#### Bỏ bản demo phía người dùng — ✅ 20/11/2026
Chủ dự án chốt (19/11): ứng dụng **hoàn thiện rồi mới dùng thật**; bản demo không cần nữa → **một hệ thống trên máy chủ**; bộ dữ liệu trong bộ nhớ (MSW) chỉ còn cho kiểm thử tự động.
- [x] `npm run dev` = giao diện gọi backend thật (`dev:backend` giữ làm tên cũ); `npm run dev:kiem-thu` = bộ dữ liệu trong bộ nhớ (chỉ lập trình / kiểm thử); `npm run build` dựng bản thật (`VITE_USE_MOCK=false`); bản build máy chủ không còn chunk MSW. Đã tắt máy chủ demo 5173.
- [x] **Rà giao diện:** bỏ **In tem mã vạch** (nút, hộp thoại, chọn nhiều dòng, e2e — chủ dự án không dùng mã vạch); nút "Import" bị khóa → menu **Nhập từ file** (Tồn đầu kỳ, Giá bán & mã vạch); menu **Sổ quỹ** thành nhóm (Sổ quỹ thu / chi, Đối soát chuyển khoản); cột tiếng Anh (Lead time, ROP) → tiếng Việt; câu nhắc lỗi thời (Phase / Sprint) ở Người dùng, Vai trò, Đặt hàng nhập.
- [x] Bỏ trang mẫu thiết kế **Thiết lập › Giao diện & màu sắc** (trang của giai đoạn Phase 0); sửa câu chữ "demo" lỗi thời (khách hàng, hàng hóa, NCC, tồn đầu kỳ, vận hành AI, sao lưu).
- [x] frontend/README.md, CLAUDE.md cập nhật. **Kiểm chứng:** web 478 test, e2e bản kiểm thử 20/20.

#### POS không có máy quét mã vạch — lưới chọn hàng nhanh — ✅ 19/11/2026
Chủ dự án (19/11): cửa hàng **không có máy quét mã vạch** → bỏ in tem / mã vạch khỏi việc cần làm; POS chọn hàng bằng **lưới chọn nhanh** (nhóm hàng + hay bán / ghim, tìm không dấu / viết tắt). Chưa có máy in (in qua trình duyệt giữ nguyên); kết nối ngân hàng tự động: tạm bỏ qua.
- [x] `frontend/src/pages/pos/PosQuickPick.tsx`: "Chọn nhanh" thu gọn được; tab **Hay bán** (`GET /pos/hang-hay-ban`: 30 ngày theo sổ kho `BAN_HANG`, đọc bằng groupSum; < 10 mặt hàng → bổ sung theo dự báo AI-01 ngày mai, đổi mã cũ sang mã rsmart), **Đã ghim** (ghim trên máy — localStorage), từng **nhóm cấp 1** (17 nhãn tự xuống dòng); ô hàng: tên, giá, "Hết", nút ghim; dùng danh mục đã tải về máy → chọn được khi mất mạng.
- [x] Tìm bằng **chữ cái đầu** (`domain/text.ts › sanPhamMatch`: "sttt" → Sữa tươi tiệt trùng; ≥ 2 chữ, một từ, không số) — dùng chung `GET /san-pham?q=` và tìm trên máy khi mất mạng; khớp đủ từ xếp trước gõ tắt.
- [x] Câu nhắc POS bỏ "quét mã vạch" (ô tìm vẫn nhận mã vạch nếu sau này có máy quét).
- [x] **Kiểm chứng:** web 480 test (+4: chữ cái đầu + mức khớp, máy chủ = danh mục trên máy, hay bán theo dự báo → theo sổ kho, bấm ô thêm hàng / ghim / chọn theo nhóm); ảnh chụp POS thật (Chromium).

#### S9 — AI theo mùa vụ, lễ tết, thời tiết — ✅ 19/11/2026
Chủ dự án chốt (19/11): **ứng dụng phải hoàn thiện rồi mới dùng thật**; AI dự báo theo mùa nóng / lạnh, mưa / nắng, lễ tết — làm đủ 4 phần: hệ số theo nhóm hàng phủ lên dự báo, màn Lịch mùa vụ, chủ cửa hàng sửa bảng hệ số, dự báo thời tiết thật (Open-Meteo, chỉ gửi tọa độ trung tâm Đà Nẵng).
- [x] `ai/data/reference/mua_vu_mac_dinh.json` (POC heuristic, chưa kiểm chứng): 3 mùa Đà Nẵng (nóng 5–8, mưa 9–12, lạnh 12–2), 16 sự kiện (Tết Nguyên đán 4 giai đoạn, Trung thu, rằm tháng Giêng / tháng Bảy, Đoan ngọ, Giỗ Tổ — âm lịch; Tết Dương, 14/2, 8/3, 30/4–1/5, tựu trường, 2/9, 20/10, 20/11, Noel; mùng 1 / rằm hằng tháng), 3 quy tắc thời tiết (nắng nóng: ≥ trung bình tháng + 3°C và ≥ 32°C hoặc ≥ 36°C; mưa ≥ 30 mm; rét). Khóa nhóm lá ưu tiên hơn nhóm cha, `*` = mọi nhóm.
- [x] `ai/src/seasonality.py`: ngày âm → dương (`vn_lunar`), hệ số = Π mùa × Π giai đoạn lễ × thời tiết (giới hạn ×0,3–×3); **hệ số tương đối** = mức ngày dự báo / trung bình 14 ngày gốc (không tính thời tiết) → mùa đang diễn ra không bị tính hai lần; dự báo thời tiết Open-Meteo 16 ngày (chỉ dữ liệu cửa hàng; lỗi mạng → bản lưu ≤ 36 giờ → bỏ phần thời tiết; tắt `RSMART_AI_THOI_TIET=off`).
- [x] AI-01 (envelope **1.7**): phương pháp thống kê (trung bình 14 ngày…) nhân hệ số; mô hình (đã có đặc trưng lịch / âm lịch / lễ) không nhân; record `baseExpectedUnits`, `seasonalFactor`; P50/P90/P95 tính trên số đã nhân → AI-02/03/04 dùng luôn. Summary `seasonality` {apDung, bảng hiệu lực + mặc định, lịch 60 ngày, nguồn thời tiết}.
- [x] **DMC-29** `Cau_hinh.ai.muaVu` + `PUT /cau-hinh/mua-vu` (quyền `AI_DUYET`, nhật ký `SUA_HE_SO_MUA_VU`), `GET /ai/lich-mua-vu`. Màn **AI › Lịch mùa vụ**: sự kiện sắp tới + nhóm hàng tăng / giảm ngày cao điểm, thời tiết 16 ngày, lịch từng ngày; tab Bảng hệ số: bật / tắt, sửa % theo nhóm (lễ tết theo giai đoạn), về mặc định, nhắc "chạy AI ngay" khi bảng đổi sau lượt chạy.
- [x] Sửa kèm: summary gửi kèm các màn AI bỏ phần nặng (lịch sử khởi động 28 ngày × mặt hàng, lịch mùa vụ).
- [x] **Kiểm chứng:** AI 349 test (+15 `test_seasonality.py`: mã nhóm có trong Danh_muc, ngày âm lịch Tết / Trung thu / rằm tháng Bảy, không lễ → 1, mùa đã có trong gốc không tính lại, Tết trước / trong, nhóm lá ưu tiên, giới hạn, lịch 60 ngày, chủ cửa hàng tắt / sửa, thời tiết chỉ dữ liệu cửa hàng + quy tắc + bản lưu + mạng lỗi, envelope 1.7, mô hình không nhân); web 476 (+6: API lịch / sửa / khôi phục / kiểm dữ liệu / quyền, giao diện sửa hệ số); DB thật (thư mục tạm): thời tiết Open-Meteo 16 ngày, hệ số 0,85–1,32.
- **Giới hạn:** bảng hệ số là ước lượng; khi có ≥ 1 năm hóa đơn thật sẽ đo được hệ số theo mùa của chính cửa hàng.

#### S8 — Khởi động AI khi chưa đủ hóa đơn thật — ✅ 19/11/2026
Chủ dự án yêu cầu (19/11) lịch sử bán ~3 tháng cho AI dùng ngay, từ hóa đơn KiotViet + dữ liệu mô phỏng cũ + hiểu biết nhu cầu bán lẻ Việt Nam, rồi thay dần bằng hóa đơn RSMart. Đã nói rõ: **không cam kết độ chính xác 70–80%**, chỉ đo được khi bán thật (bảng điểm hằng tuần, Vận hành AI). **Chủ dự án duyệt (19/11, "duyệt"):** (1) **đổi quyết định 17/11**: khi < 28 ngày hóa đơn thật, AI-01 được ghép lịch sử khởi động với hóa đơn, tự bỏ dần; (2) đề xuất AI-02/03/04 mặc định **CHẠY NGẦM** khi đang khởi động; (3) lịch sử chỉ nằm trong dữ liệu AI, **không ghi vào DB `rsmart`**; (4) giữ thay đổi `frontend/src/main.tsx` (bỏ MSW khỏi bản build máy chủ).
- [x] `ai/src/rsmart_warmstart.py`: cửa sổ **90 ngày** tới ngày dữ liệu cuối; ngày trước khi mở bán = mô phỏng `MO_PHONG_KHOI_DONG`, từ ngày mở bán = hóa đơn thật (giữ nguyên số của `build_sales_history`); đủ **28 ngày thật** → chỉ hóa đơn (hành vi S2). Chỉ bật cho nguồn MONGO / CACHE (seed / demo / test giữ nguyên); tắt: `RSMART_AI_KHOI_DONG=off`.
- [x] Cách sinh (POC heuristic): mức gốc = trung bình 91 ngày cuối bộ v2 theo mặt hàng (hàng chưa có → trung vị nhóm lá → nhóm cấp 1); **tổng doanh thu / ngày và nhịp theo thứ từ hóa đơn KiotViet thật** (`ai/data/reference/khoi_dong_hieu_chinh.json` — chỉ số tổng hợp, commit được; `--calibrate` sinh lại); không lấy tỷ trọng nhóm hàng của cửa hàng đó; hệ số lễ × tuần lương × rằm / mùng 1 (trái cây) × thời tiết Đà Nẵng; nhiễu Gamma–Poisson cố định theo (mặt hàng, ngày); đơn vị rời số nguyên.
- [x] AI-01 (`rsmart_training_data`, `retailsmart_forecast_inference`): dự báo chính vẫn trung bình 14 ngày (mô hình v5 chạy song song); envelope `isSynthetic=true`, nguồn `MO_PHONG_KHOI_DONG(+RSMART_HOA_DON)`, cảnh báo tiếng Việt, **không chấm bảng điểm** trên số mô phỏng, `summary.recentHistory` (28 ngày) cho màn dự báo. AI-05, huấn luyện lại, theo dõi vận hành, độ co giãn, DEAD_STOCK vẫn **chỉ hóa đơn thật**.
- [x] Web (`aiVanHanh.aiKhoiDong`, `handlers/ai.ts`): khởi động → AI-02/03/04 mặc định NGẦM (quản lý vẫn bật từng module); màn Dự báo + tab AI của hàng hóa vẽ lịch sử khởi động, nhãn "Lịch sử khởi động (mô phỏng + hóa đơn)" + chú thích. `main.tsx`: bản build máy chủ không còn chunk MSW (~668 KB).
- [x] **Kiểm chứng:** AI 334 test (+18 `test_warmstart.py`: chỉ bật cho dữ liệu cửa hàng, seed / tắt giữ nguyên, cửa sổ 90 ngày, chạy lại cùng kết quả, cửa sổ dời không đổi ngày trùng, đơn vị rời nguyên, doanh thu quanh mức hiệu chỉnh, ngày thật thay ngày mô phỏng + phần thật đúng hóa đơn, 27 → 28 ngày chuyển hẳn sang hóa đơn, chuỗi AI-01 → 05 có nhãn mô phỏng / không bảng điểm / AI-05 chỉ hóa đơn, không lệnh ghi DB); web `npm run check` 470 test (+2); backend 278; e2e bản máy chủ 1/1 (mất mạng → tải lại → bán offline); DB thật (thư mục đầu ra tạm): AI-01 696 mặt hàng tới 18/11, AI-02/03/04 có đề xuất, tất cả nhãn mô phỏng.
- **Giới hạn:** số mô phỏng — không phải số bán của RSMart; mức bán gốc từ bộ v2 + doanh thu cửa hàng khác; số đề xuất AI-02/03/04 phụ thuộc tồn đầu kỳ (đang là số ước tính). Mỗi ngày bán thật thay một ngày mô phỏng; từ ngày 28 chỉ dùng hóa đơn.

#### Chuẩn bị chạy thử — chuyển sang dữ liệu thật — ✅ 18/11/2026
Chủ dự án chốt: (1) **tạo lại database sạch** chế độ bán thật (giữ danh mục, đơn vị, NCC, người dùng, cấu hình; bỏ tồn / lô / khách / KM mô phỏng; chỉ khi chưa bán; sao lưu trước); (2) tồn đầu kỳ bằng **file Excel / CSV + sửa trên màn hình**, ghi nhiều lần theo khu vực kệ; (3) giá vốn: **nhập nếu biết, trống = giá nhập gần nhất NCC chính → giá vốn tham khảo**, ghi rõ nguồn; (4) **giữ cả 691 mặt hàng**.
- [x] `./database/local/rsmart-mongo.sh init-db --ban-that`: sao lưu database hiện có → tạo lại từ seed → `backend/src/banThat.ts` (một giao dịch): bỏ 1.000 lô + sổ kho + 26 phiếu tồn đầu kỳ demo + 34 KM + 100 sự kiện hết hàng + khách demo, đổi nhãn mặt hàng / NCC sang THAT, tồn = 0, `ngayKhoiTao` = hôm nay; từ chối khi đã có hóa đơn / phiếu trả / phiếu nhập mua / kiểm kho / xuất hủy; đối soát kho sau khi chuyển. `npm run ban-that` (xem trước) / `-- --xac-nhan`.
- [x] **Hàng hóa › Tồn đầu kỳ** (quyền nhập hàng): tải file mẫu `.xlsx` (mọi mặt hàng đang bán, giá vốn mặc định), tải lên `.xlsx` / `.csv` (đọc trong trình duyệt, không thư viện ngoài — `frontend/src/domain/bangTinh.ts`), bảng kiểm từng dòng (mã hàng / mã vạch, đơn vị quy đổi, số lẻ theo đơn vị, HSD bắt buộc / đã hết hạn, NSX, giá vốn + nguồn), sửa trực tiếp, ghi → phiếu nhập TON_DAU_KY: lô THẬT, sổ kho TON_DAU_KY, tồn + giá vốn bình quân, không công nợ / sổ quỹ. Khóa khi cửa hàng đã có hóa đơn. `GET /ton-dau-ky`, `GET /ton-dau-ky/mau`, `POST /ton-dau-ky/kiem-tra`, `POST /ton-dau-ky`.
- [x] Kiểm chứng: web 397 test (+8: đọc / ghi .xlsx kể cả nén deflate + ngày Excel, CSV, ánh xạ cột, kiểm từng dòng, ghi lô thật, khóa khi đã bán, giao diện tải file → sửa → ghi), backend 246 (+3: chuyển chế độ bán thật trên MongoDB, tồn đầu kỳ + đối soát khớp, từ chối khi đã bán); e2e UI-1 + UI-4 9/9.
- **Chủ dự án:** đếm hàng → điền file mẫu → nhập ở Tồn đầu kỳ; sửa giá bán / thêm / ngừng mặt hàng ở Hàng hóa.

#### Đối soát chuyển khoản từ sao kê (P2 §6.7, DMC-28) — ✅ 19/11/2026
Chủ dự án duyệt (19/11): **bỏ** bảng giá theo nhóm khách (khuyến mại đã có nhóm khách / thứ / khung giờ / giá theo số lượng); đối soát chuyển khoản **phương án A** — file sao kê, không dịch vụ trung gian (SePay / Casso để sau). Chưa có file sao kê mẫu → mặc định: tự nhận cột theo tên phổ biến + chọn cột tay.
- [x] **DMC-28** collection `Doi_soat_chuyen_khoan` (1 dòng tiền vào = 1 document, khóa chống nhập trùng, mỗi phiếu thu tối đa 1 dòng); So_quy không đổi.
- [x] **Đọc sao kê** `frontend/src/domain/saoKe.ts` (trong trình duyệt): tìm hàng tiêu đề trong 40 hàng đầu, cột ghi có / ghi nợ hoặc số tiền có dấu / cột loại C-D, số tiền nhiều định dạng, ngày dd/mm/yyyy (giờ) / yyyy-mm-dd / số ngày Excel; chỉ tiền vào; dòng tổng không ngày bỏ qua.
- [x] **Ghép** `domain/doiSoatChuyenKhoan.ts`: đã đối soát → bỏ qua; mã `RSM xxxxxxxx` (nội dung VietQR hoặc 8 ký tự đầu khóa hóa đơn) + đúng tiền → khớp; lệch tiền → báo; không mã: đúng một phiếu cùng tiền ±1 ngày → gợi ý (xác nhận); còn lại → không rõ.
- [x] **API** `POST /doi-soat-chuyen-khoan/kiem-tra` (xem trước), `POST /doi-soat-chuyen-khoan` (ghi: khớp / ghép tay đúng số tiền / không thuộc chứng từ bắt buộc ghi chú / bỏ qua; tất cả hoặc không), `GET /doi-soat-chuyen-khoan` (tình trạng theo ngày), `GET /doi-soat-chuyen-khoan/nhac-viec` — quyền `SO_QUY_GHI` / `SO_QUY_XEM`; hợp đồng API 131 endpoint.
- [x] **Giao diện** Sổ quỹ › **Đối soát chuyển khoản** (tải file → chọn cột khi cần → bảng kết quả + xử lý từng dòng → ghi; tab Tình trạng); chuông nhắc phiếu chuyển khoản 30 ngày qua chưa đối soát.
- [x] **Kiểm chứng:** web 468 test (+9: đọc sao kê nhiều định dạng, ghép, API xem trước / ghi / chống trùng / quyền, giao diện tải CSV → ghi), backend 278 (song sinh + index unique), AI 316, e2e ui3 3/3; DB phát triển đối soát ✔ khớp.
- **Chủ dự án:** gửi một file sao kê thật (đã che tên / số tiền) để kiểm bộ đọc với đúng ngân hàng; máy chủ: `npm run tu-khoi-dong -- bat`.

#### Hàng combo (P1 §6.2, DMC-27) — ✅ 19/11/2026
Chủ dự án duyệt phạm vi + mặc định (19/11): combo ghép lúc bán (không tồn riêng); KM áp theo **mã combo** (KM thành phần không cộng thêm); **không** lấy lẻ từ combo; trả **nguyên bộ**; thành phần ngừng kinh doanh → combo **tự ngừng bán** + báo; đóng gói sẵn có tồn riêng: **để sau**.
- [x] **DMC-27** (`schema_def.py` → seed/schema/DATA_MODEL sinh lại, `check_seed` 0 lỗi, `apply-schema` DB phát triển): `San_pham.thanhPhanCombo`; `thanhPhan` trên dòng hóa đơn (lô, định mức, giá vốn, doanh thu phân bổ), phiếu trả (lô trả lại), đơn đặt (giữ chỗ); `lo` dòng hóa đơn / phiếu trả được rỗng ⇔ dòng combo.
- [x] **Khai báo** (`services/sanPham.ts`): 2–20 thành phần là hàng thường đang bán, không lặp, số lượng hợp lệ theo đơn vị thành phần; combo không có đơn vị quy đổi / HSD / dễ hỏng / định mức tồn, đơn vị không lẻ; giá vốn = Σ max(tham khảo, bình quân) × số lượng; có bia → 18 tuổi; loại hàng không đổi sau khi tạo (`KHONG_DOI_LOAI_HANG`). Danh sách / chi tiết: có thể bán = số bộ ghép được (`domain/combo.ts`), thành phần + cảnh báo ngừng kinh doanh.
- [x] **Bán / hủy / trả / đặt** (`services/banHang.ts`, `datHang.ts`, `giuCho.ts`): combo không chọn lô tay; mỗi thành phần xuất FEFO, sổ kho theo thành phần; không bán vào phần thành phần đang giữ; bán offline tính thiếu theo thành phần; doanh thu dòng chia theo giá lẻ thành phần (`chiaTheoTyLe`); hủy hóa đơn trả đúng lô; trả k bộ = k × định mức về đúng lô (bán sau cùng nhận trước); đặt combo giữ chỗ thành phần. Không nhập hàng / NCC–SP / tồn đầu kỳ / kiểm kho / xuất hủy cho combo.
- [x] **AI:** đọc `chiTiet.thanhPhan` (hóa đơn + phiếu trả); lịch sử bán cộng nhu cầu combo vào thành phần (combo không dự báo riêng).
- [x] **Giao diện:** form hàng hóa chọn "Combo" khi tạo, khai thành phần bằng ô chọn hàng, giá vốn tự tính; chi tiết hiện thành phần + số bộ; POS dòng combo ghi thành phần, không "Đổi lô".
- [x] **Đối soát** (backend + bất biến web): lô thành phần = SL thành phần = SL combo × định mức, doanh thu phân bổ đủ, giữ chỗ theo thành phần.
- [x] **Kiểm chứng:** web 459 test (+7: khai báo / kiểm tra / bán FEFO + doanh thu phân bổ / trả 1 bộ / hủy / ngừng kinh doanh / NCC / đặt combo; giao diện chi tiết + sửa + POS), backend 276 (song sinh trên MongoDB + Decimal128 lồng + đối soát), AI 316 (+1), e2e ui1 + ui2 7/7; DB phát triển đối soát ✔ khớp.
- **Ghi chú (chờ duyệt):** báo cáo bán hàng theo mặt hàng hiện combo là một dòng riêng (bán được N combo); doanh thu chia cho thành phần đã lưu trên hóa đơn và AI dùng, báo cáo chưa tách. Máy chủ cần `npm run tu-khoi-dong -- bat` để chạy code mới.

#### Đặt hàng giữ hàng cho khách (P1 §6.1, DMC-26) — ✅ 19/11/2026
Chủ dự án duyệt phạm vi + mặc định (19/11): bán lẻ **không** bán vào hàng đang giữ; giá **chốt lúc đặt**; hủy đơn **hoàn cọc** (quản lý chọn giữ cọc + lý do); quá hẹn **chỉ nhắc**, không tự hủy; bỏ trạng thái "đang giao" (khách tự đến lấy); giữ hàng **theo mặt hàng** (lô chọn FEFO lúc lấy).
- [x] **DMC-26** (`schema_def.py` → seed/schema/DATA_MODEL sinh lại, `check_seed` 0 lỗi, `apply-schema` DB phát triển): `Dat_hang` thêm khóa chống ghi trùng, phương thức cọc, hủy (lý do, xử lý cọc, người, lúc), lúc lấy hàng + 3 index; `Hoa_don.maDatHang` / `tienCocTru` (tùy chọn); `So_quy.nhomThuChi` + `COC_DAT_HANG`.
- [x] **Dịch vụ dùng chung** `frontend/src/nghiep-vu/services/datHang.ts` + `giuCho.ts`: tạo đơn = giữ hàng ngay (không vượt tồn khả dụng, giảm tay theo quyền như POS), cọc → phiếu thu trong ca (tiền mặt vào ca); hủy → trả giữ chỗ + phiếu chi hoàn cọc đúng phương thức (giữ cọc cần `HOA_DON_HUY`). `banHang.createHoaDon`: không bán vào phần đang giữ (409 `HANG_DANG_GIU_CHO` nêu mã đơn; offline chỉ cảnh báo), lấy hàng đơn đặt (`maDatHang`: đúng dòng, giá chốt, không KM, không offline, Σ thanh toán = tổng − cọc, kênh `DAT_HANG`) → đơn `HOAN_THANH`; quà tặng KM không lấy phần đang giữ; hủy hóa đơn lấy hàng → đơn quay về đang giữ.
- [x] **API** `GET /dat-hang` (lọc trạng thái / quá hẹn / tìm mã, tên, SĐT; đang giữ xếp theo giờ hẹn), `GET /dat-hang/:ma`, `POST /dat-hang`, `POST /dat-hang/:ma/huy`, `GET /dat-hang/nhac-viec` — quyền `BAN_HANG`; hợp đồng API sinh lại (127 endpoint).
- [x] **Giao diện:** Giao dịch › **Đặt hàng (khách)** (danh sách + ngăn chi tiết + hủy; trang tạo đơn: chọn khách, thêm hàng, hẹn giờ lấy, cọc); POS nút **"Lấy đơn đặt"** (huy hiệu đơn đến hẹn / quá hẹn) → tab "Đơn DH…" khóa sửa, "Đã cọc", khách trả phần còn lại (cọc đủ → chỉ xác nhận giao hàng), nhắc xác nhận tuổi; chuông (cả thu ngân) + Tổng quan nhắc quá hẹn / đến hẹn.
- [x] **Đối soát** (`backend/src/doiSoat.ts`): giữ chỗ = Σ đơn đang giữ (`GIU_CHO_LECH_DON_DAT`), phiếu cọc = tiền cọc (`DAT_HANG_LECH_SO_QUY`), tiền mặt ca gồm cọc; hóa đơn thu = tổng − cọc. Chuyển chế độ bán thật bị chặn khi đã có đơn đặt.
- [x] **Kiểm chứng:** web 452 test (+12: tạo / giữ / chặn vượt tồn / quyền / bán lẻ vs hàng giữ / lấy hàng trừ cọc + giá chốt / cọc đủ / hủy hóa đơn lấy hàng / offline / hoàn & giữ cọc / nhắc việc; bất biến chung thêm giữ chỗ + cọc; giao diện tạo → hủy, POS lấy đơn → thanh toán), backend 274 (song sinh trên MongoDB + đối soát + BSON / index), AI 315, e2e ui2 + ui4 6/6; DB phát triển đối soát ✔ khớp.
- **Chủ dự án:** máy chủ đang chạy code cũ — chạy lại `cd backend && npm run tu-khoi-dong -- bat` để dùng tính năng mới (dựng lại giao diện + khởi động lại).

#### POS tải lại trang khi mất mạng — ✅ 18/11/2026
Chủ dự án chọn (18/11) làm trước pilot: máy POS lỡ tải lại trang / mở lại trình duyệt lúc mất mạng vẫn bán tiếp.
- [x] **Bản build cho máy chủ** `npm run build:may-chu` (`VITE_USE_MOCK=false` → `frontend/dist-may-chu`): plugin Vite sinh `sw-manifest.json` (danh sách file + mã bản build), bỏ phần dữ liệu demo (34 file, 3 MB).
- [x] **Máy chủ phục vụ giao diện** (`backend/src/app.ts`, `RSMART_WEB_DIR`): cùng địa chỉ với API (Service Worker và cookie phiên cần cùng nguồn); `/assets/` lưu lâu dài, `index.html` / Service Worker / danh sách file luôn kiểm bản mới; đường dẫn trang → `index.html`; chặn đọc ngoài thư mục, không phục vụ `mockServiceWorker.js`.
- [x] **Service Worker** `frontend/public/pos-sw.js` (chỉ đăng ký ở bản build thật): cài đủ file theo danh sách; điều hướng thử mạng trước → bản lưu; file tĩnh lấy bản lưu; không đụng `/api/`; bản build mới → bộ nhớ đệm mới, bản cũ tự xóa.
- [x] **Bản sao dữ liệu POS** `frontend/src/app/offlineCache.ts`: phiên, cửa hàng, cấu hình, nhóm hàng, đơn vị, ca hiện tại, KM đang áp dụng (không báo cáo / giá vốn) lưu localStorage ≤ 24 giờ (khớp hạn 24 giờ máy chủ nhận hóa đơn offline); khởi động nạp rồi đánh dấu cũ → có mạng tải mới; đăng xuất xóa (kể cả lần ghi đang hẹn). `AuthGate`: mất mạng + còn phiên lưu → cho vào; 401 → trang đăng nhập.
- [x] **Kiểm chứng:** web 405 test (+8: lưu đúng truy vấn, nạp + đánh dấu cũ, bỏ bản quá hạn / hỏng / khóa lạ, đăng xuất hủy lần ghi đang hẹn, vào được khi mất mạng có phiên lưu, không vào được khi chưa đăng nhập trên máy, 401 vẫn về đăng nhập, đăng xuất xóa bản lưu); backend 250 (+4: phục vụ giao diện, lưu đệm, chặn đọc ngoài thư mục, API không đổi); e2e `e2e-may-chu/tai-lai-offline.spec.ts` (Chromium tắt mạng thật → tải lại trang → bán TAM0001 → có mạng tự gửi HD000001) + e2e backend 7/7.
- **Chủ dự án:** chạy thử tại cửa hàng bằng `cd frontend && npm run build:may-chu`, `cd backend && npm start`, mở http://127.0.0.1:3001 (không dùng `npm run dev:backend` cho máy POS). Máy POS phải mở trang khi CÓ mạng ít nhất một lần sau mỗi lần cập nhật.

- **Chủ dự án duyệt (18/11, "tiếp tục đi"):** dữ liệu lưu trên máy 24 giờ, danh sách truy vấn lưu, pilot dùng địa chỉ cổng 3001.

#### Khách hỏi mà hết hàng (lost sales) — ✅ 18/11/2026
Chủ dự án chọn làm trước pilot (dữ liệu chỉ có nếu ghi từ ngày đầu) và chốt: (1) ghi **cả 3 trường hợp** — hàng có bán mà hết, còn nhưng không đủ số khách cần, hàng cửa hàng chưa kinh doanh (mô tả ngắn); (2) AI **đánh dấu ngày thiếu hàng + nêu trong lý do**, không cộng số lượng khách nói vào cầu; (3) xem ở **báo cáo riêng** và **Tổng quan**.
- [x] **DMC-24:** index `Nhu_cau_bi_mat {ngayNghiepVu, thoiDiem}` (collection đã có từ Phase 4; chỉ thêm index). DB phát triển: `./database/local/rsmart-mongo.sh apply-schema`.
- [x] **API** (dịch vụ dùng chung `frontend/src/nghiep-vu/services/nhuCauBiMat.ts`): `POST /nhu-cau-bi-mat` (quyền bán hàng; mặt hàng HOẶC mô tả 2–120 ký tự; số lượng theo đơn vị cơ bản, đơn vị rời chỉ số nguyên; gắn ca đang mở; cùng người + cùng mặt hàng / mô tả trong 60 giây → trả lần trước, không ghi thêm), `GET /bao-cao/khach-hoi-het-hang` (gom theo mặt hàng: số lần, số ngày, tổng khách cần, có thể bán hiện tại; hàng chưa kinh doanh; 200 lần ghi gần nhất), `TongQuan.khachHoiHetHang` (hôm nay + 5 mặt hàng đứng đầu).
- [x] **POS:** phím **F7** / nút "Khách hỏi mà hết hàng (F7)"; quét hàng hết → nhắc F7 và điền sẵn mặt hàng đó (hoặc dòng đang chọn); Enter để ghi; cần có mạng.
- [x] **Báo cáo › Khách hỏi hết hàng** (xuất Excel) + dòng "Khách hỏi mà hết hàng hôm nay" trong ô Cảnh báo kho của Tổng quan.
- [x] **AI** (envelope 1.6): `rsmart_data` đọc mã hàng / mô tả / số lượng / thời điểm (không đọc người ghi, ca); `rsmart_sales_history` coi ngày có khách hỏi mà hết là ngày bị kiểm duyệt (bỏ khỏi trung bình dự báo); AI-02 / AI-04 thêm `lostSalesCount7d` + câu trong lý do.
- [x] **Kiểm chứng:** web 413 test (+8: ghi 3 trường hợp + ca, kiểm dữ liệu, bấm lặp, quyền, báo cáo + Tổng quan, POS F7 điền sẵn + Enter, hàng chưa kinh doanh, trang báo cáo / Tổng quan), backend 253 (+3 song sinh + kiểu BSON + index), AI 306 (+6: đọc không có người ghi, kiểm duyệt không cộng số lượng, bỏ hàng chưa kinh doanh / ngoài khoảng, cửa sổ 7 ngày, lý do AI-02 / AI-04); e2e `e2e-backend/khach-hoi.spec.ts` + e2e backend 19/19, bản demo 20/20.

- **Chủ dự án duyệt (18/11, "tiếp tục"):** F7, chống bấm lặp 60 giây, cần có mạng, mô tả 2–120 ký tự, lý do đếm 7 ngày, báo cáo mặc định 7 ngày.

#### Máy chủ tự bật khi mở máy — ✅ 18/11/2026
Chủ dự án chốt: máy chủ chạy trên **chính máy Mac phát triển**; tự chạy **khi đăng nhập Mac** (không cần quyền quản trị); **giữ máy thức khi cắm sạc**; **chạy bù** sao lưu / AI khi lỡ giờ.
- [x] **Sửa lỗi hẹn giờ:** setTimeout dài của Node trên macOS đứng yên khi máy ngủ → sao lưu / AI trễ đúng bằng thời gian ngủ, máy tắt thì bỏ đêm đó. Nay `backend/src/lichHangNgay.ts`: nhịp 30 giây so giờ thực, thức dậy sau giờ chạy → chạy một lần (ngủ nhiều đêm cũng một lần).
- [x] **Chạy bù khi khởi động:** sao lưu khi bản mới nhất cũ hơn 24 giờ (chưa có bản nào cũng chạy); AI khi chưa chạy kể từ 02:00 gần nhất (theo `export_status.json`, tính cả "Chạy AI ngay"); thứ Hai vẫn chạy thêm huấn luyện lại.
- [x] **`npm run tu-khoi-dong -- bat | trang-thai | tat | xem`** (`backend/scripts/tu-khoi-dong.ts`, `src/tuKhoiDong.ts`): dựng giao diện bản build, dừng MongoDB đang chạy tay, cài 2 LaunchAgent `vn.rsmart.mongodb` / `vn.rsmart.may-chu` (chạy lại khi thoát lỗi, để yên khi tắt êm; PATH Homebrew; node theo liên kết ổn định `/opt/homebrew/bin/node`), chờ máy chủ trả lời. Từ chối khi cổng 3001 đang có chương trình khác. `rsmart-mongo.sh status` báo khi tự khởi động đang bật.
- [x] **Giữ máy thức:** máy chủ chạy `caffeinate -s -w <pid>` (chỉ khi cắm sạc, tự thoát theo máy chủ); nhật ký máy chủ mức `warn`.
- [x] **Kiểm chứng:** backend 260 test (+7: chạy đúng giờ, ngủ qua nhiều đêm chạy một lần, chạy bù / không / lỗi khi kiểm, ngưỡng 24 giờ sao lưu, AI chạy bù + thứ Hai, nội dung + `plutil -lint` file cấu hình); thử thật với launchd bằng tác vụ tạm (thoát lỗi → chạy lại, thoát 0 → để yên, PID ghi đúng tiến trình — đã gỡ); `caffeinate -s -w` tự thoát theo tiến trình.
- **Chủ dự án:** `cd backend && npm run tu-khoi-dong -- bat` (một lần; chạy lại sau mỗi lần cập nhật code). Tài khoản Mac phải đăng nhập sẵn (khóa màn hình vẫn chạy); cắm sạc; không gập nắp.

### Phase 7 — Pilot (2–4 tuần)
1 cửa hàng thật, AI ở shadow mode trong 2 tuần đầu rồi chuyển sang advisory. Đo: thời gian bán/hóa đơn, lệch tồn khi kiểm kê, lượng hủy hàng, tỷ lệ chấp nhận đề xuất AI và lý do từ chối. Đạt ≥ 90 ngày dữ liệu thật thì retrain AI-01 (CLAUDE.md §16.3).

#### Theo dõi chạy thử (DMC-25) — ✅ 18/11/2026
Chủ dự án chốt: đo thời gian bán **từ món đầu tiên tới thanh toán xong**; mục tiêu theo kế hoạch và **sửa được**.
- [x] **POS đo tự động:** mốc ở món đầu tiên của hóa đơn (xóa hết giỏ rồi thêm lại → đo lại), gửi `thoiGianBanGiay` khi thanh toán (cả khi bán offline); số sai bị bỏ qua, không chặn bán. Lưu `Hoa_don.thoiGianBanGiay` (int, tùy chọn).
- [x] **Báo cáo › Theo dõi chạy thử** (`GET /bao-cao/chay-thu`, quyền `BAO_CAO_XEM`): 4 chỉ tiêu có mục tiêu — bán 5 món (trung vị giây/món × 5, bỏ hàng tặng và hóa đơn treo > 30 phút) ≤ 30 giây, lệch tồn kiểm kê theo giá trị ≤ 2%, ≥ 70% mặt hàng đang bán có giao dịch, ≥ 14 ngày bán thật; 3 chỉ số theo dõi — hủy hàng (giá trị chỉ khi xem được giá vốn), khách hỏi mà hết hàng, phản hồi đề xuất AI + lý do sửa / từ chối; bảng 8 tuần (thứ Hai – Chủ nhật); số ngày còn lại tới 90 ngày hóa đơn (huấn luyện lại AI-01). Đọc từ ngày khởi tạo, tối đa 120 ngày.
- [x] **Sửa mục tiêu** (`PUT /cau-hinh/muc-tieu-chay-thu`, quyền `CAU_HINH_SUA`, nhật ký `DOI_MUC_TIEU_CHAY_THU`) → `Cau_hinh.chayThu`.
- [x] **Áp schema** lên DB phát triển (`rsmart-mongo.sh apply-schema`), đối soát khớp.
- [x] **Kiểm chứng:** web 422 test (+9), backend 265 (+2: hóa đơn có thời gian bán qua validator MongoDB thật, báo cáo / sửa mục tiêu giống hệt bản demo), AI 306 (bộ hóa đơn mẫu sinh lại), e2e demo 20/20.
- **Danh sách việc cho chủ cửa hàng:** [`docs/chay-thu-tai-cua-hang.md`](docs/chay-thu-tai-cua-hang.md) (trước ngày mở bán / ngày mở bán / hằng ngày, hằng tuần / sự cố). Phát hiện khi soạn: 696/696 giá bán chưa xác minh, 696/696 mã vạch là mã nội bộ (đầu 20) — phải xử lý trước khi bán.
- **Mã vạch thật & giá bán từ file** (chủ dự án chốt 18/11: thêm cột vào file Excel đếm tồn): cột "Mã vạch thật (quét)" + "Giá bán (VND)" (+ "Giá bán hiện tại" tham khảo) trong file mẫu tồn đầu kỳ; màn Hàng hóa › **Mã vạch & giá từ file** (`POST /san-pham/ma-vach-gia/kiem-tra`, `POST /san-pham/ma-vach-gia`, quyền `HANG_HOA_SUA` + `GIA_BAN_SUA` khi có giá): kiểm tra từng dòng theo số hàng Excel, ghi tất cả hoặc không; mã thật → mã vạch phụ (giữ mã nội bộ), giá qua quy tắc giá + `Lich_su_gia`, mặt hàng có giá trong file → `giaDaXacMinh = true`. Sửa kèm: ô giá không đọc được không còn bị coi là "trống" (tồn đầu kỳ từng âm thầm dùng giá vốn mặc định). Test: web 427, backend 266.
- **E2E luồng chạy thử** (`frontend/e2e-backend/chay-thu.spec.ts`): chủ cửa hàng tải file mã vạch thật + giá → thu ngân quét mã thật trên POS → đúng giá → thanh toán → Theo dõi chạy thử hiện thời gian bán. e2e backend 20/20, bản build mất mạng 1/1.
- **Diễn tập khôi phục sao lưu** (18/11): sao lưu mới → `npm run khoi-phuc -- … --vao rsmart_dien_tap` → so 32 collection / 3.379 document (mã băm nội dung), 102 index, validator: khớp hết; `npm run doi-soat` trên bản khôi phục: khớp; xóa database diễn tập. **Phát hiện & sửa:** (1) MongoDB chạy bằng LaunchAgent chỉ được mở 256 file (launchd mặc định) — đang mở 258, khôi phục thêm một database thì "Too many open files" → LaunchAgent đặt `NumberOfFiles` 10.240 (= kern.maxfilesperproc); (2) công cụ khôi phục chạy `mongorestore --quiet` nên lỗi chỉ báo "mã 1" → bỏ `--quiet`, in dòng `Failed:`. (3) Quy tắc giữ bản sao lưu chỉ giữ bản MỚI NHẤT mỗi ngày → bản tự sao lưu trước `init-db --ban-that` (14:36) bị bản tạo tay cùng ngày xóa. **Chủ dự án chốt:** giữ MỌI bản trong 48 giờ + bản trước thao tác lớn (`rsmart_…_truoc-<thao-tac>.rsmb`) giữ vĩnh viễn; sau 48 giờ vẫn 14 ngày + 8 Chủ nhật. Bản giữ vĩnh viễn tự tạo trước: chuyển bán thật, `init-db --force` (trước đây không sao lưu), khôi phục `--ghi-de` (trước đây không sao lưu); `npm run sao-luu -- --truoc <thao-tac>`; màn Sao lưu dữ liệu gắn nhãn.
- **VietQR động** (P2 §4 — chủ dự án chọn 18/11): Thiết lập › Cửa hàng › *Nhận chuyển khoản qua VietQR* (18 ngân hàng + nhập mã BIN, số tài khoản, tên chủ tài khoản chuẩn hóa in hoa không dấu, QR thử 1.000đ để chuyển thật kiểm tra; nhật ký trước/sau). POS thanh toán chuyển khoản: QR EMVCo/NAPAS (`QRIBFTTA`) đúng số tiền + nội dung `RSM <mã tham chiếu>`, sinh trên máy (dùng được khi mất mạng); nội dung lưu vào mã giao dịch để đối chiếu sao kê. Chưa đối soát tự động (webhook ngân hàng). Kiểm chứng: CRC-16 theo giá trị chuẩn, giải mã QR từ ảnh chụp màn hình bằng OpenCV ra đúng chuỗi + CRC; QR luôn vuông (phát hiện QR thử bị bóp méo). Test: web 440.
- **In tem mã vạch** (P0 §6.1 còn thiếu — chủ dự án chốt 18/11: máy in tem nhiệt dạng cuộn; tem = tên + giá + mã vạch; in từ Danh sách hàng hóa): chọn nhiều hàng (giữ qua trang / tìm kiếm) → In tem → đơn vị (lẻ / quy đổi), số tem, khổ 40×30 / 50×30 / 35×22 mm (nhớ trên máy) → in qua trình duyệt, mỗi tem một trang. EAN-13 vẽ SVG tự viết (`domain/ean13.ts`, test giải mã ngược theo bảng GS1). Kiểm chứng trên Chromium: PDF đúng 3 trang 40×30 mm (phát hiện & sửa: phần còn lại của trang chiếm chỗ → thừa trang trắng = phí tem). Test: web 434, e2e demo 21.
- **Sửa giá tay = giá đã xác minh** (chủ dự án đồng ý 18/11): đổi giá ở Thiết lập giá hoặc form hàng hóa (quyền `GIA_BAN_SUA`) → `giaDaXacMinh = true`, `nguonGia` ghi nơi sửa; sửa form không đổi giá thì giữ nguyên. Test: web 430.
- **Tiến độ chuẩn bị mở bán** (chủ dự án chọn 18/11): thẻ trên Theo dõi chạy thử — mặt hàng đang bán đã có tồn / giá đã xác minh / có mã vạch thật (mã cân PLU tính là có) + tải danh sách còn thiếu (.xlsx cùng tên cột file đếm tồn). Test: web 429, backend 268.
- Tự khởi động đã bật trên máy chủ (18/11); lần đầu mất ~3–4 phút mới trả lời (nghi macOS hỏi quyền thư mục Downloads — đã chuyển dự án sang `~/RSMart`). Máy chủ nay **chờ MongoDB tối đa 2 phút** khi khởi động (`connectMongoCho`) thay vì thoát lỗi rồi để launchd chạy lại — hết dòng lỗi đỏ trong nhật ký mỗi lần mở máy.
- Cùng ngày: sửa Tổng quan lỗi 500 ở chế độ bán thật (lịch sử bán mô phỏng tự tắt khi bán thật — `02e919a`).

#### Máy chủ trên mạng (VPS) — 02/12/2026
Chủ dự án chọn **B: cửa hàng chạy trên máy chủ thuê, dùng qua đường link HTTPS** (thay máy Mac tại quầy).
- [x] **Đóng gói Docker** (`deploy/`): image `app` (giao diện bản build + API + Python 3.13/LightGBM + mongodump/mongorestore), MongoDB 8 replica set có đăng nhập (keyfile tự sinh, chỉ mở 127.0.0.1), Caddy tự xin HTTPS. `deploy/rsmart.sh`: setup (mật khẩu ngẫu nhiên vào `deploy/.env`, nhập khóa sao lưu máy cũ), init-db [--ban-that], khoi-phuc (chuyển dữ liệu từ Mac), up, mat-khau, cap-nhat (sao lưu trước → dựng lại → apply-schema), status / logs / sao-luu / doi-soat / shell. Hướng dẫn: [deploy/README.md](deploy/README.md).
- [x] **Máy chủ ra Internet:** header bảo mật cho mọi phản hồi (CSP chỉ mã của RSMart, chống nhúng trang, HSTS khi HTTPS), giới hạn 1.500 yêu cầu API/phút/IP; bản sao lưu **Tải về** (Thiết lập › Sao lưu, `GET /sao-luu/tai-ve`) để giữ bản ngoài VPS.
- [ ] Chủ cửa hàng: thuê VPS + tên miền, chạy theo deploy/README.md (chuyển dữ liệu từ Mac bằng sao lưu → khôi phục), tắt máy chủ trên Mac.

---

## 6. Quy ước kỹ thuật cho `frontend/`

- **TypeScript strict.** Không dùng `any` trong `api/` và `domain/`.
- **Tên field khớp MongoDB** (`maSKU`, `soLuongTon`, `hanSuDung`…). Nhãn tiếng Việt chỉ ở tầng hiển thị.
- **Tiền:** `number` nguyên (VND), format bằng `MoneyText`; không cộng tiền bằng số thực rồi mới làm tròn.
- **Ngày:** chỉ dùng `domain/date.ts`; cấm `new Date().toISOString().slice(0,10)`.
- **Số lượng:** hiển thị và nhập theo `choPhepSoLe` của đơn vị.
- **Phân quyền:** dùng `RoleGate` ở giao diện, nhưng coi đó là UX; quyền thật kiểm tra ở backend.
- **Trạng thái tải/lỗi/rỗng:** mọi màn hình có đủ 3 trạng thái (MSW giả lập được).
- **Phím tắt POS:** `F2` tìm hàng · `F4` khách hàng · `F6` giảm giá · `F8` hóa đơn mới · `F9` thanh toán · `Esc` hủy dòng (khớp CLAUDE.md §10).
- **Test:** `domain/*` có độ phủ ≥ 90%; mỗi màn hình có ít nhất 1 test render và 1 test luồng chính.

---

## 7. Rủi ro & cách giảm thiểu

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Prototype phình thành frontend "thật" nhưng chất lượng kém | Cao | Viết theo chuẩn production ngay từ đầu (TS strict, test domain, contract-driven) |
| Logic mock khác backend, UI "đẹp" nhưng sai nghiệp vụ | Cao | Logic nằm trong `domain/*` có test; backend dùng lại hoặc pass cùng bộ test |
| Ôm quá nhiều tính năng (KiotViet có hàng trăm) | Cao | Chỉ làm P0/P1 ở CLAUDE.md §6; mọi yêu cầu mới vào `ui-feedback.md` để xếp hạng |
| Lệch múi giờ, lệch 1 ngày ở HSD/KM | Cao | `domain/date.ts` duy nhất + test; migration M1 |
| Fixture quá lớn làm trình duyệt chậm | Trung bình | Hóa đơn chi tiết chỉ 7 ngày; báo cáo dùng aggregate; lazy-load theo route |
| Dữ liệu mang thương hiệu WinMart khi demo | Trung bình | Q9 + M11 |
| Sửa DB 2 lần | Trung bình | DB chỉ đổi ở Phase 4, sau UI freeze |
| Hai repo (`~/Downloads/retailsmart` và `~/RETAILSMART`) lệch nhau | Trung bình | Q1 ở Phase 0 |

---

## 8. Checklist tiến độ tổng

- [x] Phase 0 — Chuẩn bị (13/11/2026)
- [x] Phase 1 — Khung ứng dụng (13/11/2026)
- [x] Phase 2 / UI-1 — Hàng hóa & kho (13/11/2026)
- [x] Phase 2 / UI-2 — POS & hóa đơn (13/11/2026)
- [x] Phase 2 / UI-3 — Mua hàng, đối tác, KM, sổ quỹ (14/11/2026)
- [x] Phase 2 / UI-4 — Tổng quan, báo cáo, AI Center, thiết lập (14/11/2026)
- [x] Phase 3 — UI freeze ✍️ chủ dự án ký duyệt (15/11/2026; 3.3 thử người dùng thật còn mở)
- [x] Phase 4 — Database chuẩn hóa (15/11/2026; nối AI vào DB mới chuyển sang S1)
- [x] Phase 5 — Backend MVP (B1 ✅ nền tảng, đăng nhập, mật khẩu tạm · B2 ✅ kho, đối soát kho · B3 ✅ mua hàng & đối tác — 16/11 · B4 ✅ POS, trả hàng, sổ quỹ, kết ca · B5 ✅ KM, báo cáo, AI, thiết lập · B6 ✅ Phụ lục C trên backend, đối soát, POS bán khi mất mạng — 17/11/2026; Gate đạt)
- [x] Phase 6 — AI S1 (sửa lỗi chặn + AI đọc DB rsmart, 16/11/2026) · S2 (lịch sử bán từ hóa đơn, baseline MA14 + mô hình song song, AI-05 trên hóa đơn — 17/11/2026) · S3 (AI-01 v4 21 ngày + P50/P90/P95, bảng điểm phương pháp, quản lý bật — 17/11/2026) · S4 (AI-02 theo xác suất hết hàng + cảnh báo phụ, AI-04 phân vị / newsvendor / ABC-XYZ / điều kiện NCC, mô phỏng chính sách — 17/11/2026) · S5 (AI-03 tối ưu theo độ co giãn + giờ vàng + tồn chậm, AI-05 phản thực + khoảng tin cậy, F-16 — 18/11/2026) · S6 (chạy ngầm theo module, máy chủ chạy AI 02:00, theo dõi đề xuất ngầm / lệch dữ liệu, huấn luyện lại khi đủ 90 ngày — 18/11/2026) · sao lưu MongoDB mã hóa hằng đêm (18/11/2026) · S7 (AI-01 v5 học thêm hóa đơn thật KiotViet của cửa hàng khác — 19/11/2026) · S8 (khởi động AI: lịch sử 90 ngày mô phỏng + hóa đơn khi < 28 ngày bán thật, đề xuất chạy ngầm — 19/11/2026) · S9 (mùa vụ / lễ tết / thời tiết + Lịch mùa vụ — 19/11/2026)
- [ ] Phase 7 — Pilot (theo dõi chạy thử DMC-25 ✅ 18/11/2026; chờ cửa hàng bán thật)

---

## Phụ lục A — Đánh giá database `Chuoi_Ban_le` (2026-11-12)

**Phạm vi:** snapshot export lúc `2026-11-12T05:33Z`: `San_pham` (691), `Danh_muc` (44), `Don_vi_tinh` (36), `Ton_kho` (691), `Lo_hang` (1.000), `Khuyen_mai` (34). Không truy cập trực tiếp MongoDB và backend (không có trong thư mục). Validator/index **chưa kiểm chứng được**.

**Kết luận:** ✅ **Đạt làm dữ liệu mẫu cho AI** · ❌ **Chưa đạt cho hệ thống bán lẻ kiểu KiotViet.**

### A.1 Những gì đã tốt (giữ nguyên)
- Toàn vẹn tham chiếu 100%: mọi `maDanhMuc`, `maDonVi`, `maSKU`, `maDanhMucCha` đều tồn tại; không trùng `maSKU`/`maLoHang`; mỗi SKU có đúng 1 `Ton_kho`.
- Tiền: VND nguyên, giá bán là bội số 100; không có SKU nào giá bán < giá vốn; tổng tiền lô = đơn giá × số lượng.
- Lô hàng: NSX ≤ ngày nhập < HSD; không tồn âm; tồn ≤ lượng nhập; SKU theo dõi HSD thì lô có HSD và ngược lại.
- **`Ton_kho.soLuongTon` = Σ `Lo_hang.soLuongTon` cho 691/691 SKU**; số lô ghi nhận khớp.
- Đơn vị tính: đơn vị rời không có tồn lẻ; đơn vị lô khớp đơn vị sản phẩm.
- Nhãn nguồn dữ liệu (`loaiDuLieu`, `trangThaiXacMinh`, `ghiChu`) rõ ràng và trung thực.

### A.2 Vấn đề phát hiện
| ID | Mức | Vấn đề | Bằng chứng | Sửa ở |
|---|---|---|---|---|
| **D-01** | Chặn | Thiếu phần lớn collection nghiệp vụ: hóa đơn, phiếu nhập, ledger, kiểm kho, xuất hủy, trả hàng, khách hàng, người dùng, sổ quỹ, ca, cửa hàng, NCC–SP. 1.000 lô **không có phiếu nhập gốc**, nên không truy vết được nguồn tồn kho. `Nha_cung_cap` không có trong snapshot (lô tham chiếu 26 mã NCC) | Snapshot chỉ có 6 collection; `Chi_tiet_hoa_don` rỗng | M7, M8 |
| **D-02** | Chặn | `San_pham` **không có mã vạch**, nên POS không quét được | Không có field nào kiểu `maVach`/barcode | 0.5 (fixture), M4 |
| **D-03** | Chặn | Không có đa đơn vị tính: `heSoQuyDoi = 1` cho cả 1.000 lô; không có danh sách đơn vị quy đổi + giá theo đơn vị (thùng/lốc/chai) | `heSoQuyDoi: {1: 1000}` | M4 |
| **D-04** | Chặn | Quy ước ngày lẫn lộn: giờ trong `Lo_hang` là 15:00Z/17:00Z/19:00Z/23:00Z; `Khuyen_mai` là 00:00Z (= 07:00 giờ VN). **445/820 `hanSuDung` (54%) có ngày UTC khác ngày giờ VN**, nên code cắt `[:10]` (đang dùng trong AI) đọc HSD lệch 1 ngày | Ví dụ `2027-03-02T19:00:00Z` là 03/03 giờ VN | 0.5, M1, 4.3 |
| **D-05** | Cao | `Ton_kho` lưu cứng các field phụ thuộc "hôm nay" (`soLuongCoTheBanThamKhao`, `soLuongQuaHanThamKhao`, `soLuongSapHetHan7Ngay`, `soLuongKhaDungThamKhao`, `ngayHetHanSomNhatThamKhao`), nên đã cũ: **96 SKU** sai so với tính lại tại 12/11 | `thoiDiemDoiChieu = 2026-10-08` cho cả 691 | M5 |
| **D-06** | Cao | Cây danh mục không nhất quán: 9/11 danh mục gốc chứa thẳng toàn bộ sản phẩm, **29 danh mục con rỗng** (Sữa tươi, Dầu ăn, Rau lá…); chỉ 2 gốc dùng cấp con, và `DM_THUC_PHAM_CHE_BIEN` vẫn có 4 SP ở cấp cha. Đây cũng là gốc của lỗi AI F-02 | Ví dụ `DM_SUA`: 32 SP ở cha, 3 con đều 0 | M2 |
| **D-07** | Cao | 10 cặp SKU trùng tên, giá khác nhau; có cặp khác danh mục: "Trứng gà ta sạch… hộp 10 quả" nằm ở cả `DM_THIT_HAI_SAN` và `DM_SUA` | `SP_233`/`SP_715`, `SP_265`/`SP_523`… | M3 |
| **D-08** | Cao | `Khuyen_mai` chỉ có 2 loại (giảm %/giảm tiền theo dòng), phạm vi danh mục/SP; `quyTacTinhTien` là **văn bản tự do**, máy không đọc được; chưa có KM hóa đơn, mua X tặng Y, giá theo SL, voucher, điểm; chưa có phạm vi chi nhánh/nhóm KH; `khungGio` chưa dùng (0/34) | `loaiKhuyenMai`: 28 + 6 | M10 |
| **D-09** | Cao | Dữ liệu tồn "đông cứng" từ 08/10: **209 lô hết hạn vẫn còn 5.147 đơn vị** chưa xuất hủy; 109 SKU không còn tồn hợp lệ (gây ra 109 `OUT_OF_STOCK` ở AI-02) | Ngày nhập lô 08/09–07/10/2026 | M8, M9 |
| D-10 | Trung bình | Giá: 1 giá/SP tại `CH001`, không có lịch sử giá, không có bảng giá; `giaVonThamKhao` là giá tham khảo chứ không phải giá vốn bình quân theo kho. Biên lợi nhuận 20,0–42,9% (trung vị 31%), khá đồng đều so với thực tế ngành hàng tiêu dùng (sữa, gạo, mì thường biên thấp hơn), nên rào chắn biên 5% của AI-03 hầu như không bao giờ được kích hoạt khi test | Phân phối biên | M5, M7 (`Lich_su_gia`) |
| D-11 | Trung bình | `mucTonToiThieu/ToiDa/diemDatHangLai` = `null` 691/691; giữ chỗ và chờ nhập = 0 cho mọi SKU, nên không demo được cảnh báo theo định mức hay hàng đang về | — | M5 |
| D-12 | Trung bình | `loaiSanPham` là văn bản tự do 20 giá trị trùng nghĩa với danh mục ("Bánh kẹo", "Mỹ phẩm"…). Nên đổi thành enum loại hàng (`HANG_HOA/DICH_VU/COMBO`) như KiotViet | — | M4 |
| D-13 | Thấp | `maSKU` không đệm số 0 (`SP_01`…`SP_715`), nên sắp xếp chuỗi sai thứ tự (`SP_100` < `SP_11`) | — | M4 (`maHienThi`) |
| D-14 | Thấp | `anhSanPham` rỗng 691/691 | — | M4 + ảnh placeholder theo nhóm hàng |
| D-15 | Trung bình | **59% sản phẩm (407/691) mang nhãn riêng của WinMart** (`TH_WINMART_GOOD` 240, `_HOME` 83, `_COOK` 65, `TH_VINMART_CARE` 19), dễ bị hiểu nhầm là có liên kết khi demo/công bố | `maThuongHieu` | Q9, M11 |
| D-16 | Trung bình | Trạng thái mô phỏng nằm trong field nghiệp vụ: `trangThaiLo = MO_PHONG_CHUA_KIEM_DINH` (1.000/1.000), `Khuyen_mai.trangThai = MO_PHONG_CHUA_PHAT_SINH` (34/34); `dieuKienBaoQuan = CHUA_XAC_NHAN_THEO_NHAN_HANG` cho mọi lô | — | M6 |
| D-17 | ? | Chưa kiểm chứng được `$jsonSchema` validator và index (snapshot không thể hiện) | — | 4.1, M12 |

---

## Phụ lục B — Sơ đồ màn hình & route

| Menu | Route | Sprint |
|---|---|---|
| Tổng quan | `/tong-quan` | UI-4 |
| Hàng hóa → Danh sách | `/hang-hoa`, `/hang-hoa/:maSKU` | UI-1 |
| Hàng hóa → Thiết lập giá | `/hang-hoa/thiet-lap-gia` | UI-1 |
| Hàng hóa → Kiểm kho | `/hang-hoa/kiem-kho`, `/hang-hoa/kiem-kho/:ma` | UI-1 |
| Hàng hóa → Xuất hủy | `/hang-hoa/xuat-huy` | UI-1 |
| Giao dịch → Hóa đơn / Trả hàng | `/giao-dich/hoa-don`, `/giao-dich/tra-hang` | UI-2 |
| Giao dịch → Đặt hàng nhập / Nhập hàng / Trả hàng nhập | `/giao-dich/dat-hang-nhap`, `/giao-dich/nhap-hang`, `/giao-dich/tra-hang-nhap` | UI-3 |
| Đối tác → Khách hàng / Nhà cung cấp | `/doi-tac/khach-hang`, `/doi-tac/nha-cung-cap` | UI-3 |
| Khuyến mại | `/khuyen-mai`, `/khuyen-mai/:ma` | UI-3 |
| Sổ quỹ | `/so-quy` | UI-3 |
| Báo cáo | `/bao-cao/cuoi-ngay`, `/bao-cao/ban-hang`, `/bao-cao/hang-hoa` | UI-4 |
| AI | `/ai/du-bao`, `/ai/canh-bao-ton-kho`, `/ai/de-xuat-nhap-hang`, `/ai/de-xuat-giam-gia`, `/ai/hieu-qua-khuyen-mai` | UI-4 |
| Thiết lập | `/thiet-lap/cua-hang`, `/thiet-lap/nguoi-dung`, `/thiet-lap/quy-tac-kinh-doanh`, `/thiet-lap/mau-in` | UI-4 |
| **Bán hàng (POS)** | `/ban-hang` (layout riêng, toàn màn hình) | UI-2 |
| Kết ca | `/ban-hang/ket-ca` | UI-2 |

## Phụ lục C — Kịch bản demo "Một ngày ở cửa hàng"

1. **07:00** Quản lý đăng nhập, xem **Tổng quan**: số mặt hàng hết hàng, lô sắp hết hạn, đề xuất AI chờ duyệt. Con số phụ thuộc dữ liệu demo và ngày chạy (FB-07) — với seed hiện tại, chạy ngày 14/11/2026: 123 mặt hàng hết hàng, 1 lô sắp hết hạn, 170 đề xuất nhập + 1 đề xuất giảm giá.
2. Mở **AI → Đề xuất nhập hàng**, sửa SL 1 dòng, duyệt nhóm NCC sữa, được **Đặt hàng nhập nháp**.
3. **08:00** Hàng về: **Nhập hàng** từ đơn đặt, nhập lô + HSD; tồn và giá vốn bình quân thay đổi.
4. **08:30** Nhập rau củ (Cam sành, Bí ngòi) để có hàng bán theo kg — seed không còn lô hàng cân nào bán được (FB-15). **Xuất hủy** các lô đã hết hạn (lý do `HET_HAN`); báo cáo HSD hết đỏ.
5. **09:00** Thu ngân mở ca, **bán 10 hóa đơn** ở POS: quét mã vạch, hàng KG lẻ, KM bánh kẹo tự áp dụng, 1 hóa đơn trả bằng VietQR, 1 hóa đơn chia 2 phương thức thanh toán.
6. Khách **trả 1 món**, hoàn tiền theo giá đã giảm, hàng nhập lại đúng lô.
7. **AI → Đề xuất giảm giá**: sửa mức AI đề xuất (10%) thành 20% cho lô sữa chua uống cận hạn (seed: HSD 17/11, còn 3 ngày tính từ 14/11) rồi duyệt, được KM nháp theo lô.
8. **Kiểm kho** nhóm đồ uống: lệch 2 chai, cân bằng kho.
9. **21:00** Kết ca: đếm tiền, chênh lệch 0đ.
10. Xem **Báo cáo cuối ngày** và **Xuất nhập tồn**; số liệu khớp với Tổng quan và Sổ quỹ.
11. Mở **AI → Hiệu quả khuyến mại**, xem scorecard KM bánh kẹo.

**Đạt khi:** chạy hết 11 bước trên prototype (Phase 3) và sau đó trên backend thật (Phase 5) mà không có số liệu nào mâu thuẫn giữa các màn hình.

> Từ 16/11/2026 (S1, luật nghiêm F-04): khi chưa có hóa đơn thật, AI không có đề xuất nhập/giảm giá → bước 2 và 7 chỉ chạy với bộ đầu ra AI cố định 12/11 (`RSMART_AI_FIXTURES=frozen npm run dev`; e2e luôn dùng bộ này).
