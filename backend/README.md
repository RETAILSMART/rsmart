# RSMart — backend (Phase 5)

Node.js 26 + TypeScript (chạy thẳng file `.ts`, không bước build), Fastify 5, driver chính thức `mongodb` 7, MongoDB replica set (DB `rsmart`).

## Kiến trúc: một nguồn logic cho bản demo và backend

Backend **không viết lại** nghiệp vụ. Nó chạy CHÍNH các handler + service của bản demo (`frontend/src/nghiep-vu/handlers`, `frontend/src/nghiep-vu/services`) — cùng đường dẫn, quyền, dạng phản hồi, mã lỗi của [docs/api-contract.md](../docs/api-contract.md) — và thay 4 phần cắm:

| Phần cắm                                                           | Bản demo (trình duyệt)                 | Backend                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dữ liệu (`DataDriver`, `frontend/src/nghiep-vu/db.ts`)             | bộ nhớ + localStorage                  | `src/mongoDriver.ts`: mỗi thao tác ghi = **1 transaction** MongoDB (snapshot, majority); xung đột ghi đồng thời → MongoDB tự chạy lại; lỗi nghiệp vụ → không ghi gì; `The_kho`, `Audit_log` chỉ ghi thêm; `find()` đọc sổ kho theo index thay vì cả collection |
| Xác thực (`AuthConfig`, `frontend/src/nghiep-vu/handlers/http.ts`) | header `X-Demo-Vai-Tro`                | cookie phiên `rsmart_phien` (`src/auth/`) — header demo bị xóa                                                                                                                                                                                                 |
| Đầu ra AI (`ExtraDataSource`)                                      | fixture đóng gói                       | file envelope `ai/outputs/*.json` (chỉ đọc, CLAUDE.md INV-02)                                                                                                                                                                                                  |
| Băm mật khẩu (`PasswordHasher`)                                    | SHA-256 giả (không bảo mật — chỉ demo) | argon2id                                                                                                                                                                                                                                                       |

`src/app.ts` nhận mọi `/api/v1/*`, chuyển thành `Request` chuẩn Fetch rồi gọi `getResponse` của MSW trên danh sách handler (handler đăng nhập `src/auth/phien.ts` đứng trước). Fastify lo phần vận hành: giới hạn body 1 MB, log (che cookie), `cache-control: no-store`, kiểm `Origin` của yêu cầu ghi, IP người thao tác (`Audit_log.diaChiIP`).

Kiểu dữ liệu BSON (Decimal128 cho số lượng, Date cho thời điểm, int/long cho tiền, ObjectId) được chuyển theo đúng `database/schema/*.json` (`src/bson.ts`) — validator `$jsonSchema` strict của MongoDB là lớp chặn cuối.

### Giao dịch chỉ nạp dữ liệu liên quan (Phase 5 · B4)

Collection nhỏ (hàng hóa, lô, tồn kho, cấu hình, vai trò…) nạp đầy đủ vào giao dịch. Collection **lớn dần theo thời gian** (hóa đơn, phiếu trả, sổ quỹ, ca, khách hàng, sổ kho, nhật ký) chỉ nạp phần liên quan: thao tác khai báo **phạm vi** (`TxScope` — `{ name, where }` trong `frontend/src/nghiep-vu/db.ts`), VD bán hàng nạp hóa đơn cùng `idempotencyKey` + hóa đơn của khách; `where: []` = chỉ ghi thêm. Bản demo lọc **y hệt** nên bộ test của web bắt được dịch vụ đọc ngoài phạm vi. Màn hình đọc dùng `find(name, where)` / `sum(name, where, field)` / `groupSum(name, where, by, fields)` (điều kiện bằng, thuộc tập, khoảng ngày `YYYY-MM-DD`, dấu `{ sign: '+' }`, đường dẫn `a.b`) → MongoDB dùng index / aggregation. Báo cáo chỉ nạp giao dịch trong khoảng ngày; xuất nhập tồn và doanh thu theo ngày cộng ở MongoDB. Kết quả với 30.000 hóa đơn: thanh toán ~50 ms (trước 1,2 s).

