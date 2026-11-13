# Thay đổi database đề xuất (phát hiện khi xây giao diện)

> Theo plan.md: form và luồng nghiệp vụ ở Phase 2 làm lộ ra chỗ database còn thiếu/chặt quá. Mọi mục ở đây **chưa** áp vào `database/scripts/schema_def.py`. Chúng được quyết định ở Phase 3 (UI freeze) và áp ở Phase 4.
> Cập nhật: 13/11/2026 (Sprint UI-1).

| ID | Collection / field | Hiện trạng | Hệ quả trên giao diện | Đề xuất | Trạng thái |
|---|---|---|---|---|---|
| DMC-01 | `Phieu_kiem_kho.chiTiet[].tonThucTe` | Bắt buộc, kiểu decimal (không cho `null`), kể cả khi phiếu là `PHIEU_TAM` | Phiếu tạm phải nhập số đếm cho **mọi** dòng mới lưu được. Giao diện có nút "Điền tồn hệ thống cho dòng chưa đếm" để đỡ thao tác | Cho `tonThucTe` (cùng `chenhLech`, `giaTriChenhLech`) nhận `null` khi `trangThai = PHIEU_TAM`; bắt buộc khi cân bằng | Chờ chủ dự án |
| DMC-02 | `Lo_hang` (B-04: `soLuongTon ≤ soLuongNhap`), `Lo_hang.maChungTuNhap` chỉ nhận `PN……` | Kiểm kho **đếm thừa** vượt số đã nhập của lô bị chặn; không có cách tạo lô từ phiếu kiểm kho | Seed hiện có mọi lô **tồn = nhập** (lô tạo từ tồn lúc chuyển hệ thống) → mọi số đếm thừa trên lô cũ đều bị chặn, kèm hướng dẫn lập phiếu nhập | (a) **Khuyến nghị:** thêm `Phieu_nhap.loaiPhieu = KIEM_KE_THUA` để ghi nhận hàng thừa thành lô mới có chứng từ; giữ nguyên B-04. (b) Cho phép `Phieu_kiem_kho` tạo "lô điều chỉnh" (`maChungTuNhap` nhận `KK……`) | Chờ chủ dự án |
| DMC-03 | `Thuong_hieu` | Chưa có API/màn hình thêm thương hiệu | Form hàng hóa chỉ chọn được thương hiệu đã có sản phẩm; hàng mới của thương hiệu mới phải để "Không thương hiệu" | Thêm `POST /thuong-hieu` + màn hình quản lý ở Thiết lập (Sprint UI-4). Schema không đổi | Kế hoạch UI-4 |
| DMC-04 | `San_pham.hanCheDoTuoi` | Suy ra từ nhóm hàng: `DM_BIA` ⇒ 18 (check_seed I-16) | Form tự gắn giới hạn tuổi theo nhóm hàng, không cho sửa tay | Nếu sau này bán rượu/thuốc lá: chuyển quy tắc sang `Danh_muc.hanCheDoTuoi` thay vì danh sách cứng | Ghi nhận |
| DMC-05 | `San_pham.anhSanPham` | Có field, chưa có nơi lưu ảnh | Form chưa có ô tải ảnh | Chọn kho lưu ảnh (local/S3) ở Phase 5 | Ghi nhận |
