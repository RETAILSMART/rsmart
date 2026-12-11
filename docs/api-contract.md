# Hợp đồng API RETAILSMART (`/api/v1`)

> **Tài liệu sinh tự động — không sửa tay.** Nguồn: handler `frontend/src/nghiep-vu/handlers/*` + `backend/src/auth/phien.ts`, service `frontend/src/nghiep-vu/services/*`, client `frontend/src/api/hooks.ts`, kiểu `frontend/src/api/types.ts`, lớp HTTP `backend/src/app.ts`. Sinh lại: `cd frontend && npm run contract` (test `scripts/api-contract.test.ts` báo lỗi nếu tài liệu lệch mã nguồn).
>
> Phase 3 · 3.4 (UI freeze). Từ Phase 5, backend (`backend/`) chạy CHÍNH các handler này trên MongoDB thật — bản demo và backend cùng một hợp đồng; mọi thay đổi đi qua `docs/ui-feedback.md`.

## Quy ước chung

- Thành công: `{ data, meta? }`; danh sách: `meta = { total, pageSize, currentItem, tongHop? }`. Lỗi: `{ error: { code, message, details? } }` với HTTP status chuẩn; `message` tiếng Việt, không chứa dữ liệu nhạy cảm.
- Phân trang kiểu KiotViet: `pageSize` 1–100 (mặc định 20), `currentItem` ≥ 0. Sai → 400 `THAM_SO_KHONG_HOP_LE` (không tự sửa).
- Tiền: số nguyên VND. Số lượng: chuỗi thập phân (`"1.25"`). Ngày nghiệp vụ: `YYYY-MM-DD` giờ Việt Nam; thời điểm: ISO UTC.
- Quyền kiểm ở service (CLAUDE.md §9). Cột **Quyền thêm**: dữ liệu bổ sung khi có quyền (VD giá vốn khi có `GIA_VON_XEM`) — API tự lọc, client không tự thêm.
- Chứng từ POS gửi `idempotencyKey` (UUID sinh ở client) trong body; gửi lại cùng key → trả chứng từ cũ, không ghi trùng.
- Xác thực: bản demo dùng header `X-Demo-Vai-Tro`; backend dùng cookie phiên `rsmart_phien` (HttpOnly, SameSite=Lax, ký HMAC) cấp bởi `POST /phien` và **bỏ qua** mọi header demo. Mã lỗi 401/403 giống nhau ở cả hai.
- Backend từ chối thao tác ghi (POST/PUT/PATCH/DELETE) có header `Origin` khác nguồn → 403 `NGUON_YEU_CAU_KHONG_HOP_LE`.

**142 endpoint** trong 23 nhóm.

## chayThu

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/bao-cao/chay-thu` | `BAO_CAO_XEM` | `GIA_VON_XEM` | — | — | `ItemResponse<BaoCaoChayThu>` | — |
| PUT | `/cau-hinh/muc-tieu-chay-thu` | `CAU_HINH_SUA` | — | — | `MucTieuChayThu` | `ItemResponse<CauHinh>` | 400 tham số, 400 dữ liệu |

## datHang

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/dat-hang` | `BAN_HANG` | — | `quaHen`, `q`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<DatHangTomTat, DatHangListMeta>` | 400 tham số |
| POST | `/dat-hang` | `BAN_HANG` | — | — | `DatHangBody` | `ItemResponse<DatHang>` | 400 tham số, 400 dữ liệu, 409 `CHUA_MO_CA` |
| GET | `/dat-hang/:ma` | `BAN_HANG` | — | — | — | `ItemResponse<DatHang>` | 404 `KHONG_TIM_THAY_DAT_HANG` |
| POST | `/dat-hang/:ma/huy` | `BAN_HANG` | — | — | `body` | `ItemResponse<DatHang>` | 400 tham số, 400 dữ liệu, 403 `KHONG_CO_QUYEN`, 404 `KHONG_TIM_THAY_DAT_HANG`, 409 `CHUA_MO_CA` |
| GET | `/dat-hang/nhac-viec` | `BAN_HANG` | — | — | — | `ItemResponse<DatHangNhacViec>` | — |

## doiSoatChuyenKhoan

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/doi-soat-chuyen-khoan` | `SO_QUY_XEM` | — | `tuNgay`, `denNgay` | — | `ItemResponse<DoiSoatTinhTrang>` | 400 tham số |
| POST | `/doi-soat-chuyen-khoan` | `SO_QUY_GHI` | — | — | `DoiSoatGhiBody` | `ItemResponse<DoiSoatGhiKetQua>` | 400 tham số, 400 dữ liệu, 409 `KHONG_CO_DONG_MOI` |
| POST | `/doi-soat-chuyen-khoan/kiem-tra` | `SO_QUY_GHI` | — | — | `{ dong }` | `ItemResponse<DoiSoatKiemTra>` | 400 tham số, 400 dữ liệu |
| GET | `/doi-soat-chuyen-khoan/nhac-viec` | `SO_QUY_XEM` | — | — | — | `ItemResponse<DoiSoatNhacViec>` | — |

## maVachGia

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| POST | `/san-pham/ma-vach-gia` | `HANG_HOA_SUA` | — | — | `{ dong }` | `ItemResponse<MaVachGiaKetQua>` | 400 tham số, 400 dữ liệu, 403 `KHONG_CO_QUYEN` |
| POST | `/san-pham/ma-vach-gia/kiem-tra` | `HANG_HOA_SUA` | — | — | `{ dong }` | `ItemResponse<MaVachGiaDongKetQua[]>` | 400 tham số, 400 dữ liệu |

## Đăng nhập (chỉ backend)

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| DELETE | `/phien` | công khai | — | — | — | `ItemResponse<null>` | — |
| POST | `/phien` | công khai | — | — | `DangNhapBody` | `ItemResponse<TaiKhoanHienTai>` | 400 tham số, 401 `SAI_THONG_TIN_DANG_NHAP`, 403 `TAI_KHOAN_KHONG_HOAT_DONG`, 429 `DANG_NHAP_TAM_KHOA` |
| POST | `/tai-khoan/doi-mat-khau` | đã đăng nhập | — | — | `DoiMatKhauBody` | `ItemResponse<TaiKhoanHienTai>` | 400 tham số, 400 dữ liệu |

## Trợ lý RSMart — Claude dự phòng (chỉ backend)

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| POST | `/tro-ly/hoi` | đã đăng nhập | — | — | — | `ItemResponse<TraLoiClaude>` | 400 tham số |
| GET | `/tro-ly/trang-thai` | đã đăng nhập | — | — | — | `ItemResponse<{ claude: TrangThaiClaude }>` | — |

## SePay — tự xác nhận tiền chuyển khoản (chỉ backend)

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| POST | `/sepay/dong-bo` | `SO_QUY_GHI` | — | — | — | `ItemResponse<DongBoSePayKetQua>` | 409 `SEPAY_CHUA_BAT` |
| GET | `/sepay/giao-dich` | `SO_QUY_GHI` | — | — | — | `ItemResponse<DongSaoKeBody[]>` | 400 tham số, 409 `SEPAY_CHUA_BAT` |
| GET | `/sepay/tien-ve` | `BAN_HANG` | — | — | — | `ItemResponse<TienVeSePay>` | 400 tham số |
| GET | `/sepay/trang-thai` | đã đăng nhập | — | — | — | `ItemResponse<TrangThaiSePay>` | — |
| POST | `/sepay/webhook` | công khai | — | — | — | `{ success: boolean; message?: string }` | — |

## Tài khoản & phân quyền

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/tai-khoan/hien-tai` | đã đăng nhập | — | — | — | `ItemResponse<TaiKhoanHienTai>` | — |
| GET | `/vai-tro` | đã đăng nhập | — | — | — | `ItemResponse<VaiTro[]>` | — |

## Cửa hàng & cấu hình

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/cau-hinh` | đã đăng nhập | — | — | — | `ItemResponse<CauHinh>` | 404 `KHONG_TIM_THAY` |
| GET | `/cua-hang/hien-tai` | đã đăng nhập | — | — | — | `ItemResponse<CuaHang>` | 404 `KHONG_TIM_THAY` |

## Danh mục, thương hiệu, đơn vị tính

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/danh-muc` | `HANG_HOA_XEM` | — | — | — | `ItemResponse<DanhMuc[]>` | — |
| GET | `/don-vi-tinh` | `HANG_HOA_XEM` | — | — | — | `ItemResponse<DonViHienThi[]>` | — |
| GET | `/thuong-hieu` | `HANG_HOA_XEM` | — | `tatCa` | — | `ItemResponse<ThuongHieu[]>` | — |

## Hàng hóa — đọc

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/san-pham` | `HANG_HOA_XEM` | `GIA_VON_XEM` | `maDanhMuc`, `maThuongHieu`, `maNhaCungCap`, `q`, `dangKinhDoanh`, `pageSize`, `currentItem` | — | `ListResponse<Item, SanPhamListMeta>` | 400 tham số |
| GET | `/san-pham/:maSKU` | `HANG_HOA_XEM` | `GIA_VON_XEM` | — | — | `ItemResponse<SanPhamChiTiet>` | 404 `KHONG_TIM_THAY_SAN_PHAM` |
| GET | `/san-pham/:maSKU/lich-su-gia` | `HANG_HOA_XEM` | — | `pageSize`, `currentItem` | — | `ListResponse<LichSuGiaDong>` | 400 tham số, 404 `KHONG_TIM_THAY_SAN_PHAM` |
| GET | `/san-pham/:maSKU/the-kho` | `HANG_HOA_XEM` | `GIA_VON_XEM` | `pageSize`, `currentItem` | — | `ListResponse<TheKhoDong>` | 400 tham số, 404 `KHONG_TIM_THAY_SAN_PHAM` |

## Hàng hóa — ghi

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| PATCH | `/bang-gia` | `GIA_BAN_SUA` | — | — | `CapNhatGiaBody` | `ItemResponse<CapNhatGiaKetQua>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_SAN_PHAM` |
| POST | `/san-pham` | `HANG_HOA_SUA` | `GIA_VON_XEM` | — | `SanPhamInput` | `ItemResponse<SanPhamChiTiet>` | 400 tham số, 400 dữ liệu, 409 `TRUNG_MA_PLU`, 409 `TRUNG_MA_VACH` |
| PUT | `/san-pham/:maSKU` | `HANG_HOA_SUA` | `GIA_VON_XEM` | — | `SanPhamUpdateBody` | `ItemResponse<SanPhamChiTiet>` | 400 tham số, 400 dữ liệu, 403 `KHONG_CO_QUYEN`, 404 `KHONG_TIM_THAY_SAN_PHAM`, 409 `KHONG_DOI_DON_VI_CO_BAN`, 409 `KHONG_DOI_LOAI_HANG`, 409 `KHONG_DOI_THEO_DOI_HSD`, 409 `TRUNG_MA_PLU`, 409 `TRUNG_MA_VACH`, 409 `XUNG_DOT_PHIEN_BAN` |

## Kho: lô, kiểm kho, xuất hủy

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/lo-hang` | `HANG_HOA_XEM` | `GIA_VON_XEM` | `maSKU`, `maDanhMuc`, `q`, `maNhaCungCap`, `maChungTuNhap`, `conTon`, `pageSize`, `currentItem` | — | `ListResponse<LoHangListItem, LoHangListMeta>` | 400 tham số |
| GET | `/phieu-kiem-kho` | `KIEM_KHO` | `GIA_VON_XEM` | `q`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<PhieuKiemKhoTomTat>` | 400 tham số |
| POST | `/phieu-kiem-kho` | `KIEM_KHO` | `GIA_VON_XEM` | — | `PhieuKiemKhoBody` | `ItemResponse<PhieuKiemKho>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/phieu-kiem-kho/:ma` | `KIEM_KHO` | `GIA_VON_XEM` | — | — | `ItemResponse<PhieuKiemKho>` | 404 `KHONG_TIM_THAY_PHIEU` |
| PUT | `/phieu-kiem-kho/:ma` | `KIEM_KHO` | `GIA_VON_XEM` | — | `PhieuKiemKhoBody` | `ItemResponse<PhieuKiemKho>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_CHOT`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| POST | `/phieu-kiem-kho/:ma/huy` | `KIEM_KHO` | `GIA_VON_XEM` | — | — | `ItemResponse<PhieuKiemKhoTomTat>` | 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_CHOT` |
| GET | `/phieu-xuat-huy` | `XUAT_HUY` | `GIA_VON_XEM` | `q`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<PhieuXuatHuyTomTat>` | 400 tham số |
| POST | `/phieu-xuat-huy` | `XUAT_HUY` | `GIA_VON_XEM` | — | `PhieuXuatHuyBody` | `ItemResponse<PhieuXuatHuy>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/phieu-xuat-huy/:ma` | `XUAT_HUY` | `GIA_VON_XEM` | — | — | `ItemResponse<PhieuXuatHuy>` | 404 `KHONG_TIM_THAY_PHIEU` |
| PUT | `/phieu-xuat-huy/:ma` | `XUAT_HUY` | `GIA_VON_XEM` | — | `PhieuXuatHuyBody` | `ItemResponse<PhieuXuatHuy>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_CHOT`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| POST | `/phieu-xuat-huy/:ma/huy` | `XUAT_HUY` | `GIA_VON_XEM` | — | — | `ItemResponse<PhieuXuatHuyTomTat>` | 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_CHOT` |

## Bán hàng: ca, hóa đơn, trả hàng

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| POST | `/ca-lam-viec` | `KET_CA` | — | — | `MoCaBody` | `ItemResponse<CaLamViec>` | 400 tham số, 400 dữ liệu, 409 `DA_CO_CA_DANG_MO` |
| GET | `/ca-lam-viec/:ma` | `KET_CA` | `KET_CA_DUYET` | — | — | `ItemResponse<CaLamViec>` | 403 `KHONG_CO_QUYEN`, 404 `KHONG_TIM_THAY_CA` |
| POST | `/ca-lam-viec/:ma/ket-ca` | `KET_CA` | — | — | `KetCaBody` | `ItemResponse<CaLamViec>` | 400 tham số, 400 dữ liệu, 403 `CAN_MAT_KHAU_NGUOI_DUYET`, 403 `CAN_NGUOI_DUYET`, 403 `KHONG_PHAI_CA_CUA_BAN`, 403 `NGUOI_DUYET_KHONG_HOP_LE`, 403 `SAI_MAT_KHAU_NGUOI_DUYET`, 404 `KHONG_TIM_THAY_CA`, 409 `CA_DA_DONG`, 429 `XAC_THUC_TAM_KHOA` |
| GET | `/ca-lam-viec/hien-tai` | `KET_CA` | — | — | — | `ItemResponse<CaLamViec \| null>` | — |
| GET | `/hoa-don` | `BAN_HANG` | — | `tuNgay`, `denNgay`, `maNguoiBan`, `maKhachHang`, `q`, `trangThai`, `phuongThuc`, `pageSize`, `currentItem` | — | `ListResponse<HoaDonTomTat, HoaDonListMeta>` | 400 tham số |
| POST | `/hoa-don` | `BAN_HANG` | `GIA_VON_XEM` | — | `HoaDonBody` | `ItemResponse<HoaDon>` | 400 tham số, 400 dữ liệu, 400 `CAN_XAC_NHAN_DO_TUOI`, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_DAT_HANG`, 404 `KHONG_TIM_THAY_LO`, 409 `CHUA_MO_CA`, 409 `DAT_HANG_KHONG_KHOP`, 409 `GIA_DA_THAY_DOI`, 409 `GIA_KHONG_KHOP_LUC_BAN`, 409 `HANG_DANG_GIU_CHO`, 409 `LO_KHONG_BAN_DUOC`, 409 `TONG_TIEN_DA_THAY_DOI`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/hoa-don/:ma` | `BAN_HANG` | `GIA_VON_XEM` | — | — | `ItemResponse<HoaDon>` | 404 `KHONG_TIM_THAY_HOA_DON` |
| POST | `/hoa-don/:ma/huy` | `HOA_DON_HUY` | `GIA_VON_XEM` | — | `{ lyDo } — với { ma: string; lyDo: string }` | `ItemResponse<HoaDon>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_HOA_DON`, 404 `KHONG_TIM_THAY_LO`, 409 `CA_DA_KET`, 409 `DA_CO_TRA_HANG`, 409 `HOA_DON_DA_HUY`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/nguoi-duyet-ket-ca` | `KET_CA` | — | — | — | `ItemResponse<Array<{ maNguoiDung: string; hoTen: string }>>` | — |
| GET | `/pos/hang-hay-ban` | `BAN_HANG` | — | — | — | `ItemResponse<PosHangHayBan>` | — |
| GET | `/tra-hang` | `TRA_HANG` | — | `q`, `pageSize`, `currentItem` | — | `ListResponse<TraHang>` | 400 tham số |
| POST | `/tra-hang` | `TRA_HANG` | — | — | `TraHangBody` | `ItemResponse<TraHang>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_HOA_DON`, 404 `KHONG_TIM_THAY_LO`, 409 `CHUA_MO_CA`, 409 `HOA_DON_DA_HUY`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/tra-hang/:ma` | `TRA_HANG` | — | — | — | `ItemResponse<TraHang>` | 404 `KHONG_TIM_THAY_PHIEU` |

## Khách hỏi mà hết hàng

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/bao-cao/khach-hoi-het-hang` | `BAO_CAO_XEM` | — | `tuNgay`, `denNgay` | — | `ItemResponse<BaoCaoKhachHoi>` | 400 tham số |
| POST | `/nhu-cau-bi-mat` | `BAN_HANG` | — | — | `NhuCauBiMatBody` | `ItemResponse<NhuCauBiMat>` | 400 tham số, 400 dữ liệu |

