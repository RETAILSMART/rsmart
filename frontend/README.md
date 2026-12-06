# RSMart — Giao diện web (React + Ant Design)

Giao diện quản trị & POS của RSMart, chạy trên **máy chủ backend thật** (`../backend`, MongoDB). **Từ 19/11/2026 không còn bản demo cho người dùng** (chủ dự án chốt): chỉ còn MỘT hệ thống. Bộ dữ liệu trong bộ nhớ (API giả lập MSW trên `database/seed`) chỉ còn cho **kiểm thử tự động** (`npm test`, `npm run e2e`) và khi lập trình (`npm run dev:kiem-thu`).

## Chạy

Yêu cầu: Node ≥ 22.18 (máy dev đang dùng 26.10), npm 11.

```bash
cd frontend
npm install          # lần đầu
# Tại cửa hàng: giao diện + API cùng một địa chỉ (POS tải lại trang khi mất mạng được)
npm run build:may-chu && cd ../backend && npm start      # http://127.0.0.1:3001
# Khi lập trình: Vite + backend (backend: cd ../backend && npm run dev hoặc npm run thu)
npm run dev          # http://127.0.0.1:5173, /api → RSMART_BACKEND_URL (mặc định 127.0.0.1:3001)
```

Đăng nhập thật: trang `/dang-nhap`, đổi mật khẩu (bắt buộc khi dùng mật khẩu tạm), menu tài khoản có Đổi mật khẩu / Đăng xuất. Cùng một bộ handler API (`src/nghiep-vu/handlers` + `services`) chạy trên máy chủ — xem `../backend/README.md`.

### Bộ dữ liệu trong bộ nhớ (chỉ cho kiểm thử / lập trình)

`npm run dev:kiem-thu` chạy giao diện trên API giả lập (MSW) với `database/seed` + ~300 khách mô phỏng (`scripts/demo-customers.ts`); menu tài khoản có đổi vai trò, giả lập lỗi máy chủ, khôi phục dữ liệu gốc. **Không dùng cho cửa hàng.**

**Khách hỏi mà hết hàng (18/11/2026):** trên POS bấm **F7** (hoặc nút cùng tên; quét hàng hết thì POS nhắc) → chọn mặt hàng (điền sẵn hàng vừa hết / dòng đang chọn) hoặc gõ mô tả hàng chưa kinh doanh, số lượng khách cần không bắt buộc, Enter để ghi (`POST /nhu-cau-bi-mat`, cần có mạng; cùng người + cùng mặt hàng trong 60 giây không ghi lại). Báo cáo › Khách hỏi hết hàng, ô trên Tổng quan. Code: `src/pages/pos/KhachHoiModal.tsx`, `src/nghiep-vu/services/nhuCauBiMat.ts`.

**POS bán khi mất mạng (Phase 5 · B6, phạm vi 1 máy / tối đa 1 ca):** thanh toán gặp lỗi mạng → hóa đơn lưu trên máy (`src/pages/pos/offline.ts`, localStorage theo người dùng, mã tạm `TAM0001…`), in hóa đơn tạm; tìm hàng trên danh mục đã tải về máy; có mạng lại tự gửi `POST /hoa-don` (`banOffline` + `thoiDiemBan`, cùng `idempotencyKey`) — máy chủ kiểm giá / KM theo lúc bán, thiếu tồn thì tự kiểm kê thừa; lỗi nghiệp vụ → "Hóa đơn offline cần xử lý" (Gửi lại / Bỏ); kết ca bị chặn khi còn hóa đơn chưa gửi. Thử: `npm run e2e:backend` (`e2e-backend/ban-offline.spec.ts`) hoặc DevTools → Network → Offline.