An toàn đồng thời: hai giao dịch ghi cùng document → MongoDB báo xung đột, một bên chạy lại trên dữ liệu mới; trùng khóa duy nhất (VD POS gửi lại cùng `idempotencyKey` cùng lúc) → chạy lại một lần, lần sau dịch vụ thấy bản ghi kia và trả chứng từ cũ. Hai thao tác đọc chung nhưng ghi khác document (hủy hóa đơn ↔ trả hàng của nó) phải "chạm" cùng một document để MongoDB thấy xung đột: `serialize(tx, khoa)` trong `services/core.ts` tăng một bộ đếm dùng chung trong `Bo_dem`.

## Chạy

```bash
npm install
# MongoDB phát triển (127.0.0.1:27020) phải đang chạy: ../database/local/rsmart-mongo.sh start

npm run tai-khoan:dat-mat-khau          # lần đầu: đặt mật khẩu cho chu_cua_hang (nhập ẩn 2 lần)
npm run dev                             # http://127.0.0.1:3001 (tự nạp lại khi sửa code); hoặc npm start
cd ../web && npm run dev:backend        # giao diện ở chế độ backend: http://127.0.0.1:5173 (/api chuyển tiếp tới 3001)
```

**Chạy tại cửa hàng (một địa chỉ cho giao diện + API, POS tải lại trang khi mất mạng được):**

```bash
cd ../web && npm run build:may-chu      # bản build giao diện → frontend/dist-may-chu (làm lại sau mỗi lần cập nhật code)
cd ../backend && npm start              # http://127.0.0.1:3001 — mở thẳng địa chỉ này trên máy POS
```

**Tự chạy khi đăng nhập Mac (chủ dự án chốt 18/11/2026):**

```bash
npm run tu-khoi-dong -- bat         # dựng giao diện bản build + cài, chạy MongoDB và máy chủ (chạy lại sau mỗi lần cập nhật code)
npm run tu-khoi-dong -- trang-thai  # đang chạy chưa, lần thoát cuối, máy chủ trả lời chưa, 5 dòng lỗi gần nhất
npm run tu-khoi-dong -- tat         # gỡ (dừng cả hai; chạy tay lại bằng rsmart-mongo.sh start / npm start)
npm run tu-khoi-dong -- xem         # chỉ in hai file cấu hình, không cài
```

Hai LaunchAgent của người dùng (không cần quyền quản trị, không chạy bằng root): `vn.rsmart.mongodb` (ghi PID như `rsmart-mongo.sh` nên `status` / `stop` của script vẫn đúng) và `vn.rsmart.may-chu` (`RSMART_GIU_THUC=true` → `caffeinate -s`: Mac không ngủ khi đang cắm sạc, màn hình vẫn tắt; gập nắp MacBook vẫn ngủ; `RSMART_LOG_LEVEL=warn`). Thoát lỗi → launchd chạy lại (MongoDB sau 10 giây, máy chủ sau 15 giây — máy chủ lên trước MongoDB thì tự thử lại); tắt êm → để yên tới lần đăng nhập sau. Nhật ký: `~/Library/Logs/RSMart/`. Không đụng LaunchAgent của hệ thống cũ (`com.retailsmart.*`, `sh.brew.mongodb-community` cổng 27017).

Lịch 01:30 (sao lưu) / 02:00 (AI) theo **giờ thực** (`src/lichHangNgay.ts`: nhịp 30 giây so đồng hồ — bộ hẹn giờ của Node trên macOS đứng yên khi máy ngủ) và **chạy bù**: máy chủ khởi động khi bản sao lưu mới nhất cũ hơn 24 giờ → sao lưu ngay; AI chưa chạy kể từ 02:00 gần nhất (`export_status.json`) → chạy ngay; máy thức dậy sau giờ chạy → chạy một lần.

Máy chủ phục vụ `RSMART_WEB_DIR` (mặc định `frontend/dist-may-chu`) nếu có `index.html`: file trong `/assets/` (có mã băm) lưu lâu dài, `index.html` / `pos-sw.js` / `sw-manifest.json` luôn kiểm bản mới, đường dẫn trang → `index.html`; không phục vụ file ngoài thư mục và file mô phỏng API (`mockServiceWorker.js`).