## Đối tác: nhà cung cấp, khách hàng

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/khach-hang` | `KHACH_HANG_QUAN_LY` | — | `maNhom`, `q`, `orderBy`, `orderDirection`, `pageSize`, `currentItem` | — | `ListResponse<KhachHang, KhachHangListMeta>` | 400 tham số |
| POST | `/khach-hang` | `KHACH_HANG_QUAN_LY` | — | — | `KhachHangBody` | `ItemResponse<KhachHangChiTiet>` | 400 tham số, 400 dữ liệu |
| GET | `/khach-hang/:ma` | `KHACH_HANG_QUAN_LY` | — | — | — | `ItemResponse<KhachHangChiTiet>` | 404 `KHONG_TIM_THAY_KHACH_HANG` |
| PUT | `/khach-hang/:ma` | `KHACH_HANG_QUAN_LY` | — | — | `KhachHangBody` | `ItemResponse<KhachHangChiTiet>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_KHACH_HANG` |
| GET | `/nha-cung-cap` | `NHA_CUNG_CAP_QUAN_LY` | `GIA_VON_XEM` | `q`, `pageSize`, `currentItem` | — | `ListResponse<NhaCungCap, NhaCungCapListMeta>` | 400 tham số |
| POST | `/nha-cung-cap` | `NHA_CUNG_CAP_QUAN_LY` | `GIA_VON_XEM` | — | `NhaCungCapBody` | `ItemResponse<NhaCungCap>` | 400 tham số, 400 dữ liệu |
| GET | `/nha-cung-cap/:ma` | `NHA_CUNG_CAP_QUAN_LY` | `GIA_VON_XEM` | — | — | `ItemResponse<NhaCungCap>` | 404 `KHONG_TIM_THAY_NCC` |
| PUT | `/nha-cung-cap/:ma` | `NHA_CUNG_CAP_QUAN_LY` | `GIA_VON_XEM` | — | `NhaCungCapBody` | `ItemResponse<NhaCungCap>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NCC` |
| GET | `/nha-cung-cap/:ma/cong-no` | `NHA_CUNG_CAP_QUAN_LY` | — | — | — | `ItemResponse<CongNoNccDong[]>` | 404 `KHONG_TIM_THAY_NCC` |
| GET | `/nha-cung-cap/:ma/san-pham` | `NHA_CUNG_CAP_QUAN_LY` | `GIA_VON_XEM` | — | — | `ItemResponse<NccSanPham[]>` | 404 `KHONG_TIM_THAY_NCC` |
| PUT | `/nha-cung-cap/:ma/san-pham` | `NHA_CUNG_CAP_QUAN_LY` | `GIA_VON_XEM` | — | `NccSanPhamBody` | `ItemResponse<NccSanPham>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NCC` |
| POST | `/nha-cung-cap/:ma/thanh-toan` | `SO_QUY_GHI` | `GIA_VON_XEM` | — | `ThanhToanNccBody` | `ItemResponse<{ nhaCungCap: NhaCungCap; maPhieu: string }>` | 400 tham số, 400 dữ liệu, 409 `KHONG_CON_NO` |
| GET | `/nhom-khach-hang` | đã đăng nhập | — | — | — | `ItemResponse<NhomKhachHang[]>` | — |
| POST | `/nhom-khach-hang` | `KHACH_HANG_QUAN_LY` | — | — | `NhomKhachHangBody` | `ItemResponse<NhomKhachHang>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NHOM` |
| PUT | `/nhom-khach-hang/:ma` | `KHACH_HANG_QUAN_LY` | — | — | `NhomKhachHangBody` | `ItemResponse<NhomKhachHang>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NHOM` |

## Mua hàng: đặt hàng, nhập hàng, trả hàng nhập

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/dat-hang-nhap` | `DAT_HANG_NHAP` | `GIA_VON_XEM` | `maNhaCungCap`, `q`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<DatHangNhapTomTat>` | 400 tham số |
| POST | `/dat-hang-nhap` | `DAT_HANG_NHAP` | `GIA_VON_XEM` | — | `DatHangNhapBody` | `ItemResponse<DatHangNhap>` | 400 tham số, 400 dữ liệu |
| GET | `/dat-hang-nhap/:ma` | `NHAP_HANG` | `GIA_VON_XEM` | — | — | `ItemResponse<DatHangNhap>` | 404 `KHONG_TIM_THAY_DON` |
| PUT | `/dat-hang-nhap/:ma` | `DAT_HANG_NHAP` | `GIA_VON_XEM` | — | `DatHangNhapBody` | `ItemResponse<DatHangNhap>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_DON`, 409 `DON_DA_GUI` |
| POST | `/dat-hang-nhap/:ma/huy` | `DAT_HANG_NHAP` | `GIA_VON_XEM` | — | `action === 'huy' ? { lyDo } : undefined — với { ma: string; action: 'huy' \| 'ket-thuc'; lyDo?: string }` | `ItemResponse<DatHangNhap>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_DON` |
| POST | `/dat-hang-nhap/:ma/ket-thuc` | `DAT_HANG_NHAP` | `GIA_VON_XEM` | — | `action === 'huy' ? { lyDo } : undefined — với { ma: string; action: 'huy' \| 'ket-thuc'; lyDo?: string }` | `ItemResponse<DatHangNhap>` | 404 `KHONG_TIM_THAY_DON`, 409 `KHONG_KET_THUC_DUOC` |
| GET | `/phieu-nhap` | `NHAP_HANG` | `GIA_VON_XEM` | `maNhaCungCap`, `q`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<PhieuNhapTomTat>` | 400 tham số |
| POST | `/phieu-nhap` | `NHAP_HANG` | `GIA_VON_XEM` | — | `PhieuNhapBody` | `ItemResponse<PhieuNhap>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_CHOT`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/phieu-nhap/:ma` | `NHAP_HANG` | `GIA_VON_XEM` | — | — | `ItemResponse<PhieuNhap>` | 404 `KHONG_TIM_THAY_PHIEU` |
| PUT | `/phieu-nhap/:ma` | `NHAP_HANG` | `GIA_VON_XEM` | — | `PhieuNhapBody` | `ItemResponse<PhieuNhap>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_CHOT`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| POST | `/phieu-nhap/:ma/huy` | `NHAP_HANG` | `GIA_VON_XEM` | — | `{ lyDo } — với { ma: string; lyDo: string }` | `ItemResponse<PhieuNhap>` | 404 `KHONG_TIM_THAY_PHIEU` |
| GET | `/tra-hang-nhap` | `TRA_HANG_NHAP` | `GIA_VON_XEM` | `maNhaCungCap`, `q`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<TraHangNhap>` | 400 tham số |
| POST | `/tra-hang-nhap` | `TRA_HANG_NHAP` | `GIA_VON_XEM` | — | `TraHangNhapBody` | `ItemResponse<TraHangNhap>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| GET | `/tra-hang-nhap/:ma` | `TRA_HANG_NHAP` | `GIA_VON_XEM` | — | — | `ItemResponse<TraHangNhap>` | 404 `KHONG_TIM_THAY_PHIEU` |

## Tồn đầu kỳ (bắt đầu bán thật)

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/ton-dau-ky` | `NHAP_HANG` | — | — | — | `ItemResponse<TonDauKyTrangThai>` | — |
| POST | `/ton-dau-ky` | `NHAP_HANG` | — | — | `{ dong: TonDauKyDong[]; ghiChu: string \| null }` | `ItemResponse<{ maPhieuNhap: string; soLo: number; tongCong: number }>` | 400 tham số, 400 dữ liệu, 400 `LO_KHONG_THUOC_SAN_PHAM`, 404 `KHONG_TIM_THAY_LO`, 409 `DA_CO_HOA_DON`, 409 `TON_KHO_KHONG_DU`, 409 `VUOT_SO_LUONG_NHAP_CUA_LO` |
| POST | `/ton-dau-ky/kiem-tra` | `NHAP_HANG` | — | — | `{ dong }` | `ItemResponse<TonDauKyDongKetQua[]>` | 400 tham số |
| GET | `/ton-dau-ky/mau` | `NHAP_HANG` | — | — | — | `ItemResponse< Array<{ maSKU: string tenSanPham: string maDonVi: string theoDoiHanSuDung: boolean giaVonMacDinh: number \| null giaBan: number }> >` | — |

## Khuyến mại

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/khuyen-mai` | `KHUYEN_MAI_QUAN_LY` | — | `q`, `tinhTrang`, `hinhThuc`, `pageSize`, `currentItem` | — | `ListResponse<KhuyenMai, KhuyenMaiListMeta>` | 400 tham số |
| POST | `/khuyen-mai` | `KHUYEN_MAI_QUAN_LY` | — | — | `KhuyenMaiBody` | `ItemResponse<KhuyenMai>` | 400 tham số, 400 dữ liệu, 400 `VI_PHAM_SAN_BIEN`, 404 `KHONG_TIM_THAY_KM` |
| GET | `/khuyen-mai/:ma` | `KHUYEN_MAI_QUAN_LY` | — | — | — | `ItemResponse<KhuyenMai>` | 404 `KHONG_TIM_THAY_KM` |
| PUT | `/khuyen-mai/:ma` | `KHUYEN_MAI_QUAN_LY` | — | — | `KhuyenMaiBody` | `ItemResponse<KhuyenMai>` | 400 tham số, 400 dữ liệu, 400 `VI_PHAM_SAN_BIEN`, 404 `KHONG_TIM_THAY_KM` |
| POST | `/khuyen-mai/:ma/trang-thai` | `KHUYEN_MAI_QUAN_LY` | — | — | `{ hanhDong } — với { ma: string; hanhDong: 'KICH_HOAT' \| 'TAM_DUNG' \| 'KET_THUC' }` | `ItemResponse<KhuyenMai>` | 400 tham số, 400 dữ liệu, 400 `VI_PHAM_SAN_BIEN`, 404 `KHONG_TIM_THAY_KM`, 409 `KM_HET_HAN`, 409 `SAI_TRANG_THAI` |
| GET | `/khuyen-mai/dang-ap-dung` | `BAN_HANG` | — | — | — | `ItemResponse<KhuyenMai[]>` | — |
| POST | `/khuyen-mai/xem-truoc` | `KHUYEN_MAI_QUAN_LY` | — | — | `body` | `ItemResponse<KhuyenMaiXemTruoc>` | 400 tham số |

## Sổ quỹ

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/so-quy` | `SO_QUY_XEM` | — | `tuNgay`, `denNgay`, `q`, `loaiQuy`, `loaiPhieu`, `nhomThuChi`, `trangThai`, `pageSize`, `currentItem` | — | `ListResponse<PhieuThuChi, SoQuyListMeta>` | 400 tham số |
| POST | `/so-quy` | `SO_QUY_GHI` | — | — | `PhieuThuChiBody` | `ItemResponse<PhieuThuChi>` | 400 tham số, 400 dữ liệu |
| GET | `/so-quy/:ma` | `SO_QUY_XEM` | — | — | — | `ItemResponse<PhieuThuChi>` | 404 `KHONG_TIM_THAY_PHIEU` |
| POST | `/so-quy/:ma/huy` | `SO_QUY_GHI` | — | — | `{ lyDo } — với { ma: string; lyDo: string }` | `ItemResponse<PhieuThuChi>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_PHIEU`, 409 `PHIEU_DA_HUY`, 409 `PHIEU_THEO_CHUNG_TU` |

