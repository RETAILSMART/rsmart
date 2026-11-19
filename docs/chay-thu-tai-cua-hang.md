# Chạy thử tại cửa hàng RSMart — danh sách việc

> Dành cho chủ cửa hàng. Làm theo thứ tự từ trên xuống. Ô `[ ]` = việc cần làm; đánh `[x]` khi xong.
> Dự án nằm ở `~/RSMart` (chuyển khỏi Downloads ngày 18/11 để máy chủ tự khởi động không phụ thuộc quyền thư mục của macOS).
> Địa chỉ dùng tại cửa hàng: **http://127.0.0.1:3001** (không dùng 5173 — bản đó không bán được khi mất mạng).
> Số liệu hiện trạng trong tài liệu này đọc từ database ngày 18/11/2026.

---

## A. Trước ngày mở bán (làm một lần)

### A1. Máy chủ

- [ ] Máy Mac đặt tại quầy: **cắm sạc, không gập nắp**, tài khoản Mac đăng nhập sẵn (khóa màn hình vẫn chạy).
- [ ] Kiểm tra: `cd backend && npm run tu-khoi-dong -- trang-thai` → hai dòng "đang chạy" và "Máy chủ … đang trả lời".
- [ ] Khởi động lại Mac một lần, đợi 2–3 phút, mở http://127.0.0.1:3001 — phải vào được mà không cần gõ lệnh gì.

### A2. Sao lưu

- [ ] Mở `backend/.env.local`, chép dòng `RSMART_BACKUP_KEY=…` ra nơi an toàn **ngoài máy này** (giấy cất két, trình quản lý mật khẩu). **Mất khóa = không khôi phục được bản sao lưu.**
- [ ] Cắm ổ ngoài (hoặc chọn thư mục đồng bộ iCloud/Google Drive), thêm vào `backend/.env.local`:
      `RSMART_BACKUP_COPY_DIR=/Volumes/<tên ổ>/RSMart-backup` rồi chạy lại `npm run tu-khoi-dong -- bat`.
- [ ] Thiết lập › **Sao lưu dữ liệu** › _Sao lưu ngay_ → bản mới hiện trong danh sách, cột "đã chép ra ngoài" = có.
- Máy chủ tự sao lưu lúc 01:30 mỗi đêm. Giữ: mọi bản trong 48 giờ + 14 ngày + 8 Chủ nhật; bản tự tạo trước thao tác xóa / ghi đè dữ liệu (nhãn cam _"Trước … · giữ vĩnh viễn"_) không bao giờ tự xóa — khi không cần nữa thì tự xóa file trong `database/local/backups/`.
- Đã diễn tập khôi phục ngày 18/11: bản sao lưu khôi phục được, dữ liệu khớp 100%.

### A3. Thông tin cửa hàng & mẫu in

- [ ] Thiết lập › **Cửa hàng**: điền số điện thoại, mã số thuế (hiện đang trống).
- [ ] Thiết lập › **Mẫu in**: chọn khổ giấy đúng máy in nhiệt (58 hoặc 80 mm), lời cảm ơn.
- [ ] Máy in: hóa đơn in qua hộp thoại in của trình duyệt — chọn máy in nhiệt làm mặc định, lề = không, khổ giấy đúng loại.
- [ ] Máy quét mã vạch: loại cắm USB như bàn phím; thử quét vào một ô chữ bất kỳ → phải hiện dãy số rồi xuống dòng.
- [ ] Không có máy quét mã vạch (chủ dự án chốt 19/11): trên POS chọn hàng ở **Chọn nhanh** (Hay bán / Đã ghim / theo nhóm) hoặc gõ tên không dấu / chữ cái đầu (VD `sttt`). Ghim sẵn 20–30 mặt hàng bán nhiều nhất trên máy POS.

### A3b. Nhận chuyển khoản (VietQR)

- [ ] Thiết lập › **Cửa hàng** › bật _Nhận chuyển khoản qua VietQR_ → chọn ngân hàng, số tài khoản, tên chủ tài khoản.
- [ ] **Quét mã QR thử 1.000 ₫** bằng app ngân hàng trên điện thoại: app phải hiện đúng tên chủ tài khoản → chuyển thử → xem tiền về đúng tài khoản cửa hàng. Rồi mới Lưu và dùng.
- Khi bán: chọn _Chuyển khoản_ → khách quét mã trên màn hình (đúng số tiền) → **chỉ bấm hoàn tất khi đã thấy tiền về** (chưa đối soát tự động). Nội dung chuyển khoản `RSM …` được lưu trên hóa đơn để đối chiếu sao kê.