Sau khi đăng nhập, chủ cửa hàng vào **Thiết lập › Người dùng › Đặt mật khẩu tạm** cho từng nhân viên; nhân viên phải đổi mật khẩu ở lần đăng nhập đầu.

**Máy chủ thử** (không đụng DB thật — MongoDB tạm trong RAM, nạp `database/seed`, 4 tài khoản thử in ra màn hình):

```bash
npm run thu                                       # cổng 3001; RSMART_BACKEND_PORT=... để đổi
RSMART_THU_BAT_BUOC_DOI=thu_ngan_1 npm run thu    # tài khoản phải đổi mật khẩu khi đăng nhập
RSMART_THU_CHO_KHOI_PHUC=true npm run thu         # bật POST /api/thu/khoi-phuc (dựng lại DB tạm từ seed — dùng cho e2e)
RSMART_THU_AI=frozen VITE_DEMO_TODAY=2026-11-13 npm run thu   # bộ đầu ra AI cố định 12/11 + "hôm nay" cố định
```

Công cụ đặt mật khẩu:

```bash
npm run tai-khoan:dat-mat-khau -- quan_ly --bat-buoc-doi   # đặt cho tài khoản khác, bắt đổi khi đăng nhập
npm run tai-khoan:dat-mat-khau -- thu_kho --mo-khoa        # đặt lại + mở khóa tài khoản đang khóa
printf '%s\n' "$MAT_KHAU" | npm run tai-khoan:dat-mat-khau -- chu_cua_hang --stdin   # kịch bản tự động
```

## Biến môi trường