**Tải lại trang khi mất mạng (18/11/2026):** chỉ với **bản build do máy chủ phục vụ** — `npm run build:may-chu` (giao diện thật, `VITE_USE_MOCK=false`, ra `dist-may-chu/` kèm `sw-manifest.json` liệt kê file, bỏ dữ liệu demo) rồi `cd ../backend && npm start`, mở http://127.0.0.1:3001. Service Worker `public/pos-sw.js` (chỉ đăng ký ở bản build thật) giữ mã giao diện: điều hướng thử mạng trước rồi mới dùng bản lưu, file `/assets/` lấy từ bản lưu; mỗi bản build một bộ nhớ đệm riêng, bản cũ tự xóa. `src/app/offlineCache.ts` lưu bản sao truy vấn POS cần (phiên, cửa hàng, cấu hình, nhóm hàng, đơn vị, ca hiện tại, KM đang áp dụng — không báo cáo / giá vốn) trong localStorage tối đa 24 giờ, xóa khi đăng xuất; mất mạng mà còn phiên lưu → `AuthGate` cho vào, máy chủ báo 401 → về trang đăng nhập. `npm run dev:backend` (Vite) không có Service Worker. Thử: `npm run e2e:may-chu`.

**Bộ hóa đơn mẫu cho test AI (Phase 6 · S2):** `npm run fixtures:ai-hoa-don` chạy 35 ngày bán hàng qua đúng API POS (đồng hồ giả) và ghi `../ai/tests/fixtures/rsmart_hoa_don_mau.json.gz`; `npm test` báo lỗi khi file lệch nghiệp vụ bán hàng hiện tại. Đây là dữ liệu mẫu cho test, không nạp vào DB.

Phím tắt: `/` để tìm nhanh hàng hóa từ bất kỳ trang nào.

## Lệnh

| Lệnh                                            | Việc                                                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                   | Giao diện khi lập trình, gọi backend thật (`/api` → `RSMART_BACKEND_URL`, mặc định 127.0.0.1:3001)                                     |
| `npm run dev:kiem-thu`                          | Giao diện trên bộ dữ liệu trong bộ nhớ (MSW) — chỉ cho kiểm thử / lập trình (`dev:backend` = tên cũ của `dev`)                         |
| `npm run fixtures`                              | Sinh dữ liệu demo `src/nghiep-vu/fixtures/` từ `../database/seed` (tự chạy trước dev/test/build)                                       |
| `npm test`                                      | Unit + component test (Vitest, jsdom, MSW). Tối đa 3 tiến trình (máy dev 8 GB RAM)                                                     |
| `npm run coverage`                              | Độ phủ test lớp nghiệp vụ `src/domain` (ngưỡng ≥ 90%)                                                                                  |
| `npm run e2e`                                   | Test trên Chromium thật (Playwright) + chụp màn hình vào `screenshots/`                                                                |
| `npm run build:may-chu`                         | Bản build giao diện thật cho máy chủ phục vụ (`dist-may-chu/`, Service Worker — tải lại trang khi mất mạng)                            |
| `npm run e2e:may-chu`                           | E2E bản build do máy chủ thử phục vụ: mất mạng → tải lại trang → bán offline → tự gửi                                                  |
| `npm run e2e:backend`                           | E2E với backend thật (máy chủ thử + proxy Vite + Chromium): `e2e-backend/` + spec của bản demo chạy lại trên backend (`e2e/batDau.ts`) |
| `npx playwright test e2e/demo-mot-ngay.spec.ts` | Kịch bản "Một ngày ở cửa hàng" (plan.md Phụ lục C): 11 bước + đối chiếu số liệu giữa các màn hình                                      |
| `npm run contract`                              | Sinh `../docs/api-contract.md` từ handler + service + hooks + types (test báo lỗi nếu tài liệu lệch mã nguồn)                          |
| `npm run screens`                               | Chép ảnh e2e mới nhất sang `../docs/screens/` + mục lục theo màn hình                                                                  |
| `npm run typecheck` / `lint` / `format`         | TypeScript strict / ESLint / Prettier                                                                                                  |
| `npm run build` / `preview`                     | Build production / xem bản build                                                                                                       |
| `npm run check`                                 | Chạy tất cả: typecheck + lint + format:check + test + build. **Chạy trước mỗi commit.**                                                |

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
├── mocks/        # API giả lập MSW: handlers/ (xác thực, phân quyền, kiểm kiểu body), services/ (★ lớp dịch vụ: ghi sổ kho, hàng hóa, kiểm kho, xuất hủy — backend Phase 5 port lại), db.ts (giao dịch nguyên tử + lưu thay đổi)
├── tro-ly/       # Trợ lý RSMart (chat box, F1): nlu/ (bỏ dấu, viết tắt, gõ sai, từ đồng nghĩa → khái niệm → chấm điểm ý định),
│                 #   yDinh/ (hàng hóa, soLieu — doanh thu / lãi / bán chạy / công nợ / sổ quỹ / ca / đặt hàng, ai — đề xuất + dự báo:
│                 #   gọi API GET bằng phiên người hỏi; ~40 bài hướng dẫn; trò chuyện), thoiGian.ts ("hôm qua", "tháng 11", "từ 1/11 đến 10/11"),
│                 #   engine.ts (kiểm quyền trước khi gọi API, hỏi tiếp theo ngữ cảnh, "Ý bạn là…?"), goiY.ts (câu gợi ý theo màn hình),
│                 #   lichSu.ts (sessionStorage, xóa khi đăng xuất), TroLy.tsx (khung chat), claude.ts (C3: câu chưa hiểu → máy chủ
│                 #   hỏi Claude, chỉ khi backend bật — backend/src/troLy). Chỉ đọc — không có hàm ghi nào.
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
- **Trợ lý RSMart** chỉ trả lời trong quyền của người đăng nhập: ý định khai báo `quyen` (thiếu → từ chối, không gọi API), nút "Mở màn hình" lọc theo `navigation.ts`. Thêm câu hỏi mới: thêm ý định + câu mẫu, thêm câu kiểm thử vào `troLy.nlu.test.ts`; đổi tên nút / menu thì sửa bài ở `tro-ly/yDinh/huongDan.ts` (test kiểm đường dẫn có trong menu).
- Trạng thái danh sách (bộ lọc, trang, sắp xếp) nằm trên URL (`useSearchParamState`). localStorage chỉ dùng cho tiện ích của riêng người xem (cột hiển thị, panel thu gọn).