### A4. Giá bán & mã vạch thật — **bắt buộc**, làm cùng lúc khi đi đếm

Cả **696/696 mặt hàng có giá bán chưa xác minh** (673 giá từ dữ liệu mẫu, 23 giá tham khảo thị trường) và **696/696 mã vạch là mã nội bộ** (đầu số 20, không in trên bao bì — hàng Việt Nam thường bắt đầu 893). Chưa làm thì bán sai giá và quét hàng thật trên POS báo _"Không tìm thấy hàng"_.

- [ ] Trong file `~/Downloads/ton_dau_ky_mau.xlsx`, ô **xanh**:
  - **Mã vạch thật (quét)**: bấm vào ô, quét mã trên bao bì (nhiều mã: cách nhau bằng `;`).
  - **Giá bán (VND)**: giá bán thật theo cột "Đơn vị". Giá đúng rồi cũng gõ lại (so với cột "Giá bán hiện tại") — để đánh dấu đã kiểm.
- [ ] Hàng hóa › **Mã vạch & giá từ file** › chọn chính file đó → xem kiểm tra (lỗi ghi đúng số hàng Excel) → **Ghi**. Có lỗi thì sửa trong Excel, chọn lại file. Làm được nhiều lần, cả trước và sau khi mở bán.
- [ ] Mã vạch thật được thêm làm _mã vạch phụ_ (mã nội bộ vẫn giữ); giá đổi được ghi lịch sử giá; mặt hàng đã nhập giá được đánh dấu "giá đã xác minh".
- [ ] Mặt hàng cửa hàng không bán: Hàng hóa › Danh sách hàng hóa › sửa › tắt "Đang kinh doanh" (để báo cáo và AI không tính).
- Sửa giá từng mặt hàng ở Hàng hóa › Thiết lập giá (hoặc form hàng hóa) cũng được tính là _đã xác minh_.
- Hàng chưa có mã thật: thu ngân tìm theo tên bằng **F2**.

### A6. Tài khoản nhân viên

Hiện chỉ `chu_cua_hang` hoạt động; `quan_ly`, `thu_ngan_1`, `thu_kho` đang _chờ kích hoạt_.

- [ ] Thiết lập › **Người dùng & phân quyền** › _Đặt mật khẩu tạm_ cho từng người → đưa mật khẩu tạm trực tiếp (không nhắn tin). Nhân viên bắt buộc đổi mật khẩu ở lần đăng nhập đầu.
- [ ] Mỗi người một tài khoản — không dùng chung (nhật ký ghi theo người).

| Vai trò      | Làm được                                                         | Không làm được                                        |
| ------------ | ---------------------------------------------------------------- | ----------------------------------------------------- |
| Thu ngân     | Bán, giảm giá dòng (trong ngưỡng), trả hàng, khách hàng, kết ca  | Xem giá vốn / lãi, hủy hóa đơn, kiểm kho, xem báo cáo |
| Thủ kho      | Đặt hàng / nhập hàng / trả hàng nhập, kiểm kho, xuất hủy, xem AI | Bán hàng                                              |
| Quản lý      | Gần như mọi việc, duyệt kết ca, duyệt đề xuất AI                 | Sửa cấu hình cửa hàng, quản lý người dùng             |
| Chủ cửa hàng | Tất cả                                                           | —                                                     |

### A7. Nhà cung cấp

26 nhà cung cấp hiện có là **dữ liệu mẫu đã đổi nhãn thành thật** — cần rà lại.

- [ ] Đối tác › **Nhà cung cấp**: sửa tên / số điện thoại đúng NCC thật, ngừng hợp tác NCC không dùng.
- [ ] Điều kiện mua theo mặt hàng (đặt tối thiểu, quy cách thùng, ngày giao): hiện **trống cả 909 dòng** → điền dần cho NCC chính. Thiếu thì đề xuất nhập hàng của AI chỉ làm tròn theo đơn vị nhập.

### Theo dõi tiến độ chuẩn bị