## Báo cáo & tổng quan

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/bao-cao/ban-hang` | `BAO_CAO_XEM` | `BAO_CAO_LOI_NHUAN` | `tuNgay`, `denNgay`, `nhom` | — | `ItemResponse<BaoCaoBanHang>` | 400 tham số |
| GET | `/bao-cao/cuoi-ngay` | `BAO_CAO_XEM` | `BAO_CAO_LOI_NHUAN` | `ngay` | — | `ItemResponse<CuoiNgay>` | 400 tham số |
| GET | `/bao-cao/han-su-dung` | `BAO_CAO_XEM` | `GIA_VON_XEM` | — | — | `ItemResponse<BaoCaoHanSuDung>` | — |
| GET | `/bao-cao/hang-hoa` | `BAO_CAO_XEM` | `BAO_CAO_LOI_NHUAN` | `tuNgay`, `denNgay`, `maDanhMuc`, `q`, `orderBy`, `pageSize`, `currentItem` | — | `ListResponse<BaoCaoHangHoaDong, BaoCaoHangHoaMeta>` | 400 tham số |
| GET | `/bao-cao/tong-quan` | `BAO_CAO_XEM` | `BAO_CAO_LOI_NHUAN`, `AI_XEM` | — | — | `ItemResponse<TongQuan>` | — |
| GET | `/bao-cao/xuat-nhap-ton` | `BAO_CAO_XEM` | `GIA_VON_XEM` | `coPhatSinh`, `tuNgay`, `denNgay`, `maDanhMuc`, `q`, `pageSize`, `currentItem` | — | `ListResponse<XuatNhapTonDong, XuatNhapTonMeta>` | 400 tham số |

## AI Center (đọc envelope, duyệt/từ chối)

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| GET | `/ai/canh-bao-ton-kho` | `AI_XEM` | `AI_DUYET` | `mucDo`, `canhBaoPhu`, `q`, `pageSize`, `currentItem` | — | `ListResponse< AiCanhBaoTonKho, ListMeta & { envelope: AiEnvelopeMeta tongHop: Record<string, number> tongHopPhu: Record<string, number> cheDo: { cheDo: AiCheDo; macDinh: boolean } } >` | 400 tham số, 404 `CHUA_CO_DAU_RA_AI` |
| POST | `/ai/chay` | `AI_DUYET` | — | — | `{ loai }` | `ItemResponse<{ batDau: boolean }>` | 400 tham số, 409 `AI_KHONG_CHAY_DUOC` |
| GET | `/ai/de-xuat-giam-gia` | `AI_XEM` | `AI_DUYET`, `GIA_VON_XEM` | — | — | `ItemResponse<AiDeXuatGiamGia[]> & { meta: { envelope: AiEnvelopeMeta; cheDo: { cheDo: AiCheDo; macDinh: boolean } } }` | 404 `CHUA_CO_DAU_RA_AI` |
| GET | `/ai/de-xuat-nhap-hang` | `AI_XEM` | `GIA_VON_XEM`, `AI_DUYET` | `cheDo` | — | `ItemResponse<AiDeXuatNhapNhom[]> & { meta: { envelope: AiEnvelopeMeta; cheDo: { cheDo: AiCheDo; macDinh: boolean } } }` | 404 `CHUA_CO_DAU_RA_AI` |
| POST | `/ai/de-xuat/:moduleId/tu-choi` | `AI_DUYET` | — | — | `TuChoiBody` | `ItemResponse<{ soDeXuat: number }>` | 400 tham số, 400 dữ liệu, 404 `CHUA_CO_DAU_RA_AI`, 404 `KHONG_TIM_THAY_DE_XUAT`, 409 `AI_DANG_CHAY_NGAM`, 409 `DE_XUAT_DA_CU`, 409 `DE_XUAT_DA_XU_LY` |
| POST | `/ai/de-xuat/AI-03/duyet` | `AI_DUYET` | — | — | `DuyetGiamGiaBody` | `ItemResponse<{ maKhuyenMai: string }>` | 400 tham số, 400 dữ liệu, 400 `VI_PHAM_SAN_BIEN`, 404 `CHUA_CO_DAU_RA_AI`, 404 `KHONG_TIM_THAY_DE_XUAT`, 404 `KHONG_TIM_THAY_KM`, 409 `AI_DANG_CHAY_NGAM`, 409 `DE_XUAT_DA_CU`, 409 `DE_XUAT_DA_XU_LY`, 409 `LO_KHONG_CON_BAN` |
| POST | `/ai/de-xuat/AI-04/duyet` | `AI_DUYET` | — | — | `DuyetNhapBody` | `ItemResponse<DuyetNhapKetQua>` | 400 tham số, 400 dữ liệu, 404 `CHUA_CO_DAU_RA_AI`, 409 `AI_DANG_CHAY_NGAM`, 409 `DE_XUAT_DA_CU` |
| GET | `/ai/du-bao` | `AI_XEM` | — | `maSKU` | — | `ItemResponse<AiDuBao>` | 404 `CHUA_CO_DAU_RA_AI`, 404 `KHONG_TIM_THAY_SAN_PHAM` |
| GET | `/ai/hieu-qua-khuyen-mai` | `AI_XEM` | — | — | — | `ItemResponse<AiHieuQuaKm[]> & { meta: { envelope: AiEnvelopeMeta } }` | 404 `CHUA_CO_DAU_RA_AI` |
| GET | `/ai/lich-mua-vu` | `AI_XEM` | — | — | — | `ItemResponse<AiLichMuaVu>` | — |
| GET | `/ai/san-pham/:maSKU` | `AI_XEM` | `GIA_VON_XEM` | — | — | `ItemResponse<AiSanPham>` | 404 `KHONG_TIM_THAY_SAN_PHAM` |
| GET | `/ai/tong-quan` | `AI_XEM` | `GIA_VON_XEM`, `AI_DUYET`, `CAU_HINH_SUA` | — | — | `ItemResponse<AiTongQuan>` | — |
| GET | `/ai/van-hanh` | `AI_XEM` | `AI_DUYET` | — | — | `ItemResponse<AiVanHanh>` | — |

## Thiết lập

| Phương thức | Đường dẫn | Quyền | Quyền thêm | Query | Body | Phản hồi | Lỗi riêng |
|---|---|---|---|---|---|---|---|
| PUT | `/cau-hinh` | `CAU_HINH_SUA` | — | — | `CauHinhBody` | `ItemResponse<CauHinh>` | 400 tham số, 400 dữ liệu, 409 `VI_PHAM_QUY_TAC_MOI` |
| PUT | `/cau-hinh/che-do-ai` | `AI_DUYET` | — | — | `{ module: AiModuleDeXuat; cheDo: AiCheDo }` | `ItemResponse<CauHinh>` | 400 tham số, 400 dữ liệu |
| PUT | `/cau-hinh/mau-in` | `CAU_HINH_SUA` | — | — | `MauIn` | `ItemResponse<CauHinh>` | 400 tham số, 400 dữ liệu |
| PUT | `/cau-hinh/mo-hinh-du-bao` | `AI_DUYET` | — | — | `{ moHinhDuBao }` | `ItemResponse<CauHinh>` | 400 tham số, 409 `MO_HINH_CHUA_DAT_DIEU_KIEN` |
| PUT | `/cau-hinh/mua-vu` | `AI_DUYET` | — | — | `SuaMucMuaVuBody` | `ItemResponse<CauHinh>` | 400 tham số, 400 dữ liệu, 409 `AI_CHUA_CO_LICH_MUA_VU` |
| PUT | `/cau-hinh/phuong-phap-du-bao` | `AI_DUYET` | — | — | `PhuongPhapDuBaoBody` | `ItemResponse<CauHinh>` | 400 tham số, 400 dữ liệu, 409 `PHUONG_PHAP_CHUA_DAT_DIEU_KIEN` |
| PUT | `/cua-hang/hien-tai` | `CAU_HINH_SUA` | — | — | `CuaHangBody` | `ItemResponse<CuaHang>` | 400 tham số, 400 dữ liệu |
| GET | `/nguoi-dung` | `NGUOI_DUNG_QUAN_LY` | — | — | — | `ItemResponse<NguoiDung[]>` | — |
| POST | `/nguoi-dung` | `NGUOI_DUNG_QUAN_LY` | — | — | `NguoiDungBody` | `ItemResponse<NguoiDung>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NGUOI_DUNG` |
| PUT | `/nguoi-dung/:ma` | `NGUOI_DUNG_QUAN_LY` | — | — | `NguoiDungBody` | `ItemResponse<NguoiDung>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NGUOI_DUNG` |
| POST | `/nguoi-dung/:ma/mat-khau-tam` | `NGUOI_DUNG_QUAN_LY` | — | — | `MatKhauTamBody` | `ItemResponse<NguoiDung>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_NGUOI_DUNG` |
| GET | `/sao-luu` | `CAU_HINH_SUA` | — | — | — | `ItemResponse<SaoLuuTrangThai \| null>` | — |
| POST | `/sao-luu` | `CAU_HINH_SUA` | — | — | `{}` | `ItemResponse<{ batDau: boolean }>` | 409 `SAO_LUU_KHONG_KHA_DUNG` |
| GET | `/sao-luu/tai-ve` | `CAU_HINH_SUA` | — | `file` | — | `ArrayBuffer` | 404 `KHONG_TIM_THAY_SAO_LUU` |
| POST | `/thuong-hieu` | `HANG_HOA_SUA` | — | — | `ThuongHieuBody` | `ItemResponse<ThuongHieu>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_THUONG_HIEU` |
| PUT | `/thuong-hieu/:ma` | `HANG_HOA_SUA` | — | — | `ThuongHieuBody` | `ItemResponse<ThuongHieu>` | 400 tham số, 400 dữ liệu, 404 `KHONG_TIM_THAY_THUONG_HIEU` |

## Mã lỗi

### Lỗi chung (mọi endpoint)

| HTTP | Mã | Ý nghĩa |
|---|---|---|
| 400 | `THAM_SO_KHONG_HOP_LE` | Tham số query/đường dẫn sai (pageSize, ngày, giá trị liệt kê…) |
| 400 | `DU_LIEU_KHONG_HOP_LE` | Body sai quy tắc nghiệp vụ; `details.truongLoi` = { "đường.dẫn.trường": "lỗi" } |
| 401 | `CHUA_DANG_NHAP` | Chưa đăng nhập, hết phiên hoặc tài khoản bị khóa |
| 403 | `KHONG_CO_QUYEN` | Vai trò không có quyền của endpoint |
| 403 | `CAN_DOI_MAT_KHAU` | Chỉ backend: đang dùng mật khẩu tạm — chỉ được gọi `GET /tai-khoan/hien-tai` và `POST /tai-khoan/doi-mat-khau` |
| 500 | `LOI_MAY_CHU_GIA_LAP` | Chỉ bản demo: công tắc "Giả lập lỗi máy chủ" |

### Lỗi lớp HTTP của backend (`backend/src/app.ts`)

| HTTP | Mã | Thông báo |
|---|---|---|
| 403 | `NGUON_YEU_CAU_KHONG_HOP_LE` | Yêu cầu ghi phải đến từ chính trang RSMart. |
| 404 | `KHONG_TIM_THAY_API` | Không có API này. |
| 413 | `DU_LIEU_QUA_LON` | Dữ liệu gửi lên quá lớn. |
| 500 | `LOI_MAY_CHU` | Máy chủ gặp sự cố — thử lại sau ít phút. |

### Lỗi nghiệp vụ

| HTTP | Mã | Ví dụ thông báo | Nơi phát sinh |
|---|---|---|---|
| 400 | `CAN_XAC_NHAN_DO_TUOI` | Hóa đơn có hàng giới hạn độ tuổi (bia) — thu ngân phải xác nhận khách từ 18 tuổi | `services/banHang.ts` |
| 400 | `LO_KHONG_THUOC_SAN_PHAM` | Lô … không thuộc … | `services/inventory.ts` |
| 400 | `VI_PHAM_SAN_BIEN` | … hàng hóa sẽ có biên lãi gộp dưới …% — giảm mức ưu đãi hoặc loại trừ các nhóm: … | `services/khuyenMai.ts` |
| 401 | `SAI_THONG_TIN_DANG_NHAP` | Tên đăng nhập hoặc mật khẩu không đúng. | `backend/src/auth/phien.ts` |
| 403 | `CAN_MAT_KHAU_NGUOI_DUYET` | Người duyệt phải nhập mật khẩu của mình tại quầy để duyệt kết ca lệch tiền | `services/banHang.ts` |
| 403 | `CAN_NGUOI_DUYET` | Lệch tiền mặt — cần quản lý duyệt kết ca | `services/banHang.ts` |
| 403 | `KHONG_PHAI_CA_CUA_BAN` | Chỉ người mở ca mới kết được ca | `services/banHang.ts` |
| 403 | `NGUOI_DUYET_KHONG_HOP_LE` | … không có quyền duyệt kết ca | `services/banHang.ts` |
| 403 | `SAI_MAT_KHAU_NGUOI_DUYET` | Mật khẩu người duyệt không đúng. | `handlers/banHang.ts` |
| 403 | `TAI_KHOAN_KHONG_HOAT_DONG` | Tài khoản chưa được gán vai trò hợp lệ. | `backend/src/auth/phien.ts` |
| 404 | `CHUA_CO_DAU_RA_AI` | Chưa có đầu ra … — chạy ai/src/export_ai_outputs.py rồi "npm run fixtures" (file …) | `handlers/ai.ts` |
| 404 | `KHONG_TIM_THAY` | Chưa có thông tin cửa hàng | `handlers/heThong.ts` |
| 404 | `KHONG_TIM_THAY_CA` | Không tìm thấy ca … | `handlers/banHang.ts`, `services/banHang.ts` |
| 404 | `KHONG_TIM_THAY_DAT_HANG` | Không tìm thấy đơn đặt … | `handlers/datHang.ts`, `services/banHang.ts`, `services/datHang.ts` |
| 404 | `KHONG_TIM_THAY_DE_XUAT` | Không có đề xuất … | `services/ai.ts` |
| 404 | `KHONG_TIM_THAY_DON` | Không tìm thấy đơn … | `handlers/muaHang.ts`, `services/muaHang.ts` |
| 404 | `KHONG_TIM_THAY_HOA_DON` | Không tìm thấy hóa đơn … | `handlers/banHang.ts`, `services/banHang.ts` |
| 404 | `KHONG_TIM_THAY_KHACH_HANG` | Không tìm thấy khách hàng … | `handlers/doiTac.ts`, `services/doiTac.ts` |
| 404 | `KHONG_TIM_THAY_KM` | Không tìm thấy khuyến mại … | `handlers/khuyenMai.ts`, `services/khuyenMai.ts` |
| 404 | `KHONG_TIM_THAY_LO` | Không tìm thấy lô … | `services/inventory.ts` |
| 404 | `KHONG_TIM_THAY_NCC` | Không tìm thấy nhà cung cấp … | `handlers/doiTac.ts`, `services/doiTac.ts` |
| 404 | `KHONG_TIM_THAY_NGUOI_DUNG` | Không tìm thấy người dùng … | `services/thietLap.ts` |
| 404 | `KHONG_TIM_THAY_NHOM` | Không tìm thấy nhóm … | `services/doiTac.ts` |
| 404 | `KHONG_TIM_THAY_PHIEU` | Không tìm thấy phiếu trả … | `handlers/banHang.ts`, `handlers/kho.ts`, `handlers/muaHang.ts`, `handlers/soQuy.ts`, `services/muaHang.ts`, `services/soQuy.ts`, `services/xuatHuy.ts` |
| 404 | `KHONG_TIM_THAY_SAN_PHAM` | Không có hàng … | `handlers/ai.ts`, `handlers/sanPham.ts`, `services/sanPham.ts` |
| 404 | `KHONG_TIM_THAY_SAO_LUU` | Không có bản sao lưu này trên máy chủ | `handlers/thietLap.ts` |
| 404 | `KHONG_TIM_THAY_THUONG_HIEU` | Không tìm thấy thương hiệu … | `services/thietLap.ts` |
| 409 | `AI_CHUA_CO_LICH_MUA_VU` | Chưa có lịch mùa vụ từ lớp AI — chạy AI trước | `services/muaVu.ts` |
| 409 | `AI_DANG_CHAY_NGAM` | … đang chạy ngầm — bật "hiện đề xuất" ở AI › Vận hành AI trước khi duyệt / từ chối | `handlers/ai.ts` |
| 409 | `AI_KHONG_CHAY_DUOC` | Bản demo không chạy được lớp AI — chạy trên máy chủ backend (cd backend && npm run dev) | `handlers/ai.ts` |
| 409 | `CA_DA_DONG` | Ca … đã kết | `services/banHang.ts` |
| 409 | `CA_DA_KET` | Hóa đơn thuộc ca đã kết — dùng chức năng trả hàng thay vì hủy | `services/banHang.ts` |
| 409 | `CHUA_MO_CA` | Chưa mở ca — mở ca (nhập tiền đầu ca) trước khi bán hoặc hoàn tiền | `services/banHang.ts` |
| 409 | `DA_CO_CA_DANG_MO` | Bạn đang có một ca chưa kết | `services/banHang.ts` |
| 409 | `DA_CO_HOA_DON` | Cửa hàng đã bán (đã có hóa đơn) — không nhập tồn đầu kỳ nữa; dùng Nhập hàng hoặc Kiểm kho | `services/tonDauKy.ts` |
| 409 | `DA_CO_TRA_HANG` | Hóa đơn đã có phiếu trả hàng — không hủy được | `services/banHang.ts` |
| 409 | `DAT_HANG_KHONG_KHOP` | Hàng trên hóa đơn phải đúng đơn đặt … — mua thêm thì lập hóa đơn khác | `services/banHang.ts` |
| 409 | `DE_XUAT_DA_CU` | AI vừa chạy lại — danh sách đề xuất đã thay đổi, tải lại trang rồi duyệt lại | `services/ai.ts` |
| 409 | `DE_XUAT_DA_XU_LY` | Đề xuất … đã được xử lý | `services/ai.ts` |
| 409 | `DON_DA_GUI` | Đơn … đã gửi nhà cung cấp, không sửa được | `services/muaHang.ts` |
| 409 | `GIA_DA_THAY_DOI` | Giá bán vừa thay đổi — POS đã cập nhật giá mới, kiểm tra lại trước khi thu tiền | `services/banHang.ts` |
| 409 | `GIA_KHONG_KHOP_LUC_BAN` | Giá trên hóa đơn bán offline không khớp giá có hiệu lực lúc bán — quản lý kiểm tra rồi gửi lại | `services/banHang.ts` |
| 409 | `HANG_DANG_GIU_CHO` | …: chỉ còn … bán được — … đang giữ cho đơn đặt … | `services/banHang.ts` |
| 409 | `HOA_DON_DA_HUY` | Hóa đơn … đã hủy | `services/banHang.ts` |
| 409 | `KHONG_CO_DONG_MOI` | Không có dòng mới để ghi (đã đối soát hoặc bỏ qua hết) | `services/doiSoatChuyenKhoan.ts` |
| 409 | `KHONG_CON_NO` | Cửa hàng không còn nợ … | `services/muaHang.ts` |
| 409 | `KHONG_DOI_DON_VI_CO_BAN` | Hàng đã có lô/tồn kho — không đổi được đơn vị cơ bản | `services/sanPham.ts` |
| 409 | `KHONG_DOI_LOAI_HANG` | Hàng thường không đổi thành combo — tạo combo mới | `services/sanPham.ts` |
| 409 | `KHONG_DOI_THEO_DOI_HSD` | Hàng đã có lô — không bật/tắt được theo dõi hạn sử dụng | `services/sanPham.ts` |
| 409 | `KHONG_KET_THUC_DUOC` | Chỉ kết thúc được đơn đang nhận một phần | `services/muaHang.ts` |
| 409 | `KM_HET_HAN` | … đã quá ngày kết thúc — sửa ngày hoặc tạo KM mới | `services/khuyenMai.ts` |
| 409 | `LO_KHONG_BAN_DUOC` | Lô … không bán được (hết hạn, tạm khóa hoặc hết hàng) | `services/banHang.ts` |
| 409 | `LO_KHONG_CON_BAN` | … đã ngừng kinh doanh — không cần giảm giá nữa | `services/ai.ts` |
| 409 | `MO_HINH_CHUA_DAT_DIEU_KIEN` | Mô hình này chưa đạt điều kiện (cần tốt hơn mô hình đang dùng trên ≥ 8 tuần hóa đơn sau khi huấn luyện, lệch ≤ 5%) | `services/aiVanHanh.ts` |
| 409 | `PHIEU_DA_CHOT` | Phiếu … đã …, không sửa được | `services/muaHang.ts`, `services/xuatHuy.ts` |
| 409 | `PHIEU_DA_HUY` | Phiếu … đã hủy | `services/soQuy.ts` |
| 409 | `PHIEU_THEO_CHUNG_TU` | Phiếu … do hệ thống sinh${doc.maChungTuLienQuan ?  | `services/soQuy.ts` |
| 409 | `PHUONG_PHAP_CHUA_DAT_DIEU_KIEN` | Phương pháp này chưa đạt điều kiện trên bảng điểm AI-01 (cần ≥ 8 tuần hóa đơn, sai số thấp hơn trung bình 14 ngày ít nhất 5%, lệch ≤ 5%, độ phủ P90 0,85–0,95) | `services/thietLap.ts` |
| 409 | `SAI_TRANG_THAI` | Không thể chuyển … từ … sang … | `services/khuyenMai.ts` |
| 409 | `SAO_LUU_KHONG_KHA_DUNG` | Máy chủ chưa bật sao lưu | `handlers/thietLap.ts` |
| 409 | `SEPAY_CHUA_BAT` | Máy chủ chưa bật SePay (npm run sepay:khoa / ./deploy/rsmart.sh sepay). | `backend/src/sepay/sePayHandlers.ts` |
| 409 | `TON_KHO_KHONG_DU` | …: thiếu … … | `services/banHang.ts`, `services/inventory.ts` |
| 409 | `TONG_TIEN_DA_THAY_DOI` | Khuyến mại vừa thay đổi — khách cần trả …, POS đang thu … | `services/banHang.ts` |
| 409 | `TRUNG_MA_PLU` | Mã PLU … đã dùng cho … | `services/sanPham.ts` |
| 409 | `TRUNG_MA_VACH` | Mã vạch … đã dùng cho … — nhập mã vạch khác | `services/sanPham.ts` |
| 409 | `VI_PHAM_QUY_TAC_MOI` | … giá bán / khuyến mại đang chạy vi phạm quy tắc mới — sửa giá (Hàng hóa → Thiết lập giá) hoặc tạm dừng KM trước | `services/thietLap.ts` |
| 409 | `VUOT_SO_LUONG_NHAP_CUA_LO` | Lô … sẽ có …, vượt số đã nhập … | `services/inventory.ts` |
| 409 | `XUNG_DOT_PHIEN_BAN` | Hàng hóa vừa được người khác sửa — tải lại để xem bản mới nhất | `services/sanPham.ts` |
| 429 | `DANG_NHAP_TAM_KHOA` | Đăng nhập sai quá nhiều lần — thử lại sau … phút. | `backend/src/auth/phien.ts` |
| 429 | `XAC_THUC_TAM_KHOA` | Nhập sai mật khẩu người duyệt quá nhiều lần — thử lại sau … phút. | `handlers/banHang.ts` |

## Phụ lục — kiểu dữ liệu (188 kiểu, trích nguyên văn `frontend/src/api/types.ts`)

```ts
export interface ItemResponse<T> {
  data: T
}

export interface BaoCaoChayThu {
  /** Ngày có hóa đơn thật đầu tiên (giờ VN); null = chưa bán. */
  batDau: LocalDate | null
  homNay: LocalDate
  soNgayBanThat: number
  /** Ngày có hóa đơn trong khoảng từ batDau tới hôm nay. */
  soNgayCoBan: number
  mucTieu: MucTieuChayThu
  chiTieu: ChiTieuChayThu[]
  /** Tối đa 8 tuần gần nhất, mới nhất trước. */
  theoTuan: TuanChayThu[]
  lyDoTuChoiAi: Array<{ lyDo: string; soLan: number }>
  /** Tiến độ chuẩn bị mở bán (tồn đầu kỳ, giá đã xác minh, mã vạch thật) trên mặt hàng đang kinh doanh. */
  chuanBi: ChuanBiMoBan
  /** Tiến độ tới 90 ngày hóa đơn thật (điều kiện huấn luyện lại AI-01 — CLAUDE.md §16.3). */
  ngayToiHuanLuyenAi: number
}

