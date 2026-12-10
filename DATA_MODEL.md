# DATA_MODEL.md — Cơ sở dữ liệu RSMart

> **MongoDB (replica set) · 1 cửa hàng (`CH001`) · backend Node.js + TypeScript · dữ liệu demo/kiểm thử đã chuẩn hóa.**
> Phiên bản dữ liệu: `rsmart_seed_v2` (15/11/2026 — áp 13 thay đổi chủ dự án duyệt ở Phase 3, xem [docs/data-model-changes.md](docs/data-model-changes.md)). Mốc khởi tạo (tồn đầu kỳ): **12/11/2026 00:00 giờ Việt Nam**.
>
> Tài liệu này là hợp đồng dữ liệu giữa backend, frontend và lớp AI. Các phần có nhãn *(tự sinh)* được `database/scripts/build_seed.py` và `check_seed.py` ghi đè từ chính schema và dữ liệu. **Không sửa tay** các phần đó; muốn thay đổi thì sửa `database/scripts/schema_def.py` rồi chạy lại script.

---

## Mục lục
1. [Quyết định thiết kế](#1-quyết-định-thiết-kế)
2. [Sơ đồ quan hệ (ER)](#2-sơ-đồ-quan-hệ-er)
3. [Quy ước kiểu dữ liệu & đặt tên](#3-quy-ước-kiểu-dữ-liệu--đặt-tên)
4. [Danh sách collection](#4-danh-sách-collection)
5. [Bất biến dữ liệu & nơi cưỡng chế](#5-bất-biến-dữ-liệu--nơi-cưỡng-chế)
6. [Luồng ghi chứng từ (transaction)](#6-luồng-ghi-chứng-từ-transaction)
7. [Quy tắc tính toán](#7-quy-tắc-tính-toán)
8. [Dữ liệu seed đã tinh chỉnh](#8-dữ-liệu-seed-đã-tinh-chỉnh)
9. [Kiểm chứng tính chính xác](#9-kiểm-chứng-tính-chính-xác)
10. [Khởi tạo & vận hành](#10-khởi-tạo--vận-hành)
11. [Ánh xạ từ DB cũ `Chuoi_Ban_le` (cho lớp AI)](#11-ánh-xạ-từ-db-cũ-chuoi_ban_le-cho-lớp-ai)
12. [Giới hạn của dữ liệu demo & việc cần làm trước khi bán thật](#12-giới-hạn-của-dữ-liệu-demo--việc-cần-làm-trước-khi-bán-thật)
13. [Chi tiết field từng collection (tự sinh)](#13-chi-tiết-field-từng-collection-tự-sinh)

---

## 1. Quyết định thiết kế

| # | Quyết định | Lý do |
|---|---|---|
| D1 | **MongoDB replica set** (single-node replica set cũng được) | Giữ dữ liệu & lớp AI hiện có. Replica set **bắt buộc** để dùng multi-document transaction (bán hàng ghi 5–7 collection nguyên tử). |
| D2 | **`$jsonSchema` validator `strict/error` + `additionalProperties: false`** cho cả 33 collection | Dữ liệu sai kiểu, sai định dạng, thiếu field, gõ sai tên field đều bị DB **từ chối** (đã kiểm bằng test âm, §9). |
| D3 | **Ledger `The_kho` là nguồn sự thật của tồn kho**; `Ton_kho` và `Lo_hang.soLuongTon` là projection cập nhật trong cùng transaction | Truy vết được mọi thay đổi tồn; đối soát `Ton_kho = Σ Lo_hang = Σ The_kho`. |
| D4 | **Mọi tồn kho đều nằm trong lô.** SKU không theo dõi HSD vẫn có lô với `hanSuDung = null` | Một mô hình duy nhất cho FEFO, giá nhập theo lô, truy vết NCC; không tách hai luồng. |
| D5 | **Dòng chứng từ nhúng trong chứng từ** (`Hoa_don.chiTiet[]`, `Phieu_nhap.chiTiet[]`…) | Ghi 1 document nguyên tử; số dòng có giới hạn. Index multikey `chiTiet.maSKU` phục vụ báo cáo/AI. Thay cho collection `Chi_tiet_hoa_don` tách rời của DB cũ. |
| D6 | **Tiền = số nguyên VND (int)**; **số lượng = Decimal128**; **tỷ lệ cấu hình = số nguyên %** | Không có sai số dấu phẩy động. Riêng tỷ lệ dùng int vì so sánh Decimal128 với ngưỡng double (0.05) không chính xác tuyệt đối. |
| D7 | **Thời điểm = `Date` (UTC); ngày nghiệp vụ / NSX / HSD = chuỗi `YYYY-MM-DD` theo giờ VN** | Loại bỏ hẳn lỗi lệch ngày. DB cũ đọc sai HSD của 445/820 lô (54%) vì cắt chuỗi UTC. |
| D8 | **Cây nhóm hàng 2 cấp, sản phẩm chỉ gắn vào nhóm lá** | DB cũ dồn sản phẩm ở nhóm gốc trong khi 29 nhóm con rỗng. Khuyến mại theo nhóm gốc tự áp dụng cho nhóm con (`baoGomDanhMucCon`). |
| D9 | **Mã nghiệp vụ dạng chuỗi có định dạng cố định** (`SP000201`, `LH202610_0795`, `PN000001`…) + `_id` ObjectId | Mã hiển thị, in hóa đơn, tra cứu; `_id` cho tham chiếu nội bộ. Sinh mã bằng `Bo_dem` trong transaction. |
| D10 | **Hủy chứng từ = bút toán đảo**, không xóa/sửa ledger | Kiểm toán được; báo cáo theo ngày không bị đổi ngược. |
| D11 | **Quy tắc kinh doanh nằm trong collection `Cau_hinh`** (thay file `config/business-rules.json`) | Quản lý sửa trên giao diện Thiết lập; backend và AI đọc cùng một nguồn. Sàn biên 5% được validator khóa cứng. |
| D12 | **Không có dữ liệu cá nhân giả** (0 khách hàng, người dùng chưa có mật khẩu) | Tránh SĐT giả trùng người thật; khách hàng phát sinh từ POS. |

---

## 2. Sơ đồ quan hệ (ER)

### 2.1 Tổng thể

```mermaid
erDiagram
    Danh_muc ||--o{ Danh_muc : "cha → con"
    Danh_muc ||--o{ San_pham : "nhóm lá"
    Thuong_hieu ||--o{ San_pham : "thương hiệu"
    Don_vi_tinh ||--o{ San_pham : "đơn vị cơ bản / quy đổi"
    San_pham ||--|| Ton_kho : "1 dòng / cửa hàng"
    San_pham ||--o{ Lo_hang : "lô hàng"
    San_pham ||--o{ Lich_su_gia : "lịch sử giá"
    San_pham ||--o{ NCC_San_pham : "điều kiện mua"
    San_pham ||--o{ Su_kien_het_hang : "khoảng hết hàng"
    Nha_cung_cap ||--o{ NCC_San_pham : ""
    Nha_cung_cap ||--o{ Dat_hang_nhap : "PO"
    Nha_cung_cap ||--o{ Phieu_nhap : "nhập"
    Nha_cung_cap ||--o{ Tra_hang_nhap : "trả NCC"
    Dat_hang_nhap |o--o{ Phieu_nhap : "nhận hàng"
    Phieu_nhap ||--|{ Lo_hang : "tạo / cộng lô"
    Lo_hang ||--o{ The_kho : "mọi bút toán theo lô"
    Phieu_nhap ||--o{ The_kho : "NHAP_HANG / TON_DAU_KY / KIEM_KHO (kiểm kê thừa)"
    Hoa_don ||--o{ The_kho : "BAN_HANG"
    Tra_hang ||--o{ The_kho : "TRA_HANG"
    Tra_hang_nhap ||--o{ The_kho : "TRA_HANG_NHAP"
    Phieu_kiem_kho ||--o{ The_kho : "KIEM_KHO"
    Phieu_kiem_kho |o--o| Phieu_nhap : "phần đếm vượt số đã nhập → KIEM_KE_THUA"
    Phieu_xuat_huy ||--o{ The_kho : "XUAT_HUY"
    Khach_hang |o--o{ Hoa_don : "khách (null = khách lẻ)"
    Nhom_khach_hang ||--o{ Khach_hang : ""
    Hoa_don ||--o{ Tra_hang : "hóa đơn gốc"
    Khach_hang |o--o{ Dat_hang : "đặt hàng"
    Khuyen_mai }o--o{ Hoa_don : "áp dụng trên dòng / hóa đơn"
    Ca_lam_viec ||--o{ Hoa_don : "ca bán"
    Hoa_don ||--o{ So_quy : "phiếu thu"
    Phieu_nhap ||--o{ So_quy : "phiếu chi"
    Nguoi_dung }o--|| Vai_tro : "RBAC"
    Nguoi_dung ||--o{ Ca_lam_viec : "thu ngân"
    Cua_hang ||--|| Cau_hinh : "quy tắc kinh doanh"
    AI_phan_hoi }o--|| Nguoi_dung : "người duyệt"
```

### 2.2 Lõi hàng hóa – kho (field chính)

```mermaid
erDiagram
    San_pham {
        ObjectId _id PK
        string maSKU UK "SP000201"
        string maVach UK "EAN-13"
        string maDanhMuc FK "nhóm lá"
        string maThuongHieu FK
        string maDonVi FK "đơn vị cơ bản"
        array donViQuyDoi "thùng/lốc + giá + mã vạch"
        int giaBan "VND, bội 100"
        int giaVonThamKhao
        bool theoDoiHanSuDung
        string dieuKienBaoQuan
    }
    Lo_hang {
        string maLoHang UK
        string maSKU FK
        string maNhaCungCap FK
        date ngayNhap
        string hanSuDung "YYYY-MM-DD | null"
        decimal soLuongNhap
        decimal soLuongTon "0..soLuongNhap"
        int giaNhap
        string maChungTuNhap FK
    }
    Ton_kho {
        string maCuaHang PK
        string maSKU PK
        decimal soLuongTon "= Σ lô"
        decimal soLuongDaGiuCho
        decimal soLuongDatHangChoNhap
        int giaVonBinhQuan
    }
    The_kho {
        int thuTu UK
        string maSKU FK
        string maLoHang FK
        string loaiGiaoDich
        string maChungTu
        decimal soLuongThayDoi "+/-"
        decimal tonSauGiaoDich
        int giaVonDonVi
    }
    San_pham ||--|| Ton_kho : ""
    San_pham ||--o{ Lo_hang : ""
    Lo_hang ||--o{ The_kho : ""
```

---

## 3. Quy ước kiểu dữ liệu & đặt tên

| Loại giá trị | Kiểu BSON | Quy tắc | Ví dụ |
|---|---|---|---|
| Tiền (giá, thành tiền, công nợ) | `int` (`long` nếu ≥ 2³¹) | Số nguyên VND. Giá niêm yết là **bội số 100**. Không dùng `double`. | `giaBan: 22000` |
| Số lượng, hệ số quy đổi | `Decimal128` | Đơn vị rời (`choPhepSoLe=false`) phải là số nguyên; KG/G/L/ML tối đa 3 chữ số thập phân. | `soLuongTon: NumberDecimal("49")` |
| Tỷ lệ cấu hình | `int` (%) | 1–99; biên lãi tối thiểu ≥ 5. | `tranGiamToiDaPhanTram: 30` |
| % giảm của khuyến mại | `Decimal128` | 0 < x ≤ 100 và ≤ trần trong `Cau_hinh`. | `phanTramGiam: NumberDecimal("12")` |
| Thời điểm | `Date` (UTC) | Lưu UTC; hiển thị theo `Asia/Ho_Chi_Minh`. | `thoiDiemBan` |
| Ngày nghiệp vụ, NSX, HSD | `string` `YYYY-MM-DD` | Ngày theo giờ VN; so sánh chuỗi đúng thứ tự thời gian. | `hanSuDung: "2027-03-03"` |
| Ranh giới hiệu lực KM | `Date` | Từ 00:00:00.000 đến 23:59:59.999 **giờ VN**. | KM 15/01 → `2025-01-14T17:00:00Z` |
| Giờ trong ngày | `string` `HH:mm` | Giờ VN. | `khungGio.tu: "17:00"` |
| Khóa nội bộ | `ObjectId` | Seed sinh deterministic (md5 của collection + mã). | `_id` |

**Đặt tên:** collection `Pascal_Snake` tiếng Việt không dấu; field `camelCase` tiếng Việt không dấu; enum `UPPER_SNAKE`.

**Định dạng mã nghiệp vụ** (bộ đếm trong `Bo_dem`, cấp trong transaction bằng `findOneAndUpdate({_id}, {$inc: {giaTri: 1}})`):

| Mã | Định dạng | Ví dụ | | Mã | Định dạng | Ví dụ |
|---|---|---|---|---|---|---|
| Sản phẩm | `SP` + 6 số | `SP000201` | | Hóa đơn | `HD` + 6 số | `HD000001` |
| Lô hàng | `LH` + YYYYMM + `_` + 4 số | `LH202611_0001` | | Trả hàng | `TH` + 6 số | `TH000001` |
| Nhóm hàng | `DM_` + chữ hoa | `DM_SUA_TUOI` | | Đặt hàng khách | `DH` + 6 số | `DH000001` |
| Thương hiệu | `TH_` + chữ hoa | `TH_RSMART_GOOD` | | Đặt hàng nhập | `DHN` + 6 số | `DHN000001` |
| Nhà cung cấp | `NCC` + 3 số | `NCC023` | | Phiếu nhập | `PN` + 6 số | `PN000027` |
| Khuyến mại | `KM_CH001_` + 3 số | `KM_CH001_035` | | Trả hàng nhập | `THN` + 6 số | `THN000001` |
| Người dùng | `ND` + 3 số | `ND005` | | Kiểm kho / Xuất hủy | `KK` / `XH` + 6 số | `KK000001` |
| Khách hàng | `KH` + 6 số | `KH000001` | | Phiếu thu / chi | `PT` / `PC` + 6 số | `PT000001` |
| Ca làm việc | `CA` + 6 số | `CA000001` | | | | |

**Mã vạch:**
- **Mã nội bộ của đơn vị cơ bản:** EAN-13 dải `200…` = `200` + 9 số theo mã SKU + số kiểm tra. Dải `200–299` của GS1 dành cho lưu hành nội bộ nên không trùng mã sản phẩm thật.
- **Mã nội bộ của đơn vị quy đổi:** `201` + 6 số SKU + 3 số hệ số + số kiểm tra (ví dụ thùng 24 lon).
- **Hàng cân (KG):** có `maPLU` 5 số. Tem cân in EAN-13 dạng `21` + PLU (5 số) + khối lượng tính bằng gram (5 số) + số kiểm tra.
- **Mã vạch thật của nhà sản xuất** (`893…`) khi quét hàng thật thì thêm vào `maVachPhu`.

---

## 4. Danh sách collection

| Nhóm | Collection | Vai trò | Seed |
|---|---|---|---|
| Hệ thống | `Cua_hang` | Thông tin cửa hàng | 1 |
| | `Cau_hinh` | Quy tắc kinh doanh, tham số tồn kho/thuế/AI | 1 |
| | `Vai_tro`, `Nguoi_dung` | RBAC: 4 vai trò, 4 tài khoản chờ kích hoạt | 4 / 4 |
| | `Bo_dem` | Sinh mã chứng từ | 18 |
| | `Audit_log` | Nhật ký thao tác (chỉ thêm) | 1 |
| Hàng hóa | `Danh_muc` | Cây nhóm hàng 13 gốc / 71 lá | 84 |
| | `Thuong_hieu` | Thương hiệu (5 nhãn riêng RSMart) | 172 |
| | `Don_vi_tinh` | Đơn vị tính | 36 |
| | `San_pham` | Hàng hóa + đơn vị quy đổi + mã vạch | 696 |
| | `Lich_su_gia` | Lịch sử giá (1 giá hiệu lực / SKU × đơn vị) | 727 |
| Đối tác | `Nha_cung_cap`, `NCC_San_pham` | NCC & điều kiện mua theo SKU | 26 / 909 |
| | `Nhom_khach_hang`, `Khach_hang` | Khách hàng | 2 / 0 |
| Kho | `Lo_hang` | Lô hàng (FEFO) | 1.000 |
| | `Ton_kho` | Tồn theo SKU (projection) | 696 |
| | `The_kho` | Sổ kho — nguồn sự thật | 1.000 |
| | `Su_kien_het_hang` | Khoảng hết hàng (cầu bị kiểm duyệt cho AI) | 100 |
| | `Nhu_cau_bi_mat` | Khách hỏi mà hết hàng | 0 |
| | `Phieu_kiem_kho`, `Phieu_xuat_huy` | Kiểm kho, xuất hủy | 0 / 0 |
| Mua hàng | `Dat_hang_nhap`, `Phieu_nhap`, `Tra_hang_nhap` | PO, nhập hàng (26 phiếu tồn đầu kỳ), trả NCC | 0 / 26 / 0 |
| Bán hàng | `Hoa_don`, `Tra_hang`, `Dat_hang`, `Ca_lam_viec` | POS | 0 |
| | `Khuyen_mai` | Khuyến mại có cấu trúc | 34 |
| Tài chính | `So_quy` | Phiếu thu/chi | 0 |
| AI | `AI_phan_hoi` | Phản hồi duyệt đề xuất AI | 0 |

Số bản ghi chính xác do script ghi *(tự sinh)*:

<!-- BEGIN:SEED_COUNTS -->
| Collection | Bản ghi seed |
|---|--:|
| `Cua_hang` | 1 |
| `Cau_hinh` | 1 |
| `Vai_tro` | 4 |
| `Nguoi_dung` | 4 |
| `Bo_dem` | 18 |
| `Audit_log` | 1 |
| `Danh_muc` | 84 |
| `Thuong_hieu` | 172 |
| `Don_vi_tinh` | 36 |
| `San_pham` | 696 |
| `Lich_su_gia` | 727 |
| `Nha_cung_cap` | 26 |
| `NCC_San_pham` | 909 |
| `Nhom_khach_hang` | 2 |
| `Khach_hang` | 0 |
| `Lo_hang` | 1000 |
| `Ton_kho` | 696 |
| `The_kho` | 1000 |
| `Su_kien_het_hang` | 100 |
| `Nhu_cau_bi_mat` | 0 |
| `Doi_soat_chuyen_khoan` | 0 |
| `Phieu_kiem_kho` | 0 |
| `Phieu_xuat_huy` | 0 |
| `Dat_hang_nhap` | 0 |
| `Phieu_nhap` | 26 |
| `Tra_hang_nhap` | 0 |
| `Ca_lam_viec` | 0 |
| `Hoa_don` | 0 |
| `Tra_hang` | 0 |
| `Dat_hang` | 0 |
| `Khuyen_mai` | 34 |
| `So_quy` | 0 |
| `AI_phan_hoi` | 0 |
| `AI_ket_qua` | 0 |
<!-- END:SEED_COUNTS -->

---

## 5. Bất biến dữ liệu & nơi cưỡng chế

| Mã | Bất biến | DB validator | Unique index | Transaction backend | Đối soát / script |
|---|---|:-:|:-:|:-:|:-:|
| B-01 | Kiểu dữ liệu, định dạng mã, enum, khoảng giá trị, không field lạ | ✅ | | | `check_seed` I-00 |
| B-02 | Mã nghiệp vụ & mã vạch duy nhất | | ✅ | | I-03, I-24 |
| B-03 | `Ton_kho.soLuongTon = Σ Lo_hang.soLuongTon = Σ The_kho.soLuongThayDoi` | | | ✅ | I-05, `verify_db` |
| B-04 | `0 ≤ Lo_hang.soLuongTon ≤ soLuongNhap`; NSX ≤ ngày nhập < HSD | phần (≥ 0) | | ✅ | I-06 |
| B-05 | SKU theo dõi HSD ⇔ lô có `hanSuDung`; hàng dễ hỏng phải theo dõi HSD | | | ✅ | I-06, I-22 |
| B-06 | Sản phẩm chỉ gắn nhóm lá; cây không vòng lặp | | | ✅ | I-01, I-02 |
| B-07 | Giá bán bội 100; biên `(giá − vốn)/giá ≥ bienLaiGopToiThieuPhanTram` | phần (bội 100) | | ✅ | I-04 |
| B-08 | Đúng 1 giá đang hiệu lực / SKU × đơn vị và bằng giá hiện tại | | ✅ (partial) | ✅ | I-11 |
| B-09 | Đúng 1 sự kiện hết hàng đang mở / SKU | | ✅ (partial) | ✅ | I-12 |
| B-10 | Đúng 1 NCC chính / SKU; 1 ca đang mở / thu ngân | | ✅ (partial) | | I-13 |
| B-11 | Khuyến mại không làm giá sau giảm vi phạm sàn biên trên **mọi** SKU trong phạm vi | | | ✅ | I-10 |
| B-12 | Số học chứng từ (thành tiền, tổng, công nợ, Σ thanh toán) | | | ✅ | I-07 |
| B-13 | Ledger chỉ thêm; `tonSauGiaoDich` = lũy kế; `thuTu` tăng dần duy nhất | | ✅ (`thuTu`, idempotencyKey) | ✅ | I-08 |
| B-14 | Mã chứng từ không trùng; bộ đếm ≥ mã lớn nhất | | ✅ | ✅ | I-14 |
| B-15 | Bia: `hanCheDoTuoi = 18` (Luật 44/2019/QH14 cấm bán cho người dưới 18 tuổi); POS hiện nhắc xác nhận 1 phím | ✅ (enum) | | ✅ | I-16 |
| B-16 | Tên sản phẩm không trùng (không phân biệt hoa thường) | | | ✅ | I-17 |
| B-17 | Chứng từ POS đồng bộ lại không bị ghi trùng | | ✅ (`idempotencyKey`) | ✅ | — |
| B-18 | Biên lãi tối thiểu cấu hình không thể < 5% | ✅ | | | test âm |
| B-19 | Quy tắc có điều kiện của chứng từ (schema v2): số đếm kiểm kho / mã lô phiếu nhập chỉ được null khi phiếu chưa chốt; phiếu nhập `KIEM_KE_THUA` không NCC, không tiền/công nợ, trỏ ngược phiếu kiểm kho; `laHangTang` ⇔ dòng quà của KM tặng hàng; chênh lệch kết ca gắn mã ca | phần (kiểu, enum) | | ✅ | I-25, test âm |

Cột "Transaction backend" là những ràng buộc liên document mà MongoDB không tự kiểm. Backend **bắt buộc** kiểm trong cùng transaction. Job đối soát hằng đêm chạy lại các truy vấn của `verify_db.js`.

---

## 6. Luồng ghi chứng từ (transaction)

Mọi luồng dưới đây chạy trong **một** `session.withTransaction()`. Thứ tự trong transaction:
1. Cấp mã từ `Bo_dem`.
2. Đọc lô bằng FEFO kèm điều kiện tồn đủ.
3. Ghi chứng từ.
4. Cập nhật `Lo_hang`.
5. Ghi bút toán `The_kho` (lấy `thuTu` từ `Bo_dem['THE_KHO']`).
6. Cập nhật `Ton_kho`.
7. Ghi `So_quy` và cập nhật đối tác.
8. Ghi `Audit_log`.

| Nghiệp vụ | Chứng từ | `The_kho.loaiGiaoDich` | Collection bị ghi | Ghi chú |
|---|---|---|---|---|
| Bán hàng | `Hoa_don` | `BAN_HANG` (−) | `Lo_hang`, `Ton_kho`, `So_quy` (PT theo từng khoản thanh toán), `Khach_hang` (điểm, công nợ, tổng chi tiêu), `Khuyen_mai.soLuotDaDung`, `Su_kien_het_hang` (mở nếu hết hàng bán được) | Chọn lô FEFO, bỏ lô hết hạn/tạm khóa. `giaVonDonVi` = giá vốn BQ tại thời điểm bán. |
| Hủy hóa đơn | `Hoa_don.trangThai = DA_HUY` | `HUY_HOA_DON` (+, đúng các lô đã trừ) | `Lo_hang`, `Ton_kho`, `So_quy` (phiếu thu → `DA_HUY`), `Khach_hang`, `Su_kien_het_hang` | Không xóa hóa đơn. |
| Khách trả hàng | `Tra_hang` | `TRA_HANG` (+) nếu `nhapLaiKho` | `Lo_hang`, `Ton_kho`, `So_quy` (PC `TRA_HANG_KHACH`), `Khach_hang` | Hoàn theo giá thực trả (đã trừ KM & giảm giá hóa đơn phân bổ). Hàng hỏng thì lập `Phieu_xuat_huy`. |
| Đặt hàng của khách | `Dat_hang` | — | `Ton_kho.soLuongDaGiuCho` (+) | Hoàn thành thì chuyển thành `Hoa_don` và giảm giữ chỗ. |
| Đặt hàng NCC | `Dat_hang_nhap` (`DA_GUI`) | — | `Ton_kho.soLuongDatHangChoNhap` (+) | Có thể tạo nháp từ đề xuất AI-04 sau khi duyệt. |
| Nhập hàng | `Phieu_nhap` (`NHAP_MUA`) | `NHAP_HANG` (+) | `Lo_hang` (tạo lô / cộng lô), `Ton_kho` (+ và tính lại giá vốn BQ), `NCC_San_pham.giaNhapGanNhat`, `Nha_cung_cap.congNo` (+ `conNo`), `So_quy` (PC `NHAP_HANG` = `daTra`), `Dat_hang_nhap`, `Su_kien_het_hang` (đóng) | Lô mới: mã `LH{YYYYMM}_{4 số}`. |
| Trả hàng NCC | `Tra_hang_nhap` | `TRA_HANG_NHAP` (−) | `Lo_hang`, `Ton_kho` (giá vốn BQ giữ nguyên), `Nha_cung_cap.congNo` (−), `So_quy` (PT `NCC_HOAN_TIEN`) | Chọn đúng lô. |
| Kiểm kho | `Phieu_kiem_kho` → `DA_CAN_BANG` | `KIEM_KHO` (±) | `Lo_hang`, `Ton_kho` | Phiếu tạm được để trống số đếm; cân bằng thì mọi dòng phải có số đếm (DMC-01). Lô được đếm điều chỉnh tới `min(số đếm, soLuongNhap)`; chỉ chênh lệch ≠ 0 mới sinh bút toán. |
| Kiểm kê thừa (khi cân bằng) | `Phieu_nhap` (`KIEM_KE_THUA`, `maPhieuKiemKho`) + `Phieu_kiem_kho.maPhieuNhapThua` | `KIEM_KHO` (+, `maChungTu` = phiếu nhập) | `Lo_hang` (lô mới: cùng NSX/HSD lô được đếm, `giaNhap` = giá vốn BQ, không NCC), `Ton_kho` | Phần đếm vượt số đã nhập của lô (DMC-02). Giá vốn BQ không đổi; không `So_quy`, không công nợ. Cùng transaction với cân bằng. |
| Xuất hủy | `Phieu_xuat_huy` | `XUAT_HUY` (−) | `Lo_hang`, `Ton_kho`, `Su_kien_het_hang` | Lý do `HET_HAN/HONG/MAT/KHAC` là dữ liệu waste cho AI. |
| Đổi giá bán | — | — | `San_pham` (`giaBan` / `donViQuyDoi.giaBan`), `Lich_su_gia` (đóng bản ghi cũ `hieuLucDen = now` + thêm bản ghi mới), `Audit_log` | Unique partial index bảo đảm chỉ 1 giá hiệu lực. |
| Kết ca | `Ca_lam_viec` → `DA_DONG` | — | `So_quy` (PT/PC `CHENH_LECH_KET_CA`, `maChungTuLienQuan` = mã ca) nếu chênh lệch ≠ 0 | Chênh lệch ≠ 0 thì cần `nguoiDuyet` (DMC-12). |
| Duyệt đề xuất AI | `AI_phan_hoi` | — | Chứng từ nháp (`Dat_hang_nhap` / `Khuyen_mai` trạng thái `NHAP`), `Audit_log` | AI không ghi DB (CLAUDE.md INV-01/03). |

**Ví dụ (TypeScript, driver `mongodb`):**
```ts
await session.withTransaction(async () => {
  const { giaTri } = await db.collection('Bo_dem').findOneAndUpdate(
    { _id: 'HD' }, { $inc: { giaTri: 1 } }, { session, returnDocument: 'after' });
  const maHoaDon = 'HD' + String(giaTri).padStart(6, '0');
  // Trừ lô có điều kiện: thất bại nếu tồn không đủ (không bao giờ âm)
  const r = await db.collection('Lo_hang').updateOne(
    { maLoHang, soLuongTon: { $gte: qty } },
    { $inc: { soLuongTon: Decimal128.fromString('-' + qty.toString()) } }, { session });
  if (r.modifiedCount !== 1) throw new Error('TON_KHO_KHONG_DU');
  // ... insert Hoa_don, The_kho, update Ton_kho, So_quy ...
}, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
```
Số lượng tính bằng thư viện thập phân (decimal.js / big.js) rồi ghi `Decimal128.fromString(...)`. **Không** cộng trừ số lượng bằng `number` của JavaScript.

---

## 7. Quy tắc tính toán

| Đại lượng | Công thức |
|---|---|
| Ngày nghiệp vụ | `ngayNghiepVu = format(thoiDiem, 'yyyy-MM-dd', { timeZone: 'Asia/Ho_Chi_Minh' })`. Cửa hàng **mở 24/7** nên ngày nghiệp vụ chia đúng 00:00 giờ VN. Ca đêm vắt qua nửa đêm: mỗi hóa đơn lấy ngày theo `thoiDiemBan`, không theo ngày mở ca. Báo cáo cuối ngày tính 00:00–23:59. |
| Lô còn bán được | `trangThai = HOAT_DONG` và `soLuongTon > 0` và (`hanSuDung = null` hoặc `hanSuDung > hôm nay + soNgayNgungBanTruocHSD`) |
| Lô hết hạn | `hanSuDung ≤ hôm nay + soNgayNgungBanTruocHSD` (mặc định N = 0, tức ngừng bán ngay trong ngày HSD) |
| Lô sắp hết hạn | còn bán được và `hanSuDung ≤ hôm nay + (soNgayCanhBaoHSD của SKU ?? soNgayCanhBaoHetHan)` |
| Tồn khả dụng | `Σ soLuongTon(lô còn bán được) − Ton_kho.soLuongDaGiuCho` (**tính khi đọc**, không lưu) |
| FEFO | Sắp lô còn bán được theo `hanSuDung` tăng dần (null xếp cuối), rồi `ngayNhap`, rồi `maLoHang`. Hiện thực chuẩn: `frontend/src/domain/fefo.ts` |
| Giá vốn bình quân di động (khi nhập) | `BQ_mới = round((tồn_cũ × BQ_cũ + SL_nhập × giá_nhập_thực) / (tồn_cũ + SL_nhập))`; nếu `tồn_cũ ≤ 0` thì `BQ_mới = giá_nhập_thực`. `giá_nhập_thực = (thành tiền − giảm giá phân bổ + chi phí nhập phân bổ) / SL quy đổi` |
| Giá vốn khi bán / trả / hủy | Dùng `Ton_kho.giaVonBinhQuan` tại thời điểm giao dịch; trả hàng dùng lại `giaVonDonVi` của dòng hóa đơn gốc |
| `The_kho.giaVonDonVi` | Bút toán tạo lô (`TON_DAU_KY`, `NHAP_HANG`, `KIEM_KHO` của lô kiểm kê thừa) = giá nhập thực của lô; bút toán xuất / điều chỉnh = giá vốn BQ lúc ghi (DMC-15) |
| Tiền hoàn trả hàng | `thanhTienHoan = round(thựcTrả_dòng × SL_trả / SL_mua)` với `thựcTrả_dòng = thanhTien − giamGiaHoaDonPhanBo`; lần trả hết phần còn lại hoàn đúng phần dư để Σ các lần hoàn = số khách đã trả. `donGiaHoan` chỉ để hiển thị (DMC-06). Hiện thực chuẩn: `frontend/src/domain/invoice.ts › refundAmount` |
| Giảm tay ở POS | ≤ `nguongGiamGiaThuNganPhanTram` cần `GIAM_GIA_DONG`; vượt cần `GIAM_GIA_VUOT_NGUONG` (DMC-07). Trần giảm `tranGiamToiDaPhanTram` chỉ áp cho KM và AI |
| Hàng tặng (`MUA_HANG_TANG_HANG`) | X = `soLuongToiThieuMoiDong` tính theo SKU (cộng mọi dòng cùng SKU, quy về đơn vị cơ bản); số lần tặng = ⌊SL mua / X⌋ (nhân bội). Dòng quà ghi `laHangTang = true` (DMC-11) |
| Thành tiền dòng | `round(soLuong × donGia)` (làm tròn 0,5 lên) − `giamGiaDong` − Σ tiền KM trên dòng |
| Tiền giảm của KM % | `min(floor(thanhTienTruocGiam × % / 100), giamToiDaMoiDong)` (làm tròn xuống, có lợi cho cửa hàng) |
| Tiền giảm của KM cố định / dòng | `min(soTienGiam, thanhTienTruocGiam)` |
| Phân bổ giảm giá hóa đơn | Theo tỷ lệ thành tiền dòng, phần dư chia theo phương pháp phần dư lớn nhất để `Σ = giamGiaHoaDon` đúng tuyệt đối |
| Giá sau giảm (đề xuất AI-03) | `round(giá × (1 − d))` về bội `donViLamTronGia`, **0,5 lên**; nếu vượt trần giảm hoặc biên < sàn thì làm tròn **lên** tới mức an toàn; không vượt giá gốc. Tính bằng số nguyên (VND, % nguyên, mức giảm theo bps). Hiện thực chuẩn: `frontend/src/domain/pricing.ts` |
| Hiệu lực KM | `hieuLucTu ≤ now ≤ hieuLucDen` và `trangThai = KICH_HOAT` và đúng `thuTrongTuan` / `khungGio` (giờ VN) |
| Phạm vi KM theo nhóm | Nhóm được chọn + mọi nhóm con (nếu `baoGomDanhMucCon`) − `maDanhMucLoaiTru` (KM đồ uống cũ loại trừ `DM_BIA`) |

---

## 8. Dữ liệu seed đã tinh chỉnh

### 8.1 Đã làm gì với dữ liệu cũ
| Hạng mục | Thay đổi |
|---|---|
| **WinMart / VinMart / Leader Price → RSMart** | Đổi toàn bộ: tên sản phẩm (287 sản phẩm sau gộp; 298 tên trong dữ liệu cũ), mô tả, tên nhóm "(VinMart Cook)", mã thương hiệu `TH_WINMART_*` / `TH_VINMART*` → `TH_RSMART_GOOD/HOME/COOK/CARE`, `TH_RSMART`. 13 sản phẩm Leader Price (nhãn riêng của chuỗi khác) → **RSMart Good**, tên đặt theo cùng kiểu nhãn riêng (VD "Bánh quy bơ (Petit Beurre) RSMart Good"). Ghi chú nhắc tới WinMart bị loại bỏ. **Còn lại: 0 lần** (kiểm bằng regex trên toàn bộ seed và trên DB thật). |
| Gộp SKU trùng | 18 cặp được gộp vào mã nhỏ hơn: 12 cặp trùng hẳn và 6 cặp gần trùng, gộp theo xác nhận của chủ cửa hàng (12/11/2026). Lô chuyển sang mã giữ lại; mã cũ lưu trong `maSKUCu` để nối lịch sử AI. **Giá bán sau gộp = giá cao nhất trong nhóm, giá vốn tham khảo = giá vốn cao nhất**, để không lô nào bị bán dưới sàn biên (7 SKU đổi giá). Mã giữ lại thiếu quy cách thì bổ sung từ mã bị gộp (VD "Đậu hũ non Nhật Bản RSMart Cook hộp 250g"). Danh sách: `database/reports/SEED_REPORT.md`. |
| Phân loại lại | 626 sản phẩm chuyển xuống nhóm lá đúng nghĩa. Sửa các ca xếp sai rõ ràng: chả lụa/giò sống từng ở *Thực phẩm khô*; trứng & đậu hũ ở *Sữa*; bỉm tã & văn phòng phẩm ở *Gia dụng*; quần lót, ví ở *Chăm sóc cá nhân*; patê, bánh tét ở *Thịt hải sản*. |
| Thương hiệu | Tách collection `Thuong_hieu` (172). Sửa thương hiệu gán nhầm nhãn riêng: Hải Châu, Tư Hựu, Effer-C, La Gustosa; sửa chính tả Ladofer → Ladophar. |
| Chuẩn hóa tên | Bỏ chữ in hoa toàn bộ, bỏ tiền tố "Thực phẩm bổ sung:", thống nhất "Bánh mì". Tổng cộng 293 tên được sửa (gồm cả đổi RSMart). |
| Mã SKU | `SP_201` → `SP000201` (sắp xếp đúng thứ tự, độ dài cố định). |
| Mã vạch | 727 mã EAN-13 nội bộ hợp lệ (696 đơn vị cơ bản + 31 đơn vị quy đổi); 17 hàng KG có mã PLU cân điện tử. |
| Đơn vị quy đổi | 31 sản phẩm có thùng theo quy cách phổ biến (nước ngọt/nước suối/bia lon & chai 500ml: thùng 24; chai 1,5L & sữa hộp 1L: thùng 12; mì gói Hảo Hảo: thùng 30; lốc 5 gói: thùng 6 lốc). Giá thùng = giá lẻ × hệ số, **không chiết khấu thùng** (chủ cửa hàng chốt). |
| Ngày tháng | NSX/HSD chuyển về ngày theo giờ VN; KM về ranh giới ngày giờ VN. |
| Tồn đầu kỳ | Tồn của từng lô tại snapshot được coi là **tồn kiểm đếm tại mốc khởi tạo**. Lập 26 phiếu nhập `TON_DAU_KY` (1 phiếu / NCC) + 1.000 bút toán sổ kho. Giá vốn BQ tính từ giá nhập từng lô. |
| Hết hạn | 209 lô đã hết hạn **giữ nguyên** (phản ánh thực tế ngày khởi tạo) → xuất hiện trong danh sách "chờ xuất hủy"; 100 SKU chỉ còn hàng hết hạn có sự kiện hết hàng đang mở. |
| Khuyến mại | 34 chương trình chuyển sang quy tắc có cấu trúc, mô tả sinh từ quy tắc. KM đồ uống loại trừ Bia. Tất cả đã `KET_THUC` tại mốc khởi tạo. |
| Nhà cung cấp | 26 NCC lấy từ mã trong lô; tên mô phỏng theo nhóm hàng chủ lực; 909 cặp NCC–SKU với giá nhập gần nhất, lead time `ESTIMATED`, MOQ/quy cách `null` (chưa biết). |

### 8.2 Sản phẩm bổ sung (23)
Các nhóm hàng phổ biến ở siêu thị mini Việt Nam mà dữ liệu cũ thiếu: **Bia** (6 loại, hạn chế ≥ 18 tuổi), **Vệ sinh phụ nữ** (2), **Trứng gà công nghiệp / trứng cút**, **rau ăn lá** (4), **sữa tươi lốc 4 hộp 180ml** (2), **nước ngọt chai 1,5L** (2), **mì gói lẻ**, **kéo nhà bếp**, **bánh bao** (2), **xúc xích tiệt trùng**. Giá là giá tham khảo `GIA_THAM_KHAO_THI_TRUONG_CHUA_XAC_MINH`; chưa có tồn, chưa có NCC. Danh sách đầy đủ ở `SEED_REPORT.md`.

### 8.3 Thống kê *(tự sinh)*
<!-- BEGIN:SEED_STATS -->
| Hạng mục | Giá trị |
|---|---|
| Sản phẩm | 696 (673 từ dữ liệu cũ sau khi gộp 18 mã trùng + 23 bổ sung) |
| Nhóm hàng | 84 (13 gốc, 71 lá) |
| Thương hiệu | 172 (5 nhãn riêng RSMart) |
| Đơn vị tính | 36 |
| Sản phẩm có đơn vị quy đổi | 31 |
| Lô hàng | 1000 (tổng 33334 đơn vị cơ bản; giá trị tồn 1.101.826.500đ) |
| Lô đã hết hạn tại 12/11/2026 (chờ xuất hủy) | 209 |
| SKU chỉ còn hàng hết hạn (Su_kien_het_hang mở) | 100 |
| SKU chưa có tồn (sản phẩm bổ sung) | 23 |
| Nhà cung cấp / cặp NCC–SKU | 26 / 909 |
| Phiếu nhập tồn đầu kỳ / bút toán sổ kho | 26 / 1000 |
| Khuyến mại | 34 (đều KET_THUC tại thời điểm khởi tạo) |
| Tên sản phẩm đã chuẩn hóa | 293 |
| Sản phẩm đổi nhóm hàng | 626 |
| Sản phẩm đổi mã thương hiệu | 408 |
| Sản phẩm chưa có quy cách trong tên | 262 |
| Số lần còn xuất hiện 'WinMart/VinMart/Leader Price' | 0 |
<!-- END:SEED_STATS -->

### 8.4 Cây nhóm hàng *(tự sinh)*
<!-- BEGIN:CATEGORY_TREE -->
- **Sữa & Sản phẩm từ sữa** `DM_SUA` — 29 SP
  - Sữa tươi `DM_SUA_TUOI` — 9
  - Sữa chua & Váng sữa `DM_SUA_CHUA` — 6
  - Sữa đặc & Sữa bột `DM_SUA_DAC_BOT` — 3
  - Sữa hạt & Sữa đậu nành `DM_SUA_HAT` — 7
  - Bơ, Phô mai & Kem chua `DM_BO_PHO_MAI` — 4
- **Rau - Củ - Trái cây** `DM_RAU_CU_TRAI_CAY` — 51 SP
  - Rau xanh ăn lá `DM_RAU_LA` — 7
  - Củ quả tươi `DM_CU_QUA` — 16
  - Trái cây tươi `DM_TRAI_CAY` — 14
  - Nấm tươi `DM_NAM_TUOI` — 5
  - Rau thơm & Gia vị tươi `DM_RAU_GIA_VI` — 9
- **Thịt - Hải sản - Trứng** `DM_THIT_HAI_SAN` — 19 SP
  - Thịt tươi sống & Cắt thái `DM_THIT_TUOI` — 8
  - Hải sản tươi & Đông lạnh `DM_HAI_SAN` — 6
  - Trứng gia cầm `DM_TRUNG` — 5
- **Thực phẩm chế biến** `DM_THUC_PHAM_CHE_BIEN` — 35 SP
  - Món ăn chế biến sẵn `DM_MON_CHE_BIEN_SAN` — 22
  - Giò chả, Nem & Xúc xích `DM_GIO_CHA` — 9
  - Đậu hũ `DM_DAU_HU` — 2
  - Thực phẩm đông lạnh chế biến `DM_DONG_LANH_CHE_BIEN` — 2
- **Bánh kẹo & Đồ ăn vặt** `DM_BANH_KEO` — 137 SP
  - Bánh quy, Bánh xốp & Bánh gạo `DM_BANH_QUY` — 45
  - Bánh mì tươi, Bánh ngọt & Tráng miệng `DM_BANH_MI_NGOT` — 13
  - Kẹo & Socola `DM_KEO_SOCOLA` — 24
  - Snack & Đồ ăn vặt `DM_SNACK` — 27
  - Hạt dinh dưỡng & Trái cây sấy `DM_HAT_SAY` — 21
  - Bánh trung thu & Bánh truyền thống `DM_BANH_TRUYEN_THONG` — 7
- **Đồ uống** `DM_DO_UONG` — 66 SP
  - Nước ngọt có gas `DM_NUOC_NGOT` — 10
  - Nước suối & Nước khoáng `DM_NUOC_SUOI` — 8
  - Nước ép, Nước trái cây & Nước yến `DM_NUOC_EP` — 16
  - Trà & Cà phê đóng chai `DM_TRA_CAFE_CHAI` — 8
  - Nước tăng lực `DM_TANG_LUC` — 4
  - Trà & Cà phê pha (hòa tan, túi lọc) `DM_TRA_CA_PHE` — 14
  - Bia `DM_BIA` — 6
- **Gia vị** `DM_GIA_VI` — 81 SP
  - Dầu ăn & Bơ thực vật `DM_DAU_AN` — 10
  - Nước mắm, Mắm & Nước tương `DM_NUOC_MAM_TUONG` — 11
  - Hạt nêm, Bột ngọt, Muối & Đường `DM_GIA_VI_NEM` — 17
  - Tương, Sốt, Giấm & Nước cốt lẩu `DM_TUONG_SOT` — 25
  - Bột chiên & Bột làm bánh `DM_BOT_CAC_LOAI` — 8
  - Gia vị khô & Gia vị chấm `DM_GIA_VI_KHO` — 10
- **Thực phẩm khô** `DM_THUC_PHAM_KHO` — 64 SP
  - Gạo & Nếp `DM_GAO` — 12
  - Mì, Bún, Phở, Miến & Cháo `DM_MI_BUN_PHO` — 28
  - Đồ hộp & Patê `DM_DO_HOP` — 3
  - Đậu, Hạt khô & Ngũ cốc `DM_HAT_NGU_COC` — 9
  - Nấm khô, Măng khô & Bánh tráng `DM_DO_KHO_KHAC` — 8
  - Mứt, Bơ phết & Mật ong `DM_MUT_MAT_ONG` — 4
- **Hóa phẩm - Tẩy rửa** `DM_HOA_PHAM` — 27 SP
  - Bột giặt & Nước giặt `DM_BOT_NUOC_GIAT` — 8
  - Nước xả vải `DM_NUOC_XA` — 4
  - Nước rửa chén bát `DM_NUOC_RUA_CHEN` — 3
  - Nước lau sàn, Lau kính & Tẩy rửa `DM_TAY_RUA` — 7
  - Khử mùi & Diệt côn trùng `DM_KHU_MUI_CON_TRUNG` — 5
- **Chăm sóc cá nhân** `DM_CHAM_SOC_CA_NHAN` — 51 SP
  - Dầu gội & Dầu xả `DM_DAU_GOI` — 5
  - Sữa tắm & Xà phòng `DM_SUA_TAM` — 7
  - Vệ sinh răng miệng `DM_RANG_MIENG` — 7
  - Chăm sóc da & Tẩy trang `DM_CHAM_SOC_DA` — 9
  - Khử mùi, Cạo râu & Tạo kiểu tóc `DM_KHU_MUI_CAO_RAU` — 4
  - Khăn ướt & Tăm bông `DM_KHAN_UOT_BONG` — 3
  - Vệ sinh phụ nữ `DM_VE_SINH_PHU_NU` — 2
  - Y tế & Chăm sóc sức khỏe `DM_Y_TE` — 14
- **Đồ gia dụng & Đời sống** `DM_GIA_DUNG` — 112 SP
  - Dao, Kéo & Thớt `DM_DAO_KEO` — 7
  - Nồi, Chảo & Dụng cụ nấu `DM_NOI_CHAO` — 7
  - Hộp đựng, Chén bát & Dụng cụ bàn ăn `DM_BEP_BAN_AN` — 17
  - Màng bọc, Túi & Đồ dùng một lần `DM_DO_DUNG_MOT_LAN` — 8
  - Giấy vệ sinh & Khăn giấy `DM_GIAY` — 9
  - Dụng cụ vệ sinh nhà cửa `DM_VE_SINH_NHA` — 10
  - Đồ dùng gia đình `DM_DO_DUNG_GIA_DINH` — 17
  - Chăn, Ga, Gối & Khăn `DM_CHAN_GA_KHAN` — 7
  - Đồ điện gia dụng `DM_DIEN_GIA_DUNG` — 16
  - Pin, Bóng đèn & Thiết bị điện `DM_DIEN_CHIEU_SANG` — 7
  - Thời trang & Phụ kiện `DM_THOI_TRANG` — 7
- **Mẹ & Bé** `DM_ME_BE` — 8 SP
  - Tã bỉm `DM_TA_BIM` — 4
  - Chăm sóc bé `DM_CHAM_SOC_BE` — 4
- **Văn phòng phẩm** `DM_VAN_PHONG_PHAM` — 16 SP
  - Bút các loại `DM_VPP_BUT` — 3
  - Tập vở, Giấy & Bìa hồ sơ `DM_VPP_GIAY` — 4
  - Dụng cụ văn phòng `DM_VPP_DUNG_CU` — 9
<!-- END:CATEGORY_TREE -->

---

## 9. Kiểm chứng tính chính xác

Ba lớp kiểm chứng, mỗi lớp độc lập với lớp kia:

**Lớp 1 — `check_seed.py` (offline, không tin script build).** Validate mọi document theo đúng file `$jsonSchema`, giả lập unique/partial/multikey index và kiểm 25 bất biến chéo collection *(tự sinh)*:

<!-- BEGIN:CHECK_SEED -->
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
<!-- END:CHECK_SEED -->

**Lớp 2 — MongoDB 9.0.2 thật** (`init_db.sh` → `verify_db.js`, chạy trên replica set tạm ngày 12/11/2026):
- 33 collection + 69 index được tạo; 20 file seed nạp với `--stopOnError`, **không document nào bị validator từ chối**.
- Số bản ghi khớp 20/20 collection. Kiểu BSON đúng (`giaBan` là int, `soLuongTon` là Decimal128, `ngayNhap` là Date).
- `Ton_kho = Σ Lo_hang = Σ The_kho` (tính bằng aggregation). Khóa ngoại sản phẩm → nhóm lá / thương hiệu / đơn vị, lô → sản phẩm / phiếu nhập đều đúng. Mã vạch duy nhất. 0 chuỗi WinMart/VinMart/Leader Price.
- **Test âm, mỗi ca 1 transaction rồi hủy:** 14 kiểu dữ liệu sai đều bị chặn **đúng mã lỗi**:
  - 121 (vi phạm validator): giá không bội 100, giá kiểu double, field gõ sai tên, mã SKU sai định dạng, tồn âm, số lượng kiểu double, HSD sai định dạng, KM giảm 150%, hóa đơn thiếu dòng, biên lãi < 5%.
  - 11000 (trùng khóa): trùng mã vạch, trùng mã SKU, 2 giá cùng hiệu lực, 2 sự kiện hết hàng cùng mở.
- **Đối chứng dương:** bản sao hợp lệ của sản phẩm và lô (chỉ đổi khóa) được chấp nhận. Điều này chứng minh test âm bị chặn đúng lý do.
- `init_db.sh` từ chối chạy trên DB đã có dữ liệu nếu không có `--force`.
- **Schema v2 (15/11/2026, MongoDB dev của RSMart `127.0.0.1:27020`, sao lưu `mongodump` trước khi `init-db --force`):** thêm 11 ca cho các thay đổi DMC, tổng 27 ca đều đạt.
  - Bị chặn (121): cấu hình thiếu ngưỡng giảm tay thu ngân (DMC-07), mẫu in khổ giấy lạ (DMC-18), mã BIN ngân hàng sai (DMC-08), nhóm khách còn giảm giá mặc định (DMC-13), loại phiếu nhập lạ, sổ kho loại `HUY_PHIEU_NHAP` (DMC-16).
  - Được chấp nhận: tài khoản nhận tiền hợp lệ (DMC-08), phiếu nhập `KIEM_KE_THUA` không NCC (DMC-02), phiếu nhập tạm chưa có mã lô (DMC-10), phiếu kiểm kho tạm chưa đếm (DMC-01), phiếu thu `CHENH_LECH_KET_CA` (DMC-12).

**Lớp 3 — tính tái lập:** chạy `build_seed.py` hai lần cho ra cùng SHA-256 trên toàn bộ seed + schema.

> Phạm vi "chính xác" ở đây là **chính xác về cấu trúc và logic** (kiểu, ràng buộc, số học, quan hệ, bất biến kho). Giá bán, giá vốn, tồn kho, NCC là **dữ liệu mô phỏng** (`loaiDuLieu = MO_PHONG`, `giaDaXacMinh = false`), chưa phải số thực tế của một cửa hàng. Xem §12.

---

## 10. Khởi tạo & vận hành

> **Máy phát triển của bạn: làm theo [database/HUONG_DAN_KHOI_TAO_MONGODB.md](database/HUONG_DAN_KHOI_TAO_MONGODB.md)** (2 lệnh: `./database/local/rsmart-mongo.sh setup` rồi `init-db`). Script tạo một MongoDB riêng cho RSMart ở `127.0.0.1:27020`: replica set `rs_rsmart`, bật đăng nhập, 3 tài khoản `rsmart_admin` / `rsmart_app` / `rsmart_ai`, mật khẩu lưu ở `database/local/.env.local`.
>
> Phần dưới dành cho server khác (staging/production) mà bạn tự quản lý.

```bash
# 1. Sinh lại seed + schema + báo cáo (deterministic)
python3 database/scripts/build_seed.py
# 2. Kiểm chứng offline
python3 database/scripts/check_seed.py
# 3. Tạo DB thật (replica set bắt buộc). URI KHÔNG kèm tên DB.
MONGODB_URI="mongodb://<user>:<pass>@127.0.0.1:27017/?replicaSet=<rs>&authSource=admin" \
DB_NAME=rsmart ./database/scripts/init_db.sh          # thêm --force để XÓA và tạo lại
# Chạy MongoDB local cho dev (single-node replica set):
#   mongod --replSet rs0 --dbpath ./.mongo --port 27017 --bind_ip 127.0.0.1
#   mongosh --eval 'rs.initiate()'
```

| File | Vai trò |
|---|---|
| `database/scripts/schema_def.py` | **Nguồn sự thật của schema** (validator, index, mô tả field) |
| `database/scripts/build_seed.py` | Chuyển đổi dữ liệu cũ → seed; sinh schema JSON, báo cáo, cập nhật tài liệu này |
| `database/scripts/check_seed.py` | Kiểm chứng offline 24 bất biến |
| `database/scripts/apply_schema.js` / `verify_db.js` / `init_db.sh` | Tạo collection/validator/index, nạp seed, xác minh trên DB thật |
| `database/schema/*.json`, `indexes.json` | Validator & index (sinh tự động) |
| `database/seed/*.json` | Dữ liệu seed Extended JSON (sinh tự động) |
| `database/reports/SEED_REPORT.md`, `CHECK_REPORT.md`, `sku_mapping.csv` | Báo cáo chuyển đổi, kết quả kiểm chứng, ánh xạ mã cũ → mới |

**Thay đổi schema về sau:** sửa `schema_def.py` → `build_seed.py` → `check_seed.py` → áp lên DB bằng `apply_schema.js` (`collMod`, giữ dữ liệu). Thêm field bắt buộc vào collection đã có dữ liệu thì phải viết migration điền giá trị **trước** khi `collMod`.

**User MongoDB:**
- Backend dùng user có role `readWrite` trên DB `rsmart`.
- AI dùng user role `read`.
- Người vận hành dùng user `dbAdmin` riêng.
- Không dùng chung tài khoản.

**Job đối soát hằng đêm:** chạy các truy vấn mục 3–5 của `verify_db.js` (tồn kho, khóa ngoại, mã vạch). Nếu lệch thì gửi cảnh báo, và AI-02 trả `INSUFFICIENT_DATA` cho SKU lệch.

---

## 11. Ánh xạ từ DB cũ `Chuoi_Ban_le` (cho lớp AI)

> **Từ 16/11/2026 (Phase 6 · S1) lớp AI đọc thẳng DB `rsmart`** bằng tài khoản `rsmart_ai` (role `read`, AI tự kiểm quyền khi kết nối): `ai/src/rsmart_data.py` (pymongo; nguồn `auto` = MongoDB → bản cache, `seed` cho test). `ai/src/rsmart_adapter.py` chuyển dữ liệu sang dạng engine AI đang dùng theo bảng dưới (mã mới, ngày nghiệp vụ giờ VN, KM theo nhóm bung ra nhóm lá). AI-01 v3 huấn luyện theo mã mới qua `maSKUCu` (`ai/src/rsmart_training_data.py`: 691 mã cũ → 673 mã, 23 mã chưa có lịch sử là cold-start). Quy tắc giảm giá đọc `Cau_hinh` (`ai/src/business_rules.py`). HSD còn lại khi nhận và lead time: `ai/src/catalog_facts.py` (đo từ lô / phiếu nhập → `NCC_San_pham` → nhóm cấp 1).

| DB cũ | DB mới | Ghi chú |
|---|---|---|
| `San_pham.maSKU` `SP_201` | `maSKU` `SP000201`; `maSKUCu: ["SP_201", …]` | Dùng `maSKUCu` để nối `sku_daily_sales.csv` và model AI cũ |
| `giaBanHienTai`, `giaNiemYet` | `giaBan` | Hai giá cũ bằng nhau ở 691/691 SKU |
| `loaiSanPham` (văn bản tự do) | `maDanhMuc` (nhóm lá) + `loaiHang` | |
| `trangThaiXacMinhSanPham`, `ghiChuDuLieu`, `ghiChuThuongHieu`, `maCuaHangApDungGia` | `loaiDuLieu`, `giaDaXacMinh` | Ghi chú nhắc WinMart đã bỏ |
| `Lo_hang.giaNhapMoiDonVi` | `giaNhap` | |
| `Lo_hang.soLuongNhapQuyDoi` | `soLuongNhapGoc` | `soLuongNhap` mới = lượng vào hệ thống (= tồn tại mốc khởi tạo) |
| `Lo_hang.hanSuDung/ngaySanXuat` (Date, giờ lẫn lộn) | chuỗi `YYYY-MM-DD` giờ VN | **AI phải đọc chuỗi, không cắt Date** |
| `Lo_hang.maDonViNhap/maDonViBan/heSoQuyDoi`, `giaNhapTongLo`, `donViTienTe` | bỏ | Lô luôn theo đơn vị cơ bản; tổng tiền nằm ở dòng phiếu nhập |
| `Lo_hang.trangThaiLo`, `dieuKienBaoQuan` | `Lo_hang.trangThai`, `San_pham.dieuKienBaoQuan` | |
| `Ton_kho.*ThamKhao`, `soLuongSapHetHan7Ngay`, `ngayHetHanSomNhatThamKhao`, `soLoHangDangGhiNhan`, `diemDatHangLai` | bỏ — tính khi đọc (§7) | Field phụ thuộc "hôm nay" từng bị cũ ở 96 SKU |
| `Khuyen_mai.loaiKhuyenMai` / `phamViApDung` / `maDanhMucApDung` / `maSKUApDung` | `hinhThuc` + `uuDai`, `apDungCho.loai/maDanhMuc/maSKU` | `maSKU` theo mã mới |
| `Khuyen_mai.ngayBatDau/ngayKetThuc` (`T00:00Z`) | `hieuLucTu/hieuLucDen` (ranh giới ngày giờ VN) | |
| `Khuyen_mai.quyTacTinhTien` (văn bản) | quy tắc §7 | |
| `Chi_tiet_hoa_don` (collection riêng, rỗng) | `Hoa_don.chiTiet[]` | Báo cáo/AI dùng `$unwind` + index `chiTiet.maSKU` |
| `config/business-rules.json` | `Cau_hinh.quyTacGiamGia` (%) | `maxDiscountRate 0.30` → `tranGiamToiDaPhanTram 30` |

---

## 12. Giới hạn của dữ liệu demo & việc cần làm trước khi bán thật

| Hạng mục | Hiện trạng | Việc cần làm khi chuyển sang `loaiDuLieu = THAT` |
|---|---|---|
| Giá bán / giá vốn | Mô phỏng (biên 11,8–42,9%; hàng cũ ≥ 20%, bia ~12%), `giaDaXacMinh = false` | Nhập giá thật từ bảng giá NCC; đặt `giaDaXacMinh = true` |
| Mã vạch | Mã nội bộ `200…` | Quét mã nhà sản xuất (`893…`) vào `maVachPhu`; in tem cho hàng tự đóng gói |
| Quy cách | 262 sản phẩm chưa có quy cách trong tên (danh sách ở `SEED_REPORT.md`) | Bổ sung khi đối chiếu hàng thật |
| Tồn kho | Số liệu snapshot cũ, coi như kiểm đếm tại 12/11/2026 | Kiểm kho thực tế → phiếu kiểm kho cân bằng |
| Lô hết hạn | 209 lô chờ xuất hủy | Lập phiếu xuất hủy lý do `HET_HAN` |
| Nhà cung cấp | Tên mô phỏng, chưa có MST/liên hệ; MOQ, quy cách đặt, lịch giao chưa biết; lead time ước lượng | Cập nhật từ hợp đồng NCC; `nguonLeadTime = CONTRACTED/MEASURED` |
| 23 sản phẩm bổ sung | Chưa có tồn và NCC | Nhập hàng lần đầu |
| Người dùng | 4 tài khoản `CHO_KICH_HOAT`, chưa có mật khẩu | Đặt mật khẩu lần đầu (hash argon2id), nhập SĐT nhân viên |
| Cửa hàng | "RSMart", 120 Tôn Đức Thắng, Đà Nẵng; mở 24/7 (`hoatDong24h = true`); chưa có SĐT, MST | Bổ sung SĐT, MST, phường/xã theo địa giới hành chính hiện hành |
| Khuyến mại | 34 chương trình đều đã kết thúc | Tạo chương trình mới cho demo |
| Tích điểm | **Tắt** (`Cau_hinh.tichDiem.batTichDiem = false`, chủ cửa hàng chốt) | Bật lại trong Thiết lập nếu cần |
| Hàng có điều kiện | Bia: Luật Phòng, chống tác hại của rượu, bia (44/2019/QH14, Điều 5) **cấm bán cho người chưa đủ 18 tuổi**, vi phạm bị xử phạt theo NĐ 117/2020/NĐ-CP. Hệ thống giữ `hanCheDoTuoi = 18` và POS nhắc xác nhận 1 phím. Dầu gió, cao sao vàng, nước muối sinh lý, xịt mũi có thể thuộc nhóm thuốc/thiết bị y tế | Rà soát điều kiện kinh doanh với văn bản pháp luật hiện hành trước khi bán thật |
| Thuế | **Hộ kinh doanh, thuế theo % doanh thu** (chủ cửa hàng chốt). Nhóm "phân phối, cung cấp hàng hóa": GTGT 1% + TNCN 0,5% (`Cau_hinh.thue`, theo Thông tư 40/2021/TT-BTC); giá bán đã gồm thuế; `thueSuatGTGT` từng mặt hàng = null | Chính sách thuế hộ kinh doanh thay đổi từ 2026 (bỏ thuế khoán, ngưỡng doanh thu chịu thuế): đối chiếu văn bản hiện hành, sửa tỷ lệ trong `Cau_hinh` nếu khác |

---

## 13. Chi tiết field từng collection (tự sinh)

Sinh từ `database/scripts/schema_def.py`, tức chính định nghĩa validator đang áp lên MongoDB. 🔑 = unique index.
**Bắt buộc** = field phải có mặt trong document. **Null** = được phép mang giá trị `null`. Field vừa bắt buộc vừa cho null phải được ghi rõ `null`, không được bỏ trống; nhờ vậy mọi document cùng collection có cùng cấu trúc.

<!-- BEGIN:SCHEMA_REFERENCE -->

### Nhóm Hệ thống

#### `Cua_hang`

Thông tin cửa hàng (hệ thống 1 cửa hàng; giữ mã để mở rộng chuỗi).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Mã cửa hàng. |
| `tenCuaHang` | string | ✓ |  | dài 2–100 | Tên hiển thị trên hóa đơn. |
| `diaChi` | string | ✓ | ✓ |  | Địa chỉ chi tiết. |
| `tinhThanh` | string | ✓ | ✓ |  | Tỉnh/thành (dùng cho dữ liệu thời tiết của AI). |
| `soDienThoai` | string | ✓ | ✓ | `^(0\d{9}|02\d{9})$` | Số điện thoại cửa hàng. |
| `maSoThue` | string | ✓ | ✓ | `^\d{10}(-\d{3})?$` | Mã số thuế. |
| `muiGio` | string | ✓ |  | ∈ {Asia/Ho_Chi_Minh} | Múi giờ nghiệp vụ. |
| `tienTe` | string | ✓ |  | ∈ {VND} | Đơn vị tiền. |
| `hoatDong24h` | bool | ✓ |  |  | Mở cửa 24/7 (khi true thì gioMoCua/gioDongCua = null; ngày nghiệp vụ vẫn chia lúc 00:00 giờ VN). |
| `gioMoCua` | string | ✓ | ✓ | `^([01]\d|2[0-3]):[0-5]\d$` | Giờ mở cửa HH:mm (null nếu hoatDong24h). |
| `gioDongCua` | string | ✓ | ✓ | `^([01]\d|2[0-3]):[0-5]\d$` | Giờ đóng cửa HH:mm (null nếu hoatDong24h). |
| `trangThai` | string | ✓ |  | ∈ {HOAT_DONG, TAM_NGUNG} | Trạng thái hoạt động. |
| `taiKhoanNhanTien` | object | ✓ | ✓ |  | Tài khoản nhận chuyển khoản để sinh mã VietQR động theo số tiền + mã hóa đơn (DMC-08); null = chưa khai báo, POS chỉ hiện QR minh họa. |
| `taiKhoanNhanTien.maNganHang` | string | ✓ |  | `^\d{6}$` | Mã BIN ngân hàng 6 số theo NAPAS (VD 970436 = Vietcombank). |
| `taiKhoanNhanTien.soTaiKhoan` | string | ✓ |  | `^[0-9]{6,19}$` | Số tài khoản nhận tiền. |
| `taiKhoanNhanTien.tenChuTaiKhoan` | string | ✓ |  | `^[A-Z0-9 ]{2,50}$` | Tên chủ tài khoản (in hoa không dấu, như trên ứng dụng ngân hàng). |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maCuaHang: 1}`

#### `Cau_hinh`

Quy tắc kinh doanh & tham số vận hành. Nguồn sự thật cho backend và AI (thay config/business-rules.json).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng áp dụng. |
| `quyTacGiamGia` | object | ✓ |  |  | Rào chắn giá (R10-10/R10-11). |
| `quyTacGiamGia.tranGiamToiDaPhanTram` | int (VND) | ✓ |  | ≥ 1; ≤ 99 | Trần giảm giá tối đa (%), quản lý cấu hình. |
| `quyTacGiamGia.bienLaiGopToiThieuPhanTram` | int (VND) | ✓ |  | ≥ 5; ≤ 99 | Biên lãi gộp tối thiểu sau giảm giá (%); sàn cứng 5. |
| `quyTacGiamGia.donViLamTronGia` | int (VND) | ✓ |  | ∈ {100, 500, 1000} | Làm tròn giá sau giảm theo bội số (VND). |
| `quyTacGiamGia.nguongGiamGiaThuNganPhanTram` | int | ✓ |  | ≥ 0; ≤ 99 | Giảm tay ở POS (trên dòng hoặc cả hóa đơn) tới ngưỡng này (%) cần quyền GIAM_GIA_DONG; vượt ngưỡng cần GIAM_GIA_VUOT_NGUONG (quản lý). Tách khỏi tranGiamToiDaPhanTram — trần giảm của khuyến mại và AI (DMC-07). |
| `tonKho` | object | ✓ |  |  | Tham số tồn kho. |
| `tonKho.choPhepBanAm` | bool | ✓ |  |  | Cho phép bán khi tồn khả dụng không đủ. |
| `tonKho.soNgayCanhBaoHetHan` | int | ✓ |  | ≥ 1; ≤ 90 | Số ngày trước HSD bắt đầu cảnh báo 'sắp hết hạn'. |
| `tonKho.soNgayNgungBanTruocHSD` | int | ✓ |  | ≥ 0; ≤ 30 | Ngừng bán khi ngày hiện tại ≥ HSD − N (0 = ngừng bán ngay trong ngày HSD). |
| `tonKho.phuongPhapGiaVon` | string | ✓ |  | ∈ {BINH_QUAN_DI_DONG} | Phương pháp tính giá vốn. |
| `tichDiem` | object | ✓ |  |  | Chính sách tích điểm. |
| `tichDiem.batTichDiem` | bool | ✓ |  |  | Bật/tắt tích điểm. |
| `tichDiem.soTienQuyDoi1Diem` | int (VND) | ✓ | ✓ | ≥ 1 | Số tiền chi tiêu để được 1 điểm. |
| `tichDiem.giaTri1DiemKhiDoi` | int (VND) | ✓ | ✓ | ≥ 1 | Giá trị 1 điểm khi đổi (VND). |
| `thue` | object | ✓ |  |  | Thuế. |
| `thue.phuongPhapKeKhai` | string | ✓ |  | ∈ {HO_KINH_DOANH, KHAU_TRU} | HO_KINH_DOANH (thuế theo % doanh thu) hoặc KHAU_TRU (VAT theo từng mặt hàng). |
| `thue.nhomNganhNghe` | string | ✓ | ✓ | ∈ {PHAN_PHOI_CUNG_CAP_HANG_HOA} | Nhóm ngành nghề tính thuế của hộ kinh doanh. |
| `thue.tyLeGTGTTrenDoanhThuPhanTram` | Decimal128 | ✓ | ✓ | ≥ 0; ≤ 10 | Tỷ lệ % thuế GTGT trên doanh thu (hộ kinh doanh). |
| `thue.tyLeTNCNTrenDoanhThuPhanTram` | Decimal128 | ✓ | ✓ | ≥ 0; ≤ 10 | Tỷ lệ % thuế TNCN trên doanh thu (hộ kinh doanh). |
| `thue.giaBanDaGomThue` | bool | ✓ |  |  | Giá bán niêm yết đã gồm thuế. |
| `ai` | object | ✓ |  |  | Tham số lớp AI. |
| `ai.soGioCanhBaoDuLieuCu` | int | ✓ |  | ≥ 1; ≤ 720 | Output AI cũ hơn N giờ bị gắn cảnh báo AI_OUTPUT_STALE. |
| `ai.phuongPhapDuBao` | string |  |  | ∈ {BASELINE_MA14, MA14_THEO_THU, TSB, LGBM_V4, LGBM_TSB, TB_CO_VE} | Phương pháp dự báo chính của AI-01 khi chạy trên hóa đơn thật (DMC-22). Mặc định BASELINE_MA14; phương pháp khác chỉ bật được khi đạt điều kiện trên bảng điểm AI-01 (≥ 8 tuần, CLAUDE.md §16.3). Thiếu field = BASELINE_MA14. |
| `ai.ngayDoiPhuongPhap` | Date |  | ✓ |  | Thời điểm đổi phương pháp dự báo gần nhất. |
| `ai.nguoiDoiPhuongPhap` | string |  | ✓ | `^ND\d{3}$` | Người đổi phương pháp dự báo gần nhất. |
| `ai.cheDoHienThi` | object |  |  |  | Chế độ đề xuất AI theo module (DMC-23, Phase 6 · S6): NGAM = AI vẫn tính và lưu để so với thực tế nhưng không hiện cho duyệt; HIEN = hiện đề xuất. Thiếu field / thiếu module = NGAM khi AI chạy trên hóa đơn thật, HIEN khi còn dữ liệu mô phỏng (bản demo). |
| `ai.cheDoHienThi.ai02` | string |  |  | ∈ {NGAM, HIEN} | Cảnh báo tồn kho. |
| `ai.cheDoHienThi.ai03` | string |  |  | ∈ {NGAM, HIEN} | Đề xuất giảm giá. |
| `ai.cheDoHienThi.ai04` | string |  |  | ∈ {NGAM, HIEN} | Đề xuất nhập hàng. |
| `ai.moHinhDuBao` | string |  | ✓ | `^lgb_retailsmart_sku_21d_v[0-9]+[a-z0-9_]*\.joblib$` | Mô hình AI-01 quản lý đã bật (DMC-23): file mô hình huấn luyện lại trên hóa đơn thật, chỉ bật được khi tốt hơn mô hình đang dùng ≥ 8 tuần (ai_monitoring.json). Thiếu / null = mô hình mặc định v4. |
| `ai.muaVu` | array<object> |  |  |  | Hệ số mùa vụ / lễ tết / thời tiết chủ cửa hàng đã sửa (DMC-29, Phase 6 · S9). Mỗi phần tử thay HẲN một mục của bảng mặc định ai/data/reference/mua_vu_mac_dinh.json (theo `ma`); thiếu field / thiếu mục = mặc định. AI chỉ đọc. |
| `ai.muaVu[].ma` | string | ✓ |  | `^[A-Z0-9_]{2,40}$` | Mã mục (mùa, sự kiện hoặc quy tắc thời tiết) trong bảng mặc định. |
| `ai.muaVu[].bat` | bool | ✓ |  |  | Mục có được tính không. |
| `ai.muaVu[].heSo` | array<object> |  |  |  | % tăng / giảm theo nhóm hàng (mùa, thời tiết). |
| `ai.muaVu[].heSo[].maDanhMuc` | string | ✓ |  | `^(\*|DM_[A-Z0-9_]+)$` | Mã nhóm hàng (nhóm lá hoặc nhóm cha) hoặc '*' = mọi nhóm. |
| `ai.muaVu[].heSo[].phanTram` | int | ✓ |  | ≥ -90; ≤ 300 | % tăng (+) / giảm (−) so với ngày thường. |
| `ai.muaVu[].giaiDoan` | array<object> |  |  |  | Giai đoạn quanh ngày sự kiện (lễ tết). |
| `ai.muaVu[].giaiDoan[].tu` | int | ✓ |  | ≥ -60; ≤ 60 | Từ ngày (so với ngày sự kiện, âm = trước). |
| `ai.muaVu[].giaiDoan[].den` | int | ✓ |  | ≥ -60; ≤ 60 | Đến ngày (so với ngày sự kiện). |
| `ai.muaVu[].giaiDoan[].ten` | string | ✓ |  | dài 0–60 | Tên giai đoạn. |
| `ai.muaVu[].giaiDoan[].heSo` | array<object> | ✓ |  |  | % tăng / giảm theo nhóm hàng. |
| `ai.muaVu[].giaiDoan[].heSo[].maDanhMuc` | string | ✓ |  | `^(\*|DM_[A-Z0-9_]+)$` | Mã nhóm hàng (nhóm lá hoặc nhóm cha) hoặc '*' = mọi nhóm. |
| `ai.muaVu[].giaiDoan[].heSo[].phanTram` | int | ✓ |  | ≥ -90; ≤ 300 | % tăng (+) / giảm (−) so với ngày thường. |
| `ai.muaVu[].ngaySua` | Date | ✓ |  |  | Thời điểm sửa. |
| `ai.muaVu[].nguoiSua` | string | ✓ |  | `^ND\d{3}$` | Người sửa. |
| `chayThu` | object |  |  |  | Mục tiêu chạy thử tại cửa hàng (DMC-25, Phase 7). Thiếu field / thiếu mục = mặc định trong ngoặc. |
| `chayThu.giayBan5Mon` | int |  |  | ≥ 5; ≤ 600 | Thời gian bán 5 món (trung vị, giây) tối đa (30). |
| `chayThu.lechTonToiDaPhanTram` | int (VND) |  |  | ≥ 0; ≤ 100 | Lệch tồn khi kiểm kê tối đa, % giá trị (2). |
| `chayThu.tyLeMatHangCoGiaoDichPhanTram` | int |  |  | ≥ 0; ≤ 100 | Tỷ lệ mặt hàng đang bán có giao dịch tối thiểu, % (70). |
| `chayThu.soNgayBanThatToiThieu` | int |  |  | ≥ 1; ≤ 365 | Số ngày bán thật tối thiểu (14). |
| `mauIn` | object | ✓ |  |  | Mẫu in hóa đơn dùng chung cả cửa hàng (DMC-18). |
| `mauIn.khoGiay` | string | ✓ |  | ∈ {58, 80} | Khổ giấy máy in nhiệt (mm). |
| `mauIn.hienDiaChi` | bool | ✓ |  |  | In địa chỉ cửa hàng. |
| `mauIn.hienSoDienThoai` | bool | ✓ |  |  | In số điện thoại cửa hàng. |
| `mauIn.hienMaSoThue` | bool | ✓ |  |  | In mã số thuế. |
| `mauIn.loiCamOn` | string | ✓ |  | dài 0–120 | Lời cảm ơn cuối hóa đơn. |
| `mauIn.ghiChuCuoi` | string | ✓ |  | dài 0–200 | Ghi chú cuối (chính sách đổi trả...). |
| `ngayKhoiTao` | string (YYYY-MM-DD) | ✓ |  |  | Ngày khởi tạo hệ thống (mốc tồn đầu kỳ). |
| `phienBanDuLieu` | string | ✓ |  |  | Phiên bản bộ dữ liệu seed. |
| `ngayCapNhat` | Date | ✓ |  |  | Thời điểm cập nhật gần nhất (UTC). |

**Index:** 🔑 `{maCuaHang: 1}`

#### `Vai_tro`

Vai trò & quyền (RBAC).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maVaiTro` | string | ✓ |  | `^[A-Z_]{3,30}$` | Mã vai trò. |
| `tenVaiTro` | string | ✓ |  |  | Tên hiển thị. |
| `moTa` | string | ✓ | ✓ |  | Mô tả. |
| `quyen` | array<string> | ✓ |  | không trùng | Danh sách quyền. |
| `laVaiTroHeThong` | bool | ✓ |  |  | Vai trò mặc định, không được xóa. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maVaiTro: 1}`

#### `Nguoi_dung`

Tài khoản đăng nhập. Mật khẩu chỉ lưu hash (argon2id/bcrypt).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maNguoiDung` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng. |
| `tenDangNhap` | string | ✓ |  | `^[a-z0-9_.]{3,32}$` | Tên đăng nhập (chữ thường). |
| `hoTen` | string | ✓ |  | dài 2–100 | Họ tên hiển thị. |
| `maVaiTro` | string | ✓ |  | `^[A-Z_]{3,30}$` | Vai trò. |
| `matKhauHash` | string | ✓ | ✓ |  | Hash mật khẩu; null = chưa kích hoạt (phải đặt mật khẩu lần đầu). |
| `batBuocDoiMatKhau` | bool | ✓ |  |  | Bắt đổi mật khẩu ở lần đăng nhập tới. |
| `soDienThoai` | string | ✓ | ✓ | `^(0\d{9}|02\d{9})$` | SĐT nhân viên. |
| `trangThai` | string | ✓ |  | ∈ {CHO_KICH_HOAT, HOAT_DONG, KHOA} | Trạng thái tài khoản. |
| `lanDangNhapCuoi` | Date | ✓ | ✓ |  | Lần đăng nhập gần nhất. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maNguoiDung: 1}` · 🔑 `{tenDangNhap: 1}`

#### `Bo_dem`

Bộ đếm sinh mã chứng từ tăng dần (findOneAndUpdate + $inc, trong transaction).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | string | ✓ |  | `^[A-Z0-9_]{2,12}$` | Tiền tố mã (HD, PN, SP, NCC, LH202611...). |
| `giaTri` | int | ✓ |  | ≥ 0 | Số đã cấp gần nhất. |
| `doDai` | int | ✓ |  | ≥ 3; ≤ 9 | Số chữ số phần số của mã. |
| `moTa` | string | ✓ |  |  | Mô tả bộ đếm. |

#### `Audit_log`

Nhật ký thao tác (ai làm gì, khi nào, trước/sau). Chỉ thêm, không sửa/xóa.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm (UTC). |
| `maNguoiDung` | string | ✓ | ✓ | `^ND\d{3}$` | Người thực hiện; null = hệ thống. |
| `hanhDong` | string | ✓ |  | `^[A-Z_]{3,40}$` | Mã hành động (TAO/SUA/HUY/DUYET_AI/KHOI_TAO_DU_LIEU...). |
| `doiTuong` | object | ✓ |  |  | Đối tượng bị tác động. |
| `doiTuong.collection` | string | ✓ |  |  | Tên collection. |
| `doiTuong.ma` | string | ✓ | ✓ |  | Mã nghiệp vụ. |
| `truoc` | object | ✓ | ✓ |  | Giá trị trước (rút gọn). |
| `sau` | object | ✓ | ✓ |  | Giá trị sau (rút gọn). |
| `diaChiIP` | string | ✓ | ✓ |  | IP. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |

**Index:** `{thoiDiem: -1}` · `{doiTuong.collection: 1, doiTuong.ma: 1}`


### Nhóm Hàng hóa

#### `Danh_muc`

Cây nhóm hàng 2 cấp. Sản phẩm chỉ gắn vào nhóm lá.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maDanhMuc` | string | ✓ |  | `^DM_[A-Z0-9_]+$` | Mã nhóm hàng. |
| `tenDanhMuc` | string | ✓ |  | dài 2–100 | Tên nhóm hàng. |
| `maDanhMucCha` | string | ✓ | ✓ | `^DM_[A-Z0-9_]+$` | Nhóm cha; null = nhóm gốc. |
| `capDo` | int | ✓ |  | ∈ {1, 2, 3} | Cấp trong cây (1 = gốc). |
| `laDanhMucLa` | bool | ✓ |  |  | true = nhóm lá (được gắn sản phẩm). |
| `thuTu` | int | ✓ |  | ≥ 0 | Thứ tự hiển thị. |
| `moTa` | string | ✓ | ✓ |  | Mô tả. |
| `anhDanhMuc` | string | ✓ | ✓ |  | URL ảnh. |
| `dangKinhDoanh` | bool | ✓ |  |  | Đang sử dụng. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maDanhMuc: 1}` · `{maDanhMucCha: 1, thuTu: 1}`

#### `Thuong_hieu`

Thương hiệu. laNhanHangRieng = nhãn hàng riêng RSMart.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maThuongHieu` | string | ✓ |  | `^TH_[A-Z0-9_]+$` | Mã thương hiệu. |
| `tenThuongHieu` | string | ✓ |  | dài 1–100 | Tên hiển thị. |
| `laNhanHangRieng` | bool | ✓ |  |  | Nhãn hàng riêng của cửa hàng (RSMart Good/Home/Cook/Care). |
| `dangKinhDoanh` | bool | ✓ |  |  | Đang sử dụng. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maThuongHieu: 1}`

#### `Don_vi_tinh`

Đơn vị tính. choPhepSoLe=false → số lượng phải là số nguyên.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Mã đơn vị. |
| `tenDonVi` | string | ✓ |  |  | Tên đơn vị. |
| `choPhepSoLe` | bool | ✓ |  |  | Cho phép số lượng lẻ (KG, G, L, ML). |
| `soChuSoThapPhan` | int | ✓ |  | ∈ {0, 3} | Số chữ số thập phân tối đa (0 nếu không cho phép lẻ). |
| `dangKinhDoanh` | bool | ✓ |  |  | Đang sử dụng. |

**Index:** 🔑 `{maDonVi: 1}`

#### `San_pham`

Hàng hóa. Giá bán theo đơn vị cơ bản + danh sách đơn vị quy đổi (thùng/lốc...).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã hàng (SP + 6 số). |
| `maSKUCu` | array<string> | ✓ |  | không trùng | Mã trong hệ thống cũ (kể cả mã đã gộp vào sản phẩm này) để nối lịch sử AI. |
| `tenSanPham` | string | ✓ |  | dài 3–200 | Tên hàng (gồm quy cách nếu có). |
| `maVach` | string | ✓ |  | `^\d{13}$` | Mã vạch chính của đơn vị cơ bản (EAN-13; dải 200… là mã nội bộ). |
| `maVachPhu` | array<string> | ✓ |  | không trùng | Mã vạch bổ sung của đơn vị cơ bản (VD: mã nhà sản xuất 893…). |
| `maPLU` | string | ✓ | ✓ | `^\d{5}$` | Mã PLU 5 số cho cân điện tử (hàng KG); tem cân EAN-13 = 21 + PLU + khối lượng gram (5 số) + số kiểm tra. |
| `maDanhMuc` | string | ✓ |  | `^DM_[A-Z0-9_]+$` | Nhóm hàng (phải là nhóm lá). |
| `maThuongHieu` | string | ✓ | ✓ | `^TH_[A-Z0-9_]+$` | Thương hiệu. |
| `maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị cơ bản (đơn vị tồn kho). |
| `donViQuyDoi` | array<object> | ✓ |  |  | Đơn vị bán/nhập khác đơn vị cơ bản. |
| `donViQuyDoi[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Mã đơn vị. |
| `donViQuyDoi[].heSoQuyDoi` | Decimal128 | ✓ |  | > 1 | Số đơn vị cơ bản trong 1 đơn vị này (> 1). |
| `donViQuyDoi[].giaBan` | int (VND) | ✓ |  | ≥ 100; bội 100 | Giá bán của đơn vị này (VND, bội số 100). |
| `donViQuyDoi[].maVach` | string | ✓ |  | `^\d{13}$` | Mã vạch của đơn vị này. |
| `loaiHang` | string | ✓ |  | ∈ {HANG_HOA, DICH_VU, COMBO} | Loại hàng. |
| `thanhPhanCombo` | array<object> |  |  | ≥ 2 phần tử | Thành phần của hàng COMBO (DMC-27): combo không có tồn / lô riêng; bán combo trừ kho từng thành phần theo FEFO. Vắng với hàng thường. |
| `thanhPhanCombo[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã hàng thành phần (hàng hóa thường, quản lý tồn kho). |
| `thanhPhanCombo[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng thành phần trong 1 combo (đơn vị cơ bản của thành phần). |
| `giaBan` | int (VND) | ✓ |  | ≥ 100; bội 100 | Giá bán lẻ đơn vị cơ bản (VND, đã gồm thuế, bội số 100). |
| `giaVonThamKhao` | int (VND) | ✓ |  | ≥ 0 | Giá vốn tham khảo (dùng khi chưa có tồn kho). Giá vốn thực tế ở Ton_kho.giaVonBinhQuan. |
| `quyCach` | string | ✓ | ✓ |  | Quy cách trích từ tên (VD 'hộp 1L', 'lốc 4 hộp 200ml'). |
| `theoDoiHanSuDung` | bool | ✓ |  |  | Bắt buộc nhập NSX/HSD khi nhập lô. |
| `deHong` | bool | ✓ |  |  | Hàng tươi/dễ hỏng. |
| `dieuKienBaoQuan` | string | ✓ |  | ∈ {THUONG, MAT, DONG_LANH} | Điều kiện bảo quản. |
| `soNgayCanhBaoHSD` | int | ✓ | ✓ | ≥ 1; ≤ 365 | Ghi đè số ngày cảnh báo HSD của cấu hình chung. |
| `hanCheDoTuoi` | int | ✓ | ✓ | ∈ {18} | Tuổi tối thiểu người mua theo luật (18 với bia — Luật 44/2019/QH14). POS hiện nhắc xác nhận 1 phím. |
| `thueSuatGTGT` | int | ✓ | ✓ | ∈ {0, 5, 8, 10} | Thuế suất GTGT % (chỉ dùng khi kê khai KHAU_TRU). |
| `moTa` | string | ✓ | ✓ |  | Mô tả. |
| `anhSanPham` | array<string> | ✓ |  |  | URL ảnh sản phẩm. |
| `dangKinhDoanh` | bool | ✓ |  |  | Đang kinh doanh (false = ngừng bán, ẩn khỏi POS). |
| `loaiDuLieu` | string | ✓ |  | ∈ {MO_PHONG, THAT, NHAP_KIOTVIET} | Nguồn gốc dữ liệu: MO_PHONG (demo), THAT (vận hành), NHAP_KIOTVIET (chuyển đổi). |
| `giaDaXacMinh` | bool | ✓ |  |  | Giá đã đối chiếu thực tế. |
| `nguonGia` | string | ✓ |  |  | Nguồn giá. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |
| `ngayCapNhat` | Date | ✓ |  |  | Thời điểm cập nhật gần nhất (UTC). |

**Index:** 🔑 `{maSKU: 1}` · 🔑 `{maVach: 1}` · 🔑 `{maVachPhu: 1}` (partial) · 🔑 `{donViQuyDoi.maVach: 1}` (partial) · 🔑 `{maPLU: 1}` (partial) · `{maDanhMuc: 1, dangKinhDoanh: 1}` · `{maThuongHieu: 1}` · `{tenSanPham: 'text'}`

#### `Lich_su_gia`

Lịch sử giá bán theo SKU × đơn vị. Đúng 1 bản ghi đang hiệu lực (hieuLucDen = null).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị. |
| `giaBan` | int (VND) | ✓ |  | ≥ 100; bội 100 | Giá bán. |
| `hieuLucTu` | Date | ✓ |  |  | Bắt đầu hiệu lực. |
| `hieuLucDen` | Date | ✓ | ✓ |  | Kết thúc hiệu lực; null = đang áp dụng. |
| `nguon` | string | ✓ |  | ∈ {KHOI_TAO, THU_CONG, AI_03_DA_DUYET, IMPORT} | Nguồn thay đổi. |
| `nguoiThucHien` | string | ✓ |  | `^ND\d{3}$` | Người thực hiện. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |

**Index:** 🔑 `{maSKU: 1, maDonVi: 1, hieuLucTu: -1}` · 🔑 `{maSKU: 1, maDonVi: 1}` (partial)


### Nhóm Đối tác

#### `Nha_cung_cap`

Nhà cung cấp.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maNhaCungCap` | string | ✓ |  | `^NCC\d{3}$` | Mã NCC. |
| `tenNhaCungCap` | string | ✓ |  | dài 2–150 | Tên NCC. |
| `soDienThoai` | string | ✓ | ✓ | `^(0\d{9}|02\d{9})$` | SĐT. |
| `email` | string | ✓ | ✓ | `^[^@\s]+@[^@\s]+\.[^@\s]+$` | Email. |
| `diaChi` | string | ✓ | ✓ |  | Địa chỉ. |
| `maSoThue` | string | ✓ | ✓ | `^\d{10}(-\d{3})?$` | MST. |
| `congNo` | int (VND) | ✓ |  |  | Số tiền cửa hàng đang nợ NCC (projection; đối soát từ phiếu nhập & sổ quỹ). |
| `dangHopTac` | bool | ✓ |  |  | Đang hợp tác. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `loaiDuLieu` | string | ✓ |  | ∈ {MO_PHONG, THAT, NHAP_KIOTVIET} | Nguồn gốc dữ liệu: MO_PHONG (demo), THAT (vận hành), NHAP_KIOTVIET (chuyển đổi). |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maNhaCungCap: 1}`

#### `NCC_San_pham`

Điều kiện mua theo NCC × SKU (giá nhập, MOQ, quy cách, lead time) — đầu vào AI-04.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maNhaCungCap` | string | ✓ |  | `^NCC\d{3}$` | Mã NCC. |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `giaNhapGanNhat` | int (VND) | ✓ | ✓ | ≥ 0 | Giá nhập gần nhất / đơn vị cơ bản. |
| `maDonViNhap` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị thường nhập. |
| `heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Hệ số của đơn vị nhập. |
| `moq` | Decimal128 | ✓ | ✓ | ≥ 0 | Số lượng đặt tối thiểu (đơn vị cơ bản); null = chưa biết. |
| `quyCachDongGoi` | Decimal128 | ✓ | ✓ | > 0 | Bội số đóng gói khi đặt; null = chưa biết. |
| `leadTimeNgay` | int | ✓ | ✓ | ≥ 0; ≤ 60 | Thời gian giao hàng (ngày). |
| `nguonLeadTime` | string | ✓ |  | ∈ {CONTRACTED, MEASURED, ESTIMATED, UNKNOWN} | Độ tin cậy lead time. |
| `lichGiao` | array<int> | ✓ | ✓ | không trùng | Thứ giao hàng (1 = Thứ Hai … 7 = Chủ nhật). |
| `laNhaCungCapChinh` | bool | ✓ |  |  | NCC ưu tiên của SKU (tối đa 1/SKU). |
| `ngayCapNhat` | Date | ✓ |  |  | Thời điểm cập nhật gần nhất (UTC). |

**Index:** 🔑 `{maNhaCungCap: 1, maSKU: 1}` · 🔑 `{maSKU: 1}` (partial)

#### `Nhom_khach_hang`

Nhóm khách hàng. Ưu đãi theo nhóm làm bằng Khuyến mại (nhomKhachHangApDung) để qua rào chắn biên — không có giảm giá mặc định theo nhóm (DMC-13).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maNhom` | string | ✓ |  | `^NKH_[A-Z_]+$` | Mã nhóm. |
| `tenNhom` | string | ✓ |  |  | Tên nhóm. |
| `moTa` | string | ✓ | ✓ |  | Mô tả. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |

**Index:** 🔑 `{maNhom: 1}`

#### `Khach_hang`

Khách hàng (dữ liệu cá nhân — chỉ backend đọc/ghi; AI nhận bản ẩn danh). Không có khách = khách lẻ.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maKhachHang` | string | ✓ |  | `^KH\d{6}$` | Mã khách hàng. |
| `tenKhachHang` | string | ✓ |  | dài 1–100 | Tên. |
| `soDienThoai` | string | ✓ | ✓ | `^0\d{9}$` | SĐT (khóa tìm kiếm, duy nhất). |
| `maNhom` | string | ✓ | ✓ | `^NKH_[A-Z_]+$` | Nhóm khách hàng. |
| `gioiTinh` | string | ✓ | ✓ | ∈ {NAM, NU, KHAC} | Giới tính. |
| `ngaySinh` | string (YYYY-MM-DD) | ✓ | ✓ |  | Ngày sinh. |
| `diaChi` | string | ✓ | ✓ |  | Địa chỉ. |
| `email` | string | ✓ | ✓ |  | Email. |
| `diemTichLuy` | int | ✓ |  | ≥ 0 | Điểm hiện có (projection). |
| `congNo` | int | ✓ |  |  | Khách đang nợ cửa hàng (projection). |
| `tongChiTieu` | int | ✓ |  | ≥ 0 | Tổng chi tiêu thuần (projection). |
| `dangHoatDong` | bool | ✓ |  |  | Đang hoạt động. |
| `loaiDuLieu` | string | ✓ |  | ∈ {MO_PHONG, THAT, NHAP_KIOTVIET} | Nguồn gốc dữ liệu (DMC-09): MO_PHONG = khách demo (xóa sạch trước khi bán thật), THAT = khách thật, NHAP_KIOTVIET = chuyển đổi. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |
| `ngayCapNhat` | Date | ✓ |  |  | Thời điểm cập nhật gần nhất (UTC). |

**Index:** 🔑 `{maKhachHang: 1}` · 🔑 `{soDienThoai: 1}` (partial) · `{tenKhachHang: 'text'}`


### Nhóm Kho

#### `Lo_hang`

Lô hàng. MỌI tồn kho đều nằm trong lô (SKU không theo dõi HSD có hanSuDung = null).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Mã lô. |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maNhaCungCap` | string | ✓ | ✓ | `^NCC\d{3}$` | NCC của lô. |
| `soLoNhaSanXuat` | string | ✓ | ✓ |  | Số lô in trên bao bì. |
| `ngayNhap` | Date | ✓ |  |  | Thời điểm hàng thực nhận vào kho. |
| `ngaySanXuat` | string (YYYY-MM-DD) | ✓ | ✓ |  | NSX (giờ VN). |
| `hanSuDung` | string (YYYY-MM-DD) | ✓ | ✓ |  | HSD (giờ VN). Hết hạn khi ngày hiện tại ≥ HSD − soNgayNgungBanTruocHSD. |
| `soLuongNhap` | Decimal128 | ✓ |  | > 0 | Tổng lượng đã nhập vào lô trong hệ thống (đơn vị cơ bản) = Σ dòng phiếu nhập. |
| `soLuongNhapGoc` | Decimal128 | ✓ | ✓ | ≥ 0 | Lượng nhập gốc trước khi chuyển hệ thống (chỉ để tham khảo). |
| `soLuongTon` | Decimal128 | ✓ |  | ≥ 0 | Tồn hiện tại của lô (0 ≤ tồn ≤ soLuongNhap). |
| `giaNhap` | int (VND) | ✓ |  | ≥ 0 | Giá vốn nhập / đơn vị cơ bản (đã phân bổ chi phí & chiết khấu). |
| `maChungTuNhap` | string | ✓ |  | `^PN\d{6}$` | Phiếu nhập tạo lô. |
| `trangThai` | string | ✓ |  | ∈ {HOAT_DONG, TAM_KHOA} | HOAT_DONG; TAM_KHOA = cách ly/thu hồi (không được bán). |
| `loaiDuLieu` | string | ✓ |  | ∈ {MO_PHONG, THAT, NHAP_KIOTVIET} | Nguồn gốc dữ liệu: MO_PHONG (demo), THAT (vận hành), NHAP_KIOTVIET (chuyển đổi). |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |

**Index:** 🔑 `{maLoHang: 1}` · `{maCuaHang: 1, maSKU: 1, hanSuDung: 1}` · `{hanSuDung: 1}`

#### `Ton_kho`

Tồn kho theo cửa hàng × SKU (projection, cập nhật trong cùng transaction với The_kho & Lo_hang).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `soLuongTon` | Decimal128 | ✓ |  | ≥ 0 | Tồn vật lý = Σ Lo_hang.soLuongTon = Σ The_kho.soLuongThayDoi. |
| `soLuongDaGiuCho` | Decimal128 | ✓ |  | ≥ 0 | Đang giữ cho đơn đặt hàng. |
| `soLuongDatHangChoNhap` | Decimal128 | ✓ |  | ≥ 0 | Đã đặt NCC, chưa về. |
| `giaVonBinhQuan` | int (VND) | ✓ | ✓ | ≥ 0 | Giá vốn bình quân di động / đơn vị cơ bản; null = chưa từng có tồn. |
| `mucTonToiThieu` | Decimal128 | ✓ | ✓ | ≥ 0 | Định mức tồn tối thiểu. |
| `mucTonToiDa` | Decimal128 | ✓ | ✓ | ≥ 0 | Định mức tồn tối đa. |
| `viTriKe` | string | ✓ | ✓ |  | Vị trí kệ. |
| `ngayCapNhat` | Date | ✓ |  |  | Thời điểm cập nhật gần nhất (UTC). |

**Index:** 🔑 `{maCuaHang: 1, maSKU: 1}`

#### `The_kho`

Sổ kho (ledger) — nguồn sự thật của tồn kho. Chỉ thêm, không sửa/xóa; hủy chứng từ = bút toán đảo.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Lô bị tác động. |
| `loaiGiaoDich` | string | ✓ |  | ∈ {TON_DAU_KY, NHAP_HANG, BAN_HANG, TRA_HANG, TRA_HANG_NHAP, KIEM_KHO, XUAT_HUY, HUY_HOA_DON, HUY_TRA_HANG, DIEU_CHINH} | Loại giao dịch. |
| `maChungTu` | string | ✓ |  | `^(HD|PN|TH|DH|DHN|THN|KK|XH|PT|PC|CA)\d{6}$` | Chứng từ gốc. |
| `soLuongThayDoi` | Decimal128 | ✓ |  |  | + nhập / − xuất (đơn vị cơ bản), khác 0. |
| `tonSauGiaoDich` | Decimal128 | ✓ |  |  | Tồn của SKU (cả cửa hàng) sau bút toán. |
| `giaVonDonVi` | int (VND) | ✓ |  | ≥ 0 | Giá vốn / đơn vị cơ bản của bút toán. Bút toán tạo lô (TON_DAU_KY, NHAP_HANG, KIEM_KHO của lô kiểm kê thừa) = giá nhập thực của lô (đã phân bổ giảm giá phiếu và chi phí nhập); bút toán xuất và điều chỉnh = giá vốn bình quân tại thời điểm ghi (DMC-15). |
| `giaTriThayDoi` | int | ✓ |  |  | = round(soLuongThayDoi × giaVonDonVi). |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm ghi sổ (UTC). |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ (giờ VN). |
| `thuTu` | int | ✓ |  | ≥ 1 | Số thứ tự tăng dần toàn cục (sắp xếp các bút toán cùng thời điểm). |
| `nguoiThucHien` | string | ✓ |  | `^ND\d{3}$` | Người thực hiện. |
| `idempotencyKey` | string | ✓ |  | dài 8–∞ | Khóa chống ghi trùng. |

**Index:** 🔑 `{maChungTu: 1, maSKU: 1, maLoHang: 1, loaiGiaoDich: 1}` · 🔑 `{idempotencyKey: 1}` · 🔑 `{thuTu: 1}` · `{maCuaHang: 1, maSKU: 1, thuTu: 1}` · `{ngayNghiepVu: 1, loaiGiaoDich: 1}`

#### `Su_kien_het_hang`

Khoảng thời gian SKU không còn hàng bán được — đánh dấu cầu bị kiểm duyệt cho AI-01.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `batDau` | Date | ✓ |  |  | Bắt đầu hết hàng. |
| `ketThuc` | Date | ✓ | ✓ |  | Có hàng lại; null = đang hết. |
| `nguyenNhan` | string | ✓ |  | ∈ {HET_HANG, CHI_CON_HANG_HET_HAN, CHI_CON_HANG_TAM_KHOA} | Nguyên nhân. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |

**Index:** 🔑 `{maCuaHang: 1, maSKU: 1, batDau: -1}` · 🔑 `{maCuaHang: 1, maSKU: 1}` (partial)

#### `Nhu_cau_bi_mat`

Khách hỏi mua nhưng không có hàng (lost sales) — tín hiệu cho AI-01/AI-04.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maSKU` | string | ✓ | ✓ | `^SP\d{6}$` | SKU khách hỏi; null nếu cửa hàng chưa kinh doanh. |
| `moTaHangHoa` | string | ✓ | ✓ |  | Mô tả khi chưa có SKU. |
| `soLuongUocTinh` | Decimal128 | ✓ | ✓ | > 0 | Số lượng khách cần. |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm ghi nhận. |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ. |
| `maNguoiDung` | string | ✓ |  | `^ND\d{3}$` | Người ghi nhận. |
| `maCa` | string | ✓ | ✓ | `^CA\d{6}$` | Ca làm việc. |

**Index:** `{maSKU: 1, ngayNghiepVu: 1}` · `{ngayNghiepVu: 1, thoiDiem: 1}`


### Nhóm Tài chính

#### `Doi_soat_chuyen_khoan`

Đối soát chuyển khoản từ file sao kê ngân hàng (DMC-28, chủ dự án chốt 19/11/2026) hoặc SePay (DMC-30, 06/12/2026): mỗi dòng tiền VÀO đã xử lý = 1 document (khóa chống nhập trùng). KHOP / KHOP_TAY trỏ tới phiếu thu chuyển khoản (So_quy) — phiếu đã khớp ⇔ có document trỏ tới; KHONG_KHOP = tiền vào không thuộc chứng từ nào (ghi chú lý do). Không sửa So_quy.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `khoaGiaoDich` | string | ✓ |  | dài 8–300 | Khóa dòng sao kê = ngày | số tiền | mã tham chiếu (hoặc nội dung) — tải lại cùng sao kê không ghi trùng. |
| `ngayGiaoDich` | string (YYYY-MM-DD) | ✓ |  |  | Ngày giao dịch trên sao kê (giờ VN). |
| `thoiDiemGiaoDich` | Date | ✓ | ✓ |  | Thời điểm giao dịch nếu sao kê có giờ. |
| `soTien` | int (VND) | ✓ |  | ≥ 1 | Số tiền vào (VND). |
| `noiDung` | string | ✓ |  | dài 0–500 | Nội dung chuyển khoản trên sao kê (có thể có tên người chuyển — chỉ dùng đối chiếu, không đưa vào AI). |
| `maThamChieuNganHang` | string | ✓ | ✓ | dài 0–100 | Số tham chiếu / mã giao dịch của ngân hàng. |
| `ketQua` | string | ✓ |  | ∈ {KHOP, KHOP_TAY, KHONG_KHOP} | KHOP = tự khớp theo mã RSM + số tiền; KHOP_TAY = người dùng ghép (gợi ý theo số tiền / chọn tay); KHONG_KHOP = tiền vào không thuộc chứng từ. |
| `maPhieu` | string | ✓ | ✓ | `^PT\d{6}$` | Phiếu thu chuyển khoản được khớp (null khi KHONG_KHOP). |
| `maChungTu` | string | ✓ | ✓ | `^(HD|PN|TH|DH|DHN|THN|KK|XH|PT|PC|CA)\d{6}$` | Chứng từ của phiếu thu (hóa đơn / đơn đặt). |
| `tenFile` | string | ✓ | ✓ | dài 0–200 | Tên file sao kê đã tải. |
| `nguon` | string |  |  | ∈ {SAO_KE, SEPAY} | Nguồn dòng tiền (DMC-30): SAO_KE = file sao kê; SEPAY = giao dịch SePay (API / webhook). Thiếu = SAO_KE. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ | ✓ | `^ND\d{3}$` | Người đối soát; null = hệ thống tự đối soát (giao dịch SePay khớp mã RSM + số tiền — DMC-30). |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm đối soát. |

**Index:** 🔑 `{khoaGiaoDich: 1}` · 🔑 `{maPhieu: 1}` (partial) · `{ngayGiaoDich: 1}`


### Nhóm Kho

#### `Phieu_kiem_kho`

Kiểm kho: phiếu tạm → cân bằng kho (sinh The_kho loại KIEM_KHO). Phần đếm vượt số đã nhập của lô → phiếu nhập KIEM_KE_THUA tự sinh khi cân bằng (DMC-02).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maPhieuKiemKho` | string | ✓ |  | `^KK\d{6}$` | Mã phiếu. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `trangThai` | string | ✓ |  | ∈ {PHIEU_TAM, DA_CAN_BANG, DA_HUY} | Trạng thái. |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng kiểm theo lô. |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Lô. |
| `chiTiet[].tonHeThong` | Decimal128 | ✓ |  | ≥ 0 | Tồn hệ thống của lô (lúc lưu phiếu tạm; chốt lại lúc cân bằng). |
| `chiTiet[].tonThucTe` | Decimal128 | ✓ | ✓ | ≥ 0 | Tồn đếm thực tế; null = chưa đếm (chỉ khi PHIEU_TAM / DA_HUY) — DMC-01. |
| `chiTiet[].chenhLech` | Decimal128 | ✓ | ✓ |  | = tonThucTe − tonHeThong; null khi chưa đếm. |
| `chiTiet[].giaVonDonVi` | int (VND) | ✓ |  | ≥ 0 | Giá vốn / đơn vị cơ bản. |
| `chiTiet[].giaTriChenhLech` | int | ✓ | ✓ |  | = round(chenhLech × giaVonDonVi); null khi chưa đếm. |
| `chiTiet[].maLoHangThua` | string | ✓ | ✓ | `^LH\d{6}_\d{4}$` | Lô mới nhận phần đếm vượt số đã nhập của lô (= tonThucTe − soLuongNhap), tạo bằng phiếu nhập maPhieuNhapThua khi cân bằng; null nếu không vượt (DMC-02). |
| `tongChenhLechTang` | Decimal128 | ✓ |  | ≥ 0 | Σ chênh lệch dương. |
| `tongChenhLechGiam` | Decimal128 | ✓ |  | ≥ 0 | Σ |chênh lệch âm|. |
| `tongGiaTriChenhLech` | int | ✓ |  |  | Σ giaTriChenhLech. |
| `maPhieuNhapThua` | string | ✓ | ✓ | `^PN\d{6}$` | Phiếu nhập loại KIEM_KE_THUA sinh khi cân bằng (null nếu không có dòng đếm vượt số đã nhập của lô). |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày kiểm. |
| `thoiDiemCanBang` | Date | ✓ | ✓ |  | Thời điểm cân bằng. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm tạo. |

**Index:** 🔑 `{maPhieuKiemKho: 1}` · `{ngayNghiepVu: 1}`

#### `Phieu_xuat_huy`

Xuất hủy theo lô kèm lý do — dữ liệu waste để đo hiệu quả AI-03/AI-04.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maPhieuXuatHuy` | string | ✓ |  | `^XH\d{6}$` | Mã phiếu. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `lyDo` | string | ✓ |  | ∈ {HET_HAN, HONG, MAT, KHAC} | Lý do. |
| `trangThai` | string | ✓ |  | ∈ {PHIEU_TAM, HOAN_THANH, DA_HUY} | Trạng thái. |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng hủy. |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Lô. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng hủy (đơn vị cơ bản). |
| `chiTiet[].giaVonDonVi` | int (VND) | ✓ |  | ≥ 0 | Giá vốn / đơn vị cơ bản. |
| `chiTiet[].giaTri` | int | ✓ |  | ≥ 0 | = round(soLuongQuyDoi × giaVonDonVi). |
| `tongGiaTri` | int | ✓ |  | ≥ 0 | Σ giaTri. |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày hủy. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm tạo. |

**Index:** 🔑 `{maPhieuXuatHuy: 1}` · `{ngayNghiepVu: 1, lyDo: 1}`


### Nhóm Mua hàng

#### `Dat_hang_nhap`

Đơn đặt hàng nhà cung cấp (PO). Có thể tạo nháp từ đề xuất AI-04 sau khi duyệt.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maDatHangNhap` | string | ✓ |  | `^DHN\d{6}$` | Mã đơn. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maNhaCungCap` | string | ✓ |  | `^NCC\d{3}$` | NCC. |
| `trangThai` | string | ✓ |  | ∈ {NHAP, DA_GUI, NHAN_MOT_PHAN, HOAN_THANH, DA_HUY} | Trạng thái. |
| `nguonDeXuat` | string | ✓ |  | ∈ {THU_CONG, AI-04} | Nguồn tạo. |
| `maDeXuatAI` | string | ✓ | ✓ |  | Khóa bản ghi đề xuất AI. |
| `ngayDatHang` | Date | ✓ |  |  | Thời điểm đặt. |
| `ngayDuKienGiao` | string (YYYY-MM-DD) | ✓ | ✓ |  | Ngày dự kiến giao. |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng đặt. |
| `chiTiet[].dong` | int | ✓ |  | ≥ 1 | Số thứ tự dòng (bắt đầu từ 1). |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi). |
| `chiTiet[].heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản). |
| `chiTiet[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | = soLuong × heSoQuyDoi (đơn vị cơ bản). |
| `chiTiet[].donGiaDuKien` | int (VND) | ✓ |  | ≥ 0 | Đơn giá dự kiến / đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoiDaNhan` | Decimal128 | ✓ |  | ≥ 0 | Đã nhận (đơn vị cơ bản). |
| `tongTienDuKien` | int | ✓ |  | ≥ 0 | Σ soLuong × donGiaDuKien. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm tạo. |

**Index:** 🔑 `{maDatHangNhap: 1}` · `{maNhaCungCap: 1, trangThai: 1}`

#### `Phieu_nhap`

Phiếu nhập hàng (tạo lô, tăng tồn, cập nhật giá vốn). TON_DAU_KY = tồn đầu kỳ khi khởi tạo; KIEM_KE_THUA = hàng kiểm kho đếm thừa (DMC-02). Phiếu đã hoàn thành không hủy được — điều chỉnh bằng Trả hàng nhập (DMC-16).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maPhieuNhap` | string | ✓ |  | `^PN\d{6}$` | Mã phiếu. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `loaiPhieu` | string | ✓ |  | ∈ {NHAP_MUA, TON_DAU_KY, KIEM_KE_THUA} | NHAP_MUA (mua của NCC) · TON_DAU_KY (tồn đầu kỳ khi khởi tạo) · KIEM_KE_THUA (sinh tự động khi cân bằng kho cho phần đếm vượt số đã nhập của lô: lô mới cùng NSX/HSD lô được đếm, giá nhập = giá vốn bình quân lúc cân bằng, không NCC, không tiền/công nợ). |
| `maNhaCungCap` | string | ✓ | ✓ | `^NCC\d{3}$` | NCC (null với KIEM_KE_THUA). |
| `maPhieuKiemKho` | string | ✓ | ✓ | `^KK\d{6}$` | Phiếu kiểm kho sinh ra phiếu này (chỉ KIEM_KE_THUA, còn lại null). |
| `maDatHangNhap` | string | ✓ | ✓ | `^DHN\d{6}$` | Đơn đặt hàng liên quan. |
| `trangThai` | string | ✓ |  | ∈ {PHIEU_TAM, HOAN_THANH, DA_HUY} | Trạng thái. DA_HUY chỉ từ PHIEU_TAM (phiếu hoàn thành không hủy — DMC-16). |
| `thoiDiemNhap` | Date | ✓ |  |  | Thời điểm nhập kho. |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ. |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng nhập (mỗi dòng tạo/cộng 1 lô). |
| `chiTiet[].dong` | int | ✓ |  | ≥ 1 | Số thứ tự dòng (bắt đầu từ 1). |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi). |
| `chiTiet[].heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản). |
| `chiTiet[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | = soLuong × heSoQuyDoi (đơn vị cơ bản). |
| `chiTiet[].donGia` | int (VND) | ✓ |  | ≥ 0 | Đơn giá / đơn vị giao dịch. |
| `chiTiet[].giamGia` | int (VND) | ✓ |  | ≥ 0 | Giảm giá trên dòng. |
| `chiTiet[].thanhTien` | int | ✓ |  | ≥ 0 | = round(soLuong × donGia) − giamGia. |
| `chiTiet[].maLoHang` | string | ✓ | ✓ | `^LH\d{6}_\d{4}$` | Lô được tạo khi hoàn thành; null khi PHIEU_TAM / DA_HUY (lô chỉ cấp mã lúc nhập kho, phiếu tạm bị hủy không 'đốt' mã lô — DMC-10). |
| `chiTiet[].ngaySanXuat` | string (YYYY-MM-DD) | ✓ | ✓ |  | NSX. |
| `chiTiet[].hanSuDung` | string (YYYY-MM-DD) | ✓ | ✓ |  | HSD. |
| `chiTiet[].soLoNhaSanXuat` | string | ✓ | ✓ |  | Số lô NSX. |
| `tongTienHang` | int | ✓ |  | ≥ 0 | Σ thanhTien. |
| `giamGiaPhieu` | int (VND) | ✓ |  | ≥ 0 | Giảm giá cả phiếu. |
| `chiPhiNhap` | int (VND) | ✓ |  | ≥ 0 | Chi phí nhập (vận chuyển...) phân bổ vào giá vốn. |
| `tongCong` | int | ✓ |  | ≥ 0 | = tongTienHang − giamGiaPhieu + chiPhiNhap. |
| `daTra` | int | ✓ |  | ≥ 0 | Đã trả NCC (NHAP_MUA: daTra + conNo = tongCong; TON_DAU_KY, KIEM_KE_THUA: 0). |
| `conNo` | int | ✓ |  | ≥ 0 | Còn nợ NCC. |
| `ghiNhanCongNo` | bool | ✓ |  |  | false với TON_DAU_KY và KIEM_KE_THUA (không phát sinh công nợ, sổ quỹ). |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm tạo. |
| `thoiDiemHuy` | Date | ✓ | ✓ |  | Thời điểm hủy phiếu tạm. |
| `lyDoHuy` | string | ✓ | ✓ |  | Lý do hủy. |

**Index:** 🔑 `{maPhieuNhap: 1}` · `{maNhaCungCap: 1, ngayNghiepVu: -1}` · `{chiTiet.maLoHang: 1}`

#### `Tra_hang_nhap`

Trả hàng cho nhà cung cấp (theo lô).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maTraHangNhap` | string | ✓ |  | `^THN\d{6}$` | Mã phiếu. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maNhaCungCap` | string | ✓ |  | `^NCC\d{3}$` | NCC. |
| `maPhieuNhapGoc` | string | ✓ | ✓ | `^PN\d{6}$` | Phiếu nhập gốc. |
| `trangThai` | string | ✓ |  | ∈ {HOAN_THANH, DA_HUY} | Trạng thái. |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng trả. |
| `chiTiet[].dong` | int | ✓ |  | ≥ 1 | Số thứ tự dòng (bắt đầu từ 1). |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi). |
| `chiTiet[].heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản). |
| `chiTiet[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | = soLuong × heSoQuyDoi (đơn vị cơ bản). |
| `chiTiet[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Lô trả. |
| `chiTiet[].donGiaTra` | int (VND) | ✓ |  | ≥ 0 | Đơn giá trả / đơn vị giao dịch. |
| `chiTiet[].thanhTien` | int | ✓ |  | ≥ 0 | = round(soLuong × donGiaTra). |
| `tongTien` | int | ✓ |  | ≥ 0 | Σ thanhTien. |
| `nccDaHoanTien` | int (VND) | ✓ |  | ≥ 0 | NCC đã hoàn tiền. |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm trả. |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |

**Index:** 🔑 `{maTraHangNhap: 1}`


### Nhóm Bán hàng

#### `Ca_lam_viec`

Ca thu ngân: mở ca → bán → kết ca (đối chiếu tiền mặt).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maCa` | string | ✓ |  | `^CA\d{6}$` | Mã ca. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maNguoiDung` | string | ✓ |  | `^ND\d{3}$` | Thu ngân. |
| `thoiDiemMo` | Date | ✓ |  |  | Mở ca. |
| `thoiDiemDong` | Date | ✓ | ✓ |  | Kết ca. |
| `tienDauCa` | int (VND) | ✓ |  | ≥ 0 | Tiền mặt đầu ca. |
| `tienMatThuTrongCa` | int (VND) | ✓ |  | ≥ 0 | Tiền mặt thu (projection từ So_quy). |
| `tienMatChiTrongCa` | int (VND) | ✓ |  | ≥ 0 | Tiền mặt chi (projection từ So_quy). |
| `tienCuoiCaDuKien` | int | ✓ | ✓ | ≥ 0 | = đầu ca + thu − chi. |
| `tienCuoiCaThucTe` | int (VND) | ✓ | ✓ | ≥ 0 | Tiền đếm thực tế. |
| `chenhLech` | int | ✓ | ✓ |  | = thực tế − dự kiến. |
| `trangThai` | string | ✓ |  | ∈ {DANG_MO, DA_DONG} | Trạng thái. |
| `nguoiDuyet` | string | ✓ | ✓ | `^ND\d{3}$` | Người duyệt chênh lệch. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |

**Index:** 🔑 `{maCa: 1}` · 🔑 `{maNguoiDung: 1}` (partial)

#### `Hoa_don`

Hóa đơn bán (header + dòng nhúng). Ghi cùng transaction với The_kho, Lo_hang, Ton_kho, So_quy.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maHoaDon` | string | ✓ |  | `^HD\d{6}$` | Mã hóa đơn. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maCa` | string | ✓ | ✓ | `^CA\d{6}$` | Ca làm việc. |
| `kenhBan` | string | ✓ |  | ∈ {TAI_QUAY, DAT_HANG, ONLINE} | Kênh bán. |
| `maKhachHang` | string | ✓ | ✓ | `^KH\d{6}$` | Khách hàng; null = khách lẻ. |
| `maNguoiBan` | string | ✓ |  | `^ND\d{3}$` | Nhân viên bán. |
| `thoiDiemBan` | Date | ✓ |  |  | Thời điểm thanh toán (UTC). |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ (giờ VN). |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng hàng. |
| `chiTiet[].dong` | int | ✓ |  | ≥ 1 | Số thứ tự dòng (bắt đầu từ 1). |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi). |
| `chiTiet[].heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản). |
| `chiTiet[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | = soLuong × heSoQuyDoi (đơn vị cơ bản). |
| `chiTiet[].tenSanPham` | string | ✓ |  |  | Tên tại thời điểm bán (snapshot). |
| `chiTiet[].donGia` | int (VND) | ✓ |  | ≥ 0 | Đơn giá niêm yết / đơn vị giao dịch. |
| `chiTiet[].giamGiaDong` | int | ✓ |  | ≥ 0 | Giảm thủ công trên dòng. |
| `chiTiet[].khuyenMai` | array<object> | ✓ |  |  | KM áp dụng trên dòng. |
| `chiTiet[].khuyenMai[].maKhuyenMai` | string | ✓ |  | `^KM_CH\d{3}_\d{3}$` | Mã KM. |
| `chiTiet[].khuyenMai[].soTienGiam` | int (VND) | ✓ |  | ≥ 1 | Số tiền giảm của KM trên dòng. |
| `chiTiet[].laHangTang` | bool | ✓ |  |  | Dòng quà tặng của KM tặng hàng (MUA_HANG_TANG_HANG) — báo cáo và AI-05 đọc thẳng, không suy luận (DMC-11). |
| `chiTiet[].giamGiaHoaDonPhanBo` | int (VND) | ✓ |  | ≥ 0 | Phần giảm giá hóa đơn phân bổ xuống dòng (theo tỷ lệ thành tiền). |
| `chiTiet[].thanhTien` | int | ✓ |  | ≥ 0 | = round(soLuong × donGia) − giamGiaDong − Σ khuyenMai.soTienGiam. |
| `chiTiet[].giaVonDonVi` | int (VND) | ✓ |  | ≥ 0 | Giá vốn bình quân / đơn vị cơ bản tại thời điểm bán (combo: Σ giá vốn thành phần × định mức). |
| `chiTiet[].lo` | array<object> | ✓ |  | ≥ 0 phần tử | Phân bổ số lượng theo lô (FEFO). Tổng soLuongQuyDoi = soLuongQuyDoi của dòng. Rỗng ⇔ dòng combo (lô nằm ở thanhPhan[].lo — DMC-27). |
| `chiTiet[].lo[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Mã lô. |
| `chiTiet[].lo[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị cơ bản. |
| `chiTiet[].thanhPhan` | array<object> |  |  | ≥ 1 phần tử | Dòng combo (DMC-27): thành phần đã xuất kho theo lô + giá vốn + doanh thu phân bổ theo tỷ lệ giá bán lẻ (cho AI / báo cáo theo mặt hàng). Vắng với dòng thường. |
| `chiTiet[].thanhPhan[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã hàng thành phần. |
| `chiTiet[].thanhPhan[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng thành phần (đơn vị cơ bản) = SL combo × định mức. |
| `chiTiet[].thanhPhan[].dinhMuc` | Decimal128 | ✓ |  | > 0 | Số lượng thành phần trong 1 combo lúc bán (đơn vị cơ bản) — trả k combo = k × định mức. |
| `chiTiet[].thanhPhan[].giaVonDonVi` | int (VND) | ✓ |  | ≥ 0 | Giá vốn bình quân / đơn vị cơ bản của thành phần lúc bán. |
| `chiTiet[].thanhPhan[].doanhThuPhanBo` | int (VND) | ✓ |  | ≥ 0 | Phần doanh thu thực thu của dòng (thành tiền − giảm giá hóa đơn phân bổ) chia cho thành phần. |
| `chiTiet[].thanhPhan[].lo` | array<object> | ✓ |  | ≥ 1 phần tử | Phân bổ số lượng theo lô (FEFO). Tổng soLuongQuyDoi = soLuongQuyDoi của dòng. |
| `chiTiet[].thanhPhan[].lo[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Mã lô. |
| `chiTiet[].thanhPhan[].lo[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị cơ bản. |
| `tongTienHang` | int | ✓ |  | ≥ 0 | Σ thanhTien các dòng. |
| `giamGiaHoaDon` | int | ✓ |  | ≥ 0 | Giảm thủ công cả hóa đơn. |
| `khuyenMaiHoaDon` | array<object> | ✓ |  |  | KM cấp hóa đơn. |
| `khuyenMaiHoaDon[].maKhuyenMai` | string | ✓ |  | `^KM_CH\d{3}_\d{3}$` | Mã KM. |
| `khuyenMaiHoaDon[].soTienGiam` | int (VND) | ✓ |  | ≥ 1 | Số tiền giảm. |
| `tongThanhToan` | int | ✓ |  | ≥ 0 | = tongTienHang − giamGiaHoaDon − Σ khuyenMaiHoaDon. |
| `thanhToan` | array<object> | ✓ |  |  | Các khoản thanh toán (Σ soTien = tongThanhToan − ghiNo − tienCocTru). |
| `thanhToan[].phuongThuc` | string | ✓ |  | ∈ {TIEN_MAT, CHUYEN_KHOAN, THE, VI_DIEN_TU} | Phương thức. |
| `thanhToan[].soTien` | int (VND) | ✓ |  | ≥ 1 | Số tiền. |
| `thanhToan[].maGiaoDich` | string | ✓ | ✓ |  | Mã giao dịch ngân hàng/ví. |
| `ghiNo` | int | ✓ |  | ≥ 0 | Phần khách nợ (cộng vào Khach_hang.congNo). |
| `tienKhachDua` | int (VND) | ✓ | ✓ | ≥ 0 | Tiền mặt khách đưa. |
| `tienThua` | int (VND) | ✓ | ✓ | ≥ 0 | Tiền thối lại. |
| `diemCong` | int | ✓ |  | ≥ 0 | Điểm tích lũy được cộng. |
| `trangThai` | string | ✓ |  | ∈ {HOAN_THANH, DA_HUY} | Trạng thái. |
| `lyDoHuy` | string | ✓ | ✓ |  | Lý do hủy. |
| `banOffline` | bool | ✓ |  |  | Tạo khi POS mất mạng, đồng bộ sau. |
| `maDatHang` | string |  | ✓ | `^DH\d{6}$` | Đơn đặt hàng được lấy bằng hóa đơn này (kenhBan DAT_HANG — DMC-26). Thiếu / null = bán thường. |
| `tienCocTru` | int (VND) |  |  | ≥ 0 | Tiền cọc của đơn đặt đã thu trước (phiếu thu COC_DAT_HANG), trừ vào hóa đơn — DMC-26. Thiếu = 0. |
| `thoiGianBanGiay` | int |  | ✓ | ≥ 0; ≤ 86400 | Số giây từ lúc POS thêm món đầu tiên tới lúc thanh toán (DMC-25 — đo chạy thử). Thiếu / null = không đo (hóa đơn cũ, hóa đơn tạo qua API). |
| `idempotencyKey` | string | ✓ |  | dài 8–∞ | UUID do POS sinh (chống ghi trùng khi đồng bộ lại). |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm ghi vào hệ thống. |

**Index:** 🔑 `{maHoaDon: 1}` · 🔑 `{idempotencyKey: 1}` · `{ngayNghiepVu: 1, trangThai: 1}` · `{chiTiet.maSKU: 1, ngayNghiepVu: 1}` · `{maKhachHang: 1, thoiDiemBan: -1}` · `{maCa: 1}`

#### `Tra_hang`

Khách trả hàng (theo hóa đơn gốc). Hoàn theo giá thực trả; nhập lại đúng lô.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maTraHang` | string | ✓ |  | `^TH\d{6}$` | Mã phiếu trả. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maHoaDonGoc` | string | ✓ | ✓ | `^HD\d{6}$` | Hóa đơn gốc; null = trả không hóa đơn. |
| `maKhachHang` | string | ✓ | ✓ | `^KH\d{6}$` | Khách hàng. |
| `maCa` | string | ✓ | ✓ | `^CA\d{6}$` | Ca. |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng trả. |
| `chiTiet[].dong` | int | ✓ |  | ≥ 1 | Số thứ tự dòng (bắt đầu từ 1). |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi). |
| `chiTiet[].heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản). |
| `chiTiet[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | = soLuong × heSoQuyDoi (đơn vị cơ bản). |
| `chiTiet[].dongHoaDonGoc` | int | ✓ | ✓ | ≥ 1 | Dòng tương ứng trên hóa đơn gốc. |
| `chiTiet[].donGiaHoan` | int (VND) | ✓ |  | ≥ 0 | Đơn giá hoàn / đơn vị giao dịch — chỉ để hiển thị (= round(thanhTienHoan / soLuong)). |
| `chiTiet[].thanhTienHoan` | int (VND) | ✓ |  | ≥ 0 | Tiền hoàn của dòng = phân bổ theo tỷ lệ số tiền khách thực trả của dòng gốc (sau KM và giảm giá hóa đơn phân bổ): round(thựcTrả × SL trả / SL mua); lần trả hết phần còn lại hoàn đúng phần dư để Σ các lần hoàn = số khách đã trả (DMC-06). |
| `chiTiet[].nhapLaiKho` | bool | ✓ |  |  | false = hàng hỏng, chuyển xuất hủy. |
| `chiTiet[].lo` | array<object> | ✓ |  | ≥ 0 phần tử | Phân bổ số lượng theo lô (FEFO). Tổng soLuongQuyDoi = soLuongQuyDoi của dòng. Rỗng ⇔ dòng combo (lô nằm ở thanhPhan[].lo — DMC-27). |
| `chiTiet[].lo[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Mã lô. |
| `chiTiet[].lo[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị cơ bản. |
| `chiTiet[].thanhPhan` | array<object> |  |  | ≥ 1 phần tử | Trả dòng combo (DMC-27): thành phần trả về đúng lô đã bán. |
| `chiTiet[].thanhPhan[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã hàng thành phần. |
| `chiTiet[].thanhPhan[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng thành phần (đơn vị cơ bản) = SL combo × định mức. |
| `chiTiet[].thanhPhan[].lo` | array<object> | ✓ |  | ≥ 1 phần tử | Phân bổ số lượng theo lô (FEFO). Tổng soLuongQuyDoi = soLuongQuyDoi của dòng. |
| `chiTiet[].thanhPhan[].lo[].maLoHang` | string | ✓ |  | `^LH\d{6}_\d{4}$` | Mã lô. |
| `chiTiet[].thanhPhan[].lo[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị cơ bản. |
| `tongTienHoan` | int | ✓ |  | ≥ 0 | Σ thanhTienHoan. |
| `phiTraHang` | int | ✓ |  | ≥ 0 | Phí trả hàng. |
| `phuongThucHoan` | string | ✓ |  | ∈ {TIEN_MAT, CHUYEN_KHOAN, THE, VI_DIEN_TU} | Phương thức hoàn. |
| `trangThai` | string | ✓ |  | ∈ {HOAN_THANH, DA_HUY} | Trạng thái. |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm trả. |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ. |
| `idempotencyKey` | string | ✓ |  | dài 8–∞ | Chống ghi trùng. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |

**Index:** 🔑 `{maTraHang: 1}` · 🔑 `{idempotencyKey: 1}` · `{maHoaDonGoc: 1}`

#### `Dat_hang`

Đơn đặt hàng của khách (giữ chỗ → soLuongDaGiuCho). DMC-26 (19/11/2026): tạo = DA_XAC_NHAN (giữ hàng theo mặt hàng, giá chốt lúc đặt); lấy hàng ở POS → hóa đơn kenhBan DAT_HANG trừ tiền cọc → HOAN_THANH; hủy → DA_HUY (hoàn hoặc giữ cọc). PHIEU_TAM / DANG_GIAO chưa dùng (chủ dự án chốt: khách tự đến lấy).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maDatHang` | string | ✓ |  | `^DH\d{6}$` | Mã đơn. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `maKhachHang` | string | ✓ | ✓ | `^KH\d{6}$` | Khách hàng. |
| `trangThai` | string | ✓ |  | ∈ {PHIEU_TAM, DA_XAC_NHAN, DANG_GIAO, HOAN_THANH, DA_HUY} | Trạng thái. |
| `idempotencyKey` | string | ✓ |  | dài 8–∞ | UUID do giao diện sinh (bấm lưu hai lần không tạo hai đơn / thu cọc hai lần — DMC-26). |
| `chiTiet` | array<object> | ✓ |  | ≥ 1 phần tử | Dòng đặt. |
| `chiTiet[].dong` | int | ✓ |  | ≥ 1 | Số thứ tự dòng (bắt đầu từ 1). |
| `chiTiet[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã sản phẩm. |
| `chiTiet[].maDonVi` | string | ✓ |  | `^[A-Z_]{1,10}$` | Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi). |
| `chiTiet[].heSoQuyDoi` | Decimal128 | ✓ |  | > 0 | Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản). |
| `chiTiet[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng theo đơn vị giao dịch. |
| `chiTiet[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | = soLuong × heSoQuyDoi (đơn vị cơ bản). |
| `chiTiet[].donGia` | int (VND) | ✓ |  | ≥ 0 | Đơn giá. |
| `chiTiet[].giamGiaDong` | int | ✓ |  | ≥ 0 | Giảm trên dòng. |
| `chiTiet[].thanhTien` | int (VND) | ✓ |  | ≥ 0 | Thành tiền. |
| `chiTiet[].thanhPhan` | array<object> |  |  | ≥ 1 phần tử | Đặt combo (DMC-27): thành phần đang giữ chỗ (chụp lúc đặt). |
| `chiTiet[].thanhPhan[].maSKU` | string | ✓ |  | `^SP\d{6}$` | Mã hàng thành phần. |
| `chiTiet[].thanhPhan[].soLuongQuyDoi` | Decimal128 | ✓ |  | > 0 | Số lượng thành phần (đơn vị cơ bản) = SL combo × định mức. |
| `tongTien` | int (VND) | ✓ |  | ≥ 0 | Tổng tiền. |
| `tienCoc` | int (VND) | ✓ |  | ≥ 0 | Tiền cọc. |
| `phuongThucCoc` | string | ✓ | ✓ | ∈ {TIEN_MAT, CHUYEN_KHOAN, THE, VI_DIEN_TU} | Phương thức nhận cọc (null khi không cọc) — hoàn cọc bằng đúng phương thức này (DMC-26). |
| `ngayHenGiao` | Date | ✓ | ✓ |  | Hẹn giao. |
| `maHoaDon` | string | ✓ | ✓ | `^HD\d{6}$` | Hóa đơn khi hoàn thành. |
| `thoiDiemHoanThanh` | Date | ✓ | ✓ |  | Lúc khách lấy hàng (hóa đơn) — DMC-26. |
| `lyDoHuy` | string | ✓ | ✓ |  | Lý do hủy (DMC-26). |
| `xuLyCoc` | string | ✓ | ✓ | ∈ {HOAN_COC, GIU_COC} | Khi hủy: HOAN_COC (phiếu chi trả khách) / GIU_COC (quản lý, có lý do) — DMC-26. |
| `nguoiHuy` | string | ✓ | ✓ | `^ND\d{3}$` | Người hủy (DMC-26). |
| `thoiDiemHuy` | Date | ✓ | ✓ |  | Thời điểm hủy (DMC-26). |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |
| `thoiDiemTao` | Date | ✓ |  |  | Thời điểm tạo. |

**Index:** 🔑 `{maDatHang: 1}` · 🔑 `{idempotencyKey: 1}` · `{trangThai: 1, ngayHenGiao: 1}` · `{maKhachHang: 1, thoiDiemTao: -1}` · `{maHoaDon: 1}`

#### `Khuyen_mai`

Chương trình khuyến mại (quy tắc có cấu trúc, máy tính được).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maKhuyenMai` | string | ✓ |  | `^KM_CH\d{3}_\d{3}$` | Mã KM. |
| `tenKhuyenMai` | string | ✓ |  | dài 3–150 | Tên. |
| `moTa` | string | ✓ | ✓ |  | Mô tả (sinh từ quy tắc). |
| `hinhThuc` | string | ✓ |  | ∈ {GIAM_GIA_HANG, GIAM_GIA_HOA_DON, MUA_HANG_TANG_HANG, GIA_THEO_SO_LUONG, TANG_DIEM} | Hình thức. |
| `apDungCho` | object | ✓ |  |  | Phạm vi hàng hóa. |
| `apDungCho.loai` | string | ✓ |  | ∈ {TAT_CA, DANH_MUC, SAN_PHAM} | Loại phạm vi. |
| `apDungCho.maDanhMuc` | array<string> | ✓ |  | không trùng | Nhóm hàng áp dụng. |
| `apDungCho.baoGomDanhMucCon` | bool | ✓ |  |  | Áp dụng cả nhóm con. |
| `apDungCho.maDanhMucLoaiTru` | array<string> | ✓ |  | không trùng | Nhóm hàng loại trừ. |
| `apDungCho.maSKU` | array<string> | ✓ |  | không trùng | SKU áp dụng. |
| `dieuKien` | object | ✓ |  |  | Điều kiện kích hoạt. |
| `dieuKien.soLuongToiThieuMoiDong` | Decimal128 | ✓ | ✓ | ≥ 0 | SL tối thiểu. Với MUA_HANG_TANG_HANG: X tính theo SKU (cộng mọi dòng cùng SKU, quy về đơn vị cơ bản), số lần tặng = ⌊SL mua / X⌋ — nhân bội (DMC-11). |
| `dieuKien.giaTriDonToiThieu` | int (VND) | ✓ | ✓ | ≥ 0 | Giá trị hóa đơn tối thiểu. |
| `uuDai` | object | ✓ |  |  | Ưu đãi. |
| `uuDai.phanTramGiam` | Decimal128 | ✓ | ✓ | > 0; ≤ 100 | % giảm (0–100). |
| `uuDai.soTienGiam` | int (VND) | ✓ | ✓ | ≥ 1 | Số tiền giảm cố định. |
| `uuDai.giamToiDaMoiDong` | int | ✓ | ✓ | ≥ 1 | Trần giảm mỗi dòng. |
| `uuDai.giamToiDaHoaDon` | int | ✓ | ✓ | ≥ 1 | Trần giảm cả hóa đơn. |
| `uuDai.hangTang` | array<object> | ✓ | ✓ |  | Hàng tặng (MUA_HANG_TANG_HANG). |
| `uuDai.hangTang[].maSKU` | string | ✓ |  | `^SP\d{6}$` | SKU tặng. |
| `uuDai.hangTang[].soLuong` | Decimal128 | ✓ |  | > 0 | Số lượng tặng. |
| `uuDai.giaTheoSoLuong` | array<object> | ✓ | ✓ |  | Bậc giá (GIA_THEO_SO_LUONG). |
| `uuDai.giaTheoSoLuong[].tuSoLuong` | Decimal128 | ✓ |  | > 0 | Từ số lượng. |
| `uuDai.giaTheoSoLuong[].donGia` | int (VND) | ✓ |  | ≥ 100; bội 100 | Đơn giá áp dụng. |
| `uuDai.soDiemTang` | int | ✓ | ✓ | ≥ 1 | Điểm tặng (TANG_DIEM). |
| `hieuLucTu` | Date | ✓ |  |  | Bắt đầu (00:00 giờ VN của ngày bắt đầu). |
| `hieuLucDen` | Date | ✓ |  |  | Kết thúc (23:59:59.999 giờ VN của ngày kết thúc). |
| `lichApDung` | object | ✓ |  |  | Lịch chi tiết. |
| `lichApDung.thuTrongTuan` | array<int> | ✓ | ✓ | không trùng | Thứ áp dụng (1 = Thứ Hai … 7 = CN); null = mọi ngày. |
| `lichApDung.khungGio` | array<object> | ✓ | ✓ |  | Khung giờ (giờ VN); null = cả ngày. |
| `lichApDung.khungGio[].tu` | string | ✓ |  | `^([01]\d|2[0-3]):[0-5]\d$` | Từ HH:mm. |
| `lichApDung.khungGio[].den` | string | ✓ |  | `^([01]\d|2[0-3]):[0-5]\d$` | Đến HH:mm. |
| `nhomKhachHangApDung` | array<string> | ✓ | ✓ |  | Nhóm KH; null = mọi khách. |
| `choPhepCongDon` | bool | ✓ |  |  | Cho phép cộng dồn với KM khác. |
| `uuTien` | int | ✓ |  | ≥ 0 | Ưu tiên (số lớn hơn xét trước). |
| `gioiHanLuotMoiKhach` | int | ✓ | ✓ | ≥ 1 | Số lượt mỗi khách. |
| `tongLuotToiDa` | int | ✓ | ✓ | ≥ 1 | Tổng lượt. |
| `soLuotDaDung` | int | ✓ |  | ≥ 0 | Số lượt đã dùng (projection). |
| `maLoHangApDung` | array<string> | ✓ |  | không trùng | Chỉ áp dụng cho các lô này (giảm giá cận hạn AI-03). |
| `nguonDeXuat` | string | ✓ |  | ∈ {THU_CONG, AI-03} | Nguồn tạo. |
| `maDeXuatAI` | string | ✓ | ✓ |  | Khóa đề xuất AI. |
| `trangThai` | string | ✓ |  | ∈ {NHAP, KICH_HOAT, TAM_DUNG, KET_THUC} | NHAP / KICH_HOAT / TAM_DUNG / KET_THUC. |
| `loaiDuLieu` | string | ✓ |  | ∈ {MO_PHONG, THAT, NHAP_KIOTVIET} | Nguồn gốc dữ liệu: MO_PHONG (demo), THAT (vận hành), NHAP_KIOTVIET (chuyển đổi). |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |
| `ngayTao` | Date | ✓ |  |  | Thời điểm tạo (UTC). |
| `ngayCapNhat` | Date | ✓ |  |  | Thời điểm cập nhật gần nhất (UTC). |

**Index:** 🔑 `{maKhuyenMai: 1}` · `{trangThai: 1, hieuLucTu: 1, hieuLucDen: 1}`


### Nhóm Tài chính

#### `So_quy`

Sổ quỹ: phiếu thu/chi (tiền mặt & ngân hàng). Tự sinh từ chứng từ hoặc nhập tay.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `maPhieu` | string | ✓ |  | `^(PT|PC)\d{6}$` | PT = thu, PC = chi. |
| `maCuaHang` | string | ✓ |  | `^CH\d{3}$` | Cửa hàng. |
| `loaiPhieu` | string | ✓ |  | ∈ {THU, CHI} | Thu/chi. |
| `nhomThuChi` | string | ✓ |  | ∈ {BAN_HANG, THU_NO_KHACH, THU_KHAC, TRA_HANG_KHACH, NHAP_HANG, TRA_NO_NCC, NCC_HOAN_TIEN, CHI_PHI_VAN_HANH, CHI_KHAC, CHENH_LECH_KET_CA, COC_DAT_HANG} | Nhóm. CHENH_LECH_KET_CA = tiền mặt thừa (THU) / thiếu (CHI) khi kết ca, maChungTuLienQuan = mã ca (DMC-12). COC_DAT_HANG = nhận cọc (THU) / hoàn cọc (CHI) của đơn đặt, maChungTuLienQuan = mã đơn DH (DMC-26). |
| `phuongThuc` | string | ✓ |  | ∈ {TIEN_MAT, CHUYEN_KHOAN, THE, VI_DIEN_TU} | Phương thức. |
| `soTien` | int (VND) | ✓ |  | ≥ 1 | Số tiền (> 0). |
| `maChungTuLienQuan` | string | ✓ | ✓ | `^(HD|PN|TH|DH|DHN|THN|KK|XH|PT|PC|CA)\d{6}$` | Chứng từ gốc. |
| `doiTac` | object | ✓ | ✓ |  | Đối tác. |
| `doiTac.loai` | string | ✓ |  | ∈ {KHACH_HANG, NHA_CUNG_CAP, NHAN_VIEN, KHAC} | Loại. |
| `doiTac.ma` | string | ✓ | ✓ |  | Mã đối tác. |
| `doiTac.ten` | string | ✓ | ✓ |  | Tên. |
| `maCa` | string | ✓ | ✓ | `^CA\d{6}$` | Ca. |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm. |
| `ngayNghiepVu` | string (YYYY-MM-DD) | ✓ |  |  | Ngày nghiệp vụ. |
| `hachToanKetQuaKinhDoanh` | bool | ✓ |  |  | Tính vào báo cáo kết quả kinh doanh. |
| `trangThai` | string | ✓ |  | ∈ {HOAN_THANH, DA_HUY} | Trạng thái. |
| `ghiChu` | string | ✓ | ✓ |  | Ghi chú tự do. |
| `nguoiTao` | string | ✓ |  | `^ND\d{3}$` | Mã người dùng tạo chứng từ. |

**Index:** 🔑 `{maPhieu: 1}` · `{ngayNghiepVu: 1, loaiPhieu: 1}` · `{maChungTuLienQuan: 1}`


### Nhóm AI

#### `AI_phan_hoi`

Phản hồi của người duyệt với đề xuất AI (backend ghi; AI chỉ đọc).

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `moduleId` | string | ✓ |  | ∈ {AI-01, AI-02, AI-03, AI-04, AI-05} | Module AI. |
| `maBanGhi` | string | ✓ |  |  | Khóa bản ghi của envelope tại generatedAt đó, giữ nguyên như AI xuất (AI-02/AI-04: mã SKU của envelope; AI-03: batchId). Envelope hiện còn mã cũ SP_xxx; khi AI đọc DB rsmart thì là mã mới (DMC-17). Duyệt nhiều dòng một lần → mỗi dòng một bản ghi, cùng maChungTuTao. |
| `generatedAt` | Date | ✓ |  |  | generatedAt của envelope. |
| `modelVersion` | string | ✓ |  |  | modelVersion của envelope. |
| `hanhDong` | string | ✓ |  | ∈ {DUYET, SUA, TU_CHOI} | Quyết định. |
| `giaTriDeXuat` | object | ✓ |  |  | Giá trị AI đề xuất. |
| `giaTriCuoi` | object | ✓ | ✓ |  | Giá trị sau khi người dùng sửa. |
| `lyDo` | string | ✓ | ✓ |  | Lý do sửa/từ chối. |
| `maChungTuTao` | string | ✓ | ✓ |  | Chứng từ được tạo (DHN/KM...). |
| `maNguoiDung` | string | ✓ |  | `^ND\d{3}$` | Người duyệt. |
| `thoiDiem` | Date | ✓ |  |  | Thời điểm. |

**Index:** `{moduleId: 1, maBanGhi: 1, generatedAt: -1}`

#### `AI_ket_qua`

Kết quả lớp AI chạy ở máy khác (máy tại cửa hàng) để máy chủ không có ổ đĩa (Render) đọc — DMC-31. Lớp AI (Python) vẫn CHỈ ĐỌC DB và ghi file envelope (INV-01/02); công cụ backend `npm run ai-atlas` đẩy nguyên văn từng file lên đây (nén gzip), mỗi file một document, ghi đè bản trước.

| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |
|---|---|:-:|:-:|---|---|
| `_id` | ObjectId | ✓ |  |  | Khóa nội bộ MongoDB (ObjectId). |
| `tenFile` | string | ✓ |  | ∈ {ai01_demand_forecast.json, ai02_inventory_alerts.json, ai03_markdown_recommendations.json, ai04_replenishment_recommendations.json, ai05_promotion_effectiveness.json, export_status.json, ai_monitoring.json} | Tên file trong ai/outputs (khóa). |
| `moduleId` | string | ✓ | ✓ | ∈ {AI-01, AI-02, AI-03, AI-04, AI-05} | Module của envelope; null với file vận hành (export_status / ai_monitoring). |
| `noiDungGzip` | binData | ✓ |  |  | Nội dung JSON nguyên văn (UTF-8) nén gzip — giữ đúng định dạng envelope. |
| `kichThuoc` | int | ✓ |  | ≥ 2 | Số byte JSON trước khi nén. |
| `sha256` | string | ✓ |  | `^[0-9a-f]{64}$` | SHA-256 (hex) của JSON trước khi nén — máy chủ dùng để biết nội dung đổi. |
| `generatedAt` | Date | ✓ | ✓ |  | generatedAt của envelope (null với file vận hành). |
| `taiLenLuc` | Date | ✓ |  |  | Thời điểm đẩy lên (UTC). |
| `nguon` | string | ✓ |  | ∈ {MAY_CUA_HANG} | Nơi chạy lớp AI. |

**Index:** 🔑 `{tenFile: 1}`

<!-- END:SCHEMA_REFERENCE -->