- Báo cáo › **Theo dõi chạy thử** › thẻ _Chuẩn bị mở bán_: bao nhiêu mặt hàng đang bán đã có tồn / đã xác minh giá / đã có mã vạch thật.
- Nút **Danh sách còn thiếu** tải file Excel chỉ gồm mặt hàng còn thiếu (cùng tên cột với file đếm tồn) — điền rồi tải lên Tồn đầu kỳ và Mã vạch & giá từ file như file chính.

### A8. Tồn đầu kỳ — **phải xong TRƯỚC hóa đơn đầu tiên**

Sau hóa đơn đầu tiên (kể cả hóa đơn bị hủy) màn Tồn đầu kỳ **khóa**; phần còn thiếu phải nhập bằng phiếu nhập / kiểm kho.

- [ ] Đếm theo file `~/Downloads/ton_dau_ky_mau.xlsx` (xem sheet _Huong dan_): đi từng nhóm kệ, điền ô vàng (và ô xanh — mục A4).
- [ ] Hàng hóa › **Tồn đầu kỳ** › _Chọn file đã điền_ → sửa dòng lỗi trên màn hình → Ghi. Nhập theo từng khu vực được, **không nhập lại dòng đã ghi**.
- [ ] Kiểm tra: `cd backend && npm run doi-soat` → dòng "✔ Khớp".
- [ ] Sao lưu ngay một bản (Thiết lập › Sao lưu dữ liệu).

---

## B. Ngày mở bán

- [ ] Thu ngân đăng nhập trên máy quầy → **Bán hàng (POS)** → mở ca, nhập **tiền đầu ca** (đếm tiền lẻ trong két).
- [ ] Hóa đơn đầu tiên là **hóa đơn thật**: kiểm tra tổng tiền, tiền thừa, bản in. Sai → quản lý hủy ở Giao dịch › Hóa đơn (hóa đơn hủy không tính vào số liệu chạy thử, hàng tự trả về kho).

**Phím tắt POS:** F2 tìm hàng · F4 khách hàng · F6 giảm giá · F7 khách hỏi mà hết hàng · F8 hóa đơn mới · F9 thanh toán · Esc xóa dòng.

- [ ] **Bia / đồ có cồn:** POS nhắc xác nhận khách đủ 18 tuổi — hỏi giấy tờ khi nghi ngờ.
- [ ] **Khách hỏi mà không có / không đủ hàng:** bấm **F7** ghi lại (kể cả hàng cửa hàng chưa bán — gõ mô tả). Đây là dữ liệu để AI biết ngày nào "bán 0 vì hết hàng".
- [ ] **Mất mạng / mất máy chủ:** cứ bán tiếp; hóa đơn mang mã tạm `TAM…`, tự gửi khi có lại. Có thể tải lại trang. Kết ca chỉ được khi đã gửi hết hóa đơn tạm.
- [ ] **Cuối ca:** Bán hàng › **Kết ca** → đếm tiền mặt thực tế. Có chênh lệch → quản lý / chủ nhập mật khẩu duyệt.
- [ ] **Khách đặt trước** (giữ hàng cho khách): Giao dịch › **Đặt hàng (khách)** › Tạo đơn đặt — chọn khách, hàng, giờ hẹn, tiền cọc (nhận cọc cần ca đang mở). Hàng được giữ ngay, POS không bán phần đang giữ.
- [ ] **Khách đến lấy đơn đặt:** POS › **Lấy đơn đặt** → chọn đơn → thu phần còn lại (đã trừ cọc). Hàng và giá đã chốt lúc đặt, không sửa; khách mua thêm thì mở hóa đơn mới (F8). Khách không lấy: hủy đơn ở trang Đặt hàng (mặc định hoàn cọc; giữ cọc cần quản lý + lý do).
- [ ] **Combo** (nếu bán): Hàng hóa › Thêm mới › chọn **Combo** → thêm 2–20 mặt hàng thành phần, đặt giá. Combo không có tồn riêng — bán combo trừ kho từng thành phần.
- [ ] **Cuối ngày:** Báo cáo › **Cuối ngày** — đối chiếu tiền mặt + chuyển khoản với sao kê.

---

## C. Trong thời gian chạy thử (2–4 tuần)

### Hằng ngày

