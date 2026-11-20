# RSMart — bản đồ thư mục

Phần mềm quản lý bán lẻ (bán hàng, kho, mua hàng, khuyến mại, sổ quỹ, báo cáo) và lớp AI gợi ý vận hành cho cửa hàng
RSMart (120 Tôn Đức Thắng, Đà Nẵng). Chi tiết kỹ thuật: [CLAUDE.md](CLAUDE.md) · lộ trình: [plan.md](plan.md).

| Phần                     | Thư mục                                                          | Nội dung                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend** (giao diện) | [`web/src/`](web/src)                                            | React + Ant Design. `pages/` từng màn hình (POS, hàng hóa, giao dịch, báo cáo, AI…), `components/`, `layouts/`, `app/` (menu, định tuyến), `api/` (gọi API + kiểu dữ liệu), `domain/` (tính toán dùng chung: tiền, ngày, số lượng, khuyến mại…).                                                          |
| **API & nghiệp vụ**      | [`web/src/mocks/`](web/src/mocks)                                | Toàn bộ API `/api/v1/*`: `handlers/` (đọc request, phân quyền) + `services/` (nghiệp vụ: bán hàng, nhập kho, sổ quỹ…). **Máy chủ thật chạy chính phần này** (tên thư mục `mocks` là lịch sử; bộ dữ liệu trong bộ nhớ chỉ dùng cho kiểm thử). Danh sách API: [docs/api-contract.md](docs/api-contract.md). |
| **Backend** (máy chủ)    | [`backend/`](backend)                                            | Node.js + Fastify: đăng nhập, nối MongoDB, phục vụ giao diện + API ở `http://127.0.0.1:3001`, sao lưu 01:30, chạy AI 02:00, tự khởi động trên Mac. Hướng dẫn: [backend/README.md](backend/README.md).                                                                                                     |
| **Database**             | [`database/`](database)                                          | MongoDB `rsmart`: định nghĩa schema (`scripts/schema_def.py` → `schema/`), dữ liệu khởi tạo (`seed/`), kiểm tra bất biến, công cụ chạy MongoDB tại máy (`local/`). Thiết kế: [DATA_MODEL.md](DATA_MODEL.md).                                                                                              |
| **AI**                   | [`ai/`](ai)                                                      | Python, chỉ ĐỌC database: dự báo nhu cầu, cảnh báo tồn kho, đề xuất giảm giá / nhập hàng, đánh giá khuyến mại, mùa vụ & lễ tết. Kết quả ghi ra `ai/outputs/` cho máy chủ đọc.                                                                                                                             |
| **Tài liệu**             | [`docs/`](docs)                                                  | Danh sách việc ngày mở bán, kịch bản thử với người dùng, thay đổi database (DMC), ảnh màn hình.                                                                                                                                                                                                           |
| **Kiểm thử**             | `web/src/**/*.test.*`, `web/e2e*/`, `backend/test/`, `ai/tests/` | Kiểm thử tự động: `cd web && npm run check`, `cd backend && npm run check`, `ai/.venv/bin/python -m unittest discover -s ai/tests`.                                                                                                                                                                       |

## Chạy tại cửa hàng

```bash
cd backend && npm run tu-khoi-dong -- bat     # dựng giao diện + bật MongoDB và máy chủ, tự chạy khi đăng nhập Mac
# mở http://127.0.0.1:3001 — chạy lại lệnh trên sau mỗi lần cập nhật code
```
