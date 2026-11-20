# Thử giao diện với người dùng thật (Phase 3 · 3.3)

Mục tiêu: xem **thu ngân** và **chủ cửa hàng** dùng được giao diện mà không cần hướng dẫn hay không, đo thời gian, ghi lại chỗ bị vấp. Đây là việc chủ dự án làm (Claude không thay được người dùng thật). Mọi chỗ vấp ghi vào [`ui-feedback.md`](ui-feedback.md). **Làm trước ngày mở bán** (plan.md: muộn nhất trước Phase 7) — chỗ vấp sửa được trước khi khách thật đứng chờ.

> Cập nhật 20/11/2026: **không còn bản demo** — chạy trên **máy chủ thử** (giao diện thật, database tạm trong RAM, không đụng database bán thật). Cửa hàng **không dùng máy quét mã vạch** (thu ngân chọn hàng ở lưới **Chọn nhanh** hoặc tìm theo tên / chữ cái đầu) và chưa có máy in; bỏ tác vụ in tem, thêm tác vụ Lịch mùa vụ.

## Chuẩn bị (10 phút)

1. Máy tính có Chrome, màn hình ≥ 1366 px. Chưa có máy in: bấm In → hộp thoại in của trình duyệt → Hủy (chỉ kiểm tra bố cục).
2. Chạy **máy chủ thử** ở cổng 3011 (máy chủ thật của cửa hàng vẫn chạy ở 3001, không bị ảnh hưởng):
   `cd frontend && npm run build:may-chu` rồi `cd ../backend && RSMART_WEB_DIR=../frontend/dist-may-chu RSMART_BACKEND_PORT=3011 npm run thu` → mở http://127.0.0.1:3011.
3. Tài khoản thử (chỉ có trên máy chủ thử): thu ngân `thu_ngan_1` / `Thu-ngan-quay-2026`, chủ cửa hàng `chu_cua_hang` / `Chu-cua-hang-2026`. Muốn dữ liệu về ban đầu: tắt máy chủ thử (Ctrl+C) rồi chạy lại.
4. Hàng dùng trong tác vụ (thu ngân tìm bằng tên không dấu, chữ cái đầu, hoặc bấm ô ở **Chọn nhanh**):

| Hàng                                 | Mã hàng  | Gõ thử     | Ghi chú                                  |
| ------------------------------------ | -------- | ---------- | ---------------------------------------- |
| Bánh La Gustosa nhân kem hương dừa   | SP000001 | `gustosa`  | Nhóm bánh kẹo                            |
| Bánh cookie giòn RSMart Cook         | SP000002 | `cookie`   | Nhóm bánh kẹo                            |
| Nước ngọt có gas Coca-Cola lon 330ml | SP000580 | `coca lon` | Đổi đơn vị dòng sang Thùng khi bán thùng |
| Cam sành tươi RSMart Good kg         | SP000232 | `cam sanh` | Bán theo kg                              |

5. Người quan sát giữ đồng hồ bấm giờ và bảng ghi bên dưới. **Không giải thích trước**; chỉ đọc đề bài. Người thử được hỏi, nhưng mỗi câu hỏi tính là một lần "vấp".

## 5 tác vụ

| #   | Vai trò      | Đề bài đọc cho người thử                                                                                                 | Đạt khi                                            | Mục tiêu thời gian                   |
| --- | ------------ | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------ |
| 1   | Thu ngân     | "Mở ca với 500.000đ tiền đầu ca, rồi bán cho khách: 2 gói bánh La Gustosa, 1 lon Coca, 0,75 kg cam. Khách đưa 100.000đ." | Hóa đơn in ra đúng tiền thừa                       | Bán (không tính mở ca) **< 30 giây** |
| 2   | Thu ngân     | "Khách mua 1 thùng Coca, trả 200.000đ tiền mặt, phần còn lại quẹt thẻ."                                                  | Hóa đơn có 2 phương thức                           | < 45 giây                            |
| 3   | Thu ngân     | "Khách mang 1 gói bánh của hóa đơn đầu tiên quay lại trả. Hoàn tiền cho khách."                                          | Phiếu trả hàng, tiền hoàn đúng giá khách đã trả    | < 60 giây                            |
| 4   | Chủ cửa hàng | "Sáng nay có việc gì cần làm? Duyệt đề xuất nhập hàng của nhà phân phối sữa, nhưng chỉ đặt 24 chai sữa chua Betagen."    | Có đơn đặt hàng nhập nháp, dòng Betagen = 24       | < 2 phút                             |
| 5   | Chủ cửa hàng | "Thu ngân đã kết ca. Hôm nay cửa hàng bán được bao nhiêu tiền, lãi bao nhiêu, thu bằng tiền mặt bao nhiêu?"              | Đọc đúng 3 con số từ Tổng quan / Báo cáo cuối ngày | < 1 phút                             |