## API giả lập hiện có

| Endpoint                                                                                                                                                                   | Quyền                                             | Ghi chú                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /tai-khoan/hien-tai`, `GET /vai-tro`                                                                                                                                  | đã đăng nhập                                      | Không bị ảnh hưởng bởi công tắc giả lập lỗi                                                                                                                                                               |
| `GET /cua-hang/hien-tai`, `GET /cau-hinh`                                                                                                                                  | đã đăng nhập                                      |                                                                                                                                                                                                           |
| `GET /san-pham`                                                                                                                                                            | `HANG_HOA_XEM`                                    | Lọc `q`, `maDanhMuc` (gồm nhóm con), `maThuongHieu`, `tonKho`, `hanDung`, `dangKinhDoanh`; sắp xếp `orderBy`, `orderDirection`; `meta.tongHop` tính trên toàn bộ kết quả lọc                              |
| `GET /san-pham/:maSKU` (+ `/the-kho`, `/lich-su-gia`)                                                                                                                      | `HANG_HOA_XEM`                                    | Lô theo thứ tự FEFO; giá vốn/giá nhập chỉ có khi có `GIA_VON_XEM`                                                                                                                                         |
| `GET /danh-muc`, `GET /thuong-hieu`                                                                                                                                        | `HANG_HOA_XEM`                                    | Kèm số sản phẩm                                                                                                                                                                                           |
| `GET /don-vi-tinh`, `GET /lo-hang`                                                                                                                                         | `HANG_HOA_XEM`                                    | Lô lọc theo `maSKU` (nhiều mã), `maDanhMuc`, `hanDung`, `conTon`; thứ tự FEFO                                                                                                                             |
| `POST /san-pham`, `PUT /san-pham/:maSKU`                                                                                                                                   | `HANG_HOA_SUA` (+ `GIA_BAN_SUA` nếu đổi giá)      | PUT cần `phienBan` (409 nếu người khác vừa sửa)                                                                                                                                                           |
| `PATCH /bang-gia`                                                                                                                                                          | `GIA_BAN_SUA`                                     | Đổi giá hàng loạt, tất cả hợp lệ mới lưu                                                                                                                                                                  |
| `GET/POST /phieu-kiem-kho`, `GET/PUT /phieu-kiem-kho/:ma`, `POST …/:ma/huy`                                                                                                | `KIEM_KHO`                                        | `canBang: true` → cân bằng kho                                                                                                                                                                            |
| `GET/POST /phieu-xuat-huy`, `GET/PUT /phieu-xuat-huy/:ma`, `POST …/:ma/huy`                                                                                                | `XUAT_HUY`                                        | `hoanThanh: true` → trừ kho                                                                                                                                                                               |
| `GET /ca-lam-viec/hien-tai`, `POST /ca-lam-viec`, `POST /ca-lam-viec/:ma/ket-ca`                                                                                           | `KET_CA`                                          | Mở ca, kết ca (lệch tiền cần người có `KET_CA_DUYET`)                                                                                                                                                     |
| `POST /hoa-don`, `GET /hoa-don`, `GET /hoa-don/:ma`                                                                                                                        | `BAN_HANG`                                        | Bắt buộc ca đang mở; `idempotencyKey` chống ghi trùng; máy chủ tự tính lại tiền                                                                                                                           |
| `POST /hoa-don/:ma/huy`                                                                                                                                                    | `HOA_DON_HUY`                                     | Bút toán đảo đúng lô                                                                                                                                                                                      |
| `POST /tra-hang`, `GET /tra-hang`, `GET /tra-hang/:ma`                                                                                                                     | `TRA_HANG`                                        | Hoàn theo giá khách thực trả, nhập lại đúng lô                                                                                                                                                            |
| `GET/POST /nha-cung-cap`, `GET/PUT /nha-cung-cap/:ma`                                                                                                                      | `NHA_CUNG_CAP_QUAN_LY`                            | Lọc `q`, `dangHopTac`, `conNo`; `tongNhap` chỉ khi có `GIA_VON_XEM`                                                                                                                                       |
| `GET/PUT /nha-cung-cap/:ma/san-pham`, `GET …/cong-no`                                                                                                                      | `NHA_CUNG_CAP_QUAN_LY`                            | Điều kiện mua NCC × SKU (1 NCC chính/SKU); sổ công nợ lũy kế                                                                                                                                              |
| `POST /nha-cung-cap/:ma/thanh-toan`                                                                                                                                        | `SO_QUY_GHI`                                      | Trả nợ NCC từ quỹ chung (phiếu chi `TRA_NO_NCC`)                                                                                                                                                          |
| `GET/POST /khach-hang`, `GET/PUT /khach-hang/:ma`, `GET/POST/PUT /nhom-khach-hang`                                                                                         | `KHACH_HANG_QUAN_LY`                              | SĐT duy nhất; chi tiết có `luotDaDungKhuyenMai` (giới hạn lượt/khách)                                                                                                                                     |
| `GET/POST /dat-hang-nhap`, `PUT …/:ma`, `POST …/:ma/huy`, `POST …/:ma/ket-thuc`                                                                                            | `DAT_HANG_NHAP`                                   | Gửi đơn (`DA_GUI`) tăng hàng chờ nhập                                                                                                                                                                     |
| `GET/POST /phieu-nhap`, `GET/PUT /phieu-nhap/:ma`, `POST …/:ma/huy`                                                                                                        | `NHAP_HANG`                                       | `hoanThanh: true` → tạo lô, giá vốn BQ, công nợ, phiếu chi; nhập theo `maDatHangNhap`                                                                                                                     |
| `GET/POST /tra-hang-nhap`, `GET /tra-hang-nhap/:ma`                                                                                                                        | `TRA_HANG_NHAP`                                   | Theo lô của NCC; NCC hoàn tiền (quỹ chung) và/hoặc trừ công nợ                                                                                                                                            |
| `GET /khuyen-mai/dang-ap-dung`                                                                                                                                             | `BAN_HANG`                                        | KM đang kích hoạt cho POS tự tính (`domain/promotion.ts`)                                                                                                                                                 |
| `GET/POST /khuyen-mai`, `GET/PUT /khuyen-mai/:ma`, `POST …/:ma/trang-thai`, `POST /khuyen-mai/xem-truoc`                                                                   | `KHUYEN_MAI_QUAN_LY`                              | Kích hoạt bắt buộc qua rào chắn biên B-11 (`VI_PHAM_SAN_BIEN`); sửa chỉ khi Nháp/Tạm dừng và chưa có lượt dùng                                                                                            |
| `GET/POST /so-quy`, `GET /so-quy/:ma`, `POST /so-quy/:ma/huy`                                                                                                              | `SO_QUY_XEM` / `SO_QUY_GHI`                       | Tồn quỹ đầu kỳ/thu/chi/cuối kỳ theo quỹ; chỉ hủy được phiếu thu/chi lập tay                                                                                                                               |
| `GET /bao-cao/tong-quan`, `GET /bao-cao/cuoi-ngay?ngay=`                                                                                                                   | `BAO_CAO_XEM` (+ `BAO_CAO_LOI_NHUAN` cho lãi gộp) | KPI hôm nay của Tổng quan = Cuối ngày (cùng hàm); doanh thu 30 ngày gắn cờ `moPhong` cho ngày trước khởi tạo                                                                                              |
| `GET /bao-cao/ban-hang`, `GET /bao-cao/hang-hoa`                                                                                                                           | `BAO_CAO_XEM`                                     | Theo `tuNgay`/`denNgay` (≤ 400 ngày), `nhom=ngay                                                                                                                                                          | tuan | thang`; ngày trước khởi tạo dùng lịch sử bán **mô phỏng** (`coMoPhong`, `soDon = null`) |
| `GET /bao-cao/xuat-nhap-ton`, `GET /bao-cao/han-su-dung`                                                                                                                   | `BAO_CAO_XEM` (+ `GIA_VON_XEM` cho giá trị)       | Xuất nhập tồn tính từ thẻ kho (tồn cuối = tồn kho hiện tại); `coPhatSinh=true`                                                                                                                            |
| `GET /ai/tong-quan`, `/ai/du-bao?maSKU=`, `/ai/canh-bao-ton-kho`, `/ai/de-xuat-nhap-hang?cheDo=`, `/ai/de-xuat-giam-gia`, `/ai/hieu-qua-khuyen-mai`, `/ai/san-pham/:maSKU` | `AI_XEM`                                          | Đọc 5 envelope trong `ai/outputs/` (chỉ đọc); `meta.envelope` có `isSynthetic`, `dataAsOf`, `generatedAt`, `stale` (> `Cau_hinh.ai.soGioCanhBaoDuLieuCu` giờ); mã cũ `SP_201` đổi sang mã mới             |
| `POST /ai/de-xuat/AI-04/duyet`, `POST /ai/de-xuat/AI-03/duyet`, `POST /ai/de-xuat/:moduleId/tu-choi`                                                                       | `AI_DUYET`                                        | Duyệt AI-04 → Đặt hàng nhập NHÁP theo NCC; duyệt AI-03 → KM NHÁP theo lô; từ chối bắt buộc lý do. Ghi `AI_phan_hoi` (`DUYET`/`SUA`/`TU_CHOI`); `generatedAt` khác lần chạy hiện tại → 409 `DE_XUAT_DA_CU` |
| `PUT /cua-hang/hien-tai`, `PUT /cau-hinh`, `PUT /cau-hinh/mau-in`                                                                                                          | `CAU_HINH_SUA`                                    | Sàn biên ≥ 5% (sàn cứng); nâng sàn / hạ trần khi còn giá hoặc KM vi phạm → 409 `VI_PHAM_QUY_TAC_MOI` kèm danh sách. Mẫu in dùng chung cả cửa hàng (DMC-18)                                                |
| `GET/POST /nguoi-dung`, `PUT /nguoi-dung/:ma`                                                                                                                              | `NGUOI_DUNG_QUAN_LY`                              | Tên đăng nhập duy nhất (chữ thường); không tự khóa / tự đổi vai trò; tài khoản bị khóa → 401                                                                                                              |
| `GET /thuong-hieu?tatCa=true`, `POST /thuong-hieu`, `PUT /thuong-hieu/:ma`                                                                                                 | `HANG_HOA_XEM` / `HANG_HOA_SUA`                   | Mặc định chỉ thương hiệu có hàng; `tatCa` lấy cả thương hiệu mới; chặn trùng tên                                                                                                                          |

Lỗi: `401 CHUA_DANG_NHAP` · `403 KHONG_CO_QUYEN` · `400 THAM_SO_KHONG_HOP_LE` (sai kiểu) · `400 DU_LIEU_KHONG_HOP_LE` (sai nghiệp vụ, kèm `details.truongLoi` theo field) · `404 KHONG_TIM_THAY_*` · `409` (`XUNG_DOT_PHIEN_BAN`, `TON_KHO_KHONG_DU`, `PHIEU_DA_CHOT`, `TONG_TIEN_DA_THAY_DOI` — KM vừa đổi khi POS thanh toán…) · `400 VI_PHAM_SAN_BIEN` (kích hoạt KM làm biên < sàn) · `500 LOI_MAY_CHU_GIA_LAP`.
Vai trò demo gửi qua header `X-Demo-Vai-Tro` (chỉ khi `VITE_USE_MOCK` khác `false`); Phase 5 thay bằng token đăng nhập.

## Thao tác ghi (API giả lập)

- Mọi thay đổi đi qua `transaction()` trong `mocks/db.ts`: hàm nghiệp vụ chạy đồng bộ, ném lỗi thì không ghi gì (như `session.withTransaction` của MongoDB).
- Mọi biến động tồn kho đi qua **một** hàm `postMovements()` (`mocks/services/inventory.ts`): cập nhật lô + tồn kho + thẻ kho + sự kiện hết hàng, tự kiểm B-03/B-04.
- Test `src/nghiep-vu/api-write.test.ts`, `api-sales.test.ts`, `api-ui3.test.ts` kiểm lại bất biến (sổ kho, hóa đơn, sổ quỹ, công nợ NCC, hàng chờ nhập, chi tiêu khách, lượt KM) trên **toàn bộ** dữ liệu sau mỗi thao tác (`src/test/invariants.ts`).
- Thêm/bớt file dữ liệu demo: `npm run fixtures` tự xóa cache module của Vitest (`node_modules/.vitest-cache`) — nếu không, test không thấy collection mới.
- **Đầu ra AI trong dữ liệu demo:** `npm run dev`/`build` chép `../ai/outputs` (đầu ra AI hiện hành — từ 16/11 theo luật nghiêm F-04 nên chưa có đề xuất nhập/giảm giá khi chưa có hóa đơn thật). `npm test`/`npm run e2e` dùng **bộ đầu ra cố định 12/11** (`scripts/ai-frozen/*.json.gz`, `RSMART_AI_FIXTURES=frozen`) để kiểm luồng duyệt đề xuất ổn định. Xem bộ cố định trên giao diện: `RSMART_AI_FIXTURES=frozen npm run dev`.

## Thêm một API mới

1. Khai báo kiểu trong `src/api/types.ts`, khớp DATA_MODEL.md.
2. Viết handler trong `src/nghiep-vu/handlers/`: gọi `authorize(request, { quyen })` trước tiên; tham số sai → lỗi 400 `{ error: { code, message } }`, không tự sửa.
3. Viết hook trong `src/api/hooks.ts`.
4. Viết test hợp đồng trong `src/nghiep-vu/api-contract.test.ts` (đối chiếu số liệu bằng phép tính độc lập) và test phân quyền trong `src/nghiep-vu/api-auth.test.ts`.
5. Chạy `npm run contract` để cập nhật `docs/api-contract.md`. Sau UI freeze (Phase 3), thay đổi API phải có dòng trong `docs/ui-feedback.md`.

Backend thật (Phase 5) phải pass cùng bộ test hợp đồng này.

## Thêm một trang danh sách

Dùng `ListPageLayout` + `FilterSection` + `SummaryBar` (`components/list/`), `useSearchParamState` cho bộ lọc trên URL, `useColumnVisibility` + `ColumnSettings` cho cột. Mẫu đầy đủ: `pages/hang-hoa/HangHoaListPage.tsx`.

## Phiên bản thư viện

Phiên bản được **ghim chính xác** (`.npmrc: save-exact`), chỉ chọn bản đã phát hành ≥ 14 ngày, kèm `package-lock.json`.

- **TypeScript 6.0.x:** chưa lên 7 vì `typescript-eslint` mới hỗ trợ TypeScript < 6.1.
- **`overrides.minimatch = 11.0.3`:** vá lỗ hổng GHSA-g3hv-75wg-m249 trong bộ công cụ ESLint (chỉ ảnh hưởng lúc phát triển). Hiện `npm audit` báo 0 lỗ hổng.