| Biến                                          | Mặc định                                                                      | Ý nghĩa                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `RSMART_BACKEND_MONGODB_URI`                  | `backend/.env.local`, rồi `MONGODB_URI_APP` trong `database/local/.env.local` | Chuỗi kết nối (user `rsmart_app`, role `readWrite` trên `rsmart`). **Không in, không commit.**                                   |
| `RSMART_DB_NAME`                              | tên DB trong URI, rồi `rsmart`                                                |                                                                                                                                  |
| `RSMART_SESSION_SECRET`                       | tự sinh vào `backend/.env.local` (chmod 600) ở lần chạy đầu                   | Khóa ký cookie phiên. Đổi khóa = mọi người phải đăng nhập lại                                                                    |
| `RSMART_BACKEND_HOST` / `RSMART_BACKEND_PORT` | `127.0.0.1` / `3001`                                                          |                                                                                                                                  |
| `RSMART_COOKIE_SECURE`                        | `false`                                                                       | Bật `true` khi chạy sau HTTPS                                                                                                    |
| `RSMART_TRUST_PROXY`                          | `false`                                                                       | Bật khi đứng sau reverse proxy (lấy IP thật từ `X-Forwarded-For`)                                                                |
| `RSMART_SESSION_HOURS`                        | `12`                                                                          | Thời hạn phiên (1 ca)                                                                                                            |
| `RSMART_AI_OUTPUT_DIR`                        | `ai/outputs`                                                                  | Thư mục envelope AI                                                                                                              |
| `RSMART_DEMO_HISTORY`                         | bật                                                                           | Lịch sử bán mô phỏng cho báo cáo/tổng quan (dữ liệu demo). Tự tắt ở chế độ bán thật; dựng lỗi thì bỏ qua (`false` để tắt hẳn)    |
| `RSMART_AI_SCHEDULE`                          | `02:00`                                                                       | S6: giờ chạy lớp AI mỗi đêm (giờ VN; thứ Hai chạy thêm huấn luyện lại khi đủ 90 ngày hóa đơn); `off` = tắt hẹn giờ               |
| `RSMART_AI`                                   | —                                                                             | `off` = tắt hẳn lớp AI trên máy chủ ít RAM (Render miễn phí 512 MB): không hẹn giờ, "Chạy AI ngay" báo lý do thay vì chạy Python |
| `RSMART_AI_NGUON`                             | `file` (`db` khi `RSMART_AI=off`)                                             | Đọc kết quả AI từ `file` (ai/outputs) hay `db` (collection `AI_ket_qua` do máy cửa hàng đẩy lên — DMC-31, `npm run ai-atlas`)    |
| `RSMART_AI_PYTHON`                            | `ai/.venv/bin/python`                                                         | S6: Python của lớp AI (máy chủ gọi `export_ai_outputs.py --source mongo`, `retrain_real.py --if-due`)                            |
| `RSMART_BACKUP_SCHEDULE`                      | `01:30`                                                                       | Sao lưu MongoDB mỗi đêm (giờ VN), mã hóa AES-256-GCM; `off` = tắt hẹn giờ                                                        |
| `RSMART_BACKUP_DIR`                           | `database/local/backups`                                                      | Thư mục bản sao lưu trên máy (giữ 14 bản hằng ngày + 8 bản Chủ nhật)                                                             |
| `RSMART_BACKUP_COPY_DIR`                      | —                                                                             | Thư mục chép thêm một bản (ổ ngoài / iCloud / Google Drive)                                                                      |
| `RSMART_BACKUP_KEY`                           | tự sinh vào `backend/.env.local`                                              | Khóa mã hóa (64 hex). CHÉP RA NƠI AN TOÀN — mất khóa là không khôi phục được                                                     |
| `RSMART_GIU_THUC`                             | —                                                                             | `true` (macOS): giữ máy không ngủ khi cắm sạc trong lúc máy chủ chạy (tự khởi động đặt sẵn)                                      |
| `RSMART_LOG_LEVEL`                            | `info`                                                                        | Mức nhật ký của máy chủ (`warn` khi tự khởi động: không ghi từng request)                                                        |
| `RSMART_WEB_DIR`                              | `frontend/dist-may-chu`                                                       | Giao diện bản build phục vụ tại `/` (`npm run build:may-chu`); không có `index.html` thì bỏ qua                                  |
| `RSMART_RESTORE_MONGODB_URI`                  | `MONGODB_URI_ADMIN`                                                           | Tài khoản quản trị cho `npm run khoi-phuc`                                                                                       |
| `ANTHROPIC_API_KEY`                           | — (`npm run tro-ly:claude` lưu vào `backend/.env.local`)                      | Trợ lý · C3: khóa Claude API — có thì Trợ lý hỏi Claude khi chưa hiểu câu. **Không in, không commit**                            |
| `RSMART_TRO_LY_CLAUDE`                        | bật (khi có khóa)                                                             | `off` = tắt Claude dù có khóa                                                                                                    |
| `RSMART_TRO_LY_GIOI_HAN_NGAY`                 | `200`                                                                         | Số câu hỏi Claude tối đa / ngày (cả cửa hàng, giờ VN); thêm 5 câu / phút / người                                                 |
| `RSMART_TRO_LY_MODEL`                         | `claude-haiku-5-5`                                                            | Mô hình Claude của Trợ lý                                                                                                        |
| `SEPAY_API_TOKEN`                             | — (`npm run sepay:khoa` lưu vào `backend/.env.local`)                         | SePay: API token (my.sepay.vn › API Access) — có thì POS tự báo tiền về + máy chủ tự đối soát. **Không in, không commit**        |
| `SEPAY_WEBHOOK_KEY`                           | — (`npm run sepay:khoa -- --webhook`)                                         | SePay: khóa webhook (SePay gửi `Authorization: Apikey <khóa>`); chỉ dùng khi máy chủ có HTTPS                                    |
| `RSMART_SEPAY`                                | bật (khi có khóa)                                                             | `off` = tắt SePay dù có khóa                                                                                                     |
| `RSMART_SEPAY_CHU_KY_GIAY`                    | `120`                                                                         | Chu kỳ đồng bộ + đối soát nền (giây); `0` = chỉ khi POS hỏi / webhook / bấm "Đồng bộ ngay"                                       |
| `SEPAY_API_URL`                               | `https://my.sepay.vn/userapi`                                                 | Địa chỉ API SePay (chỉ đổi khi thử với máy chủ giả)                                                                              |
| `VITE_DEMO_TODAY`                             | đồng hồ thật (giờ VN)                                                         | Cố định "hôm nay" (chỉ dùng khi test)                                                                                            |

## Bắt đầu bán thật

