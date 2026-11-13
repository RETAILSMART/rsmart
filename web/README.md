# RSMart — Giao diện web (React + Ant Design)

Giao diện quản trị & POS của RSMart. Hiện là **prototype chạy trên dữ liệu demo** (`database/seed`) qua API giả lập (MSW). Khi có backend (Phase 5) chỉ cần đặt `VITE_USE_MOCK=false`, code giao diện giữ nguyên.

## Chạy

Yêu cầu: Node ≥ 22.18 (máy dev đang dùng 26.10), npm 11.

```bash
cd web
npm install          # lần đầu
npm run dev          # http://127.0.0.1:5173  (tự sinh dữ liệu demo trước khi chạy)
```

Trang nên xem: **Hàng hóa → Danh sách hàng hóa** (`/hang-hoa`) và **Thiết lập → Giao diện & màu sắc** (`/thiet-lap/giao-dien`).

### Công cụ demo (chỉ khi chạy API giả lập)

Bấm vào tên tài khoản ở góc phải trên:

- **Đổi vai trò:** Chủ cửa hàng / Quản lý / Thu ngân / Thủ kho. Quyền lấy từ `Vai_tro` trong database. Ví dụ: thu ngân không thấy giá vốn, không thấy menu Tổng quan/Báo cáo/AI. Vai trò được nhớ khi tải lại trang.
- **Giả lập lỗi máy chủ:** mọi API dữ liệu trả lỗi 500 để xem các trạng thái lỗi. Khi bật có banner cam kèm nút "Tắt giả lập".

Phím tắt: `/` để tìm nhanh hàng hóa từ bất kỳ trang nào.

## Lệnh

| Lệnh                                    | Việc                                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run dev`                           | Chạy dev server (127.0.0.1:5173)                                                             |
| `npm run fixtures`                      | Sinh dữ liệu demo `src/mocks/fixtures/` từ `../database/seed` (tự chạy trước dev/test/build) |
| `npm test`                              | Unit + component test (Vitest, jsdom, MSW)                                                   |
| `npm run coverage`                      | Độ phủ test lớp nghiệp vụ `src/domain` (ngưỡng ≥ 90%)                                        |
| `npm run e2e`                           | Test trên Chromium thật (Playwright) + chụp màn hình vào `screenshots/`                      |
| `npm run typecheck` / `lint` / `format` | TypeScript strict / ESLint / Prettier                                                        |
| `npm run build` / `preview`             | Build production / xem bản build                                                             |
| `npm run check`                         | Chạy tất cả: typecheck + lint + format:check + test + build. **Chạy trước mỗi commit.**      |

Cấu hình tùy chọn: sao chép `.env.example` thành `.env.local` (không commit).

- `VITE_DEMO_TODAY=2026-11-12`: cố định "hôm nay" để demo luôn giống nhau.
- `VITE_MOCK_DELAY_MS`: độ trễ API giả lập.

## Cấu trúc

```
src/
├── app/          # theme & màu thương hiệu (brand.ts — nguồn duy nhất), menu/route + quyền từng trang (navigation.ts), nhãn tiếng Việt (labels.ts)
├── auth/         # phiên demo (vai trò, giả lập lỗi), usePermissions, RoleGate, RequirePermission (trang 403)
├── layouts/      # AdminLayout (header 2 tầng, menu theo quyền, ô tìm nhanh, nút "Bán hàng"), PosLayout
├── pages/        # màn hình: hang-hoa/ (danh sách + chi tiết), thiet-lap/; màn hình chưa xây hiển thị ComingSoon kèm phase
├── components/   # dùng chung: list/ (khung trang danh sách), MoneyText, QtyText, DateText, ExpiryTag, HsdCell, ProvenanceBanner, QueryError…
├── api/          # ★ hợp đồng dữ liệu (types.ts), client, hook TanStack Query
├── domain/       # ★ logic nghiệp vụ thuần, độ phủ test 100%: tiền, số thập phân, ngày giờ VN, hạn dùng, FEFO, giá sau giảm an toàn
├── lib/          # tiện ích không thuộc nghiệp vụ: csv.ts (xuất CSV cho Excel), storage.ts (localStorage an toàn)
├── mocks/        # API giả lập MSW: handlers/ (kèm xác thực & phân quyền), catalog.ts, db.ts (nạp lười fixtures)
├── config/       # biến môi trường
└── test/         # thiết lập test, renderApp()
scripts/          # build-fixtures.ts (chạy trực tiếp bằng Node, không cần build)
e2e/              # Playwright
```

## Quy ước bắt buộc

- **Tiền** = `number` nguyên VND, hiển thị bằng `MoneyText`/`formatVnd`. **Số lượng** = chuỗi thập phân (`"1.25"`), tính bằng `domain/decimal.ts` / `lineAmount` (BigInt). **Không** cộng trừ tiền hay số lượng bằng số thực.
- **Ngày** chỉ dùng `domain/date.ts`: ngày nghiệp vụ theo giờ Việt Nam (UTC+7). Cấm `toISOString().slice(0, 10)`.
- **Dữ liệu chỉ lấy qua `src/api`** (hook → `apiGet` → `/api/v1/...`). Không import thẳng file JSON vào component.
- **Màu** chỉ lấy từ `app/brand.ts` / theme. Mọi cặp chữ/nền phải đạt WCAG AA ≥ 4.5:1 (có test tự động).
- Import nội bộ dùng **đường dẫn tương đối có đuôi `.ts`/`.tsx`** để cùng một file chạy được trong Vite lẫn Node (`scripts/`).
- Tên field khớp MongoDB (`maSKU`, `soLuongTon`, `hanSuDung`…). Xem `../DATA_MODEL.md`.
- **Quyền:** giao diện chỉ dùng quyền để ẩn/hiện (menu, nút, cột). **Dữ liệu nhạy cảm (giá vốn, giá nhập) do API tự lọc theo vai trò**; không bao giờ lọc ở client. Mỗi mục menu khai báo `quyen` trong `navigation.ts`.
- **Dữ liệu mô phỏng** luôn có `ProvenanceBanner` (CLAUDE.md INV-11).
- **FEFO và giá sau giảm** chỉ tính qua `domain/fefo.ts` và `domain/pricing.ts`. Đây cũng là hiện thực chuẩn để backend (Phase 5) đối chiếu.
- Trạng thái danh sách (bộ lọc, trang, sắp xếp) nằm trên URL (`useSearchParamState`). localStorage chỉ dùng cho tiện ích của riêng người xem (cột hiển thị, panel thu gọn).

## API giả lập hiện có

| Endpoint                                              | Quyền          | Ghi chú                                                                                                                                                                      |
| ----------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /tai-khoan/hien-tai`, `GET /vai-tro`             | đã đăng nhập   | Không bị ảnh hưởng bởi công tắc giả lập lỗi                                                                                                                                  |
| `GET /cua-hang/hien-tai`, `GET /cau-hinh`             | đã đăng nhập   |                                                                                                                                                                              |
| `GET /san-pham`                                       | `HANG_HOA_XEM` | Lọc `q`, `maDanhMuc` (gồm nhóm con), `maThuongHieu`, `tonKho`, `hanDung`, `dangKinhDoanh`; sắp xếp `orderBy`, `orderDirection`; `meta.tongHop` tính trên toàn bộ kết quả lọc |
| `GET /san-pham/:maSKU` (+ `/the-kho`, `/lich-su-gia`) | `HANG_HOA_XEM` | Lô theo thứ tự FEFO; giá vốn/giá nhập chỉ có khi có `GIA_VON_XEM`                                                                                                            |
| `GET /danh-muc`, `GET /thuong-hieu`                   | `HANG_HOA_XEM` | Kèm số sản phẩm                                                                                                                                                              |

