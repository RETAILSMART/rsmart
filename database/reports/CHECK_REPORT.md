# CHECK_REPORT — kiểm chứng seed (tự sinh bởi check_seed.py)

Tổng lỗi: **0**

| Mã | Bất biến | Kết quả |
|---|---|---|
| I-00 | 5537 document hợp lệ theo $jsonSchema của 34 collection | ✅ Đạt |
| I-01 | Sản phẩm: nhóm lá, thương hiệu, đơn vị, đơn vị quy đổi hợp lệ | ✅ Đạt |
| I-02 | Cây nhóm hàng: không vòng lặp, capDo & cờ lá đúng | ✅ Đạt |
| I-03 | 727 mã vạch: đúng số kiểm tra EAN-13, duy nhất toàn hệ thống; PLU ⇔ hàng KG | ✅ Đạt |
| I-04 | Biên giá bán ≥ 5% so với max(giá vốn tham khảo, giá vốn bình quân thực tế); giá đơn vị quy đổi ≤ giá lẻ × hệ số | ✅ Đạt |
| I-05 | Ton_kho = Σ Lo_hang.soLuongTon = Σ The_kho.soLuongThayDoi (mỗi SKU đúng 1 dòng) | ✅ Đạt |
| I-06 | 1000 lô: 0 ≤ tồn ≤ nhập; NSX ≤ ngày nhập < HSD; HSD ⇔ theo dõi HSD; khớp phiếu nhập | ✅ Đạt |
| I-07 | 26 phiếu nhập: thành tiền, tổng, công nợ đúng số học | ✅ Đạt |
| I-08 | 1000 bút toán sổ kho: lũy kế, chứng từ, lô, giá trị đúng | ✅ Đạt |
| I-09 | Ton_kho.giaVonBinhQuan = Σ(tồn × giá nhập) / Σ tồn (null khi chưa có tồn) | ✅ Đạt |
| I-10 | 34 khuyến mại: tham chiếu đúng, hiệu lực theo ngày giờ VN, không phá sàn biên trên mọi SKU áp dụng | ✅ Đạt |
| I-11 | Mỗi SKU × đơn vị có đúng 1 giá đang hiệu lực và bằng giá hiện tại | ✅ Đạt |
| I-12 | Sự kiện hết hàng mở ⇔ SKU có lô nhưng không còn hàng bán được (209 lô hết hạn tại 2026-11-12) | ✅ Đạt |
| I-13 | 909 cặp NCC–SKU phủ đủ lô; đúng 1 NCC chính / SKU có hàng | ✅ Đạt |
| I-14 | Bộ đếm ≥ mã lớn nhất đang dùng (không sinh trùng mã) | ✅ Đạt |
| I-15 | Không còn chuỗi 'WinMart'/'VinMart'/'Leader Price' trong toàn bộ dữ liệu | ✅ Đạt |
| I-16 | hanCheDoTuoi = 18 ⇔ sản phẩm thuộc nhóm Bia | ✅ Đạt |
| I-17 | Tên sản phẩm không trùng (không phân biệt hoa/thường) | ✅ Đạt |
| I-18 | Mọi chuỗi ngày YYYY-MM-DD là ngày có thật trên lịch | ✅ Đạt |
| I-19 | Người dùng có vai trò hợp lệ; mọi nguoiTao/nguoiThucHien tồn tại | ✅ Đạt |
| I-20 | Chứng từ thuộc cửa hàng tồn tại; 1 cấu hình/cửa hàng; giờ mở cửa & thuế hộ kinh doanh nhất quán | ✅ Đạt |
| I-21 | Thương hiệu: cờ nhãn riêng RSMart đúng; không có thương hiệu mồ côi | ✅ Đạt |
| I-22 | Hàng dễ hỏng bắt buộc theo dõi HSD | ✅ Đạt |
| I-23 | Hàng bảo quản mát phải là hàng dễ hỏng | ✅ Đạt |
| I-24 | Không vi phạm unique index (kể cả partial/multikey) | ✅ Đạt |
| I-25 | Quy tắc có điều kiện: phiếu tạm được để trống số đếm / mã lô; phiếu nhập kiểm kê thừa; hàng tặng; chênh lệch kết ca | ✅ Đạt |