- `./database/local/rsmart-mongo.sh init-db --ban-that` — sao lưu database hiện có, tạo lại, rồi `npm run ban-that -- --xac-nhan`: bỏ lô / sổ kho / phiếu tồn đầu kỳ / khuyến mại / sự kiện hết hàng mô phỏng, giữ danh mục + NCC (đổi nhãn dữ liệu thật), tồn = 0. Từ chối nếu database đã có hóa đơn / phiếu trả / phiếu nhập mua / kiểm kho / xuất hủy. `npm run ban-that` (không tham số) chỉ xem trước.
- Sau đó: **Hàng hóa › Tồn đầu kỳ** — tải file mẫu .xlsx, điền số đếm (mỗi hạn sử dụng một dòng), tải lên, sửa lỗi, ghi (nhiều lần theo khu vực kệ). Khóa khi đã có hóa đơn đầu tiên.

## Sao lưu & khôi phục

- Máy chủ (`npm start` / `npm run dev`) tự sao lưu lúc 01:30 giờ VN: `mongodump` → nén → mã hóa AES-256-GCM → `database/local/backups/rsmart_<ngày>T<giờ>.rsmb` (quyền 600) → chép sang `RSMART_BACKUP_COPY_DIR` nếu có → xóa bản cũ (giữ 14 ngày + 8 Chủ nhật). Màn **Thiết lập › Sao lưu dữ liệu**: trạng thái, danh sách, "Sao lưu ngay"; chuông báo khi lỗi / quá 26 giờ / chưa chép ra ngoài.
- `npm run sao-luu` — sao lưu ngay từ dòng lệnh.
- `npm run khoi-phuc -- <file.rsmb>` — kiểm trọn vẹn rồi khôi phục vào database MỚI `rsmart_khoi_phuc_<ngày>`; `--kiem-tra` chỉ kiểm; `--vao <db>`; `--ghi-de` ghi đè database đang chạy (gõ `GHI DE` để xác nhận).
- Chuỗi kết nối truyền cho mongodump / mongorestore qua file cấu hình tạm quyền 600, không lộ trên dòng lệnh (INV-14).

## Bảo mật đăng nhập

- Mật khẩu băm argon2id (m = 19 MiB, t = 2 — mức tối thiểu OWASP). Luật mật khẩu dùng chung với giao diện: `frontend/src/domain/password.ts`.
- Cookie `rsmart_phien`: HttpOnly, SameSite=Lax, Path=/, 12 giờ, token ký HMAC-SHA256 mang dấu vân tay của hash mật khẩu → **đổi mật khẩu / đặt mật khẩu tạm làm mọi phiên cũ mất hiệu lực**; tài khoản bị khóa bị từ chối ở request kế tiếp.
- Sai tên/mật khẩu → một thông báo chung (không lộ tài khoản có tồn tại không). Sai 5 lần / 15 phút theo (tên đăng nhập, IP) → tạm khóa đăng nhập 15 phút, ghi nhật ký `DANG_NHAP_TAM_KHOA`.
- Yêu cầu ghi có `Origin` khác trang → 403 `NGUON_YEU_CAU_KHONG_HOP_LE` (lớp thứ hai sau SameSite). Chạy giao diện qua proxy của Vite phải giữ `changeOrigin: false`.
- Thông báo lỗi kết nối không chứa chuỗi kết nối (CLAUDE.md INV-14).
- Kết ca lệch tiền: người duyệt (khác người kết ca) nhập **mật khẩu đăng nhập của chính họ** tại quầy (`matKhauNguoiDuyet`, không lưu, không log); sai 5 lần / 15 phút theo (người duyệt, IP) → 429 `XAC_THUC_TAM_KHOA`. Người có quyền duyệt tự kết ca của mình không cần nhập lại.

## Trợ lý RSMart · Claude dự phòng (C3)

