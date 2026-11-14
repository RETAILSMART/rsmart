# Thử giao diện với người dùng thật (Phase 3 · 3.3)

Mục tiêu: xem **thu ngân** và **chủ cửa hàng** dùng được giao diện mà không cần hướng dẫn hay không, đo thời gian, ghi lại chỗ bị vấp. Đây là việc chủ dự án làm (Claude không thay được người dùng thật). Mọi chỗ vấp ghi vào [`ui-feedback.md`](ui-feedback.md).

## Chuẩn bị (10 phút)

1. Máy tính có Chrome, màn hình ≥ 1366 px. Nếu có: máy quét mã vạch USB (kiểu bàn phím) và một máy in nhiệt 80 mm.
2. Chạy giao diện: `cd web && npm run dev` → mở http://127.0.0.1:5173.
3. Đặt lại dữ liệu demo về ban đầu: menu tài khoản (góc phải trên) → **Khôi phục dữ liệu demo gốc…**. Đổi vai trò (Thu ngân / Chủ cửa hàng) cũng ở menu này.
4. In sẵn mã vạch để quét (hoặc gõ tay mã hàng):

| Hàng | Mã hàng | Mã vạch | Ghi chú |
|---|---|---|---|
| Bánh La Gustosa nhân kem hương dừa | SP000001 | 2000000000015 | Nhóm bánh kẹo |
| Bánh cookie giòn RSMart Cook | SP000002 | 2000000000022 | Nhóm bánh kẹo |
| Nước ngọt có gas Coca-Cola lon 330ml | SP000580 | 2000000005805 (lon) · 2010005800244 (thùng 24) | Quét mã thùng → dòng đơn vị Thùng |
| Cam sành tươi RSMart Good kg | SP000232 | 2000000002323 | Bán theo kg |

5. Người quan sát giữ đồng hồ bấm giờ và bảng ghi bên dưới. **Không giải thích trước**; chỉ đọc đề bài. Người thử được hỏi, nhưng mỗi câu hỏi tính là một lần "vấp".

## 5 tác vụ

| # | Vai trò | Đề bài đọc cho người thử | Đạt khi | Mục tiêu thời gian |
|---|---|---|---|---|
| 1 | Thu ngân | "Mở ca với 500.000đ tiền đầu ca, rồi bán cho khách: 2 gói bánh La Gustosa, 1 lon Coca, 0,75 kg cam. Khách đưa 100.000đ." | Hóa đơn in ra đúng tiền thừa | Bán (không tính mở ca) **< 30 giây** |
| 2 | Thu ngân | "Khách mua 1 thùng Coca, trả 200.000đ tiền mặt, phần còn lại quẹt thẻ." | Hóa đơn có 2 phương thức | < 45 giây |
| 3 | Thu ngân | "Khách mang 1 gói bánh của hóa đơn đầu tiên quay lại trả. Hoàn tiền cho khách." | Phiếu trả hàng, tiền hoàn đúng giá khách đã trả | < 60 giây |
| 4 | Chủ cửa hàng | "Sáng nay có việc gì cần làm? Duyệt đề xuất nhập hàng của nhà phân phối sữa, nhưng chỉ đặt 24 chai sữa chua Betagen." | Có đơn đặt hàng nhập nháp, dòng Betagen = 24 | < 2 phút |
| 5 | Chủ cửa hàng | "Thu ngân đã kết ca. Hôm nay cửa hàng bán được bao nhiêu tiền, lãi bao nhiêu, thu bằng tiền mặt bao nhiêu?" | Đọc đúng 3 con số từ Tổng quan / Báo cáo cuối ngày | < 1 phút |

Tác vụ 5 cần thu ngân kết ca trước (đếm đúng tiền dự kiến).

## Bảng ghi (mỗi người một bảng)

Người thử: ……………… · Vai trò: ……………… · Ngày: ……/……/2026 · Đã từng dùng KiotViet/POS khác: có / không

| # | Thời gian | Số lần vấp / hỏi | Chỗ vấp (màn hình, nút, chữ khó hiểu) | Tự hoàn thành? | Hài lòng (1–5) |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |

Câu hỏi cuối buổi (ghi nguyên văn câu trả lời):
1. Chỗ nào làm anh/chị chậm nhất?
2. Có chữ hay nút nào khó hiểu không?
3. So với cách đang làm (sổ tay / KiotViet), cái gì tốt hơn, cái gì tệ hơn?
4. Đề xuất của AI (nhập hàng, giảm giá) có đáng tin để bấm duyệt không? Vì sao?

## Sau buổi thử

- Mỗi chỗ vấp → một dòng trong `ui-feedback.md`: mức **Chặn** (không tự làm xong được), **Cao** (làm được nhưng chậm/sai), **Thấp** (góp ý).
- Tác vụ 1 > 30 giây → ghi mức Cao (mục tiêu DoD UI-2 đã dời sang Phase 3).