Lỗi: `401 CHUA_DANG_NHAP` · `403 KHONG_CO_QUYEN` · `400 THAM_SO_KHONG_HOP_LE` · `404 KHONG_TIM_THAY_*` · `500 LOI_MAY_CHU_GIA_LAP`.
Vai trò demo gửi qua header `X-Demo-Vai-Tro` (chỉ khi `VITE_USE_MOCK` khác `false`); Phase 5 thay bằng token đăng nhập.

## Thêm một API mới

1. Khai báo kiểu trong `src/api/types.ts`, khớp DATA_MODEL.md.
2. Viết handler trong `src/mocks/handlers/`: gọi `authorize(request, { quyen })` trước tiên; tham số sai → lỗi 400 `{ error: { code, message } }`, không tự sửa.
3. Viết hook trong `src/api/hooks.ts`.
4. Viết test hợp đồng trong `src/mocks/api-contract.test.ts` (đối chiếu số liệu bằng phép tính độc lập) và test phân quyền trong `src/mocks/api-auth.test.ts`.

Backend thật (Phase 5) phải pass cùng bộ test hợp đồng này.

## Thêm một trang danh sách

Dùng `ListPageLayout` + `FilterSection` + `SummaryBar` (`components/list/`), `useSearchParamState` cho bộ lọc trên URL, `useColumnVisibility` + `ColumnSettings` cho cột. Mẫu đầy đủ: `pages/hang-hoa/HangHoaListPage.tsx`.

## Phiên bản thư viện

Phiên bản được **ghim chính xác** (`.npmrc: save-exact`), chỉ chọn bản đã phát hành ≥ 14 ngày, kèm `package-lock.json`.

- **TypeScript 6.0.x:** chưa lên 7 vì `typescript-eslint` mới hỗ trợ TypeScript < 6.1.
- **`overrides.minimatch = 11.0.3`:** vá lỗ hổng GHSA-g3hv-75wg-m249 trong bộ công cụ ESLint (chỉ ảnh hưởng lúc phát triển). Hiện `npm audit` báo 0 lỗ hổng.