- Tùy chọn. `npm run tro-ly:claude` dán khóa Claude API (ẩn ký tự) → `backend/.env.local`; `-- --tat` xóa. Khởi động lại máy chủ để áp dụng. Máy chủ VPS: `./deploy/rsmart.sh claude`.
- `GET /api/v1/tro-ly/trang-thai` (đã đăng nhập): `{ claude: { bat, model, gioiHanNgay, conLaiHomNay } }`. `POST /api/v1/tro-ly/hoi` `{ cauHoi ≤ 500 ký tự, lichSu ≤ 8 tin, duongDan }` → `{ traLoi, manHinh[], congCu[], conLaiHomNay }`. Lỗi: 503 `TRO_LY_CLAUDE_TAT`, 429 `TRO_LY_HET_LUOT` / `TRO_LY_HOI_QUA_NHANH`, 502/503 `TRO_LY_CLAUDE_*`. Hai route này chỉ có ở backend (bản kiểm thử trong bộ nhớ không có → giao diện coi như chưa bật).
- **Chỉ đọc, đúng quyền:** Claude chỉ có 14 công cụ GET (`src/troLy/congCu.ts`: hàng hóa, lô, KM đang áp dụng, báo cáo bán hàng / hàng hóa / cuối ngày / khách hỏi, công nợ NCC, sổ quỹ, ca đang mở, đơn đặt, kết quả AI, dự báo). Mỗi công cụ gọi đúng API của giao diện bằng **cookie của người hỏi** qua cùng bộ handler → máy chủ tự kiểm quyền, tự ẩn giá vốn / lãi gộp. Chỉ đưa cho Claude công cụ người hỏi có quyền; không có công cụ khách hàng, không có công cụ ghi.
- **Không gửi thông tin cá nhân:** không gửi tên người hỏi (chỉ vai trò); che số điện thoại trong câu hỏi / lịch sử; bỏ trường tên khách, SĐT, email, địa chỉ, người tạo / thu ngân, ghi chú khỏi kết quả công cụ; danh sách cắt còn 15 dòng (`src/troLy/anDanh.ts`). Không ghi câu hỏi vào log hay MongoDB.
- Mô hình `claude-haiku-5-5`, `effort: low`, tối đa 5 vòng gọi công cụ (vòng cuối buộc trả lời bằng chữ), phần đầu prompt (quy tắc + bài hướng dẫn theo quyền, lấy từ `frontend/src/tro-ly/yDinh/huongDan.ts`) có bộ nhớ đệm. Đếm lượt trong bộ nhớ: khởi động lại máy chủ thì đếm lại.

## SePay — tự xác nhận tiền chuyển khoản

- Tùy chọn (chủ dự án chốt 06/12/2026: cả hỏi định kỳ lẫn webhook; POS báo xanh, thu ngân bấm Enter). `npm run sepay:khoa` dán API token SePay (ẩn ký tự) → `backend/.env.local`; `-- --webhook` thêm khóa webhook ngẫu nhiên (in một lần để dán vào SePay); `-- --tat` xóa. Khởi động lại máy chủ để áp dụng. Máy chủ VPS: `./deploy/rsmart.sh sepay` (tự tạo khóa webhook + in URL webhook).
- Máy chủ chỉ ĐỌC giao dịch tiền vào của **đúng tài khoản nhận tiền** (Thiết lập › Cửa hàng) — `GET https://my.sepay.vn/userapi/transactions/list` (`Authorization: Bearer`), tối đa 1 lần / 3 giây cho mọi máy POS (SePay cho 2 lần / giây; 429 → tạm dừng theo `x-sepay-userapi-retry-after`), giữ 3 ngày trong bộ nhớ (`src/sepay/`). Giả định: giờ giao dịch của SePay là giờ VN; số tiền chuỗi thập phân → VND nguyên.
- API: `GET /sepay/trang-thai` (đã đăng nhập, không có khóa) · `GET /sepay/tien-ve?ma=XXXXXXXX&soTien=N` (`BAN_HANG` — `DU` / `THUA` / `THIEU` / `CHUA_THAY` / `TAT`) · `POST /sepay/dong-bo` + `GET /sepay/giao-dich?tuNgay&denNgay` (`SO_QUY_GHI`) · `POST /sepay/webhook` (không cần phiên; `Authorization: Apikey <SEPAY_WEBHOOK_KEY>`, so thời gian hằng; trả `{"success": true}`; tiền ra / tài khoản khác bỏ qua).
- **Đối soát tự động** (DMC-30): giao dịch có mã `RSM xxxxxxxx` + đúng số tiền của phiếu thu chuyển khoản → `Doi_soat_chuyen_khoan` KHOP, `nguoiTao` null, `nguon` SEPAY; chạy sau webhook, 30 giây sau khi POS thấy đủ tiền, và mỗi 2 phút (tiền về trước khi hóa đơn được lưu → thử lại tới 3 ngày). Khoản không khớp chắc chắn: Sổ quỹ › Đối soát chuyển khoản › **Lấy từ SePay**. Sao kê tải sau cùng mã RSM + số tiền → "đã đối soát".
- Máy chủ thử (`npm run thu`) và bộ test không đọc khóa thật (SePay tắt; e2e bật bằng `RSMART_THU_SEPAY_URL` trỏ tới SePay giả).