// ---------------------------------------------------------------- Theo dõi chạy thử (Phase 7, DMC-25)
export interface MucTieuChayThu {
  /** Thời gian bán 5 món (trung vị, giây) tối đa. */
  giayBan5Mon: number
  /** Lệch tồn khi kiểm kê tối đa (% giá trị hàng được kiểm). */
  lechTonToiDaPhanTram: number
  /** Tỷ lệ mặt hàng đang bán có giao dịch tối thiểu (%). */
  tyLeMatHangCoGiaoDichPhanTram: number
  soNgayBanThatToiThieu: number
}

export interface ChiTieuChayThu {
  ma: ChiTieuChayThuMa
  ten: string
  /** Giá trị hiển thị sẵn (VD "24 giây", "1,3%"). */
  giaTri: string | null
  /** Mục tiêu hiển thị sẵn (VD "≤ 30 giây"); null = chỉ theo dõi. */
  mucTieu: string | null
  ketQua: KetQuaChiTieu
  ghiChu: string
}

export type ChiTieuChayThuMa =
  | 'THOI_GIAN_BAN'
  | 'LECH_TON'
  | 'MAT_HANG_CO_GIAO_DICH'
  | 'SO_NGAY_BAN_THAT'
  | 'HANG_HUY'
  | 'KHACH_HOI_HET_HANG'
  | 'DUYET_DE_XUAT_AI'

/** DAT / CHUA_DAT: có mục tiêu; THEO_DOI: chỉ theo dõi (chưa có mốc so); CHUA_CO_DU_LIEU. */
export type KetQuaChiTieu = 'DAT' | 'CHUA_DAT' | 'THEO_DOI' | 'CHUA_CO_DU_LIEU'

export interface TuanChayThu {
  /** Thứ Hai đầu tuần (giờ VN). */
  tu: LocalDate
  den: LocalDate
  soHoaDon: number
  /** Hóa đơn có đo thời gian (≤ 30 phút). */
  soHoaDonCoDo: number
  giayMoiHoaDonTrungVi: number | null
  /** Ước tính 5 món = trung vị giây/món × 5. */
  giay5MonUocTinh: number | null
  soPhieuKiemKho: number
  lechTonPhanTram: number | null
  soPhieuHuy: number
  /** Chỉ khi xem được giá vốn. */
  giaTriHuy?: Vnd
  khachHoiHetHang: number
  deXuatDuyet: number
  deXuatSua: number
  deXuatTuChoi: number
}

export interface ChuanBiMoBan {
  soMatHangDangBan: number
  coTon: number
  daXacMinhGia: number
  /** Có mã vạch phụ (mã in trên bao bì) hoặc mã PLU (hàng cân). */
  coMaVachThat: number
  /** Mặt hàng còn thiếu ít nhất một mục (theo nhóm hàng, tên). */
  conThieu: Array<{
    maSKU: string
    tenSanPham: string
    nhomHang: string
    maDonVi: string
    theoDoiHanSuDung: boolean
    giaBan: number
    thieuTon: boolean
    thieuGia: boolean
    thieuMaVach: boolean
  }>
}

export interface CauHinh {
  _id: string
  maCuaHang: string
  quyTacGiamGia: {
    /** Trần giảm của khuyến mại và đề xuất AI (%). */
    tranGiamToiDaPhanTram: number
    bienLaiGopToiThieuPhanTram: number
    donViLamTronGia: 100 | 500 | 1000
    /** Giảm tay ở POS tới ngưỡng này (%) cần GIAM_GIA_DONG; vượt ngưỡng cần GIAM_GIA_VUOT_NGUONG (DMC-07). */
    nguongGiamGiaThuNganPhanTram: number
  }
  tonKho: {
    choPhepBanAm: boolean
    soNgayCanhBaoHetHan: number
    soNgayNgungBanTruocHSD: number
    phuongPhapGiaVon: 'BINH_QUAN_DI_DONG'
  }
  tichDiem: { batTichDiem: boolean; soTienQuyDoi1Diem: Vnd | null; giaTri1DiemKhiDoi: Vnd | null }
  thue: {
    phuongPhapKeKhai: 'HO_KINH_DOANH' | 'KHAU_TRU'
    nhomNganhNghe: 'PHAN_PHOI_CUNG_CAP_HANG_HOA' | null
    tyLeGTGTTrenDoanhThuPhanTram: DecimalString | null
    tyLeTNCNTrenDoanhThuPhanTram: DecimalString | null
    giaBanDaGomThue: boolean
  }
  ai: {
    soGioCanhBaoDuLieuCu: number
    /** Phương pháp dự báo chính của AI-01 trên hóa đơn thật (DMC-22); thiếu = BASELINE_MA14. */
    phuongPhapDuBao?: PhuongPhapDuBao
    ngayDoiPhuongPhap?: IsoInstant | null
    nguoiDoiPhuongPhap?: string | null
    /** DMC-23 (S6): chế độ đề xuất theo module; thiếu = NGAM khi AI chạy trên hóa đơn thật, HIEN khi còn mô phỏng. */
    cheDoHienThi?: Partial<Record<'ai02' | 'ai03' | 'ai04', AiCheDo>>
    /** DMC-23 (S6): mô hình AI-01 huấn luyện lại quản lý đã bật; thiếu / null = mô hình mặc định. */
    moHinhDuBao?: string | null
    /** DMC-29 (S9): mục hệ số mùa vụ / lễ tết / thời tiết chủ cửa hàng đã sửa (thay hẳn mục mặc định cùng mã). */
    muaVu?: MucMuaVuDaSua[]
  }
  /** DMC-25: mục tiêu chạy thử (Phase 7); thiếu = mặc định MUC_TIEU_CHAY_THU_MAC_DINH. */
  chayThu?: Partial<MucTieuChayThu>
  /** Mẫu in hóa đơn dùng chung cả cửa hàng (DMC-18). */
  mauIn: MauIn
  ngayKhoiTao: LocalDate
  phienBanDuLieu: string
  ngayCapNhat: IsoInstant
}

/** Phương pháp dự báo AI-01 (Phase 6 · S3). Mặc định trung bình 14 ngày — chủ dự án chốt 17/11/2026. */
export type PhuongPhapDuBao = 'BASELINE_MA14' | 'MA14_THEO_THU' | 'TSB' | 'LGBM_V4' | 'LGBM_TSB' | 'TB_CO_VE'

/** S6: NGAM = AI tính và lưu để so với thực tế, chưa hiện cho duyệt; HIEN = hiện đề xuất. */
export type AiCheDo = 'NGAM' | 'HIEN'

/** DMC-29: Cau_hinh.ai.muaVu[]. */
export interface MucMuaVuDaSua {
  ma: string
  bat: boolean
  heSo?: HeSoNhom[]
  giaiDoan?: GiaiDoanMuaVu[]
  ngaySua: IsoInstant
  nguoiSua: string
}

// ---------------------------------------------------------------- S9: mùa vụ, lễ tết, thời tiết
/** % tăng (+) / giảm (−) của một nhóm hàng; maDanhMuc = nhóm lá / nhóm cha, '*' = mọi nhóm. */
export interface HeSoNhom {
  maDanhMuc: string
  phanTram: number
}

export interface GiaiDoanMuaVu {
  /** Ngày so với ngày sự kiện (âm = trước). */
  tu: number
  den: number
  ten: string
  heSo: HeSoNhom[]
}

export const MUC_TIEU_CHAY_THU_MAC_DINH: MucTieuChayThu = {
  giayBan5Mon: 30,
  lechTonToiDaPhanTram: 2,
  tyLeMatHangCoGiaoDichPhanTram: 70,
  soNgayBanThatToiThieu: 14,
}

/** Mẫu in hóa đơn (Cau_hinh.mauIn — DMC-18). */
export interface MauIn {
  khoGiay: '58' | '80'
  hienDiaChi: boolean
  hienSoDienThoai: boolean
  hienMaSoThue: boolean
  /** ≤ 120 ký tự. */
  loiCamOn: string
  /** ≤ 200 ký tự. */
  ghiChuCuoi: string
}

export interface ListResponse<T, M extends ListMeta = ListMeta> {
  data: T[]
  meta: M
}

// ---------- Khung phản hồi ----------
export interface ListMeta {
  total: number
  pageSize: number
  currentItem: number
}

export interface DatHangTomTat {
  maDatHang: string
  maKhachHang: string | null
  tenKhachHang: string
  soDienThoai: string | null
  trangThai: TrangThaiDatHang
  soDong: number
  tongTien: Vnd
  tienCoc: Vnd
  /** Khách còn phải trả khi lấy hàng = tổng − cọc. */
  conLai: Vnd
  ngayHenGiao: IsoInstant | null
  /** Đang giữ hàng và đã qua giờ hẹn. */
  quaHen: boolean
  maHoaDon: string | null
  thoiDiemTao: IsoInstant
  tenNguoiTao: string
}

// ---------- Đặt hàng của khách (DMC-26, chủ dự án chốt 19/11/2026) ----------
/** Đơn đang giữ hàng (DA_XAC_NHAN) → khách lấy ở POS (HOAN_THANH) hoặc hủy (DA_HUY). */
export type TrangThaiDatHang = 'DA_XAC_NHAN' | 'HOAN_THANH' | 'DA_HUY'

export interface DatHangListMeta extends ListMeta {
  tongHop: { dangGiu: number; quaHen: number; denHanHomNay: number }
}

export interface DatHang extends DatHangTomTat {
  chiTiet: DatHangDong[]
  phuongThucCoc: PhuongThucThanhToan | null
  ghiChu: string | null
  thoiDiemHoanThanh: IsoInstant | null
  lyDoHuy: string | null
  xuLyCoc: XuLyCoc | null
  tenNguoiHuy: string | null
  thoiDiemHuy: IsoInstant | null
  /** Phiếu thu / chi tiền cọc của đơn (sổ quỹ). */
  phieuCoc: Array<{
    maPhieu: string
    loaiPhieu: 'THU' | 'CHI'
    soTien: Vnd
    phuongThuc: PhuongThucThanhToan
    trangThai: string
  }>
}

export interface DatHangDong {
  dong: number
  maSKU: string
  tenSanPham: string
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: DecimalString
  soLuong: DecimalString
  soLuongQuyDoi: DecimalString
  donGia: Vnd
  giamGiaDong: Vnd
  thanhTien: Vnd
}

// ---------- Bán hàng (Phase 2 · Sprint UI-2) ----------
export type PhuongThucThanhToan = 'TIEN_MAT' | 'CHUYEN_KHOAN' | 'THE' | 'VI_DIEN_TU'

export type XuLyCoc = 'HOAN_COC' | 'GIU_COC'

/** POST /dat-hang — giá lấy theo giá bán hiện tại (chốt lúc đặt); giữ hàng theo mặt hàng ngay khi tạo. */
export interface DatHangBody {
  idempotencyKey: string
  maKhachHang: string
  chiTiet: Array<{ maSKU: string; maDonVi: string; soLuong: DecimalString; giamGiaDong: Vnd }>
  /** 0 = không cọc. > 0 cần ca đang mở + phương thức (phiếu thu "Tiền cọc đặt hàng"). */
  tienCoc: Vnd
  phuongThucCoc: PhuongThucThanhToan | null
  maGiaoDichCoc?: string | null
  ngayHenGiao: IsoInstant | null
  ghiChu: string | null
}

/** GET /dat-hang/nhac-viec — chuông + Tổng quan + nút "Lấy đơn đặt" trên POS. */
export interface DatHangNhacViec {
  dangGiu: number
  denHanHomNay: number
  quaHen: number
}

/** GET /doi-soat-chuyen-khoan — tình trạng phiếu thu chuyển khoản theo khoảng ngày. */
export interface DoiSoatTinhTrang {
  tuNgay: LocalDate
  denNgay: LocalDate
  phieu: Array<
    PhieuChuyenKhoanView & {
      ketQua: 'KHOP' | 'KHOP_TAY' | null
      ngayGiaoDichNganHang: LocalDate | null
      maThamChieuNganHang: string | null
      /** SEPAY = máy chủ tự đối soát qua SePay (DMC-30). */
      nguonDoiSoat: 'SAO_KE' | 'SEPAY' | null
    }
  >
  dongKhongKhop: Array<{
    ngayGiaoDich: LocalDate
    soTien: Vnd
    noiDung: string
    maThamChieuNganHang: string | null
    ghiChu: string | null
  }>
  tongHop: { soPhieu: number; daKhop: number; chuaKhop: number; tienChuaKhop: Vnd }
}

/** Phiếu thu chuyển khoản (sổ quỹ) khi đối soát. */
export interface PhieuChuyenKhoanView {
  maPhieu: string
  soTien: Vnd
  ngay: LocalDate
  thoiDiem: IsoInstant
  maChungTu: string | null
  nhomThuChi: NhomThuChi
  tenDoiTac: string | null
}

// ---------- Sổ quỹ ----------
export type NhomThuChi =
  | 'BAN_HANG'
  | 'THU_NO_KHACH'
  | 'THU_KHAC'
  | 'TRA_HANG_KHACH'
  | 'NHAP_HANG'
  | 'TRA_NO_NCC'
  | 'NCC_HOAN_TIEN'
  | 'CHI_PHI_VAN_HANH'
  | 'CHI_KHAC'
  /** Tiền mặt thừa (THU) / thiếu (CHI) khi kết ca — DMC-12. */
  | 'CHENH_LECH_KET_CA'
  /** Nhận cọc (THU) / hoàn cọc (CHI) đơn đặt hàng — DMC-26. */
  | 'COC_DAT_HANG'

export interface DoiSoatGhiKetQua {
  soKhop: number
  soKhopTay: number
  soKhongKhop: number
  soBoQua: number
}

/** POST /doi-soat-chuyen-khoan — ghi quyết định cho từng dòng (KHOP_TAY: ghép phiếu đúng số tiền; KHONG_KHOP: ghi chú). */
export interface DoiSoatGhiBody {
  tenFile: string | null
  /** SEPAY = các dòng lấy từ SePay (nút "Lấy từ SePay"); thiếu = file sao kê. */
  nguon?: 'SAO_KE' | 'SEPAY'
  dong: Array<DongSaoKeBody & { quyetDinh: QuyetDinhDoiSoat; maPhieu: string | null; ghiChu: string | null }>
}

// ---------- Đối soát chuyển khoản từ sao kê (DMC-28, chủ dự án chốt 19/11/2026) ----------
/** Một dòng tiền vào đọc từ file sao kê (trình duyệt đọc file — domain/saoKe.ts). */
export interface DongSaoKeBody {
  hang: number
  ngay: LocalDate
  thoiDiem: IsoInstant | null
  soTien: Vnd
  noiDung: string
  maThamChieu: string | null
}

export type QuyetDinhDoiSoat = 'KHOP' | 'KHOP_TAY' | 'KHONG_KHOP' | 'BO_QUA'

/** POST /doi-soat-chuyen-khoan/kiem-tra — xem trước, không ghi. */
export interface DoiSoatKiemTra {
  tuNgay: LocalDate
  denNgay: LocalDate
  dong: DoiSoatDongKetQua[]
  /** Phiếu thu chuyển khoản trong khoảng ngày của sao kê chưa thấy tiền. */
  phieuChuaKhop: PhieuChuyenKhoanView[]
}

export interface DoiSoatDongKetQua extends DongSaoKeBody {
  khoa: string
  ketQua: KetQuaGhepSaoKe
  maRsm: string | null
  phieu: PhieuChuyenKhoanView | null
}

export type KetQuaGhepSaoKe = 'KHOP' | 'LECH_SO_TIEN' | 'GOI_Y' | 'KHONG_RO' | 'DA_DOI_SOAT'

/** GET /doi-soat-chuyen-khoan/nhac-viec — phiếu chuyển khoản trước hôm nay (30 ngày) chưa đối soát. */
export interface DoiSoatNhacViec {
  chuaKhop: number
  tienChuaKhop: Vnd
}

export interface MaVachGiaKetQua {
  soMatHang: number
  soMaVachThem: number
  soGiaDoi: number
  /** Mặt hàng có giá được xác nhận (kể cả giá không đổi) → giaDaXacMinh = true. */
  soGiaXacMinh: number
}

export interface MaVachGiaDongKetQua {
  /** Thứ tự dòng trong danh sách gửi lên (0…). */
  dong: number
  maSKU: string | null
  tenSanPham: string | null
  maDonVi: string | null
  /** Mã vạch sẽ thêm (đã bỏ mã trùng chính mặt hàng này). */
  maVachThem: string[]
  giaCu: number | null
  giaMoi: number | null
  /** Lỗi theo field: maHang, maDonVi, maVach, giaBan. */
  loi: Record<string, string>
}

/** GET /tai-khoan/hien-tai — người dùng đang đăng nhập và quyền của họ (nguồn quyền cho giao diện). */
export interface TaiKhoanHienTai {
  nguoiDung: { maNguoiDung: string; hoTen: string; tenDangNhap: string }
  vaiTro: VaiTro
  /** Đăng nhập thật bằng mật khẩu tạm → giao diện chuyển sang trang đổi mật khẩu (mọi API khác trả 403). */
  batBuocDoiMatKhau: boolean
}

export interface VaiTro {
  maVaiTro: string
  tenVaiTro: string
  moTa: string | null
  quyen: Quyen[]
  laVaiTroHeThong: boolean
}

export type Quyen = (typeof QUYEN)[number]

