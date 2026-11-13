# RSMart — Giao diện web (React + Ant Design)

Giao diện quản trị & POS của RSMart. Hiện là **prototype chạy trên dữ liệu demo** (`database/seed`) qua API giả lập (MSW). Khi có backend (Phase 5) chỉ cần đặt `VITE_USE_MOCK=false`, code giao diện giữ nguyên.

## Chạy

Yêu cầu: Node ≥ 22.18 (máy dev đang dùng 26.10), npm 11.

```bash
cd web
npm install          # lần đầu
npm run dev          # http://127.0.0.1:5173  (tự sinh dữ liệu demo trước khi chạy)
```

Trang nên xem đầu tiên: **Thiết lập → Giao diện & màu sắc** (`/thiet-lap/giao-dien`).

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
├── app/          # theme & màu thương hiệu (brand.ts — nguồn duy nhất), menu/route (navigation.ts), providers
├── layouts/      # AdminLayout (header 2 tầng + menu ngang + nút "Bán hàng"), PosLayout (toàn màn hình)
├── pages/        # màn hình; màn hình chưa xây hiển thị ComingSoon kèm phase
├── components/   # thành phần dùng chung: MoneyText, QtyText, DateText, ExpiryTag, BrandTag, CtaButton…
├── api/          # ★ hợp đồng dữ liệu (types.ts), client, hook TanStack Query
├── domain/       # ★ logic nghiệp vụ thuần, độ phủ test 100%: tiền, số lượng, ngày giờ VN, hạn dùng, tìm kiếm không dấu
├── mocks/        # API giả lập MSW: handlers/, db.ts (nạp lười fixtures), ejson.ts
├── config/       # biến môi trường
└── test/         # thiết lập test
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

## Thêm một API mới

1. Khai báo kiểu trong `src/api/types.ts`, khớp DATA_MODEL.md.
2. Viết handler trong `src/mocks/handlers/` (tham số sai → lỗi 400 `{ error: { code, message } }`, không tự sửa).
3. Viết hook trong `src/api/hooks.ts`.
4. Viết test hợp đồng trong `src/mocks/api-contract.test.ts`.

Backend thật (Phase 5) phải pass cùng bộ test hợp đồng này.

## Phiên bản thư viện

Phiên bản được **ghim chính xác** (`.npmrc: save-exact`), chỉ chọn bản đã phát hành ≥ 14 ngày, kèm `package-lock.json`.

- **TypeScript 6.0.x:** chưa lên 7 vì `typescript-eslint` mới hỗ trợ TypeScript < 6.1.
- **`overrides.minimatch = 11.0.3`:** vá lỗ hổng GHSA-g3hv-75wg-m249 trong bộ công cụ ESLint (chỉ ảnh hưởng lúc phát triển). Hiện `npm audit` báo 0 lỗ hổng.
