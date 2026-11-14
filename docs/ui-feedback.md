# Phản hồi giao diện (Phase 3)

Nơi duy nhất ghi nhận vấn đề / mong muốn về giao diện từ Phase 3 trở đi (plan.md 3.2). Sau UI freeze, mọi thay đổi UI lớn phải có dòng ở đây.

- **Mức:** Chặn (không làm xong việc được) · Cao (làm được nhưng sai/chậm/dễ nhầm) · Thấp (góp ý).
- **Nguồn:** `Claude` = lượt tự review khi chạy kịch bản Phụ lục C (`web/e2e/demo-mot-ngay.spec.ts`); `Chủ DA` = chủ dự án; `Người dùng` = buổi thử 3.3 ([thu-nghiem-nguoi-dung.md](thu-nghiem-nguoi-dung.md)).
- **Trạng thái:** Đã sửa (ngày) · Chờ quyết định · Để sau (ghi phase) · Không làm (ghi lý do).

| ID | Màn hình | Vấn đề / mong muốn | Mức | Nguồn | Quyết định | Trạng thái |
|---|---|---|---|---|---|---|
| FB-01 | Tổng quan · biểu đồ | Cột của ngày có hóa đơn thật (vài chục nghìn) thấp tới mức không thấy cạnh cột mô phỏng (~60 triệu/ngày) → tưởng là chưa bán | Cao | Claude | Cột có giá trị > 0 luôn cao tối thiểu 2 px; số chính xác ở tooltip và chế độ Bảng | Đã sửa (14/11) |
| FB-02 | Tổng quan · biểu đồ | Nhãn ngày cuối trục ("13/11", "14/11") dính vào nhau | Thấp | Claude | Bỏ nhãn định kỳ nếu quá gần nhãn cuối | Đã sửa (14/11) |
| FB-03 | Tổng quan | Tiêu đề khối "Việc AI cần bạn duyệt" bị cắt vì 2 nhãn mô phỏng/cũ nằm cùng hàng | Thấp | Claude | Chuyển nhãn xuống thân khối | Đã sửa (14/11) |
| FB-04 | AI · Dự báo nhu cầu | Ở 1366 px, ô chọn hàng + nút "Tổng cửa hàng" tràn khỏi mép phải (trang cuộn ngang) | Cao | Claude | Ô chọn rộng cố định 340 px, cho xuống dòng | Đã sửa (14/11) |
| FB-05 | AI · Đề xuất giảm giá / nhập hàng | Cột cố định bên phải đè lên cột "Rủi ro" | Cao | Claude | Tăng độ rộng cuộn ngang của bảng | Đã sửa (14/11) |
| FB-06 | Toàn hệ thống · đổi vai trò | Đổi sang Thu ngân khi đang mở trang có chuông thông báo → gọi API bằng quyền cũ, lỗi 403 trên console | Cao | Claude | Đổi vai trò = xóa bộ nhớ đệm + dựng lại giao diện theo vai trò mới | Đã sửa (14/11) |
| FB-07 | Phụ lục C · bước 1, 7 | Kịch bản ghi "3 cảnh báo hết hàng, 1 lô sắp hết hạn, 5 đề xuất AI", "lô sữa chua còn 2 ngày"; dữ liệu thật của seed là 123 mặt hàng hết hàng, 1 lô sắp hết hạn (còn 3 ngày tính từ 14/11), 170 đề xuất nhập + 1 đề xuất giảm giá | Thấp | Claude | Sửa kịch bản theo dữ liệu thật (con số phụ thuộc ngày chạy) | Chờ quyết định |
| FB-08 | AI · Đề xuất nhập hàng | 170 đề xuất chờ duyệt (25 NCC) — duyệt từng dòng mất nhiều thời gian; phần lớn là "nhập gấp" do tồn seed bằng 0 | Cao | Claude | Đề xuất: thêm lọc theo mức ưu tiên + nút "chọn mọi dòng Nhập gấp" ở mỗi NCC. Gốc vấn đề là chất lượng AI-04 (F-05, F-09) | Chờ quyết định |
| FB-09 | AI · mọi màn hình | Banner đỏ "Kết quả AI cũ hơn 36 giờ" và dự báo chỉ tới 31/08/2026 (lệch 73 ngày) | Thấp | Claude | Đúng với dữ liệu: AI chưa chạy lại và chưa có dữ liệu bán thật (F-01, F-04). Giao diện giữ cảnh báo | Không làm (đúng thiết kế) |
| FB-10 | POS · khuyến mại theo lô | Tên KM tạo từ AI-03 dài ("Giảm 10% lô cận hạn LH202610_0609 — Sữa chua uống Betagen…"), dòng KM trên giỏ hàng lặp lại tên hàng | Thấp | Claude | Đề xuất: tên KM bỏ phần tên hàng (giỏ hàng đã có), giữ trong mô tả | Chờ quyết định |
| FB-11 | Phụ lục C · bước 5 | "1 hóa đơn trả bằng VietQR": QR hiện chỉ minh họa, không chuyển tiền thật | Thấp | Claude | VietQR động + đối soát ở Phase 4 (DMC-08) | Để sau (Phase 4) |
| FB-12 | AI · Đề xuất nhập hàng | Cột "Lý do" dài làm mỗi dòng cao 4–5 dòng chữ, ít dòng trên một màn hình | Thấp | Claude | Đề xuất: hiện 2 dòng đầu, rê chuột/mở rộng để xem đủ | Chờ quyết định |
| FB-13 | Mọi bảng có ô chọn (AI-04, …) | Dòng đang chọn + rê chuột đổi sang nền xanh đậm, link xanh trên đó gần như không đọc được | Cao | Claude | Đặt màu riêng (`greenBgStrong`, link 4,57:1, đạt AA) + thêm cặp màu vào test tương phản tự động | Đã sửa (14/11) |
| FB-14 | Nhập hàng theo đơn | Đơn nhiều dòng hàng có HSD: phải chọn HSD từng dòng (đơn sữa 4 dòng = 4 lần chọn ngày) | Thấp | Claude | Đề xuất: nút "Áp cùng HSD cho các dòng chưa nhập" | Chờ quyết định |
| FB-15 | Dữ liệu demo · POS | Cả 17 mặt hàng bán theo kg (rau củ, trái cây) trong seed không còn lô bán được (lô đã quá hạn) → POS không bán được hàng cân cho tới khi nhập lô mới; bước "hàng KG lẻ" của Phụ lục C chỉ chạy được sau khi nhập rau củ | Cao | Claude | Kịch bản thêm bước 08:30 nhập rau củ. POS đã cảnh báo đúng "Chỉ còn 0 kilogram" và máy chủ chặn bán. Gốc là snapshot seed (dữ liệu mô phỏng 12/11) | Đã xử lý trong kịch bản (14/11) |
| FB-16 | POS · thanh toán | Máy chủ từ chối thanh toán (thiếu tồn, lô vừa hết hạn…) → chỉ hiện thông báo nhanh 3 giây, cửa sổ thanh toán vẫn mở, thu ngân dễ bỏ lỡ lý do | Cao | Claude | Đóng cửa sổ thanh toán, hiện hộp lỗi đến khi bấm "Đã hiểu"; dòng hàng vẫn cảnh báo "Chỉ còn …" | Đã sửa (14/11) |
| FB-17 | Kiểm kho · nhập số đếm | Phiếu theo nhóm hàng có hơn 100 lô; nhấn Tab từ ô "Thực tế" nhảy sang nút xóa dòng chứ không sang ô đếm của dòng kế tiếp, đếm nhanh bằng bàn phím bị chậm | Thấp | Claude | Đề xuất: Enter / mũi tên xuống = sang ô đếm dòng kế tiếp | Chờ quyết định |