## Đối soát kho

```bash
npm run doi-soat              # CHỈ ĐỌC: kho + mua hàng + bán hàng & sổ quỹ; mã thoát 1 nếu lệch
npm run doi-soat -- --json    # cho giám sát / cron
```

Kiểm trực tiếp trên MongoDB (`src/doiSoat.ts`): mỗi lô `soLuongTon` = Σ bút toán sổ kho của lô và nằm trong [0; số đã nhập]; mỗi mặt hàng `Ton_kho` = Σ lô = Σ sổ kho; `tonSauGiaoDich` lũy kế đúng theo `thuTu`; bút toán trỏ đúng lô/mặt hàng; bộ đếm `THE_KHO` không lùi. Mua hàng (B3): phiếu nhập đúng số học và trỏ đúng lô; công nợ nhà cung cấp = Σ còn nợ phiếu nhập − Σ trả nợ − Σ (trả hàng nhập − NCC hoàn tiền); hàng chờ nhập = phần chưa nhận của đơn đã gửi. Bán hàng (B6): số học hóa đơn / phiếu trả, hóa đơn ↔ phiếu thu, phiếu trả ↔ phiếu chi, tiền mặt trong ca, chênh lệch kết ca ↔ phiếu chênh lệch, chi tiêu khách, lượt dùng KM.

## Kiểm thử

```bash
npm run check     # typecheck + prettier + vitest (260 test, ~2 phút)
```

Test chạy trên **MongoDB thật** (replica set 1 node tạm, mongod đã cài trên máy — `MONGOMS_SYSTEM_BINARY`, mặc định Homebrew), mỗi file một database dựng từ `database/schema` (validator + index) và `database/seed`:

- `b1-contract.test.ts` — cùng request qua bản demo và qua backend phải trả **giống hệt** (hàng hóa, lô, thẻ kho, lịch sử giá, cấu hình, người dùng, lỗi).
- `auth.test.ts` — cookie, thông báo chung, tạm khóa, tài khoản khóa, header demo bị bỏ qua, mật khẩu tạm → bắt buộc đổi, Origin, 404/413.
- `write.test.ts` — kiểu BSON sau khi ghi, hủy giao dịch khi lỗi, ghi đồng thời không trùng, validator chặn document sai kiểu.
- `cli.test.ts` — chạy đúng công cụ đặt mật khẩu như chủ cửa hàng sẽ chạy.
- `b2-kho.test.ts` — chuỗi GHI xuất hủy + kiểm kho (kể cả kiểm kê thừa tự lập phiếu nhập) chạy song song trên bản demo và backend (`test/twin.ts`) → mọi phản hồi giống hệt; rồi toàn bộ bất biến dữ liệu của web (`frontend/src/test/invariants.ts`) đúng trên MongoDB.
- `b2-dong-thoi.test.ts` — thao tác kho đồng thời: hai người xuất cùng một lô (không âm kho), cùng chốt một phiếu (ghi sổ một lần), kiểm kho chen giữa xuất hủy; mã phiếu và `thuTu` liền mạch.
- `doi-soat.test.ts` — đối soát khớp trên seed và sau thao tác; dữ liệu sửa tay bị phát hiện đúng loại.
- `b3-mua-hang.test.ts` / `b3-dong-thoi.test.ts` — chuỗi ghi mua hàng & đối tác song sinh (cùng 300 khách mô phỏng như bản demo); giá vốn BQ không mất cập nhật khi nhập đồng thời, trả nợ / trả hàng / thêm khách đồng thời không vượt, không trùng.
- `hieu-nang.test.ts` — thời gian của MỌI API đọc (danh sách lấy từ bộ sinh hợp đồng), ngưỡng 200 ms — bắt lỗi đọc lại cả collection cho từng dòng.
- `b4-ban-hang.test.ts` / `b4-dong-thoi.test.ts` — chuỗi ghi POS song sinh (bán, gửi lại, trả, hủy, thu chi, kết ca); đồng thời: gửi lại 4 lần cùng lúc, bán nốt hàng cuối, trả trùng, hủy ↔ trả cùng hóa đơn.
- `b4-ket-ca.test.ts` — xác thực mật khẩu người duyệt kết ca (thiếu, sai, tạm khóa, tự duyệt).
- `khoi-luong.test.ts` — chèn ~1 năm dữ liệu (30.000 hóa đơn + 30.000 phiếu thu + 30.000 bút toán sổ kho) rồi đo thanh toán, trả, hủy, ca, khách, sổ quỹ và 6 báo cáo (ngưỡng 400 ms).
- `b5-km-ai-thiet-lap.test.ts` — chuỗi ghi KM, duyệt / từ chối AI (bộ đầu ra AI cố định), thiết lập; 13 biến thể báo cáo; song sinh.
- `b6-offline.test.ts` — hóa đơn bán khi mất mạng gửi lên sau (`banOffline` + `thoiDiemBan`): giá theo lịch sử giá lúc bán, giới hạn thời điểm bán, thiếu tồn → tự kiểm kê thừa, gửi lại không trùng; song sinh + bất biến + đối soát.
- `s3-phuong-phap.test.ts` — phương pháp dự báo chính AI-01 (`Cau_hinh.ai.phuongPhapDuBao`, DMC-22): chặn phương pháp chưa đạt bảng điểm, bật / tắt, lưu quy tắc giữ lựa chọn; MongoDB lưu ngày đổi là Date; song sinh.

E2E trên trình duyệt với backend thật: `cd ../web && npm run e2e:backend` — spec riêng `frontend/e2e-backend/` + **spec của bản demo chạy lại nguyên vẹn** trên backend (hiện có `e2e/ui1.spec.ts` — hàng hóa & kho, `e2e/ui2.spec.ts` — POS, `e2e/ui3.spec.ts` — mua hàng, đối tác, KM ở POS, sổ quỹ, `e2e/ui4.spec.ts` — báo cáo, duyệt AI, thiết lập, `e2e/demo-mot-ngay.spec.ts` — Phụ lục C; mỗi test dựng lại DB tạm từ seed qua `frontend/e2e/batDau.ts`, đồng hồ trình duyệt theo giờ của máy chủ thử). Spec riêng: đăng nhập, kết ca có mật khẩu người duyệt, **bán khi mất mạng** (`ban-offline.spec.ts`, tắt mạng thật bằng `context.setOffline`).

## Giới hạn đã biết

- Phiên không lưu ở máy chủ: đăng xuất xóa cookie ở trình duyệt; cookie bị đánh cắp vẫn dùng được tới khi hết hạn, đổi mật khẩu hoặc khóa tài khoản.
- Bộ đếm tạm khóa đăng nhập nằm trong bộ nhớ của tiến trình (đủ cho 1 máy chủ; khởi động lại là mất).
- Báo cáo Bán hàng / Hàng hóa nạp hóa đơn trong khoảng ngày (khoảng 1 năm ~2–3 s). Danh sách hóa đơn chọn "Tất cả" (không lọc ngày) đọc mọi hóa đơn.
- Giao dịch còn nạp đầy đủ khách hàng (thêm/sửa khách), lô, hàng hóa, tồn kho — theo kích thước danh mục, lớn chậm.
- Mỗi giao dịch kho cấp số thứ tự sổ kho từ một bộ đếm chung nên các thao tác kho xếp hàng tuần tự (đúng ý đồ: `thuTu` liền mạch; ~50–100 ms/thao tác trên máy dev).
- Hóa đơn chỉ thanh toán không tiền mặt ghi đúng lúc ca đang kết có thể vào ca vừa kết (tiền mặt trong ca không ảnh hưởng).