// ---------- Phân quyền ----------
/** Danh sách quyền — khớp database/scripts/schema_def.py (QUYEN). */
export const QUYEN = [
  'HANG_HOA_XEM',
  'HANG_HOA_SUA',
  'GIA_VON_XEM',
  'GIA_BAN_SUA',
  'BAN_HANG',
  'GIAM_GIA_DONG',
  'GIAM_GIA_VUOT_NGUONG',
  'HOA_DON_HUY',
  'TRA_HANG',
  'DAT_HANG_NHAP',
  'NHAP_HANG',
  'TRA_HANG_NHAP',
  'KIEM_KHO',
  'XUAT_HUY',
  'KHACH_HANG_QUAN_LY',
  'NHA_CUNG_CAP_QUAN_LY',
  'KHUYEN_MAI_QUAN_LY',
  'SO_QUY_XEM',
  'SO_QUY_GHI',
  'KET_CA',
  'KET_CA_DUYET',
  'BAO_CAO_XEM',
  'BAO_CAO_LOI_NHUAN',
  'AI_XEM',
  'AI_DUYET',
  'CAU_HINH_SUA',
  'NGUOI_DUNG_QUAN_LY',
] as const

/** POST /phien (chỉ backend) — đăng nhập; thành công → cookie phiên HttpOnly + TaiKhoanHienTai. */
export interface DangNhapBody {
  tenDangNhap: string
  matKhau: string
}

/** POST /tai-khoan/doi-mat-khau (chỉ backend) — đổi mật khẩu của chính mình; bắt buộc khi đang dùng mật khẩu tạm. */
export interface DoiMatKhauBody {
  matKhauCu: string
  matKhauMoi: string
}

/** POST /sepay/dong-bo — đồng bộ ngay + tự đối soát. */
export interface DongBoSePayKetQua {
  giaoDichMoi: number
  daDoiSoat: number
}

/** GET /sepay/tien-ve?ma=XXXXXXXX&soTien=N — POS hỏi tiền chuyển khoản mã "RSM xxxxxxxx" đã về chưa. */
export interface TienVeSePay {
  /** DU = đủ đúng số; THUA / THIEU = có tiền mang mã nhưng lệch; CHUA_THAY; TAT = máy chủ chưa bật SePay. */
  trangThai: 'DU' | 'THUA' | 'THIEU' | 'CHUA_THAY' | 'TAT'
  /** Tổng tiền vào mang mã này (VND). */
  soTienDaNhan: Vnd
  thoiDiem: IsoInstant | null
  nganHang: string | null
  kiemLuc: IsoInstant
}

// ---------- SePay — tự xác nhận tiền chuyển khoản (chỉ backend, 06/12/2026) ----------
/** GET /sepay/trang-thai — không bao giờ chứa khóa. */
export interface TrangThaiSePay {
  /** Máy chủ có khóa SePay (API và / hoặc webhook) và không tắt. */
  bat: boolean
  hoiDinhKy: boolean
  webhook: boolean
  /** Số tài khoản nhận tiền (Thiết lập › Cửa hàng) mà máy chủ đang theo dõi; null = chưa khai. */
  soTaiKhoan: string | null
  lanDongBoCuoi: IsoInstant | null
  lanWebhookCuoi: IsoInstant | null
  giaoDichMoiNhat: IsoInstant | null
  /** Lỗi gần nhất khi gọi SePay (đã bỏ thông tin nhạy cảm); null = ổn. */
  loiCuoi: string | null
  /** Số giao dịch tiền vào máy chủ đang giữ (3 ngày gần nhất). */
  soGiaoDich: number
}

// ---------- Cửa hàng & cấu hình ----------
export interface CuaHang {
  _id: string
  maCuaHang: string
  tenCuaHang: string
  diaChi: string | null
  tinhThanh: string | null
  soDienThoai: string | null
  maSoThue: string | null
  muiGio: 'Asia/Ho_Chi_Minh'
  tienTe: 'VND'
  hoatDong24h: boolean
  gioMoCua: string | null
  gioDongCua: string | null
  trangThai: 'HOAT_DONG' | 'TAM_NGUNG'
  /**
   * Tài khoản nhận chuyển khoản để sinh VietQR động (DMC-08). null = chưa khai báo → POS chỉ hiện QR minh họa.
   * Màn hình khai báo + QR động + đối soát làm khi có backend (Phase 5+).
   */
  taiKhoanNhanTien: { maNganHang: string; soTaiKhoan: string; tenChuTaiKhoan: string } | null
  ngayTao: IsoInstant
}

/** GET /danh-muc — danh sách phẳng; client tự dựng cây theo maDanhMucCha. */
export interface DanhMuc {
  maDanhMuc: string
  tenDanhMuc: string
  maDanhMucCha: string | null
  capDo: number
  laDanhMucLa: boolean
  thuTu: number
  /** Số sản phẩm thuộc nhóm này và mọi nhóm con. */
  soSanPham: number
}

export interface DonViHienThi {
  maDonVi: string
  tenDonVi: string
  choPhepSoLe: boolean
  soChuSoThapPhan: number
}

/** GET /thuong-hieu */
export interface ThuongHieu {
  maThuongHieu: string
  tenThuongHieu: string
  laNhanHangRieng: boolean
  dangKinhDoanh: boolean
  soSanPham: number
}

export interface SanPhamListMeta extends ListMeta {
  /** Tổng hợp trên TOÀN BỘ kết quả lọc (không chỉ trang hiện tại). */
  tongHop: {
    giaTriTonTheoGiaBan: Vnd
    /** Chỉ có khi có quyền GIA_VON_XEM. */
    giaTriTonTheoGiaVon?: Vnd
    soHetHang: number
    soCoLoHetHan: number
    /** Có bản ghi dữ liệu mô phỏng → giao diện phải gắn nhãn "Dữ liệu mô phỏng" (CLAUDE.md INV-11). */
    coDuLieuMoPhong: boolean
  }
}

/** GET /san-pham/:maSKU */
export interface SanPhamChiTiet extends SanPhamListItem {
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonThamKhao?: Vnd
  tonKho: {
    soLuongTon: DecimalString
    soLuongDaGiuCho: DecimalString
    soLuongDatHangChoNhap: DecimalString
    soLuongCoTheBan: DecimalString
    mucTonToiThieu: DecimalString | null
    mucTonToiDa: DecimalString | null
  }
  /** Mọi lô của SKU, theo thứ tự FEFO (lô hết hạn nằm đầu vì HSD sớm nhất). */
  lo: LoHangChiTiet[]
}

/**
 * Một dòng trong danh sách hàng hóa (GET /api/v1/san-pham).
 * Tồn kho tính theo FEFO (domain/fefo.ts) tại "hôm nay" của máy chủ, giờ Việt Nam.
 * Giá vốn là dữ liệu nhạy cảm: chỉ có field `giaVonBinhQuan` khi vai trò có quyền GIA_VON_XEM
 * (không có quyền → field KHÔNG xuất hiện; có quyền nhưng chưa có giá vốn → null).
 */
export interface SanPhamListItem extends Omit<SanPham, 'giaVonThamKhao' | 'donViQuyDoi'> {
  tenDanhMuc: string
  tenDanhMucCha: string | null
  tenThuongHieu: string | null
  donVi: DonViHienThi
  donViQuyDoi: Array<DonViQuyDoi & { tenDonVi: string }>
  /** Tồn vật lý (đơn vị cơ bản), gồm cả lô hết hạn chờ xuất hủy. */
  soLuongTon: DecimalString
  /** Có thể bán = Σ lô còn bán được − giữ chỗ, không âm. */
  soLuongCoTheBan: DecimalString
  /** Tồn nằm trong lô đã hết hạn (chờ xuất hủy). */
  soLuongHetHan: DecimalString
  soLoHetHanConTon: number
  /** HSD của lô sẽ bán tiếp theo (lô FEFO đầu tiên còn bán được); null nếu không có. */
  hsdGanNhat: LocalDate | null
  giaVonBinhQuan?: Vnd | null
  /** Giá vốn dùng để kiểm sàn biên khi đặt giá = max(giá vốn tham khảo, giá vốn bình quân). Chỉ có khi có GIA_VON_XEM. */
  giaVonKiemSanBien?: Vnd
  /** Combo (DMC-27): thành phần kèm tên + có thể bán; "có thể bán" của combo = số bộ ghép được. */
  thanhPhanComboChiTiet?: ThanhPhanComboHienThi[]
  /** Combo không bán được vì thành phần ngừng kinh doanh (tên thành phần) — null khi bán được. */
  canhBaoCombo?: string | null
}