- [ ] Xem **chuông thông báo** (góc trên): sao lưu lỗi / quá hạn, AI chạy lỗi → xử lý trong ngày.
- [ ] Hàng hết hạn / hỏng: Hàng hóa › **Xuất hủy**, chọn đúng lô và đúng lý do (hết hạn, hỏng, mất, khác).
- [ ] Hàng về: Giao dịch › **Nhập hàng** (theo đơn đặt nếu có) — ghi đúng hạn sử dụng; ngày đặt → ngày nhận giúp AI đo thời gian giao hàng thật.
- [ ] **Đối soát chuyển khoản** (sáng hôm sau hoặc cuối ngày): tải sao kê tài khoản nhận tiền (Excel / CSV) → Sổ quỹ › **Đối soát chuyển khoản** › chọn file → kiểm các dòng "gợi ý" / "không rõ" → **Ghi đối soát**. Chuông nhắc khi còn phiếu chuyển khoản chưa thấy tiền. Tải lại cùng file không bị ghi trùng.
- [ ] Đơn đặt **quá giờ hẹn** (chuông, Tổng quan, nút Lấy đơn đặt trên POS báo số): gọi khách, hoặc hủy đơn để trả hàng về bán.

### Hằng tuần

- [ ] **Kiểm kho** một khu vực kệ (xoay vòng, mỗi tuần một khu): Hàng hóa › Kiểm kho → đếm → Cân bằng kho. **Tuần đầu:** tồn đầu kỳ hiện là số ước tính (19/11) — kiểm hết các khu trong tuần đầu để đưa về số đếm thật.
- [ ] Báo cáo › **Theo dõi chạy thử**: xem 4 chỉ tiêu và bảng theo tuần.
- [ ] `cd backend && npm run doi-soat` → phải "✔ Khớp". Lệch → chụp màn hình gửi hỗ trợ, chưa tự sửa.

### AI trong chạy thử

- Máy chủ tự chạy AI lúc 02:00. Đề xuất nhập hàng / giảm giá / cảnh báo tồn **chạy ngầm** (tính nhưng chưa hiện cho nhân viên) — xem so sánh ở AI › **Vận hành AI**.
- Mỗi mặt hàng cần **≥ 28 ngày** bán thật mới có dự báo; huấn luyện lại mô hình cần **≥ 90 ngày**.
- Chỉ bật "hiện đề xuất" từng module khi màn Vận hành AI báo đạt điều kiện. Khi duyệt / sửa / từ chối, **ghi lý do** — đó là phản hồi để đánh giá AI.

---

## D. Mục tiêu chạy thử

Xem và sửa ở Báo cáo › Theo dõi chạy thử (nút _Sửa mục tiêu_, chỉ chủ cửa hàng).

| Chỉ tiêu                                  | Mục tiêu mặc định | Đo thế nào                                        |
| ----------------------------------------- | ----------------- | ------------------------------------------------- |
| Thời gian bán 5 món                       | ≤ 30 giây         | POS tự đo từ món đầu tiên tới thanh toán xong     |
| Lệch tồn khi kiểm kê                      | ≤ 2% giá trị      | Từ phiếu kiểm kho đã cân bằng                     |
| Mặt hàng đang bán có giao dịch            | ≥ 70%             | Từ hóa đơn (bỏ mặt hàng đã tắt "Đang kinh doanh") |
| Số ngày bán thật                          | ≥ 14 ngày         | Từ hóa đơn đầu tiên                               |
| Hủy hàng, khách hỏi hết hàng, phản hồi AI | theo dõi          | —                                                 |

Kết thúc chạy thử khi đủ số ngày và 3 chỉ tiêu còn lại đạt; ghi nhận xét của thu ngân / quản lý vào `docs/ui-feedback.md`.

---

## E. Khi có sự cố

| Hiện tượng                 | Làm gì                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Trang không mở được        | `cd backend && npm run tu-khoi-dong -- trang-thai`; nhật ký ở `~/Library/Logs/RSMart/`. Trong lúc chờ, POS vẫn bán được (hóa đơn tạm). |
| Báo "Máy chủ gặp sự cố"    | Chụp màn hình + giờ xảy ra, xem `~/Library/Logs/RSMart/may-chu.err.log`.                                                               |
| Nghi dữ liệu sai / mất     | **Không** tự sửa database. `npm run khoi-phuc -- <file.rsmb>` khôi phục vào database **mới** (không ghi đè) để đối chiếu.              |
| Quên mật khẩu chủ cửa hàng | `cd backend && npm run tai-khoan:dat-mat-khau` trên máy chủ.                                                                           |
| Nhân viên quên mật khẩu    | Chủ cửa hàng đặt mật khẩu tạm mới ở Thiết lập › Người dùng & phân quyền.                                                               |
