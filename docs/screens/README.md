# Bộ ảnh màn hình (Phase 3 · UI freeze)

> Sinh bằng `cd web && npm run e2e && npm run screens` — ảnh chụp trên Chromium thật, 1366 × 768 (trừ ảnh ghi 1920), dữ liệu demo (mô phỏng). Các ảnh `demo-…` là từng bước của kịch bản "Một ngày ở cửa hàng" (plan.md Phụ lục C, `web/e2e/demo-mot-ngay.spec.ts`). Màn hình AI dùng bộ đầu ra AI cố định 12/11 (`web/scripts/ai-frozen/`) để thấy luồng duyệt đề xuất; đầu ra AI hiện hành theo luật nghiêm F-04 chưa có đề xuất khi chưa có hóa đơn thật.
>
> **Trạng thái: chủ dự án đã duyệt 15/11/2026** (Gate Phase 3). Từ đó mọi thay đổi giao diện lớn phải có dòng trong [ui-feedback.md](../ui-feedback.md); bộ ảnh sinh lại sau mỗi lượt `npm run e2e`.

29 màn hình · 62 ảnh.

| Menu | Route | Ảnh |
|---|---|---|
| Tổng quan | `/tong-quan` | [33-tong-quan-1366](33-tong-quan-1366.png)<br>[demo-01-tong-quan-dau-ngay](demo-01-tong-quan-dau-ngay.png)<br>[demo-10a-tong-quan-cuoi-ngay](demo-10a-tong-quan-cuoi-ngay.png) |
| Hàng hóa → Danh sách | `/hang-hoa` | [07-hang-hoa-1366](07-hang-hoa-1366.png)<br>[08-loc-bia-1366](08-loc-bia-1366.png)<br>[11-thu-ngan-hang-hoa-1366](11-thu-ngan-hang-hoa-1366.png) |
| Hàng hóa → Chi tiết | `/hang-hoa/:maSKU` | [09-chi-tiet-ton-kho-1366](09-chi-tiet-ton-kho-1366.png)<br>[12-chi-tiet-bia-1366](12-chi-tiet-bia-1366.png) |
| Hàng hóa → Thêm / sửa | `/hang-hoa (ngăn kéo)` | [14-them-hang-hoa-1366](14-them-hang-hoa-1366.png) |
| Hàng hóa → Thiết lập giá | `/hang-hoa/thiet-lap-gia` | [15-thiet-lap-gia-loi-1366](15-thiet-lap-gia-loi-1366.png) |
| Hàng hóa → Kiểm kho | `/hang-hoa/kiem-kho/:ma` | [16-kiem-kho-1366](16-kiem-kho-1366.png)<br>[demo-08-kiem-kho-do-uong](demo-08-kiem-kho-do-uong.png)<br>[47-kiem-ke-thua-1366](47-kiem-ke-thua-1366.png)<br>[48-kiem-ke-thua-da-can-bang-1366](48-kiem-ke-thua-da-can-bang-1366.png) |
| Hàng hóa → Xuất hủy | `/hang-hoa/xuat-huy/:ma` | [17-xuat-huy-1366](17-xuat-huy-1366.png) |
| Giao dịch → Trả hàng | `/giao-dich/tra-hang/:ma` | [21-tra-hang-1366](21-tra-hang-1366.png)<br>[demo-06-tra-hang-gia-da-giam](demo-06-tra-hang-gia-da-giam.png) |
| Giao dịch → Đặt hàng nhập | `/giao-dich/dat-hang-nhap/:ma` | [31-dat-hang-nhap-1366](31-dat-hang-nhap-1366.png)<br>[36-dat-hang-nhap-tu-ai-1366](36-dat-hang-nhap-tu-ai-1366.png) |
| Giao dịch → Nhập hàng | `/giao-dich/nhap-hang/:ma` | [24-nhap-hang-1366](24-nhap-hang-1366.png)<br>[25-phieu-nhap-hoan-thanh-1366](25-phieu-nhap-hoan-thanh-1366.png)<br>[demo-03-nhap-hang-tu-don](demo-03-nhap-hang-tu-don.png) |
| Đối tác → Nhà cung cấp | `/doi-tac/nha-cung-cap` | [29-nha-cung-cap-1366](29-nha-cung-cap-1366.png) |
| Đối tác → Khách hàng | `/doi-tac/khach-hang` | [30-khach-hang-1366](30-khach-hang-1366.png) |
| Khuyến mại | `/khuyen-mai/:ma` | [26-khuyen-mai-tao-1366](26-khuyen-mai-tao-1366.png) |
| Sổ quỹ | `/so-quy` | [32-so-quy-1366](32-so-quy-1366.png)<br>[demo-10c-so-quy](demo-10c-so-quy.png) |
| Báo cáo → Cuối ngày | `/bao-cao/cuoi-ngay` | [34-bao-cao-cuoi-ngay-1366](34-bao-cao-cuoi-ngay-1366.png)<br>[demo-10b-bao-cao-cuoi-ngay](demo-10b-bao-cao-cuoi-ngay.png) |
| Báo cáo → Bán hàng | `/bao-cao/ban-hang` | [40-bao-cao-ban-hang-1366](40-bao-cao-ban-hang-1366.png) |
| Báo cáo → Hàng hóa | `/bao-cao/hang-hoa` | [39-xuat-nhap-ton-1366](39-xuat-nhap-ton-1366.png)<br>[demo-10d-xuat-nhap-ton](demo-10d-xuat-nhap-ton.png)<br>[demo-04-bao-cao-hsd-sau-huy](demo-04-bao-cao-hsd-sau-huy.png) |
| AI → Dự báo nhu cầu | `/ai/du-bao` | [41-ai-du-bao-1366](41-ai-du-bao-1366.png) |
| AI → Cảnh báo tồn kho | `/ai/canh-bao-ton-kho` | [42-ai-canh-bao-ton-kho-1366](42-ai-canh-bao-ton-kho-1366.png) |
| AI → Đề xuất nhập hàng | `/ai/de-xuat-nhap-hang` | [35-de-xuat-nhap-hang-1366](35-de-xuat-nhap-hang-1366.png)<br>[demo-02-ai-de-xuat-nhap-ncc-sua](demo-02-ai-de-xuat-nhap-ncc-sua.png) |
| AI → Đề xuất giảm giá | `/ai/de-xuat-giam-gia` | [37-de-xuat-giam-gia-1366](37-de-xuat-giam-gia-1366.png)<br>[demo-07-ai-giam-gia-20](demo-07-ai-giam-gia-20.png) |
| AI → Hiệu quả khuyến mại | `/ai/hieu-qua-khuyen-mai` | [43-ai-hieu-qua-km-1366](43-ai-hieu-qua-km-1366.png)<br>[demo-11-ai-hieu-qua-km](demo-11-ai-hieu-qua-km.png) |
| Thiết lập → Quy tắc kinh doanh | `/thiet-lap/quy-tac-kinh-doanh` | [44-quy-tac-kinh-doanh-1366](44-quy-tac-kinh-doanh-1366.png) |
| Thiết lập → Người dùng & phân quyền | `/thiet-lap/nguoi-dung` | [45-ma-tran-quyen-1366](45-ma-tran-quyen-1366.png) |
| Thiết lập → Mẫu in | `/thiet-lap/mau-in` | [46-mau-in-1366](46-mau-in-1366.png) |
| Thiết lập → Giao diện & màu sắc | `/thiet-lap/giao-dien` | [03-giao-dien-1366](03-giao-dien-1366.png)<br>[05-giao-dien-1920](05-giao-dien-1920.png) |
| Bán hàng (POS) | `/ban-hang` | [06-pos-1366](06-pos-1366.png)<br>[18-pos-gio-hang-1366](18-pos-gio-hang-1366.png)<br>[19-pos-thanh-toan-1366](19-pos-thanh-toan-1366.png)<br>[20-pos-hoa-don-in-1366](20-pos-hoa-don-in-1366.png)<br>[23-pos-xac-nhan-tuoi-1366](23-pos-xac-nhan-tuoi-1366.png)<br>[27-pos-khuyen-mai-khach-1366](27-pos-khuyen-mai-khach-1366.png)<br>[28-hoa-don-in-khuyen-mai-1366](28-hoa-don-in-khuyen-mai-1366.png)<br>[38-pos-km-theo-lo-1366](38-pos-km-theo-lo-1366.png)<br>[demo-05-pos-km-banh-keo](demo-05-pos-km-banh-keo.png) |
| Kết ca | `/ban-hang/ket-ca` | [22-ket-ca-1366](22-ket-ca-1366.png)<br>[demo-09-ket-ca](demo-09-ket-ca.png) |
| Khung ứng dụng | `header, menu, vai trò, lỗi` | [01-tong-quan-1366](01-tong-quan-1366.png)<br>[02-menu-giao-dich-1366](02-menu-giao-dich-1366.png)<br>[04-tim-bia-1366](04-tim-bia-1366.png)<br>[10-menu-vai-tro-1366](10-menu-vai-tro-1366.png)<br>[13-gia-lap-loi-1366](13-gia-lap-loi-1366.png) |