export interface SanPham {
  _id: string
  maSKU: string
  maSKUCu: string[]
  tenSanPham: string
  maVach: string
  maVachPhu: string[]
  maPLU: string | null
  maDanhMuc: string
  maThuongHieu: string | null
  maDonVi: string
  donViQuyDoi: DonViQuyDoi[]
  loaiHang: 'HANG_HOA' | 'DICH_VU' | 'COMBO'
  /** Hàng COMBO (DMC-27): thành phần + số lượng (đơn vị cơ bản của thành phần) trong 1 combo. Vắng với hàng thường. */
  thanhPhanCombo?: ThanhPhanCombo[]
  giaBan: Vnd
  giaVonThamKhao: Vnd
  quyCach: string | null
  theoDoiHanSuDung: boolean
  deHong: boolean
  dieuKienBaoQuan: DieuKienBaoQuan
  soNgayCanhBaoHSD: number | null
  hanCheDoTuoi: 18 | null
  thueSuatGTGT: 0 | 5 | 8 | 10 | null
  moTa: string | null
  anhSanPham: string[]
  dangKinhDoanh: boolean
  loaiDuLieu: LoaiDuLieu
  giaDaXacMinh: boolean
  nguonGia: string
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

export interface DonViQuyDoi {
  maDonVi: string
  heSoQuyDoi: DecimalString
  giaBan: Vnd
  maVach: string
}

export interface ThanhPhanCombo {
  maSKU: string
  soLuong: DecimalString
}

// ---------- Hàng hóa ----------
export type DieuKienBaoQuan = 'THUONG' | 'MAT' | 'DONG_LANH'

export type LoaiDuLieu = 'MO_PHONG' | 'THAT' | 'NHAP_KIOTVIET'

/** Thành phần combo khi hiển thị (danh sách / chi tiết hàng hóa). */
export interface ThanhPhanComboHienThi extends ThanhPhanCombo {
  tenSanPham: string
  tenDonVi: string
  soLuongCoTheBan: DecimalString
  dangKinhDoanh: boolean
}

export interface LoHangChiTiet {
  maLoHang: string
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  ngayNhap: IsoInstant
  ngaySanXuat: LocalDate | null
  hanSuDung: LocalDate | null
  soLuongNhap: DecimalString
  soLuongTon: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaNhap?: Vnd
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
  /** Lô còn bán được hôm nay. */
  banDuoc: boolean
  /** Thứ tự xuất FEFO trong các lô còn bán được (1 = bán trước); null nếu không bán được. */
  thuTuFefo: number | null
  loaiDuLieu: LoaiDuLieu
}

/** GET /san-pham/:maSKU/lich-su-gia — mới nhất trước. */
export interface LichSuGiaDong {
  maDonVi: string
  tenDonVi: string
  giaBan: Vnd
  hieuLucTu: IsoInstant
  hieuLucDen: IsoInstant | null
  nguon: 'KHOI_TAO' | 'THU_CONG' | 'AI_03_DA_DUYET' | 'IMPORT'
  nguoiThucHien: string
  ghiChu: string | null
}

/** GET /san-pham/:maSKU/the-kho — mới nhất trước. */
export interface TheKhoDong {
  thuTu: number
  maLoHang: string
  loaiGiaoDich: LoaiGiaoDichKho
  maChungTu: string
  soLuongThayDoi: DecimalString
  tonSauGiaoDich: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
  giaTriThayDoi?: Vnd
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  nguoiThucHien: string
}

export type LoaiGiaoDichKho =
  | 'TON_DAU_KY'
  | 'NHAP_HANG'
  | 'BAN_HANG'
  | 'TRA_HANG'
  | 'TRA_HANG_NHAP'
  | 'KIEM_KHO'
  | 'XUAT_HUY'
  | 'HUY_HOA_DON'
  | 'HUY_TRA_HANG'
  | 'DIEU_CHINH'

export interface CapNhatGiaKetQua {
  soThayDoi: number
}

/** PATCH /bang-gia — đổi giá hàng loạt; tất cả hợp lệ mới lưu. */
export interface CapNhatGiaBody {
  thayDoi: Array<{ maSKU: string; maDonVi: string; giaBan: Vnd }>
  ghiChu: string | null
}

/** PUT /san-pham/:maSKU — `phienBan` = ngayCapNhat client đang xem (chống ghi đè thay đổi của người khác → 409). */
export interface SanPhamUpdateBody extends SanPhamInput {
  phienBan: IsoInstant
}

export interface LoHangListItem {
  maLoHang: string
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  theoDoiHanSuDung: boolean
  soNgayCanhBaoHSD: number | null
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  ngayNhap: IsoInstant
  ngaySanXuat: LocalDate | null
  hanSuDung: LocalDate | null
  soLuongNhap: DecimalString
  soLuongTon: DecimalString
  trangThai: 'HOAT_DONG' | 'TAM_KHOA'
  banDuoc: boolean
  hetHan: boolean
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonBinhQuan?: Vnd | null
  /** Giá nhập thực / đơn vị cơ bản của lô — chỉ có khi có quyền GIA_VON_XEM. */
  giaNhap?: Vnd
  maChungTuNhap: string
  loaiDuLieu: LoaiDuLieu
}

export interface LoHangListMeta extends ListMeta {
  tongHop: { soLo: number; giaTriTheoGiaVon?: Vnd }
}

export interface PhieuKiemKhoTomTat {
  maPhieuKiemKho: string
  trangThai: TrangThaiKiemKho
  soDong: number
  soDongLech: number
  tongChenhLechTang: DecimalString
  tongChenhLechGiam: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongGiaTriChenhLech?: Vnd
  /** Phiếu nhập KIEM_KE_THUA sinh khi cân bằng (null nếu không có dòng vượt số đã nhập của lô) — DMC-02. */
  maPhieuNhapThua: string | null
  ngayNghiepVu: LocalDate
  thoiDiemCanBang: IsoInstant | null
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

// ---------- Kiểm kho ----------
export type TrangThaiKiemKho = 'PHIEU_TAM' | 'DA_CAN_BANG' | 'DA_HUY'

export interface PhieuKiemKho extends PhieuKiemKhoTomTat {
  chiTiet: PhieuKiemKhoDong[]
}

export interface PhieuKiemKhoDong {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  maLoHang: string
  hanSuDung: LocalDate | null
  tonHeThong: DecimalString
  /** null = chưa đếm (chỉ ở phiếu tạm / đã hủy — DMC-01). */
  tonThucTe: DecimalString | null
  chenhLech: DecimalString | null
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
  giaTriChenhLech?: Vnd | null
  /** Lô mới nhận phần đếm vượt số đã nhập của lô, tạo bằng phiếu nhập kiểm kê thừa khi cân bằng (DMC-02). */
  maLoHangThua: string | null
}

export interface PhieuKiemKhoBody {
  /** tonThucTe = null: chưa đếm — chỉ được khi lưu phiếu tạm (canBang = false). */
  chiTiet: Array<{ maSKU: string; maLoHang: string; tonThucTe: DecimalString | null }>
  ghiChu: string | null
  canBang: boolean
}

export interface PhieuXuatHuyTomTat {
  maPhieuXuatHuy: string
  lyDo: LyDoXuatHuy
  trangThai: TrangThaiXuatHuy
  soDong: number
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongGiaTri?: Vnd
  ngayNghiepVu: LocalDate
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

// ---------- Xuất hủy ----------
export type LyDoXuatHuy = 'HET_HAN' | 'HONG' | 'MAT' | 'KHAC'

export type TrangThaiXuatHuy = 'PHIEU_TAM' | 'HOAN_THANH' | 'DA_HUY'

export interface PhieuXuatHuy extends PhieuXuatHuyTomTat {
  chiTiet: PhieuXuatHuyDong[]
}

export interface PhieuXuatHuyDong {
  maSKU: string
  tenSanPham: string
  donVi: DonViHienThi
  maLoHang: string
  hanSuDung: LocalDate | null
  soLuongQuyDoi: DecimalString
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
  giaTri?: Vnd
}

export interface PhieuXuatHuyBody {
  lyDo: LyDoXuatHuy
  chiTiet: Array<{ maSKU: string; maLoHang: string; soLuongQuyDoi: DecimalString }>
  ghiChu: string | null
  hoanThanh: boolean
}

export interface CaLamViec {
  maCa: string
  maNguoiDung: string
  tenNguoiDung: string
  thoiDiemMo: IsoInstant
  thoiDiemDong: IsoInstant | null
  tienDauCa: Vnd
  tienMatThuTrongCa: Vnd
  tienMatChiTrongCa: Vnd
  /** Ca đang mở: tính tại lúc đọc = đầu ca + thu − chi. */
  tienCuoiCaDuKien: Vnd
  tienCuoiCaThucTe: Vnd | null
  chenhLech: Vnd | null
  trangThai: 'DANG_MO' | 'DA_DONG'
  nguoiDuyet: string | null
  ghiChu: string | null
  soHoaDon: number
  /** Σ khách trả của hóa đơn hoàn thành trong ca. */
  doanhThu: Vnd
  theoPhuongThuc: Record<PhuongThucThanhToan, Vnd>
  soPhieuTra: number
  tienHoan: Vnd
}

export interface MoCaBody {
  tienDauCa: Vnd
  ghiChu: string | null
}

export interface KetCaBody {
  tienCuoiCaThucTe: Vnd
  ghiChu: string | null
  /** Người duyệt chênh lệch (có quyền KET_CA_DUYET). */
  maNguoiDuyet: string | null
  /**
   * Mật khẩu đăng nhập của người duyệt, nhập tại quầy (Phase 5 · B4). Backend bắt buộc khi người kết ca nhờ người khác
   * duyệt; bản demo không có mật khẩu → bỏ qua. Không lưu, không log.
   */
  matKhauNguoiDuyet: string | null
}

export interface HoaDonTomTat {
  maHoaDon: string
  thoiDiemBan: IsoInstant
  ngayNghiepVu: LocalDate
  maCa: string | null
  maNguoiBan: string
  tenNguoiBan: string
  maKhachHang: string | null
  tenKhachHang: string
  soDong: number
  tongTienHang: Vnd
  giamGiaHoaDon: Vnd
  tongThanhToan: Vnd
  phuongThuc: PhuongThucThanhToan[]
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  coTraHang: boolean
  /** Bán lúc mất mạng, gửi lên sau (thoiDiemBan = lúc bán thật trên máy POS). */
  banOffline: boolean
  /** Hóa đơn lấy hàng của đơn đặt (DMC-26). */
  maDatHang: string | null
  /** Tiền cọc của đơn đặt đã thu trước, trừ vào hóa đơn. */
  tienCocTru: Vnd
}

export interface HoaDonListMeta extends ListMeta {
  tongHop: { soHoaDon: number; doanhThu: Vnd; giamGia: Vnd }
}

export interface HoaDon extends HoaDonTomTat {
  chiTiet: HoaDonDong[]
  khuyenMaiHoaDon: KhuyenMaiApDung[]
  /** Chỉ có trong phản hồi tạo hóa đơn: cảnh báo cho thu ngân (VD quà tặng không đủ hàng). */
  canhBao?: string[]
  thanhToan: Array<{ phuongThuc: PhuongThucThanhToan; soTien: Vnd; maGiaoDich: string | null }>
  tienKhachDua: Vnd | null
  tienThua: Vnd | null
  lyDoHuy: string | null
  ghiChu: string | null
  traHang: Array<{ maTraHang: string; thoiDiem: IsoInstant; tongTienHoan: Vnd }>
}

export interface HoaDonDong {
  dong: number
  maSKU: string
  tenSanPham: string
  maDonVi: string
  tenDonVi: string
  heSoQuyDoi: DecimalString
  soLuong: DecimalString
  soLuongQuyDoi: DecimalString
  donGia: Vnd
  giamGiaDong: Vnd
  khuyenMai: KhuyenMaiApDung[]
  /** Dòng hàng tặng (KM mua X tặng Y) — thành tiền 0. */
  laHangTang: boolean
  giamGiaHoaDonPhanBo: Vnd
  thanhTien: Vnd
  lo: Array<DongLoBody & { hanSuDung: LocalDate | null }>
  /** Đã trả (đơn vị giao dịch) và đã hoàn (VND) — để giới hạn trả hàng. */
  soLuongDaTra: DecimalString
  daHoan: Vnd
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  giaVonDonVi?: Vnd
}

export interface KhuyenMaiApDung {
  maKhuyenMai: string
  tenKhuyenMai: string
  soTienGiam: Vnd
}

export interface DongLoBody {
  maLoHang: string
  soLuongQuyDoi: DecimalString
}

/** POST /hoa-don — POS gửi; máy chủ tự tính lại toàn bộ tiền (không tin số tiền client tính). */
export interface HoaDonBody {
  idempotencyKey: string
  chiTiet: Array<{
    maSKU: string
    maDonVi: string
    soLuong: DecimalString
    donGia: Vnd
    giamGiaDong: Vnd
    lo: DongLoBody[] | null
  }>
  giamGiaHoaDon: Vnd
  thanhToan: Array<{ phuongThuc: PhuongThucThanhToan; soTien: Vnd; maGiaoDich: string | null }>
  tienKhachDua: Vnd | null
  xacNhanDoTuoi: boolean
  ghiChu: string | null
  /** Khách hàng (null = khách lẻ). Chưa hỗ trợ ghi nợ. */
  maKhachHang: string | null
  /**
   * Hóa đơn bán lúc MẤT MẠNG, gửi lên khi có mạng lại (Phase 5 · B6). Máy chủ kiểm giá theo lịch sử giá và khuyến mại
   * tại `thoiDiemBan`; thiếu tồn → tự lập phiếu kiểm kho (kiểm kê thừa) rồi ghi hóa đơn. Vắng = bán bình thường.
   */
  banOffline?: boolean
  /** Thời điểm bán thật trên máy POS (chỉ khi banOffline) — trong ca đang mở, không quá 24 giờ. */
  thoiDiemBan?: IsoInstant | null
  /** Số giây từ món đầu tiên tới lúc thanh toán (đo chạy thử — DMC-25). Vắng / sai = không đo, không chặn bán. */
  thoiGianBanGiay?: number | null
  /**
   * Lấy hàng của đơn đặt (DMC-26): dòng phải đúng các dòng của đơn (giá chốt lúc đặt, không áp khuyến mại); Σ thanhToan =
   * tổng − tiền cọc; không bán offline.
   */
  maDatHang?: string | null
}

/**
 * GET /pos/hang-hay-ban — tab "Hay bán" của lưới chọn hàng nhanh trên POS (không có máy quét mã vạch — chủ dự án chốt
 * 19/11/2026): mặt hàng bán nhiều nhất 30 ngày qua theo sổ kho; chưa đủ số bán → gợi ý theo dự báo AI-01.
 */
export interface PosHangHayBan {
  nguon: 'HOA_DON' | 'DU_BAO' | 'TRONG'
  soNgay: number
  maSKU: string[]
}

export interface TraHang {
  maTraHang: string
  maHoaDonGoc: string | null
  maCa: string | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  nguoiTao: string
  tenNguoiTao: string
  tongTienHoan: Vnd
  phuongThucHoan: PhuongThucThanhToan
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  ghiChu: string | null
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    tenDonVi: string
    soLuong: DecimalString
    dongHoaDonGoc: number | null
    donGiaHoan: Vnd
    thanhTienHoan: Vnd
    nhapLaiKho: boolean
    lo: DongLoBody[]
  }>
}

export interface TraHangBody {
  idempotencyKey: string
  maHoaDonGoc: string
  chiTiet: Array<{ dong: number; soLuong: DecimalString; nhapLaiKho: boolean }>
  phuongThucHoan: PhuongThucThanhToan
  ghiChu: string | null
}

export interface BaoCaoKhachHoi {
  tuNgay: LocalDate
  denNgay: LocalDate
  tongLan: number
  theoMatHang: KhachHoiMatHang[]
  hangChuaKinhDoanh: Array<{ moTa: string; soLan: number; lanCuoi: IsoInstant }>
  /** 200 lần ghi gần nhất trong khoảng. */
  ganDay: NhuCauBiMat[]
}

export interface KhachHoiMatHang {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  soLan: number
  /** Số ngày khác nhau có khách hỏi trong khoảng. */
  soNgay: number
  /** Tổng số lượng khách cần (chỉ các lần có ghi số lượng). */
  soLuongUocTinh: DecimalString
  lanCuoi: IsoInstant
  /** Có thể bán lúc xem báo cáo (FEFO, trừ giữ chỗ / hết hạn). */
  soLuongCoTheBan: DecimalString
}

export interface NhuCauBiMat {
  id: string
  maSKU: string | null
  tenSanPham: string | null
  tenDonVi: string | null
  moTaHangHoa: string | null
  soLuongUocTinh: DecimalString | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  maNguoiDung: string
  tenNguoiDung: string
  maCa: string | null
  /** true = cùng người vừa ghi cùng mặt hàng trong 60 giây (bấm lặp) — trả lại lần ghi trước, không ghi thêm. */
  trung: boolean
}

// ---------------------------------------------------------------- Khách hỏi mà hết hàng (Nhu_cau_bi_mat, 18/11/2026)
/** Ghi một lần khách hỏi mua mà không có (đủ) hàng: mặt hàng đang có (`maSKU`) HOẶC hàng chưa kinh doanh (`moTaHangHoa`). */
export interface NhuCauBiMatBody {
  maSKU: string | null
  moTaHangHoa: string | null
  /** Số lượng khách cần, theo đơn vị cơ bản của mặt hàng; null = không hỏi số lượng. */
  soLuongUocTinh: DecimalString | null
}

export interface KhachHang {
  maKhachHang: string
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  tenNhom: string | null
  gioiTinh: 'NAM' | 'NU' | 'KHAC' | null
  ngaySinh: LocalDate | null
  diaChi: string | null
  email: string | null
  tongChiTieu: Vnd
  soHoaDon: number
  lanMuaCuoi: IsoInstant | null
  dangHoatDong: boolean
  ghiChu: string | null
  /** MO_PHONG = khách mô phỏng (tên/SĐT ngẫu nhiên) — giao diện phải gắn nhãn (INV-11). */
  loaiDuLieu: LoaiDuLieu
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

export interface KhachHangListMeta extends ListMeta {
  tongHop: { tongChiTieu: Vnd; coDuLieuMoPhong: boolean }
}

export interface KhachHangChiTiet extends KhachHang {
  /** Số hóa đơn đã dùng từng KM (giới hạn lượt / khách). */
  luotDaDungKhuyenMai: Record<string, number>
}

export interface KhachHangBody {
  tenKhachHang: string
  soDienThoai: string | null
  maNhom: string | null
  gioiTinh: 'NAM' | 'NU' | 'KHAC' | null
  ngaySinh: LocalDate | null
  diaChi: string | null
  email: string | null
  ghiChu: string | null
  dangHoatDong: boolean
}

export interface NhaCungCap {
  maNhaCungCap: string
  tenNhaCungCap: string
  soDienThoai: string | null
  email: string | null
  diaChi: string | null
  maSoThue: string | null
  /** Cửa hàng đang nợ NCC (âm = NCC đang nợ lại cửa hàng). */
  congNo: Vnd
  dangHopTac: boolean
  ghiChu: string | null
  loaiDuLieu: LoaiDuLieu
  soSanPham: number
  /** Σ tổng cộng phiếu nhập đã hoàn thành (trừ tồn đầu kỳ) — chỉ có khi có quyền GIA_VON_XEM. */
  tongNhap?: Vnd
  lanNhapCuoi: IsoInstant | null
}

export interface NhaCungCapListMeta extends ListMeta {
  tongHop: { tongCongNo: Vnd; soConNo: number; coDuLieuMoPhong: boolean }
}

export interface NhaCungCapBody {
  tenNhaCungCap: string
  soDienThoai: string | null
  email: string | null
  diaChi: string | null
  maSoThue: string | null
  dangHopTac: boolean
  ghiChu: string | null
}

/** GET /nha-cung-cap/:ma/cong-no — sổ công nợ (cũ → mới), dư nợ lũy kế. */
export interface CongNoNccDong {
  thoiDiem: IsoInstant
  loai: 'NHAP_HANG' | 'TRA_NO' | 'TRA_HANG_NHAP'
  maChungTu: string
  /** Tăng nợ (nhập chưa trả). */
  tang: Vnd
  /** Giảm nợ (trả nợ, trả hàng chưa hoàn tiền). */
  giam: Vnd
  duNo: Vnd
  ghiChu: string | null
}

/** GET /nha-cung-cap/:ma/san-pham — điều kiện mua theo SKU (đầu vào AI-04). */
export interface NccSanPham {
  maSKU: string
  tenSanPham: string
  donViCoBan: DonViHienThi
  maDonViNhap: string
  tenDonViNhap: string
  heSoQuyDoi: DecimalString
  /** Giá nhập gần nhất / đơn vị cơ bản — chỉ có khi có quyền GIA_VON_XEM. */
  giaNhapGanNhat?: Vnd | null
  moq: DecimalString | null
  quyCachDongGoi: DecimalString | null
  leadTimeNgay: number | null
  nguonLeadTime: NguonLeadTime
  lichGiao: number[] | null
  laNhaCungCapChinh: boolean
  soLuongCoTheBan: DecimalString
  ngayCapNhat: IsoInstant
}

export type NguonLeadTime = 'CONTRACTED' | 'MEASURED' | 'ESTIMATED' | 'UNKNOWN'

export interface NccSanPhamBody {
  maSKU: string
  maDonViNhap: string
  giaNhapGanNhat: Vnd | null
  moq: DecimalString | null
  quyCachDongGoi: DecimalString | null
  leadTimeNgay: number | null
  nguonLeadTime: 'CONTRACTED' | 'ESTIMATED' | 'UNKNOWN'
  lichGiao: number[] | null
  laNhaCungCapChinh: boolean
}

export interface ThanhToanNccBody {
  soTien: Vnd
  phuongThuc: 'TIEN_MAT' | 'CHUYEN_KHOAN'
  ghiChu: string | null
}

// ---------- Đối tác (Phase 2 · Sprint UI-3) ----------
export interface NhomKhachHang {
  maNhom: string
  tenNhom: string
  moTa: string | null
  soKhachHang: number
}

export interface NhomKhachHangBody {
  tenNhom: string
  moTa: string | null
}

export interface DatHangNhapTomTat {
  maDatHangNhap: string
  maNhaCungCap: string
  tenNhaCungCap: string
  trangThai: TrangThaiDatHangNhap
  nguonDeXuat: 'THU_CONG' | 'AI-04'
  ngayDatHang: IsoInstant
  ngayDuKienGiao: LocalDate | null
  soDong: number
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongTienDuKien?: Vnd
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

// ---------- Mua hàng ----------
export type TrangThaiDatHangNhap = 'NHAP' | 'DA_GUI' | 'NHAN_MOT_PHAN' | 'HOAN_THANH' | 'DA_HUY'

export interface DatHangNhap extends DatHangNhapTomTat {
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    donViCoBan: DonViHienThi
    maDonVi: string
    tenDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    soLuongQuyDoiDaNhan: DecimalString
    /** Chỉ có khi có quyền GIA_VON_XEM. */
    donGiaDuKien?: Vnd
  }>
  phieuNhap: Array<{ maPhieuNhap: string; trangThai: TrangThaiPhieuNhap; thoiDiemNhap: IsoInstant }>
}

export type TrangThaiPhieuNhap = 'PHIEU_TAM' | 'HOAN_THANH' | 'DA_HUY'

export interface DatHangNhapBody {
  maNhaCungCap: string
  ngayDuKienGiao: LocalDate | null
  chiTiet: Array<{ maSKU: string; maDonVi: string; soLuong: DecimalString; donGiaDuKien: Vnd }>
  ghiChu: string | null
  trangThai: 'NHAP' | 'DA_GUI'
}

export interface PhieuNhapTomTat {
  maPhieuNhap: string
  /** KIEM_KE_THUA: sinh khi cân bằng kho cho phần đếm vượt số đã nhập của lô (DMC-02). */
  loaiPhieu: 'NHAP_MUA' | 'TON_DAU_KY' | 'KIEM_KE_THUA'
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  /** Chỉ KIEM_KE_THUA: phiếu kiểm kho sinh ra phiếu nhập này. */
  maPhieuKiemKho: string | null
  maDatHangNhap: string | null
  trangThai: TrangThaiPhieuNhap
  thoiDiemNhap: IsoInstant
  ngayNghiepVu: LocalDate
  soDong: number
  /** Tiền — chỉ có khi có quyền GIA_VON_XEM. */
  tongCong?: Vnd
  daTra?: Vnd
  conNo?: Vnd
  ghiChu: string | null
  nguoiTao: string
  thoiDiemTao: IsoInstant
}

export interface PhieuNhap extends PhieuNhapTomTat {
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    donViCoBan: DonViHienThi
    theoDoiHanSuDung: boolean
    maDonVi: string
    tenDonVi: string
    heSoQuyDoi: DecimalString
    soLuong: DecimalString
    soLuongQuyDoi: DecimalString
    donGia?: Vnd
    giamGia?: Vnd
    thanhTien?: Vnd
    /** null khi phiếu tạm (lô tạo lúc hoàn thành). */
    maLoHang: string | null
    ngaySanXuat: LocalDate | null
    hanSuDung: LocalDate | null
    soLoNhaSanXuat: string | null
  }>
  tongTienHang?: Vnd
  giamGiaPhieu?: Vnd
  chiPhiNhap?: Vnd
  lyDoHuy: string | null
  phieuChi: Array<{ maPhieu: string; soTien: Vnd; phuongThuc: PhuongThucThanhToan }>
}

export interface PhieuNhapBody {
  maNhaCungCap: string
  maDatHangNhap: string | null
  chiTiet: Array<{
    maSKU: string
    maDonVi: string
    soLuong: DecimalString
    donGia: Vnd
    giamGia: Vnd
    ngaySanXuat: LocalDate | null
    hanSuDung: LocalDate | null
    soLoNhaSanXuat: string | null
  }>
  giamGiaPhieu: Vnd
  chiPhiNhap: Vnd
  daTra: Vnd
  phuongThucTra: 'TIEN_MAT' | 'CHUYEN_KHOAN'
  ghiChu: string | null
  hoanThanh: boolean
}

export interface TraHangNhap {
  maTraHangNhap: string
  maNhaCungCap: string
  tenNhaCungCap: string
  maPhieuNhapGoc: string | null
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  /** Chỉ có khi có quyền GIA_VON_XEM. */
  tongTien?: Vnd
  nccDaHoanTien?: Vnd
  ghiChu: string | null
  nguoiTao: string
  chiTiet: Array<{
    dong: number
    maSKU: string
    tenSanPham: string
    tenDonVi: string
    soLuong: DecimalString
    maLoHang: string
    hanSuDung: LocalDate | null
    donGiaTra?: Vnd
    thanhTien?: Vnd
  }>
}

export interface TraHangNhapBody {
  maNhaCungCap: string
  maPhieuNhapGoc: string | null
  chiTiet: Array<{ maLoHang: string; soLuongQuyDoi: DecimalString; donGiaTra: Vnd }>
  nccDaHoanTien: Vnd
  phuongThucHoan: 'TIEN_MAT' | 'CHUYEN_KHOAN'
  ghiChu: string | null
}

export interface TonDauKyTrangThai {
  /** false = đã có hóa đơn → không nhập tồn đầu kỳ nữa. */
  duocNhap: boolean
  /** Lô mô phỏng còn trong database (nên khởi tạo chế độ bán thật trước). */
  soLoMoPhong: number
  soMatHangCoTon: number
  soMatHangDangBan: number
  phieu: Array<{
    maPhieuNhap: string
    thoiDiemNhap: IsoInstant | null
    soDong: number
    tongCong: Vnd
    nguoiTao: string
  }>
}

/** Tồn đầu kỳ khi bắt đầu bán thật (chủ dự án chốt 18/11/2026: file Excel/CSV + sửa trên màn hình). */
export interface TonDauKyDong {
  /** Mã hàng (SPxxxxxx) hoặc mã vạch. */
  maHang: string
  /** Trống = đơn vị cơ bản. */
  maDonVi: string | null
  soLuong: DecimalString
  /** dd/mm/yyyy hoặc yyyy-mm-dd; bắt buộc với hàng theo dõi HSD. */
  hanSuDung: string | null
  ngaySanXuat: string | null
  /** Giá vốn / đơn vị của dòng; null = giá nhập gần nhất NCC chính → giá vốn tham khảo. */
  giaVon: Vnd | null
}

export interface TonDauKyDongKetQua {
  dong: number
  maSKU: string | null
  tenSanPham: string | null
  maDonVi: string | null
  heSoQuyDoi: DecimalString
  soLuong: string
  soLuongQuyDoi: DecimalString | null
  hanSuDung: LocalDate | null
  ngaySanXuat: string | null
  giaVon: Vnd | null
  nguonGiaVon: 'NHAP_TAY' | 'GIA_NHAP_NCC_CHINH' | 'GIA_VON_THAM_KHAO' | null
  thanhTien: Vnd
  loi: Record<string, string>
}

export interface KhuyenMai extends KhuyenMaiQuyTac {
  tenKhuyenMai: string
  moTa: string | null
  tinhTrang: TinhTrangKhuyenMai
  /** Hàng tặng kèm tên, đơn vị, giá (để POS hiển thị dòng quà tặng). */
  hangTangChiTiet: Array<{
    maSKU: string
    tenSanPham: string
    soLuong: DecimalString
    maDonVi: string
    tenDonVi: string
    giaBan: Vnd
    hanCheDoTuoi: 18 | null
  }>
  nguonDeXuat: 'THU_CONG' | 'AI-03'
  maDeXuatAI: string | null
  loaiDuLieu: LoaiDuLieu
  nguoiTao: string
  ngayTao: IsoInstant
  ngayCapNhat: IsoInstant
}

// ---------- Khuyến mại ----------
/** Tình trạng hiển thị = trạng thái + thời gian hiệu lực + lượt dùng. */
export type TinhTrangKhuyenMai =
  'NHAP' | 'CHUA_BAT_DAU' | 'DANG_CHAY' | 'TAM_DUNG' | 'HET_LUOT' | 'DA_HET_HAN' | 'KET_THUC'

export interface KhuyenMaiListMeta extends ListMeta {
  tongHop: { dangChay: number; coDuLieuMoPhong: boolean }
}

export interface KhuyenMaiBody extends KhuyenMaiInput {
  kichHoat: boolean
}

/** POST /khuyen-mai/xem-truoc — phạm vi & biên sau KM (rào chắn B-11). */
export interface KhuyenMaiXemTruoc {
  soSKU: number
  soDongDonVi: number
  soViPham: number
  nhomViPham: Array<{ maDanhMuc: string; tenDanhMuc: string; maDanhMucCha: string | null; soSKU: number }>
  mau: MarginRow[]
  bienToiThieuPhanTram: number
}

export interface PhieuThuChi {
  maPhieu: string
  loaiPhieu: 'THU' | 'CHI'
  nhomThuChi: NhomThuChi
  phuongThuc: PhuongThucThanhToan
  soTien: Vnd
  maChungTuLienQuan: string | null
  doiTac: {
    loai: 'KHACH_HANG' | 'NHA_CUNG_CAP' | 'NHAN_VIEN' | 'KHAC'
    ma: string | null
    ten: string | null
  } | null
  maCa: string | null
  thoiDiem: IsoInstant
  ngayNghiepVu: LocalDate
  hachToanKetQuaKinhDoanh: boolean
  trangThai: 'HOAN_THANH' | 'DA_HUY'
  ghiChu: string | null
  nguoiTao: string
  tenNguoiTao: string
  /** Lập tay (thu/chi khác) — hủy được; phiếu theo chứng từ chỉ đổi theo chứng từ gốc. */
  nhapTay: boolean
}

export interface SoQuyListMeta extends ListMeta {
  /** Theo quỹ đang lọc (vắng loaiQuy = mọi quỹ), chỉ phiếu hoàn thành; đầu kỳ = trước tuNgay. */
  tongHop: { quyDauKy: Vnd; tongThu: Vnd; tongChi: Vnd; tonCuoiKy: Vnd }
}

export interface PhieuThuChiBody {
  loaiPhieu: 'THU' | 'CHI'
  nhomThuChi: NhomThuChi
  phuongThuc: PhuongThucThanhToan
  soTien: Vnd
  doiTac: {
    loai: 'KHACH_HANG' | 'NHA_CUNG_CAP' | 'NHAN_VIEN' | 'KHAC'
    ma: string | null
    ten: string | null
  } | null
  hachToanKetQuaKinhDoanh: boolean
  ghiChu: string | null
}

export interface BaoCaoBanHang {
  nhom: 'ngay' | 'tuan' | 'thang'
  dong: BaoCaoBanHangDong[]
  tongHop: Omit<BaoCaoBanHangDong, 'ky' | 'tuNgay' | 'denNgay'>
}

export interface BaoCaoBanHangDong {
  ky: string
  tuNgay: LocalDate
  denNgay: LocalDate
  /** null khi kỳ chỉ có số liệu mô phỏng (không có hóa đơn). */
  soDon: number | null
  doanhThu: Vnd
  traHang: Vnd
  doanhThuThuan: Vnd
  laiGop?: Vnd
  coMoPhong: boolean
}

export interface CuoiNgay {
  ngay: LocalDate
  kpi: KpiNgay
  soHoaDonHuy: number
  theoPhuongThuc: Record<PhuongThucThanhToan, Vnd>
  theoCa: Array<{
    maCa: string
    tenNguoiDung: string
    trangThai: 'DANG_MO' | 'DA_DONG'
    soHoaDon: number
    doanhThu: Vnd
    tienMatThu: Vnd
    tienMatChi: Vnd
    chenhLech: Vnd | null
  }>
  theoNhanVien: Array<{ maNguoiDung: string; tenNguoiDung: string; soHoaDon: number; doanhThu: Vnd }>
  hangBan: Array<{
    maSKU: string
    tenSanPham: string
    tenDonVi: string
    soLuong: DecimalString
    doanhThu: Vnd
    laiGop?: Vnd
  }>
  thuChi: Array<{ nhomThuChi: NhomThuChi; loaiPhieu: 'THU' | 'CHI'; soPhieu: number; soTien: Vnd }>
}

// ---------- Báo cáo & Tổng quan ----------
export interface KpiNgay {
  ngay: LocalDate
  soDon: number
  doanhThu: Vnd
  traHang: Vnd
  doanhThuThuan: Vnd
  /** Chỉ có khi có quyền BAO_CAO_LOI_NHUAN. */
  laiGop?: Vnd
}

export interface BaoCaoHanSuDung {
  nhom: Array<{
    ma: 'HET_HAN' | 'DUOI_3_NGAY' | 'TU_4_DEN_7' | 'TU_8_DEN_30' | 'TREN_30' | 'KHONG_THEO_DOI'
    nhan: string
    soLo: number
    soLuongTon: DecimalString
    giaTri?: Vnd
  }>
}

export interface BaoCaoHangHoaDong {
  maSKU: string
  tenSanPham: string
  tenDanhMuc: string
  tenDonVi: string
  soLuong: DecimalString
  doanhThu: Vnd
  giaVon?: Vnd
  laiGop?: Vnd
  /** % biên lãi gộp, 1 chữ số thập phân. */
  bienLai?: string
  coMoPhong: boolean
}

export interface BaoCaoHangHoaMeta extends ListMeta {
  tongHop: { soLuongMatHang: number; doanhThu: Vnd; giaVon?: Vnd; laiGop?: Vnd; coMoPhong: boolean }
}

export interface TongQuan {
  homNay: KpiNgay
  homQua: KpiNgay
  doanhThu30Ngay: DoanhThuNgay[]
  top7Ngay: Array<{
    maSKU: string
    tenSanPham: string
    soLuong: DecimalString
    tenDonVi: string
    doanhThu: Vnd
  }>
  top7NgayCoMoPhong: boolean
  canhBao: {
    soHetHang: number
    hetHang: Array<{ maSKU: string; tenSanPham: string }>
    soLoSapHetHan: number
    sapHetHan: Array<{
      maLoHang: string
      maSKU: string
      tenSanPham: string
      hanSuDung: LocalDate
      soLuongTon: DecimalString
    }>
    soLoHetHanChoHuy: number
  }
  /** Khách hỏi mà hết hàng hôm nay (Nhu_cau_bi_mat): số lần + 5 mặt hàng / mô tả bị hỏi nhiều nhất. */
  khachHoiHetHang: { homNay: number; top: Array<{ maSKU: string | null; ten: string; soLan: number }> }
  ai: AiTongQuan | null
}

export interface DoanhThuNgay {
  ngay: LocalDate
  doanhThu: Vnd
  /** Ngày trước khởi tạo hệ thống: số liệu MÔ PHỎNG (không có hóa đơn). */
  moPhong: boolean
}

export interface AiTongQuan {
  modules: Array<{ moduleId: AiModuleId; moduleName: string; meta: AiEnvelopeMeta | null }>
  choDuyet: { nhapHang: number; giamGia: number }
  /** AI-02 mức P1/P2 (OUT_OF_STOCK + STOCKOUT_RISK) — số trên chuông thông báo (0 khi AI-02 đang chạy ngầm). */
  canhBaoUuTien: number
  cheDo: Record<AiModuleDeXuat, AiCheDoModule>
  canhBaoVanHanh: AiCanhBaoVanHanh[]
}

// ---------- AI Center (Phase 2 · Sprint UI-4) ----------
export type AiModuleId = 'AI-01' | 'AI-02' | 'AI-03' | 'AI-04' | 'AI-05'

/** Phần đầu envelope AI (CLAUDE.md §11.2) + cờ dữ liệu cũ tính theo Cau_hinh.ai.soGioCanhBaoDuLieuCu (INV-02). */
export interface AiEnvelopeMeta {
  moduleId: AiModuleId
  moduleName: string
  contractVersion: string
  generatedAt: IsoInstant
  evaluationDate: LocalDate
  dataAsOf: LocalDate | null
  modelVersion: string
  datasetVersion: string | null
  provenance: string
  isSynthetic: boolean
  decisionPolicy: string
  warnings: string[]
  summary: Record<string, unknown>
  recordCount: number
  /** Cũ hơn `soGioCanhBao` giờ → giao diện gắn cảnh báo AI_OUTPUT_STALE. */
  stale: boolean
  soGioCanhBao: number
}

export type AiModuleDeXuat = 'AI-02' | 'AI-03' | 'AI-04'

export interface AiCheDoModule {
  cheDo: AiCheDo
  /** true = chưa ai chọn — chế độ mặc định theo dữ liệu (hóa đơn thật → ngầm, mô phỏng → hiện). */
  macDinh: boolean
}

/** Cảnh báo vận hành AI trên chuông (S6): lượt chạy lỗi, đầu ra cũ, lệch dữ liệu, sai số tăng vọt, gợi ý bật. */
export interface AiCanhBaoVanHanh {
  ma: string
  mucDo: 'CAO' | 'TRUNG_BINH' | 'THONG_TIN'
  noiDung: string
  link: string
}

export interface XuatNhapTonDong {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  tonDauKy: DecimalString
  nhap: DecimalString
  xuatBan: DecimalString
  khachTra: DecimalString
  traNcc: DecimalString
  xuatHuy: DecimalString
  kiemKho: DecimalString
  tonCuoiKy: DecimalString
  /** Giá trị theo giá vốn — chỉ có khi có quyền GIA_VON_XEM. */
  giaTriDauKy?: Vnd
  giaTriNhap?: Vnd
  giaTriXuat?: Vnd
  giaTriCuoiKy?: Vnd
}

export interface XuatNhapTonMeta extends ListMeta {
  tongHop: { giaTriDauKy?: Vnd; giaTriNhap?: Vnd; giaTriXuat?: Vnd; giaTriCuoiKy?: Vnd; soMatHang: number }
}

export interface AiCanhBaoTonKho {
  /** Khóa bản ghi trong envelope (mã SKU của lần chạy AI). */
  maBanGhi: string
  maSKU: string | null
  tenSanPham: string
  donVi: DonViHienThi | null
  alertLevel: AiMucCanhBao
  priorityRank: number
  currentAvailableStock: number
  stockoutDay: number | null
  runwayDays: number | null
  total7dDemand: number
  expiredQty7d: number
  incomingQty7d: number
  leadTimeDays: number | null
  leadTimeStatus: string
  riskReason: string
  recommendation: string
  /** Có thể bán HIỆN TẠI theo dữ liệu cửa hàng (để so với lúc AI chạy). */
  coTheBanHienTai: DecimalString | null
  /**
   * S4: PROBABILISTIC_AI01 = phân mức theo xác suất hết hàng (khoảng dự báo P50/P90 của AI-01); DETERMINISTIC_MEAN =
   * theo nhu cầu trung bình (không có khoảng dự báo); KHONG_AP_DUNG = đã hết hàng / thiếu dữ liệu.
   */
  riskMethod: 'PROBABILISTIC_AI01' | 'DETERMINISTIC_MEAN' | 'KHONG_AP_DUNG'
  /** Cửa sổ "trước khi kịp nhập" (ngày, ≥ lead time) và xác suất hết hàng trong cửa sổ / cửa sổ + chu kỳ 7 ngày (0–1). */
  protectionDays: number | null
  stockoutProbability: number | null
  stockoutProbabilityCycle: number | null
  /** Số lần "khách hỏi mà hết hàng" 7 ngày qua (envelope ≥ 1.6; bản cũ = 0). */
  khachHoi7Ngay: number
  canhBaoPhu: AiCanhBaoPhu[]
}

export type AiMucCanhBao = 'OUT_OF_STOCK' | 'STOCKOUT_RISK' | 'LOW_STOCK' | 'NORMAL' | 'INSUFFICIENT_DATA'

export interface AiCanhBaoPhu {
  loai: AiLoaiCanhBaoPhu
  chiTiet: string
}

/** Cảnh báo phụ của AI-02 (Phase 6 · S4) — đi kèm mức chính, không loại trừ nhau. */
export type AiLoaiCanhBaoPhu = 'NEAR_EXPIRY' | 'DEAD_STOCK' | 'LEDGER_MISMATCH'

export interface AiDeXuatGiamGia {
  /** Khóa duyệt: mã lô (lô cận hạn, giờ vàng) hoặc mã hàng (tồn chậm). */
  maBanGhi: string
  recordType: AiLoaiDeXuatGiamGia
  maSKU: string | null
  tenSanPham: string
  /** null với tồn chậm (KM áp cho cả mặt hàng). */
  maLoHang: string | null
  hanSuDung: LocalDate | null
  daysUntilExpiry: number | null
  availableQuantity: number
  tonLoHienTai: DecimalString | null
  allocatedDemand: number
  inventoryPressureRatio: number
  originalPrice: Vnd
  giaBanHienTai: Vnd | null
  unitCost?: Vnd
  /** % (2 chữ số thập phân) — trần an toàn & mức AI đề xuất. */
  maxSafeDiscountPct: string
  proposedDiscountPct: string
  discountedPrice: Vnd
  effectiveGrossMarginPct?: string
  riskLevel: string
  status: string
  reason: string
  phanHoi: AiPhanHoi | null
  /** S5: EXPECTED_VALUE (tối ưu theo độ co giãn) / TARGET_RUNWAY (tồn chậm) / TRIAL (tồn đọng — thử) / HEURISTIC_IPR. */
  method: string
  elasticityUsed: number | null
  /** ELASTICITY_PRIOR_CONFIG (số tham khảo theo nhóm) / ELASTICITY_CATEGORY_INVOICE / ELASTICITY_INVOICE_SHRUNK. */
  elasticitySource: string | null
  /** LOW (số tham khảo) / MEDIUM / HIGH (đo trên hóa đơn của chính mặt hàng). */
  confidence: string
  expectedSellThrough: number | null
  expectedSellThroughNoDiscount: number | null
  expectedWasteUnits: number | null
  expectedWasteUnitsNoDiscount: number | null
  runwayDaysBefore: number | null
  runwayDaysAfter: number | null
  promoStart: LocalDate | null
  promoEnd: LocalDate | null
  /** Giờ vàng: khung giờ áp dụng (giờ VN). */
  khungGio: { tu: string; den: string } | null
  /** Tiền — chỉ có khi có quyền GIA_VON_XEM: thay đổi doanh thu thu hồi (lô) / lãi gộp (tồn chậm), vốn giải phóng. */
  expectedGrossProfitImpact?: Vnd | null
  freedCapitalVnd?: Vnd | null
}

/** S5: lô cận hạn 1–7 ngày / giờ vàng cuối ngày (lô, theo khung giờ) / tồn chậm – tồn đọng (cả mặt hàng). */
export type AiLoaiDeXuatGiamGia = 'NEAR_EXPIRY' | 'GOLDEN_HOUR' | 'SLOW_MOVING'

/** Phản hồi mới nhất của người duyệt với một bản ghi đề xuất (AI_phan_hoi). */
export interface AiPhanHoi {
  hanhDong: AiHanhDong
  lyDo: string | null
  maChungTuTao: string | null
  maNguoiDung: string
  tenNguoiDung: string
  thoiDiem: IsoInstant
  giaTriCuoi: Record<string, unknown> | null
}

export type AiHanhDong = 'DUYET' | 'SUA' | 'TU_CHOI'

export interface AiDeXuatNhapNhom {
  maNhaCungCap: string | null
  tenNhaCungCap: string
  dangHopTac: boolean
  records: AiDeXuatNhap[]
  tongTien?: Vnd
  /** Σ lãi gộp có thể mất của các dòng chờ duyệt (S4 — xếp NCC theo rủi ro × biên; chỉ khi có quyền GIA_VON_XEM). */
  tongLaiGopCoTheMat?: Vnd
}

export interface AiDeXuatNhap {
  maBanGhi: string
  maSKU: string | null
  tenSanPham: string
  donVi: DonViHienThi | null
  priority:
    | 'URGENT_REORDER'
    | 'REORDER_NOW'
    | 'REORDER_SOON'
    | 'NO_REORDER'
    | 'OVERSTOCK_RISK'
    /** Dự báo cũ > 2 ngày (F-04), hàng mới chưa có lịch sử, lệch kho — không duyệt được. */
    | 'INSUFFICIENT_DATA'
  status: 'RECOMMENDED' | 'REQUIRES_MANAGER_REVIEW' | 'NO_ORDER_NEEDED' | 'INSUFFICIENT_DATA'
  priorityRank: number
  currentAvailableStock: number
  expectedStockAtArrival: number
  runwayDays: number | null
  leadTimeDays: number | null
  leadTimeStatus: string
  dailyAvgDemand: number
  safetyStock: number
  reorderPoint: number
  targetMaxStock: number
  recommendedOrderQty: DecimalString
  /** Tiền — chỉ có khi có quyền GIA_VON_XEM. */
  donGiaDuKien?: Vnd | null
  estimatedOrderCost?: Vnd
  expectedDeliveryDate: LocalDate | null
  maNhaCungCap: string | null
  tenNhaCungCap: string | null
  supplierSelectionReason: string | null
  reason: string
  /**
   * S4: QUANTILE_ORDER_UP_TO = nhập tới mức theo phân vị (α theo ABC-XYZ); NEWSVENDOR = hàng tươi (hàng thừa coi như
   * hủy); BUFFER_DAYS = số ngày tồn an toàn (không có khoảng dự báo); KHONG_AP_DUNG = thiếu dữ liệu.
   */
  policy: 'QUANTILE_ORDER_UP_TO' | 'NEWSVENDOR' | 'BUFFER_DAYS' | 'KHONG_AP_DUNG'
  /** Nhóm ABC-XYZ (AX … CZ), null = chưa phân loại; nguồn: RSMART_HOA_DON / FORECAST_AI01 / CHUA_PHAN_LOAI. */
  abcXyz: string | null
  abcXyzSource: string
  /** Mức phục vụ α (nhập tới mức) hoặc tỷ lệ tới hạn CR (newsvendor), 0–1. */
  serviceLevel: number | null
  /** Chu kỳ đặt R (ngày): 7, hàng tươi 1, hoặc theo lịch giao của NCC. */
  reviewPeriodDays: number
  stockoutProbabilityBeforeArrival: number | null
  /** Số lần "khách hỏi mà hết hàng" 7 ngày qua (envelope ≥ 1.6; bản cũ = 0). */
  khachHoi7Ngay: number
  /** Lãi gộp có thể mất nếu không nhập (thiếu kỳ vọng × biên) — chỉ có khi có quyền GIA_VON_XEM. */
  priorityScoreVnd?: Vnd
  /** Đơn vị NCC giao và số lượng theo đơn vị đó — chỉ khi khác đơn vị cơ bản. */
  donViNhap: string | null
  soLuongTheoDonViNhap: DecimalString | null
  /** Gộp từ 2 mã cũ của cùng một mặt hàng (seed đã gộp hàng trùng) → giữ đề xuất ưu tiên cao hơn. */
  gopTuMaCu: string[]
  phanHoi: AiPhanHoi | null
}

export interface TuChoiBody {
  generatedAt: IsoInstant
  maBanGhi: string[]
  lyDo: string
}

export interface DuyetGiamGiaBody {
  generatedAt: IsoInstant
  maBanGhi: string
  phanTramGiam: DecimalString
}

export interface DuyetNhapKetQua {
  donNhap: Array<{ maDatHangNhap: string; maNhaCungCap: string; soDong: number }>
}

export interface DuyetNhapBody {
  generatedAt: IsoInstant
  chiTiet: Array<{ maBanGhi: string; soLuong: DecimalString }>
  ghiChu: string | null
}

export interface AiDuBao {
  meta: AiEnvelopeMeta
  /** Lịch sử 28 ngày: HOA_DON = hóa đơn trong DB (AI-01 chạy trên hóa đơn thật — Phase 6 · S2); MO_PHONG = dữ liệu huấn luyện mô phỏng. */
  /** KHOI_DONG (S8): lịch sử khởi động — mô phỏng gần đây trước ngày mở bán + hóa đơn thật. */
  nguonLichSu: 'HOA_DON' | 'MO_PHONG' | 'KHOI_DONG'
  /** Phương pháp dự báo chính (BASELINE_MA14 mặc định trên hóa đơn thật; LGBM_V4 trên dữ liệu mô phỏng). */
  phuongPhap: string
  phuongPhapTen: string
  /** Bảng điểm phương pháp — chỉ có khi AI-01 chạy trên hóa đơn thật. */
  bangDiem: AiBangDiem | null
  cuaHang: Array<{ ngay: LocalDate; expectedUnits: number }>
  lichSuCuaHang: Array<{ ngay: LocalDate; soLuong: number }>
  /** Dự báo 7 ngày tới gộp theo nhóm hàng cấp 1 (20/11/2026 — chủ dự án: dễ nắm bắt hơn từng mặt hàng). */
  nhom: AiDuBaoNhom[]
  sku: {
    maSKU: string
    tenSanPham: string
    donVi: DonViHienThi | null
    lichSu: Array<{ ngay: LocalDate; soLuong: number }>
    duBao: Array<{
      ngay: LocalDate
      expectedUnits: number
      operationalUnits: number
      /** Dự báo của mô hình LightGBM (chỉ để so) khi dự báo chính là baseline; null nếu không có. */
      modelExpectedUnits: number | null
      /** Mức cao (P90) — 90% khả năng bán không vượt; null với kết quả AI cũ chưa có khoảng dự báo. */
      p90: number | null
    }>
  } | null
}

/** Bảng điểm phương pháp trên hóa đơn thật (AI-01 summary.methodScoreboard) — gate CLAUDE.md §16.3. */
export interface AiBangDiem {
  soTuan: number
  dieuKien: {
    soTuanToiThieu: number
    tyLeWapeToiDa: number
    lechToiDaPhanTram: number
    doPhuP90: [number, number]
  }
  phuongPhap: Array<{
    ma: PhuongPhapDuBao
    ten: string
    wape: number | null
    lechPhanTram: number | null
    doPhuP90: number | null
    tyLeSoVoiTb14: number | null
    datDieuKien: boolean
    lyDo: string[]
  }>
  datDieuKien: PhuongPhapDuBao[]
}

export interface AiDuBaoNhom {
  maDanhMuc: string
  tenDanhMuc: string
  soMatHang: number
  doanhThu7Ngay: Vnd
  /** Doanh thu (giá bán hiện tại × số đã bán) 7 ngày gần nhất; null nếu không có lịch sử. */
  doanhThu7NgayQua: Vnd | null
  /** Tăng / giảm so với 7 ngày qua (%); null nếu không so được. */
  thayDoiPct: number | null
  /** Ảnh hưởng mùa vụ / lễ tết / thời tiết trung bình trong 7 ngày (%); null nếu AI chưa tính. */
  muaVuPct: number | null
  soMatHangCoTheThieu: number
  /** Mặt hàng bán nhiều nhất (theo doanh thu dự kiến), tối đa 10. */
  matHang: AiDuBaoMatHang[]
}

export interface AiDuBaoMatHang {
  maSKU: string
  tenSanPham: string
  tenDonVi: string
  /** Dự kiến bán 7 ngày tới (đơn vị cơ bản). */
  duBao7Ngay: number
  /** Đã bán 7 ngày gần nhất (theo lịch sử AI dùng); null nếu không có lịch sử. */
  daBan7Ngay: number | null
  doanhThu7Ngay: Vnd
  /** Có thể bán hiện tại (đơn vị cơ bản). */
  coTheBan: DecimalString | null
  /** Có thể bán < dự kiến bán 7 ngày → có thể thiếu hàng. */
  coTheThieu: boolean
}

export interface AiHieuQuaKm {
  maBanGhi: string
  promotionId: string
  promotionName: string
  /** true = KM có trong cửa hàng (Nhóm A); false = kịch bản giả định của AI (Nhóm B). */
  coTrongCuaHang: boolean
  scenarioType: string
  startDate: LocalDate
  endDate: LocalDate
  durationDays: number
  salesUpliftPct: number | null
  gpUpliftPct: number | null
  incrementalSalesUnits: number | null
  incrementalGrossProfit: number | null
  postPromoDipPct: number | null
  sellThroughRate: number | null
  growthTier: string | null
  financialSafety: string
  outcomeStatus: string
  confidenceLevel: string
  duringRevenue: number | null
  baselineRevenue: number | null
  evaluationNotes: string[]
  /**
   * S5: số liệu nền phản thực (dự báo AI-01 lập từ ngày trước KM) và lãi ròng tăng thêm = lãi tăng thêm − ăn mòn hàng
   * cùng nhóm − kéo cầu sớm 14 ngày sau − hàng tặng, kèm khoảng tin cậy 95% từ các cửa sổ không KM.
   */
  baselineMethod: string | null
  counterfactualUnits: number | null
  incrementalGrossProfitCf: number | null
  cannibalizationGrossProfit: number | null
  pullForwardGrossProfit: number | null
  giftCost: number | null
  netIncrementalGrossProfit: number | null
  netCiLow: number | null
  netCiHigh: number | null
  placeboWindows: number
  /** CI95_PLACEBO / KHONG_DU_CUA_SO_PLACEBO / KHONG_AP_DUNG. */
  conclusionBasis: string | null
}

/** GET /ai/lich-mua-vu (S9). */
export interface AiLichMuaVu {
  meta: AiEnvelopeMeta | null
  /** Hệ số có nhân vào dự báo chính không (chỉ khi dự báo chính là phương pháp thống kê trên dữ liệu cửa hàng). */
  apDung: boolean
  lyDo: string | null
  thoiTiet: { nguon: string | null; layLuc: IsoInstant | null; soNgay: number; lyDo: string | null } | null
  lich: NgayMuaVu[]
  muc: MucMuaVu[]
  /** Bảng đã sửa sau lượt chạy AI gần nhất → áp dụng từ lượt sau. */
  choChayLai: boolean
  danhMuc: Array<{ maDanhMuc: string; tenDanhMuc: string; capDo: number }>
}

export interface NgayMuaVu {
  ngay: LocalDate
  mua: string[]
  suKien: Array<{ ma: string; ten: string; giaiDoan: string }>
  thoiTiet: { nhietCao: number; luongMua: number; quyTac: string[] } | null
  /** Nhóm hàng tăng / giảm hôm đó (đã gộp mùa × lễ × thời tiết), lớn → nhỏ theo |%|. */
  nhom: Array<{ maDanhMuc: string; tenDanhMuc: string; phanTram: number }>
}

/** Một mục của bảng hệ số (mặc định ghép phần đã sửa hiện tại). */
export interface MucMuaVu {
  ma: string
  ten: string
  loai: LoaiMucMuaVu
  /** Khi nào áp dụng, viết sẵn tiếng Việt ("Tháng 5–8", "15/8 âm lịch", "Mưa ≥ 30 mm"). */
  khiNao: string
  moTa: string | null
  bat: boolean
  daSua: boolean
  ngaySua: IsoInstant | null
  heSo: HeSoNhom[] | null
  giaiDoan: GiaiDoanMuaVu[] | null
  /** Bảng mặc định của mục (để so / khôi phục). */
  macDinh: { heSo: HeSoNhom[] | null; giaiDoan: GiaiDoanMuaVu[] | null }
}

export type LoaiMucMuaVu = 'MUA' | 'LE_TET' | 'THOI_TIET'

export interface AiSanPham {
  duBao: AiDuBao['sku']
  duBaoMeta: AiEnvelopeMeta | null
  duBaoNguonLichSu: AiDuBao['nguonLichSu'] | null
  duBaoPhuongPhap: string | null
  canhBao: AiCanhBaoTonKho | null
  canhBaoMeta: AiEnvelopeMeta | null
  deXuatNhap: AiDeXuatNhap | null
  deXuatNhapMeta: AiEnvelopeMeta | null
  deXuatGiamGia: AiDeXuatGiamGia[]
}

/** GET /ai/van-hanh (S6). `theoDoi` = ai_monitoring.json do lớp AI ghi (chấm đề xuất ngầm, lệch dữ liệu, huấn luyện lại). */
export interface AiVanHanh {
  cheDo: Record<AiModuleDeXuat, AiCheDoModule>
  luotChay: AiLuotChay | null
  ketQuaChayCuoi: {
    ok: boolean
    startedAt: string | null
    finishedAt: string | null
    modules: Record<string, { ok: boolean; error?: string }>
  } | null
  theoDoi: Record<string, unknown> | null
  chapNhan: AiChapNhan[]
  moHinhDuBao: string | null
}

export interface AiLuotChay {
  dangChay: boolean
  loai: 'HANG_NGAY' | 'HUAN_LUYEN' | null
  nguoiChay: string | null
  batDauLuc: IsoInstant | null
  ketThucLuc: IsoInstant | null
  thanhCong: boolean | null
  thongBao: string | null
  /** Giờ chạy hằng ngày (giờ VN) và lần chạy kế tiếp; null = máy chủ không bật hẹn giờ. */
  lichHangNgay: string | null
  lanChayTiepTheo: IsoInstant | null
  /** Nơi chạy lớp AI: máy chủ này, hoặc máy tính tại cửa hàng (máy chủ Render không chạy Python — DMC-31). Thiếu = máy chủ. */
  noiChay?: 'MAY_CHU' | 'MAY_CUA_HANG'
}

export interface AiChapNhan {
  moduleId: AiModuleDeXuat
  tongPhanHoi: number
  duyet: number
  sua: number
  tuChoi: number
  /** (duyệt + sửa) / tổng — 28 ngày gần nhất và toàn bộ. */
  tyLeChapNhan28: number | null
  tyLeChapNhan: number | null
  lyDoTuChoi: Array<{ lyDo: string; soLan: number }>
}

export interface CauHinhBody {
  quyTacGiamGia: CauHinh['quyTacGiamGia']
  tonKho: Pick<CauHinh['tonKho'], 'soNgayCanhBaoHetHan' | 'soNgayNgungBanTruocHSD'>
  ai: CauHinh['ai']
}

export interface SuaMucMuaVuBody {
  ma: string
  /** true = bỏ phần đã sửa, về bảng mặc định. */
  khoiPhuc?: boolean
  bat?: boolean
  heSo?: HeSoNhom[]
  giaiDoan?: GiaiDoanMuaVu[]
}

/** PUT /cau-hinh/phuong-phap-du-bao — khác BASELINE_MA14 chỉ bật được khi đạt điều kiện trên bảng điểm AI-01. */
export interface PhuongPhapDuBaoBody {
  phuongPhapDuBao: PhuongPhapDuBao
}

// ---------- Thiết lập ----------
export interface CuaHangBody {
  tenCuaHang: string
  diaChi: string | null
  tinhThanh: string | null
  soDienThoai: string | null
  maSoThue: string | null
  hoatDong24h: boolean
  gioMoCua: string | null
  gioDongCua: string | null
  /** Tài khoản nhận chuyển khoản cho VietQR động; vắng = giữ nguyên, null = bỏ. */
  taiKhoanNhanTien?: CuaHang['taiKhoanNhanTien']
}

export interface NguoiDung {
  maNguoiDung: string
  tenDangNhap: string
  hoTen: string
  maVaiTro: string
  tenVaiTro: string
  soDienThoai: string | null
  trangThai: 'CHO_KICH_HOAT' | 'HOAT_DONG' | 'KHOA'
  lanDangNhapCuoi: IsoInstant | null
  ngayTao: IsoInstant
}

export interface NguoiDungBody {
  tenDangNhap: string
  hoTen: string
  maVaiTro: string
  soDienThoai: string | null
  trangThai: 'CHO_KICH_HOAT' | 'HOAT_DONG' | 'KHOA'
}

/** POST /nguoi-dung/:ma/mat-khau-tam — chủ cửa hàng đặt mật khẩu tạm; nhân viên phải đổi ở lần đăng nhập đầu. */
export interface MatKhauTamBody {
  matKhauTam: string
}

export interface SaoLuuTrangThai {
  batTuDong: boolean
  lich: string | null
  lanTiepTheo: IsoInstant | null
  dangChay: boolean
  lanCuoi: {
    luc: IsoInstant
    thanhCong: boolean
    file: string | null
    thongBao: string
    chepRaNgoai: boolean
    nguoiChay: string
  } | null
  banMoiNhatLuc: IsoInstant | null
  /** Quá 26 giờ chưa có bản sao lưu mới. */
  quaHan: boolean
  thuMuc: string
  thuMucNgoai: string | null
  thuMucNgoaiSanSang: boolean
  /** Mã nhận diện khóa (8 ký tự đầu SHA-256) — để đối chiếu khóa đã chép ra ngoài, KHÔNG phải khóa. */
  maKhoa: string
  giu: { ngay: number; chuNhat: number }
  danhSach: SaoLuuBan[]
}

/** Sao lưu MongoDB (§17 — chủ dự án chốt 18/11/2026: mã hóa, chép ra ngoài, 01:30, giữ 14 ngày + 8 Chủ nhật). */
export interface SaoLuuBan {
  file: string
  taoLuc: IsoInstant
  kichThuoc: number
  daChepRaNgoai: boolean
  /** Bản tự tạo trước thao tác xóa / ghi đè dữ liệu (vd. "ban-that") — giữ vĩnh viễn; null = bản thường. */
  truocThaoTac?: string | null
}

export interface ThuongHieuBody {
  tenThuongHieu: string
  laNhanHangRieng: boolean
}

```
