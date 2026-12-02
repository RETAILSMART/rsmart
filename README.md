# RSMart — bản đồ thư mục

Phần mềm quản lý bán lẻ (bán hàng, kho, mua hàng, khuyến mại, sổ quỹ, báo cáo) và lớp AI gợi ý vận hành cho cửa hàng
RSMart (120 Tôn Đức Thắng, Đà Nẵng). Chi tiết kỹ thuật: [CLAUDE.md](CLAUDE.md) · lộ trình: [plan.md](plan.md).

| Phần                     | Thư mục                                                                    | Nội dung                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend** (giao diện) | [`frontend/src/`](frontend/src)                                            | React + Ant Design. `pages/` từng màn hình (POS, hàng hóa, giao dịch, báo cáo, AI…), `components/`, `layouts/`, `app/` (menu, định tuyến), `api/` (gọi API + kiểu dữ liệu), `domain/` (tính toán dùng chung: tiền, ngày, số lượng, khuyến mại…).                                                                          |
| **API & nghiệp vụ**      | [`frontend/src/nghiep-vu/`](frontend/src/nghiep-vu)                        | Toàn bộ API `/api/v1/*`: `handlers/` (đọc request, phân quyền) + `services/` (nghiệp vụ: bán hàng, nhập kho, sổ quỹ…). **Máy chủ thật chạy chính phần này** (chạy chung cho máy chủ và kiểm thử; bộ dữ liệu trong bộ nhớ `fixtures/` chỉ dùng cho kiểm thử). Danh sách API: [docs/api-contract.md](docs/api-contract.md). |
| **Backend** (máy chủ)    | [`backend/`](backend)                                                      | Node.js + Fastify: đăng nhập, nối MongoDB, phục vụ giao diện + API ở `http://127.0.0.1:3001`, sao lưu 01:30, chạy AI 02:00, tự khởi động trên Mac. Hướng dẫn: [backend/README.md](backend/README.md).                                                                                                                     |
| **Triển khai**           | [`deploy/`](deploy)                                                        | Docker cho máy chủ trên mạng: `Dockerfile`, `docker-compose.yml` (MongoDB + máy chủ + Caddy HTTPS), công cụ `rsmart.sh`. Hướng dẫn: [deploy/README.md](deploy/README.md).                                                                                                                                                 |
| **Database**             | [`database/`](database)                                                    | MongoDB `rsmart`: định nghĩa schema (`scripts/schema_def.py` → `schema/`), dữ liệu khởi tạo (`seed/`), kiểm tra bất biến, công cụ chạy MongoDB tại máy (`local/`). Thiết kế: [DATA_MODEL.md](DATA_MODEL.md).                                                                                                              |
| **AI**                   | [`ai/`](ai)                                                                | Python, chỉ ĐỌC database: dự báo nhu cầu, cảnh báo tồn kho, đề xuất giảm giá / nhập hàng, đánh giá khuyến mại, mùa vụ & lễ tết. Kết quả ghi ra `ai/outputs/` cho máy chủ đọc.                                                                                                                                             |
| **Tài liệu**             | [`docs/`](docs)                                                            | Danh sách việc ngày mở bán, kịch bản thử với người dùng, thay đổi database (DMC), ảnh màn hình.                                                                                                                                                                                                                           |
| **Kiểm thử**             | `frontend/src/**/*.test.*`, `frontend/e2e*/`, `backend/test/`, `ai/tests/` | Kiểm thử tự động: `cd frontend && npm run check`, `cd backend && npm run check`, `ai/.venv/bin/python -m unittest discover -s ai/tests`.                                                                                                                                                                                  |

## Chạy trên máy chủ (VPS) — dùng qua đường link

Chủ dự án chốt 02/12/2026: cửa hàng dùng máy chủ thuê trên mạng (`https://<tên-miền>`). Docker dựng MongoDB +
máy chủ + HTTPS bằng một lệnh — hướng dẫn từng bước: [deploy/README.md](deploy/README.md).

```bash
./deploy/rsmart.sh setup <tên-miền> && ./deploy/rsmart.sh init-db --ban-that && ./deploy/rsmart.sh up
```

## Chạy trên một máy Mac (không cần Internet)

```bash
cd backend && npm run tu-khoi-dong -- bat     # dựng giao diện + bật MongoDB và máy chủ, tự chạy khi đăng nhập Mac
# mở http://127.0.0.1:3001 — chạy lại lệnh trên sau mỗi lần cập nhật code
```

## Cài đặt cho thành viên mới (máy phát triển)

Cần: **Node.js ≥ 26**, **Python 3.13**, **MongoDB ≥ 8** (`mongod`, `mongosh` — macOS: Homebrew). Dữ liệu thật của cửa hàng
**không** nằm trong kho mã: máy mới dùng dữ liệu mẫu `database/seed` (696 mặt hàng, không có khách / hóa đơn thật).

```bash
# 1. MongoDB riêng của RSMart (cổng 27020, tự sinh mật khẩu vào database/local/.env.local — không commit)
./database/local/rsmart-mongo.sh setup && ./database/local/rsmart-mongo.sh init-db

# 2. Giao diện + máy chủ
cd frontend && npm install && cd ../backend && npm install
npm run thu            # máy chủ THỬ trên MongoDB tạm trong RAM + 4 tài khoản thử (in ra màn hình) — không cần bước 1
#   hoặc: npm run tai-khoan:dat-mat-khau && npm run dev   (máy chủ thật trên MongoDB ở bước 1)
cd ../frontend && npm run dev                            # http://127.0.0.1:5173

# 3. Lớp AI
python3.13 -m venv ai/.venv && ai/.venv/bin/pip install -r ai/requirements.txt
ai/.venv/bin/python ai/src/export_ai_outputs.py --source seed   # chạy AI trên dữ liệu mẫu → ai/outputs/

# 4. Kiểm thử trước khi đẩy code
cd frontend && npm run check && cd ../backend && npm run check
RETAILSMART_AI_OUTPUT_DIR=/tmp/ai_out ai/.venv/bin/python -m unittest discover -s ai/tests
```

Không có trong kho mã (cố ý): các file `.env*` (mật khẩu), bản sao lưu `database/local/backups/`, dữ liệu hóa đơn KiotViet
của cửa hàng khác (`ai/data/raw/`, có tên nhân viên — huấn luyện lại mô hình v5 cần file này), đầu ra AI `ai/outputs/`.