Tác vụ 5 cần thu ngân kết ca trước (đếm đúng tiền dự kiến).

Thời gian bán của tác vụ 1–2 **máy tự đo** (từ món đầu tiên tới thanh toán xong): chủ cửa hàng xem ở Báo cáo › **Theo dõi chạy thử** (ô "Thời gian bán 5 món") để đối chiếu với đồng hồ bấm giờ.

### Tác vụ bổ sung (chức năng thêm sau 15/11)

| #   | Vai trò                 | Đề bài đọc cho người thử                                                                                                       | Đạt khi                                                                     | Mục tiêu thời gian                |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | --------------------------------- |
| 6   | Thu ngân                | "Khách hỏi mua pin AAA, cửa hàng không bán. Ghi lại để chủ cửa hàng biết."                                                     | Báo cáo › Khách hỏi hết hàng có "pin AAA"                                   | < 20 giây                         |
| 7   | Chủ cửa hàng → Thu ngân | Chủ: "Khai tài khoản ngân hàng của cửa hàng để khách chuyển khoản." Thu ngân: "Khách mua 2 gói bánh La Gustosa, chuyển khoản." | Màn thanh toán hiện mã QR đúng 44.000 ₫; hóa đơn phương thức Chuyển khoản   | Chủ < 2 phút · thu ngân < 30 giây |
| 8   | Chủ cửa hàng            | "Dịp lễ nào sắp tới, nhóm hàng nào bán nhiều hơn? Sửa: mùa mưa thì mì gói tăng 25%."                                           | Đọc đúng dịp gần nhất ở AI › Lịch mùa vụ; bảng hệ số Mùa mưa có dòng Mì 25% | < 2 phút                          |
| 9   | Thu ngân                | "Ghim 5 món hay bán nhất lên POS, rồi bán 1 món bằng cách bấm ô hàng."                                                         | Tab Đã ghim có 5 món; hóa đơn có món vừa bấm                                | < 1 phút                          |

Tác vụ 7 trên máy chủ thử dùng số tài khoản bất kỳ (6–19 số) — **không quét QR bằng app ngân hàng thật**.

## Bảng ghi (mỗi người một bảng)

Người thử: ……………… · Vai trò: ……………… · Ngày: ……/……/2026 · Đã từng dùng KiotViet/POS khác: có / không

| #   | Thời gian | Số lần vấp / hỏi | Chỗ vấp (màn hình, nút, chữ khó hiểu) | Tự hoàn thành? | Hài lòng (1–5) |
| --- | --------- | ---------------- | ------------------------------------- | -------------- | -------------- |
| 1   |           |                  |                                       |                |                |
| 2   |           |                  |                                       |                |                |
| 3   |           |                  |                                       |                |                |
| 4   |           |                  |                                       |                |                |
| 5   |           |                  |                                       |                |                |
| 6   |           |                  |                                       |                |                |
| 7   |           |                  |                                       |                |                |
| 8   |           |                  |                                       |                |                |

Câu hỏi cuối buổi (ghi nguyên văn câu trả lời):

1. Chỗ nào làm anh/chị chậm nhất?
2. Có chữ hay nút nào khó hiểu không?
3. So với cách đang làm (sổ tay / KiotViet), cái gì tốt hơn, cái gì tệ hơn?
4. Đề xuất của AI (nhập hàng, giảm giá) có đáng tin để bấm duyệt không? Vì sao?

## Sau buổi thử

- Mỗi chỗ vấp → một dòng trong `ui-feedback.md`: mức **Chặn** (không tự làm xong được), **Cao** (làm được nhưng chậm/sai), **Thấp** (góp ý).
- Tác vụ 1 > 30 giây → ghi mức Cao (mục tiêu DoD UI-2 đã dời sang Phase 3).
