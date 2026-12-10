"""RSMart — định nghĩa schema MongoDB (nguồn sự thật duy nhất).

Từ file này sinh ra:
  - database/schema/<Collection>.json   ($jsonSchema validator, validationLevel=strict)
  - database/schema/indexes.json        (index + unique + partial index)
  - Phần "Chi tiết field" trong DATA_MODEL.md

Quy ước kiểu:
  - Tiền VND           : int/long (số nguyên, không float).
  - Số lượng, hệ số    : decimal (Decimal128), tối đa 3 chữ số thập phân.
  - Thời điểm          : date (UTC). Ngày nghiệp vụ / HSD / NSX: chuỗi "YYYY-MM-DD" theo giờ Việt Nam.
  - Mọi object đặt additionalProperties=false để chặn field gõ sai.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

INT = ["int", "long"]
DEC = "decimal"
STR = "string"
BOOL = "bool"
DATE = "date"
OID = "objectId"
BIN = "binData"

DATE_STR = r"^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$"
TIME_STR = r"^([01]\d|2[0-3]):[0-5]\d$"
P_SKU = r"^SP\d{6}$"
P_SKU_CU = r"^SP_\d+$"
P_LO = r"^LH\d{6}_\d{4}$"
P_CH = r"^CH\d{3}$"
P_NCC = r"^NCC\d{3}$"
P_DM = r"^DM_[A-Z0-9_]+$"
P_TH = r"^TH_[A-Z0-9_]+$"
P_DV = r"^[A-Z_]{1,10}$"
P_KM = r"^KM_CH\d{3}_\d{3}$"
P_ND = r"^ND\d{3}$"
P_KH = r"^KH\d{6}$"
P_EAN13 = r"^\d{13}$"
P_BARCODE = r"^\d{8,14}$"
P_PHONE = r"^0\d{9}$"  # khách hàng: di động 10 số (SĐT là khóa tìm khách ở POS)
# NCC, cửa hàng, nhân viên: thêm số máy bàn 11 số bắt đầu 02 (DMC-20, chủ dự án duyệt 17/11/2026)
P_PHONE_LIEN_HE = r"^(0\d{9}|02\d{9})$"
P_DOC = r"^(HD|PN|TH|DH|DHN|THN|KK|XH|PT|PC|CA)\d{6}$"
P_BIN = r"^\d{6}$"

LOAI_DU_LIEU = ["MO_PHONG", "THAT", "NHAP_KIOTVIET"]
PHUONG_THUC_TT = ["TIEN_MAT", "CHUYEN_KHOAN", "THE", "VI_DIEN_TU"]
QUYEN = [
    "HANG_HOA_XEM", "HANG_HOA_SUA", "GIA_VON_XEM", "GIA_BAN_SUA",
    "BAN_HANG", "GIAM_GIA_DONG", "GIAM_GIA_VUOT_NGUONG", "HOA_DON_HUY", "TRA_HANG",
    "DAT_HANG_NHAP", "NHAP_HANG", "TRA_HANG_NHAP", "KIEM_KHO", "XUAT_HUY",
    "KHACH_HANG_QUAN_LY", "NHA_CUNG_CAP_QUAN_LY", "KHUYEN_MAI_QUAN_LY",
    "SO_QUY_XEM", "SO_QUY_GHI", "KET_CA", "KET_CA_DUYET",
    "BAO_CAO_XEM", "BAO_CAO_LOI_NHUAN", "AI_XEM", "AI_DUYET",
    "CAU_HINH_SUA", "NGUOI_DUNG_QUAN_LY",
]
LOAI_GIAO_DICH_KHO = [
    "TON_DAU_KY", "NHAP_HANG", "BAN_HANG", "TRA_HANG", "TRA_HANG_NHAP",
    "KIEM_KHO", "XUAT_HUY", "HUY_HOA_DON", "HUY_TRA_HANG", "DIEU_CHINH",
]


# ---------------------------------------------------------------- DSL
class F:
    """Một field. `t` là bsonType (str hoặc list). `null=True` cho phép null."""

    def __init__(self, t, desc: str, *, req: bool = True, null: bool = False,
                 props: Optional[Dict[str, "F"]] = None, items: Optional["F"] = None,
                 free: bool = False, **kw):
        self.t = t
        self.desc = desc
        self.req = req
        self.null = null
        self.props = props
        self.items = items
        self.free = free
        self.kw = kw

    def bson_types(self) -> List[str]:
        ts = list(self.t) if isinstance(self.t, list) else [self.t]
        if self.null and "null" not in ts:
            ts.append("null")
        return ts

    def to_schema(self) -> Dict[str, Any]:
        ts = self.bson_types()
        s: Dict[str, Any] = {"bsonType": ts[0] if len(ts) == 1 else ts, "description": self.desc}
        if self.props is not None:
            req = [k for k, v in self.props.items() if v.req]
            if req:  # MongoDB $jsonSchema không nhận required rỗng (object toàn field tùy chọn — DMC-23)
                s["required"] = req
            s["properties"] = {k: v.to_schema() for k, v in self.props.items()}
            s["additionalProperties"] = False
        if self.items is not None:
            s["items"] = self.items.to_schema()
        for k, v in self.kw.items():
            if k == "enum" and self.null and None not in v:
                v = list(v) + [None]
            s[k] = v
        return s


def O(desc: str, props: Dict[str, F], **kw) -> F:
    return F("object", desc, props=props, **kw)


def A(desc: str, items: F, **kw) -> F:
    return F("array", desc, items=items, **kw)


def free_obj(desc: str, **kw) -> F:
    return F("object", desc, free=True, **kw)


def positive_dec(desc: str, **kw) -> F:
    return F(DEC, desc, minimum=0, exclusiveMinimum=True, **kw)


def money(desc: str, minimum: Optional[int] = 0, **kw) -> F:
    if minimum is None:
        return F(INT, desc, **kw)
    return F(INT, desc, minimum=minimum, **kw)


def ma(pattern: str, desc: str, **kw) -> F:
    return F(STR, desc, pattern=pattern, **kw)


def date_str(desc: str, **kw) -> F:
    return F(STR, desc, pattern=DATE_STR, **kw)


HE_SO_MUA_VU = O("Hệ số của một nhóm hàng (DMC-29).", {
    "maDanhMuc": F(STR, "Mã nhóm hàng (nhóm lá hoặc nhóm cha) hoặc '*' = mọi nhóm.", pattern=r"^(\*|DM_[A-Z0-9_]+)$"),
    "phanTram": F(INT, "% tăng (+) / giảm (−) so với ngày thường.", minimum=-90, maximum=300),
})
ID = F(OID, "Khóa nội bộ MongoDB (ObjectId).")
NGAY_TAO = F(DATE, "Thời điểm tạo (UTC).")
NGAY_CAP_NHAT = F(DATE, "Thời điểm cập nhật gần nhất (UTC).")
GHI_CHU = F(STR, "Ghi chú tự do.", null=True)
NGUOI_TAO = ma(P_ND, "Mã người dùng tạo chứng từ.")
LOAI_DL = F(STR, "Nguồn gốc dữ liệu: MO_PHONG (demo), THAT (vận hành), NHAP_KIOTVIET (chuyển đổi).", enum=LOAI_DU_LIEU)


def line_lo(min_items: int = 1, desc: str = "Phân bổ số lượng theo lô (FEFO). Tổng soLuongQuyDoi = soLuongQuyDoi của dòng.") -> F:
    return A(desc,
             O("Một lô được trừ/cộng.", {
                 "maLoHang": ma(P_LO, "Mã lô."),
                 "soLuongQuyDoi": positive_dec("Số lượng theo đơn vị cơ bản."),
             }), minItems=min_items)


LO_DONG_BAN = ("Phân bổ số lượng theo lô (FEFO). Tổng soLuongQuyDoi = soLuongQuyDoi của dòng. Rỗng ⇔ dòng combo "
               "(lô nằm ở thanhPhan[].lo — DMC-27).")


def combo_parts(desc: str, extra: Dict[str, F], lo: bool = True) -> F:
    """Thành phần của dòng combo (DMC-27): mã hàng thành phần + số lượng cơ bản (+ lô đã trừ / cộng)."""
    props = {
        "maSKU": ma(P_SKU, "Mã hàng thành phần."),
        "soLuongQuyDoi": positive_dec("Số lượng thành phần (đơn vị cơ bản) = SL combo × định mức."),
    }
    props.update(extra)
    if lo:
        props["lo"] = line_lo()
    return A(desc, O("Một thành phần.", props), req=False, minItems=1)


def common_line(extra: Dict[str, F]) -> Dict[str, F]:
    base = {
        "dong": F(INT, "Số thứ tự dòng (bắt đầu từ 1).", minimum=1),
        "maSKU": ma(P_SKU, "Mã sản phẩm."),
        "maDonVi": ma(P_DV, "Đơn vị giao dịch trên dòng (cơ bản hoặc quy đổi)."),
        "heSoQuyDoi": positive_dec("Số đơn vị cơ bản trong 1 đơn vị giao dịch (=1 nếu đơn vị cơ bản)."),
        "soLuong": positive_dec("Số lượng theo đơn vị giao dịch."),
        "soLuongQuyDoi": positive_dec("= soLuong × heSoQuyDoi (đơn vị cơ bản)."),
    }
    base.update(extra)
    return base


# ---------------------------------------------------------------- COLLECTIONS
# Mỗi mục: (tên, nhóm, mục đích, {field: F}, [index...])
# index: (keys, options)

COLLECTIONS: List[Tuple[str, str, str, Dict[str, F], List[Tuple[Dict[str, Any], Dict[str, Any]]]]] = []


def coll(name: str, group: str, purpose: str, fields: Dict[str, F], indexes=None):
    COLLECTIONS.append((name, group, purpose, fields, indexes or []))


U = {"unique": True}

# ===== Hệ thống
coll("Cua_hang", "Hệ thống", "Thông tin cửa hàng (hệ thống 1 cửa hàng; giữ mã để mở rộng chuỗi).", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Mã cửa hàng."),
    "tenCuaHang": F(STR, "Tên hiển thị trên hóa đơn.", minLength=2, maxLength=100),
    "diaChi": F(STR, "Địa chỉ chi tiết.", null=True),
    "tinhThanh": F(STR, "Tỉnh/thành (dùng cho dữ liệu thời tiết của AI).", null=True),
    "soDienThoai": F(STR, "Số điện thoại cửa hàng.", null=True, pattern=P_PHONE_LIEN_HE),
    "maSoThue": F(STR, "Mã số thuế.", null=True, pattern=r"^\d{10}(-\d{3})?$"),
    "muiGio": F(STR, "Múi giờ nghiệp vụ.", enum=["Asia/Ho_Chi_Minh"]),
    "tienTe": F(STR, "Đơn vị tiền.", enum=["VND"]),
    "hoatDong24h": F(BOOL, "Mở cửa 24/7 (khi true thì gioMoCua/gioDongCua = null; ngày nghiệp vụ vẫn chia lúc 00:00 giờ VN)."),
    "gioMoCua": F(STR, "Giờ mở cửa HH:mm (null nếu hoatDong24h).", null=True, pattern=TIME_STR),
    "gioDongCua": F(STR, "Giờ đóng cửa HH:mm (null nếu hoatDong24h).", null=True, pattern=TIME_STR),
    "trangThai": F(STR, "Trạng thái hoạt động.", enum=["HOAT_DONG", "TAM_NGUNG"]),
    "taiKhoanNhanTien": O("Tài khoản nhận chuyển khoản để sinh mã VietQR động theo số tiền + mã hóa đơn (DMC-08); null = chưa khai báo, POS chỉ hiện QR minh họa.", {
        "maNganHang": F(STR, "Mã BIN ngân hàng 6 số theo NAPAS (VD 970436 = Vietcombank).", pattern=P_BIN),
        "soTaiKhoan": F(STR, "Số tài khoản nhận tiền.", pattern=r"^[0-9]{6,19}$"),
        "tenChuTaiKhoan": F(STR, "Tên chủ tài khoản (in hoa không dấu, như trên ứng dụng ngân hàng).", pattern=r"^[A-Z0-9 ]{2,50}$"),
    }, null=True),
    "ngayTao": NGAY_TAO,
}, [({"maCuaHang": 1}, U)])

coll("Cau_hinh", "Hệ thống", "Quy tắc kinh doanh & tham số vận hành. Nguồn sự thật cho backend và AI (thay config/business-rules.json).", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Cửa hàng áp dụng."),
    "quyTacGiamGia": O("Rào chắn giá (R10-10/R10-11).", {
        "tranGiamToiDaPhanTram": F(INT, "Trần giảm giá tối đa (%), quản lý cấu hình.", minimum=1, maximum=99),
        "bienLaiGopToiThieuPhanTram": F(INT, "Biên lãi gộp tối thiểu sau giảm giá (%); sàn cứng 5.", minimum=5, maximum=99),
        "donViLamTronGia": F(INT, "Làm tròn giá sau giảm theo bội số (VND).", enum=[100, 500, 1000]),
        "nguongGiamGiaThuNganPhanTram": F(INT, "Giảm tay ở POS (trên dòng hoặc cả hóa đơn) tới ngưỡng này (%) cần quyền GIAM_GIA_DONG; vượt ngưỡng cần GIAM_GIA_VUOT_NGUONG (quản lý). Tách khỏi tranGiamToiDaPhanTram — trần giảm của khuyến mại và AI (DMC-07).", minimum=0, maximum=99),
    }),
    "tonKho": O("Tham số tồn kho.", {
        "choPhepBanAm": F(BOOL, "Cho phép bán khi tồn khả dụng không đủ."),
        "soNgayCanhBaoHetHan": F(INT, "Số ngày trước HSD bắt đầu cảnh báo 'sắp hết hạn'.", minimum=1, maximum=90),
        "soNgayNgungBanTruocHSD": F(INT, "Ngừng bán khi ngày hiện tại ≥ HSD − N (0 = ngừng bán ngay trong ngày HSD).", minimum=0, maximum=30),
        "phuongPhapGiaVon": F(STR, "Phương pháp tính giá vốn.", enum=["BINH_QUAN_DI_DONG"]),
    }),
    "tichDiem": O("Chính sách tích điểm.", {
        "batTichDiem": F(BOOL, "Bật/tắt tích điểm."),
        "soTienQuyDoi1Diem": money("Số tiền chi tiêu để được 1 điểm.", null=True, minimum=1),
        "giaTri1DiemKhiDoi": money("Giá trị 1 điểm khi đổi (VND).", null=True, minimum=1),
    }),
    "thue": O("Thuế.", {
        "phuongPhapKeKhai": F(STR, "HO_KINH_DOANH (thuế theo % doanh thu) hoặc KHAU_TRU (VAT theo từng mặt hàng).", enum=["HO_KINH_DOANH", "KHAU_TRU"]),
        "nhomNganhNghe": F(STR, "Nhóm ngành nghề tính thuế của hộ kinh doanh.", null=True, enum=["PHAN_PHOI_CUNG_CAP_HANG_HOA"]),
        "tyLeGTGTTrenDoanhThuPhanTram": F(DEC, "Tỷ lệ % thuế GTGT trên doanh thu (hộ kinh doanh).", null=True, minimum=0, maximum=10),
        "tyLeTNCNTrenDoanhThuPhanTram": F(DEC, "Tỷ lệ % thuế TNCN trên doanh thu (hộ kinh doanh).", null=True, minimum=0, maximum=10),
        "giaBanDaGomThue": F(BOOL, "Giá bán niêm yết đã gồm thuế."),
    }),
    "ai": O("Tham số lớp AI.", {
        "soGioCanhBaoDuLieuCu": F(INT, "Output AI cũ hơn N giờ bị gắn cảnh báo AI_OUTPUT_STALE.", minimum=1, maximum=720),
        "phuongPhapDuBao": F(STR, "Phương pháp dự báo chính của AI-01 khi chạy trên hóa đơn thật (DMC-22). Mặc định BASELINE_MA14; "
                             "phương pháp khác chỉ bật được khi đạt điều kiện trên bảng điểm AI-01 (≥ 8 tuần, CLAUDE.md §16.3). "
                             "Thiếu field = BASELINE_MA14.", req=False,
                             enum=["BASELINE_MA14", "MA14_THEO_THU", "TSB", "LGBM_V4", "LGBM_TSB", "TB_CO_VE"]),
        "ngayDoiPhuongPhap": F(DATE, "Thời điểm đổi phương pháp dự báo gần nhất.", req=False, null=True),
        "nguoiDoiPhuongPhap": ma(P_ND, "Người đổi phương pháp dự báo gần nhất.", req=False, null=True),
        "cheDoHienThi": O("Chế độ đề xuất AI theo module (DMC-23, Phase 6 · S6): NGAM = AI vẫn tính và lưu để so với thực tế nhưng "
                          "không hiện cho duyệt; HIEN = hiện đề xuất. Thiếu field / thiếu module = NGAM khi AI chạy trên hóa đơn "
                          "thật, HIEN khi còn dữ liệu mô phỏng (bản demo).", {
            "ai02": F(STR, "Cảnh báo tồn kho.", req=False, enum=["NGAM", "HIEN"]),
            "ai03": F(STR, "Đề xuất giảm giá.", req=False, enum=["NGAM", "HIEN"]),
            "ai04": F(STR, "Đề xuất nhập hàng.", req=False, enum=["NGAM", "HIEN"]),
        }, req=False),
        "moHinhDuBao": F(STR, "Mô hình AI-01 quản lý đã bật (DMC-23): file mô hình huấn luyện lại trên hóa đơn thật, chỉ bật được khi "
                         "tốt hơn mô hình đang dùng ≥ 8 tuần (ai_monitoring.json). Thiếu / null = mô hình mặc định v4.",
                         req=False, null=True, pattern=r"^lgb_retailsmart_sku_21d_v[0-9]+[a-z0-9_]*\.joblib$"),
        "muaVu": A("Hệ số mùa vụ / lễ tết / thời tiết chủ cửa hàng đã sửa (DMC-29, Phase 6 · S9). Mỗi phần tử thay HẲN một mục "
                   "của bảng mặc định ai/data/reference/mua_vu_mac_dinh.json (theo `ma`); thiếu field / thiếu mục = mặc định. "
                   "AI chỉ đọc.", O("Một mục đã sửa.", {
            "ma": F(STR, "Mã mục (mùa, sự kiện hoặc quy tắc thời tiết) trong bảng mặc định.", pattern=r"^[A-Z0-9_]{2,40}$"),
            "bat": F(BOOL, "Mục có được tính không."),
            "heSo": A("% tăng / giảm theo nhóm hàng (mùa, thời tiết).", HE_SO_MUA_VU, req=False, maxItems=80),
            "giaiDoan": A("Giai đoạn quanh ngày sự kiện (lễ tết).", O("Một giai đoạn.", {
                "tu": F(INT, "Từ ngày (so với ngày sự kiện, âm = trước).", minimum=-60, maximum=60),
                "den": F(INT, "Đến ngày (so với ngày sự kiện).", minimum=-60, maximum=60),
                "ten": F(STR, "Tên giai đoạn.", maxLength=60),
                "heSo": A("% tăng / giảm theo nhóm hàng.", HE_SO_MUA_VU, maxItems=80),
            }), req=False, maxItems=8),
            "ngaySua": F(DATE, "Thời điểm sửa."),
            "nguoiSua": ma(P_ND, "Người sửa."),
        }), req=False, maxItems=80),
    }),
    "chayThu": O("Mục tiêu chạy thử tại cửa hàng (DMC-25, Phase 7). Thiếu field / thiếu mục = mặc định trong ngoặc.", {
        "giayBan5Mon": F(INT, "Thời gian bán 5 món (trung vị, giây) tối đa (30).", req=False, minimum=5, maximum=600),
        "lechTonToiDaPhanTram": F(INT, "Lệch tồn khi kiểm kê tối đa, % giá trị (2).", req=False, minimum=0, maximum=100),
        "tyLeMatHangCoGiaoDichPhanTram": F(INT, "Tỷ lệ mặt hàng đang bán có giao dịch tối thiểu, % (70).", req=False,
                                           minimum=0, maximum=100),
        "soNgayBanThatToiThieu": F(INT, "Số ngày bán thật tối thiểu (14).", req=False, minimum=1, maximum=365),
    }, req=False),
    "mauIn": O("Mẫu in hóa đơn dùng chung cả cửa hàng (DMC-18).", {
        "khoGiay": F(STR, "Khổ giấy máy in nhiệt (mm).", enum=["58", "80"]),
        "hienDiaChi": F(BOOL, "In địa chỉ cửa hàng."),
        "hienSoDienThoai": F(BOOL, "In số điện thoại cửa hàng."),
        "hienMaSoThue": F(BOOL, "In mã số thuế."),
        "loiCamOn": F(STR, "Lời cảm ơn cuối hóa đơn.", maxLength=120),
        "ghiChuCuoi": F(STR, "Ghi chú cuối (chính sách đổi trả...).", maxLength=200),
    }),
    "ngayKhoiTao": date_str("Ngày khởi tạo hệ thống (mốc tồn đầu kỳ)."),
    "phienBanDuLieu": F(STR, "Phiên bản bộ dữ liệu seed."),
    "ngayCapNhat": NGAY_CAP_NHAT,
}, [({"maCuaHang": 1}, U)])

coll("Vai_tro", "Hệ thống", "Vai trò & quyền (RBAC).", {
    "_id": ID,
    "maVaiTro": F(STR, "Mã vai trò.", pattern=r"^[A-Z_]{3,30}$"),
    "tenVaiTro": F(STR, "Tên hiển thị."),
    "moTa": F(STR, "Mô tả.", null=True),
    "quyen": A("Danh sách quyền.", F(STR, "Mã quyền.", enum=QUYEN), uniqueItems=True),
    "laVaiTroHeThong": F(BOOL, "Vai trò mặc định, không được xóa."),
    "ngayTao": NGAY_TAO,
}, [({"maVaiTro": 1}, U)])

coll("Nguoi_dung", "Hệ thống", "Tài khoản đăng nhập. Mật khẩu chỉ lưu hash (argon2id/bcrypt).", {
    "_id": ID,
    "maNguoiDung": ma(P_ND, "Mã người dùng."),
    "tenDangNhap": F(STR, "Tên đăng nhập (chữ thường).", pattern=r"^[a-z0-9_.]{3,32}$"),
    "hoTen": F(STR, "Họ tên hiển thị.", minLength=2, maxLength=100),
    "maVaiTro": F(STR, "Vai trò.", pattern=r"^[A-Z_]{3,30}$"),
    "matKhauHash": F(STR, "Hash mật khẩu; null = chưa kích hoạt (phải đặt mật khẩu lần đầu).", null=True),
    "batBuocDoiMatKhau": F(BOOL, "Bắt đổi mật khẩu ở lần đăng nhập tới."),
    "soDienThoai": F(STR, "SĐT nhân viên.", null=True, pattern=P_PHONE_LIEN_HE),
    "trangThai": F(STR, "Trạng thái tài khoản.", enum=["CHO_KICH_HOAT", "HOAT_DONG", "KHOA"]),
    "lanDangNhapCuoi": F(DATE, "Lần đăng nhập gần nhất.", null=True),
    "ngayTao": NGAY_TAO,
}, [({"maNguoiDung": 1}, U), ({"tenDangNhap": 1}, U)])

coll("Bo_dem", "Hệ thống", "Bộ đếm sinh mã chứng từ tăng dần (findOneAndUpdate + $inc, trong transaction).", {
    "_id": F(STR, "Tiền tố mã (HD, PN, SP, NCC, LH202611...).", pattern=r"^[A-Z0-9_]{2,12}$"),
    "giaTri": F(INT, "Số đã cấp gần nhất.", minimum=0),
    "doDai": F(INT, "Số chữ số phần số của mã.", minimum=3, maximum=9),
    "moTa": F(STR, "Mô tả bộ đếm."),
})

coll("Audit_log", "Hệ thống", "Nhật ký thao tác (ai làm gì, khi nào, trước/sau). Chỉ thêm, không sửa/xóa.", {
    "_id": ID,
    "thoiDiem": F(DATE, "Thời điểm (UTC)."),
    "maNguoiDung": F(STR, "Người thực hiện; null = hệ thống.", null=True, pattern=P_ND),
    "hanhDong": F(STR, "Mã hành động (TAO/SUA/HUY/DUYET_AI/KHOI_TAO_DU_LIEU...).", pattern=r"^[A-Z_]{3,40}$"),
    "doiTuong": O("Đối tượng bị tác động.", {
        "collection": F(STR, "Tên collection."),
        "ma": F(STR, "Mã nghiệp vụ.", null=True),
    }),
    "truoc": free_obj("Giá trị trước (rút gọn).", null=True),
    "sau": free_obj("Giá trị sau (rút gọn).", null=True),
    "diaChiIP": F(STR, "IP.", null=True),
    "ghiChu": GHI_CHU,
}, [({"thoiDiem": -1}, {}), ({"doiTuong.collection": 1, "doiTuong.ma": 1}, {})])

# ===== Danh mục hàng hóa
coll("Danh_muc", "Hàng hóa", "Cây nhóm hàng 2 cấp. Sản phẩm chỉ gắn vào nhóm lá.", {
    "_id": ID,
    "maDanhMuc": ma(P_DM, "Mã nhóm hàng."),
    "tenDanhMuc": F(STR, "Tên nhóm hàng.", minLength=2, maxLength=100),
    "maDanhMucCha": F(STR, "Nhóm cha; null = nhóm gốc.", null=True, pattern=P_DM),
    "capDo": F(INT, "Cấp trong cây (1 = gốc).", enum=[1, 2, 3]),
    "laDanhMucLa": F(BOOL, "true = nhóm lá (được gắn sản phẩm)."),
    "thuTu": F(INT, "Thứ tự hiển thị.", minimum=0),
    "moTa": F(STR, "Mô tả.", null=True),
    "anhDanhMuc": F(STR, "URL ảnh.", null=True),
    "dangKinhDoanh": F(BOOL, "Đang sử dụng."),
    "ngayTao": NGAY_TAO,
}, [({"maDanhMuc": 1}, U), ({"maDanhMucCha": 1, "thuTu": 1}, {})])

coll("Thuong_hieu", "Hàng hóa", "Thương hiệu. laNhanHangRieng = nhãn hàng riêng RSMart.", {
    "_id": ID,
    "maThuongHieu": ma(P_TH, "Mã thương hiệu."),
    "tenThuongHieu": F(STR, "Tên hiển thị.", minLength=1, maxLength=100),
    "laNhanHangRieng": F(BOOL, "Nhãn hàng riêng của cửa hàng (RSMart Good/Home/Cook/Care)."),
    "dangKinhDoanh": F(BOOL, "Đang sử dụng."),
    "ngayTao": NGAY_TAO,
}, [({"maThuongHieu": 1}, U)])

coll("Don_vi_tinh", "Hàng hóa", "Đơn vị tính. choPhepSoLe=false → số lượng phải là số nguyên.", {
    "_id": ID,
    "maDonVi": ma(P_DV, "Mã đơn vị."),
    "tenDonVi": F(STR, "Tên đơn vị."),
    "choPhepSoLe": F(BOOL, "Cho phép số lượng lẻ (KG, G, L, ML)."),
    "soChuSoThapPhan": F(INT, "Số chữ số thập phân tối đa (0 nếu không cho phép lẻ).", enum=[0, 3]),
    "dangKinhDoanh": F(BOOL, "Đang sử dụng."),
}, [({"maDonVi": 1}, U)])

coll("San_pham", "Hàng hóa", "Hàng hóa. Giá bán theo đơn vị cơ bản + danh sách đơn vị quy đổi (thùng/lốc...).", {
    "_id": ID,
    "maSKU": ma(P_SKU, "Mã hàng (SP + 6 số)."),
    "maSKUCu": A("Mã trong hệ thống cũ (kể cả mã đã gộp vào sản phẩm này) để nối lịch sử AI.", ma(P_SKU_CU, "Mã cũ."), uniqueItems=True),
    "tenSanPham": F(STR, "Tên hàng (gồm quy cách nếu có).", minLength=3, maxLength=200),
    "maVach": ma(P_EAN13, "Mã vạch chính của đơn vị cơ bản (EAN-13; dải 200… là mã nội bộ)."),
    "maVachPhu": A("Mã vạch bổ sung của đơn vị cơ bản (VD: mã nhà sản xuất 893…).", ma(P_BARCODE, "Mã vạch."), uniqueItems=True),
    "maPLU": F(STR, "Mã PLU 5 số cho cân điện tử (hàng KG); tem cân EAN-13 = 21 + PLU + khối lượng gram (5 số) + số kiểm tra.", null=True, pattern=r"^\d{5}$"),
    "maDanhMuc": ma(P_DM, "Nhóm hàng (phải là nhóm lá)."),
    "maThuongHieu": F(STR, "Thương hiệu.", null=True, pattern=P_TH),
    "maDonVi": ma(P_DV, "Đơn vị cơ bản (đơn vị tồn kho)."),
    "donViQuyDoi": A("Đơn vị bán/nhập khác đơn vị cơ bản.", O("Một đơn vị quy đổi.", {
        "maDonVi": ma(P_DV, "Mã đơn vị."),
        "heSoQuyDoi": F(DEC, "Số đơn vị cơ bản trong 1 đơn vị này (> 1).", minimum=1, exclusiveMinimum=True),
        "giaBan": money("Giá bán của đơn vị này (VND, bội số 100).", minimum=100, multipleOf=100),
        "maVach": ma(P_EAN13, "Mã vạch của đơn vị này."),
    })),
    "loaiHang": F(STR, "Loại hàng.", enum=["HANG_HOA", "DICH_VU", "COMBO"]),
    "thanhPhanCombo": A("Thành phần của hàng COMBO (DMC-27): combo không có tồn / lô riêng; bán combo trừ kho từng thành phần "
                        "theo FEFO. Vắng với hàng thường.", O("Một thành phần.", {
        "maSKU": ma(P_SKU, "Mã hàng thành phần (hàng hóa thường, quản lý tồn kho)."),
        "soLuong": positive_dec("Số lượng thành phần trong 1 combo (đơn vị cơ bản của thành phần)."),
    }), req=False, minItems=2, maxItems=20),
    "giaBan": money("Giá bán lẻ đơn vị cơ bản (VND, đã gồm thuế, bội số 100).", minimum=100, multipleOf=100),
    "giaVonThamKhao": money("Giá vốn tham khảo (dùng khi chưa có tồn kho). Giá vốn thực tế ở Ton_kho.giaVonBinhQuan."),
    "quyCach": F(STR, "Quy cách trích từ tên (VD 'hộp 1L', 'lốc 4 hộp 200ml').", null=True),
    "theoDoiHanSuDung": F(BOOL, "Bắt buộc nhập NSX/HSD khi nhập lô."),
    "deHong": F(BOOL, "Hàng tươi/dễ hỏng."),
    "dieuKienBaoQuan": F(STR, "Điều kiện bảo quản.", enum=["THUONG", "MAT", "DONG_LANH"]),
    "soNgayCanhBaoHSD": F(INT, "Ghi đè số ngày cảnh báo HSD của cấu hình chung.", null=True, minimum=1, maximum=365),
    "hanCheDoTuoi": F(INT, "Tuổi tối thiểu người mua theo luật (18 với bia — Luật 44/2019/QH14). POS hiện nhắc xác nhận 1 phím.", null=True, enum=[18]),
    "thueSuatGTGT": F(INT, "Thuế suất GTGT % (chỉ dùng khi kê khai KHAU_TRU).", null=True, enum=[0, 5, 8, 10]),
    "moTa": F(STR, "Mô tả.", null=True),
    "anhSanPham": A("URL ảnh sản phẩm.", F(STR, "URL.")),
    "dangKinhDoanh": F(BOOL, "Đang kinh doanh (false = ngừng bán, ẩn khỏi POS)."),
    "loaiDuLieu": LOAI_DL,
    "giaDaXacMinh": F(BOOL, "Giá đã đối chiếu thực tế."),
    "nguonGia": F(STR, "Nguồn giá."),
    "ngayTao": NGAY_TAO,
    "ngayCapNhat": NGAY_CAP_NHAT,
}, [
    ({"maSKU": 1}, U),
    ({"maVach": 1}, U),
    ({"maVachPhu": 1}, {"unique": True, "partialFilterExpression": {"maVachPhu": {"$type": "string"}}}),
    ({"donViQuyDoi.maVach": 1}, {"unique": True, "partialFilterExpression": {"donViQuyDoi.maVach": {"$type": "string"}}}),
    ({"maPLU": 1}, {"unique": True, "partialFilterExpression": {"maPLU": {"$type": "string"}}}),
    ({"maDanhMuc": 1, "dangKinhDoanh": 1}, {}),
    ({"maThuongHieu": 1}, {}),
    ({"tenSanPham": "text"}, {"default_language": "none", "name": "tenSanPham_text"}),
])

coll("Lich_su_gia", "Hàng hóa", "Lịch sử giá bán theo SKU × đơn vị. Đúng 1 bản ghi đang hiệu lực (hieuLucDen = null).", {
    "_id": ID,
    "maSKU": ma(P_SKU, "Mã sản phẩm."),
    "maDonVi": ma(P_DV, "Đơn vị."),
    "giaBan": money("Giá bán.", minimum=100, multipleOf=100),
    "hieuLucTu": F(DATE, "Bắt đầu hiệu lực."),
    "hieuLucDen": F(DATE, "Kết thúc hiệu lực; null = đang áp dụng.", null=True),
    "nguon": F(STR, "Nguồn thay đổi.", enum=["KHOI_TAO", "THU_CONG", "AI_03_DA_DUYET", "IMPORT"]),
    "nguoiThucHien": ma(P_ND, "Người thực hiện."),
    "ghiChu": GHI_CHU,
}, [
    ({"maSKU": 1, "maDonVi": 1, "hieuLucTu": -1}, U),
    ({"maSKU": 1, "maDonVi": 1}, {"unique": True, "name": "mot_gia_dang_hieu_luc", "partialFilterExpression": {"hieuLucDen": {"$type": "null"}}}),
])

# ===== Đối tác
coll("Nha_cung_cap", "Đối tác", "Nhà cung cấp.", {
    "_id": ID,
    "maNhaCungCap": ma(P_NCC, "Mã NCC."),
    "tenNhaCungCap": F(STR, "Tên NCC.", minLength=2, maxLength=150),
    "soDienThoai": F(STR, "SĐT.", null=True, pattern=P_PHONE_LIEN_HE),
    "email": F(STR, "Email.", null=True, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
    "diaChi": F(STR, "Địa chỉ.", null=True),
    "maSoThue": F(STR, "MST.", null=True, pattern=r"^\d{10}(-\d{3})?$"),
    "congNo": money("Số tiền cửa hàng đang nợ NCC (projection; đối soát từ phiếu nhập & sổ quỹ).", minimum=None),
    "dangHopTac": F(BOOL, "Đang hợp tác."),
    "ghiChu": GHI_CHU,
    "loaiDuLieu": LOAI_DL,
    "ngayTao": NGAY_TAO,
}, [({"maNhaCungCap": 1}, U)])

coll("NCC_San_pham", "Đối tác", "Điều kiện mua theo NCC × SKU (giá nhập, MOQ, quy cách, lead time) — đầu vào AI-04.", {
    "_id": ID,
    "maNhaCungCap": ma(P_NCC, "Mã NCC."),
    "maSKU": ma(P_SKU, "Mã sản phẩm."),
    "giaNhapGanNhat": money("Giá nhập gần nhất / đơn vị cơ bản.", null=True),
    "maDonViNhap": ma(P_DV, "Đơn vị thường nhập."),
    "heSoQuyDoi": positive_dec("Hệ số của đơn vị nhập."),
    "moq": F(DEC, "Số lượng đặt tối thiểu (đơn vị cơ bản); null = chưa biết.", null=True, minimum=0),
    "quyCachDongGoi": F(DEC, "Bội số đóng gói khi đặt; null = chưa biết.", null=True, minimum=0, exclusiveMinimum=True),
    "leadTimeNgay": F(INT, "Thời gian giao hàng (ngày).", null=True, minimum=0, maximum=60),
    "nguonLeadTime": F(STR, "Độ tin cậy lead time.", enum=["CONTRACTED", "MEASURED", "ESTIMATED", "UNKNOWN"]),
    "lichGiao": A("Thứ giao hàng (1 = Thứ Hai … 7 = Chủ nhật).", F(INT, "Thứ.", minimum=1, maximum=7), null=True, uniqueItems=True),
    "laNhaCungCapChinh": F(BOOL, "NCC ưu tiên của SKU (tối đa 1/SKU)."),
    "ngayCapNhat": NGAY_CAP_NHAT,
}, [
    ({"maNhaCungCap": 1, "maSKU": 1}, U),
    ({"maSKU": 1}, {"unique": True, "name": "mot_ncc_chinh_moi_sku", "partialFilterExpression": {"laNhaCungCapChinh": True}}),
])

coll("Nhom_khach_hang", "Đối tác", "Nhóm khách hàng. Ưu đãi theo nhóm làm bằng Khuyến mại (nhomKhachHangApDung) để qua rào chắn biên — không có giảm giá mặc định theo nhóm (DMC-13).", {
    "_id": ID,
    "maNhom": F(STR, "Mã nhóm.", pattern=r"^NKH_[A-Z_]+$"),
    "tenNhom": F(STR, "Tên nhóm."),
    "moTa": F(STR, "Mô tả.", null=True),
    "ngayTao": NGAY_TAO,
}, [({"maNhom": 1}, U)])

coll("Khach_hang", "Đối tác", "Khách hàng (dữ liệu cá nhân — chỉ backend đọc/ghi; AI nhận bản ẩn danh). Không có khách = khách lẻ.", {
    "_id": ID,
    "maKhachHang": ma(P_KH, "Mã khách hàng."),
    "tenKhachHang": F(STR, "Tên.", minLength=1, maxLength=100),
    "soDienThoai": F(STR, "SĐT (khóa tìm kiếm, duy nhất).", null=True, pattern=P_PHONE),
    "maNhom": F(STR, "Nhóm khách hàng.", null=True, pattern=r"^NKH_[A-Z_]+$"),
    "gioiTinh": F(STR, "Giới tính.", null=True, enum=["NAM", "NU", "KHAC"]),
    "ngaySinh": date_str("Ngày sinh.", null=True),
    "diaChi": F(STR, "Địa chỉ.", null=True),
    "email": F(STR, "Email.", null=True),
    "diemTichLuy": F(INT, "Điểm hiện có (projection).", minimum=0),
    "congNo": money("Khách đang nợ cửa hàng (projection).", minimum=None),
    "tongChiTieu": money("Tổng chi tiêu thuần (projection)."),
    "dangHoatDong": F(BOOL, "Đang hoạt động."),
    "loaiDuLieu": F(STR, "Nguồn gốc dữ liệu (DMC-09): MO_PHONG = khách demo (xóa sạch trước khi bán thật), THAT = khách thật, NHAP_KIOTVIET = chuyển đổi.", enum=LOAI_DU_LIEU),
    "ghiChu": GHI_CHU,
    "ngayTao": NGAY_TAO,
    "ngayCapNhat": NGAY_CAP_NHAT,
}, [
    ({"maKhachHang": 1}, U),
    ({"soDienThoai": 1}, {"unique": True, "partialFilterExpression": {"soDienThoai": {"$type": "string"}}}),
    ({"tenKhachHang": "text"}, {"default_language": "none", "name": "tenKhachHang_text"}),
])

# ===== Kho
coll("Lo_hang", "Kho", "Lô hàng. MỌI tồn kho đều nằm trong lô (SKU không theo dõi HSD có hanSuDung = null).", {
    "_id": ID,
    "maLoHang": ma(P_LO, "Mã lô."),
    "maSKU": ma(P_SKU, "Mã sản phẩm."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maNhaCungCap": F(STR, "NCC của lô.", null=True, pattern=P_NCC),
    "soLoNhaSanXuat": F(STR, "Số lô in trên bao bì.", null=True),
    "ngayNhap": F(DATE, "Thời điểm hàng thực nhận vào kho."),
    "ngaySanXuat": date_str("NSX (giờ VN).", null=True),
    "hanSuDung": date_str("HSD (giờ VN). Hết hạn khi ngày hiện tại ≥ HSD − soNgayNgungBanTruocHSD.", null=True),
    "soLuongNhap": positive_dec("Tổng lượng đã nhập vào lô trong hệ thống (đơn vị cơ bản) = Σ dòng phiếu nhập."),
    "soLuongNhapGoc": F(DEC, "Lượng nhập gốc trước khi chuyển hệ thống (chỉ để tham khảo).", null=True, minimum=0),
    "soLuongTon": F(DEC, "Tồn hiện tại của lô (0 ≤ tồn ≤ soLuongNhap).", minimum=0),
    "giaNhap": money("Giá vốn nhập / đơn vị cơ bản (đã phân bổ chi phí & chiết khấu)."),
    "maChungTuNhap": ma(r"^PN\d{6}$", "Phiếu nhập tạo lô."),
    "trangThai": F(STR, "HOAT_DONG; TAM_KHOA = cách ly/thu hồi (không được bán).", enum=["HOAT_DONG", "TAM_KHOA"]),
    "loaiDuLieu": LOAI_DL,
    "ghiChu": GHI_CHU,
}, [
    ({"maLoHang": 1}, U),
    ({"maCuaHang": 1, "maSKU": 1, "hanSuDung": 1}, {"name": "fefo"}),
    ({"hanSuDung": 1}, {}),
])

coll("Ton_kho", "Kho", "Tồn kho theo cửa hàng × SKU (projection, cập nhật trong cùng transaction với The_kho & Lo_hang).", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maSKU": ma(P_SKU, "Mã sản phẩm."),
    "soLuongTon": F(DEC, "Tồn vật lý = Σ Lo_hang.soLuongTon = Σ The_kho.soLuongThayDoi.", minimum=0),
    "soLuongDaGiuCho": F(DEC, "Đang giữ cho đơn đặt hàng.", minimum=0),
    "soLuongDatHangChoNhap": F(DEC, "Đã đặt NCC, chưa về.", minimum=0),
    "giaVonBinhQuan": money("Giá vốn bình quân di động / đơn vị cơ bản; null = chưa từng có tồn.", null=True),
    "mucTonToiThieu": F(DEC, "Định mức tồn tối thiểu.", null=True, minimum=0),
    "mucTonToiDa": F(DEC, "Định mức tồn tối đa.", null=True, minimum=0),
    "viTriKe": F(STR, "Vị trí kệ.", null=True),
    "ngayCapNhat": NGAY_CAP_NHAT,
}, [({"maCuaHang": 1, "maSKU": 1}, U)])

coll("The_kho", "Kho", "Sổ kho (ledger) — nguồn sự thật của tồn kho. Chỉ thêm, không sửa/xóa; hủy chứng từ = bút toán đảo.", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maSKU": ma(P_SKU, "Mã sản phẩm."),
    "maLoHang": ma(P_LO, "Lô bị tác động."),
    "loaiGiaoDich": F(STR, "Loại giao dịch.", enum=LOAI_GIAO_DICH_KHO),
    "maChungTu": ma(P_DOC, "Chứng từ gốc."),
    "soLuongThayDoi": F(DEC, "+ nhập / − xuất (đơn vị cơ bản), khác 0."),
    "tonSauGiaoDich": F(DEC, "Tồn của SKU (cả cửa hàng) sau bút toán."),
    "giaVonDonVi": money("Giá vốn / đơn vị cơ bản của bút toán. Bút toán tạo lô (TON_DAU_KY, NHAP_HANG, KIEM_KHO của lô kiểm kê thừa) = giá nhập thực của lô (đã phân bổ giảm giá phiếu và chi phí nhập); bút toán xuất và điều chỉnh = giá vốn bình quân tại thời điểm ghi (DMC-15)."),
    "giaTriThayDoi": money("= round(soLuongThayDoi × giaVonDonVi).", minimum=None),
    "thoiDiem": F(DATE, "Thời điểm ghi sổ (UTC)."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ (giờ VN)."),
    "thuTu": F(INT, "Số thứ tự tăng dần toàn cục (sắp xếp các bút toán cùng thời điểm).", minimum=1),
    "nguoiThucHien": ma(P_ND, "Người thực hiện."),
    "idempotencyKey": F(STR, "Khóa chống ghi trùng.", minLength=8),
}, [
    ({"maChungTu": 1, "maSKU": 1, "maLoHang": 1, "loaiGiaoDich": 1}, U),
    ({"idempotencyKey": 1}, U),
    ({"thuTu": 1}, U),
    ({"maCuaHang": 1, "maSKU": 1, "thuTu": 1}, {}),
    ({"ngayNghiepVu": 1, "loaiGiaoDich": 1}, {}),
])

coll("Su_kien_het_hang", "Kho", "Khoảng thời gian SKU không còn hàng bán được — đánh dấu cầu bị kiểm duyệt cho AI-01.", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maSKU": ma(P_SKU, "Mã sản phẩm."),
    "batDau": F(DATE, "Bắt đầu hết hàng."),
    "ketThuc": F(DATE, "Có hàng lại; null = đang hết.", null=True),
    "nguyenNhan": F(STR, "Nguyên nhân.", enum=["HET_HANG", "CHI_CON_HANG_HET_HAN", "CHI_CON_HANG_TAM_KHOA"]),
    "ghiChu": GHI_CHU,
}, [
    ({"maCuaHang": 1, "maSKU": 1, "batDau": -1}, U),
    ({"maCuaHang": 1, "maSKU": 1}, {"unique": True, "name": "mot_su_kien_dang_mo", "partialFilterExpression": {"ketThuc": {"$type": "null"}}}),
])

coll("Nhu_cau_bi_mat", "Kho", "Khách hỏi mua nhưng không có hàng (lost sales) — tín hiệu cho AI-01/AI-04.", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maSKU": F(STR, "SKU khách hỏi; null nếu cửa hàng chưa kinh doanh.", null=True, pattern=P_SKU),
    "moTaHangHoa": F(STR, "Mô tả khi chưa có SKU.", null=True),
    "soLuongUocTinh": F(DEC, "Số lượng khách cần.", null=True, minimum=0, exclusiveMinimum=True),
    "thoiDiem": F(DATE, "Thời điểm ghi nhận."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ."),
    "maNguoiDung": ma(P_ND, "Người ghi nhận."),
    "maCa": F(STR, "Ca làm việc.", null=True, pattern=r"^CA\d{6}$"),
}, [({"maSKU": 1, "ngayNghiepVu": 1}, {}),
    # DMC-24: báo cáo "Khách hỏi mà hết hàng" / Tổng quan / AI đọc theo khoảng ngày (mọi mặt hàng)
    ({"ngayNghiepVu": 1, "thoiDiem": 1}, {})])

coll("Doi_soat_chuyen_khoan", "Tài chính", "Đối soát chuyển khoản từ file sao kê ngân hàng (DMC-28, chủ dự án chốt 19/11/2026) hoặc SePay (DMC-30, 06/12/2026): mỗi dòng tiền "
     "VÀO đã xử lý = 1 document (khóa chống nhập trùng). KHOP / KHOP_TAY trỏ tới phiếu thu chuyển khoản (So_quy) — phiếu "
     "đã khớp ⇔ có document trỏ tới; KHONG_KHOP = tiền vào không thuộc chứng từ nào (ghi chú lý do). Không sửa So_quy.", {
    "_id": ID,
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "khoaGiaoDich": F(STR, "Khóa dòng sao kê = ngày | số tiền | mã tham chiếu (hoặc nội dung) — tải lại cùng sao kê không ghi trùng.",
                      minLength=8, maxLength=300),
    "ngayGiaoDich": date_str("Ngày giao dịch trên sao kê (giờ VN)."),
    "thoiDiemGiaoDich": F(DATE, "Thời điểm giao dịch nếu sao kê có giờ.", null=True),
    "soTien": money("Số tiền vào (VND).", minimum=1),
    "noiDung": F(STR, "Nội dung chuyển khoản trên sao kê (có thể có tên người chuyển — chỉ dùng đối chiếu, không đưa vào AI).",
                 maxLength=500),
    "maThamChieuNganHang": F(STR, "Số tham chiếu / mã giao dịch của ngân hàng.", null=True, maxLength=100),
    "ketQua": F(STR, "KHOP = tự khớp theo mã RSM + số tiền; KHOP_TAY = người dùng ghép (gợi ý theo số tiền / chọn tay); "
                     "KHONG_KHOP = tiền vào không thuộc chứng từ.", enum=["KHOP", "KHOP_TAY", "KHONG_KHOP"]),
    "maPhieu": F(STR, "Phiếu thu chuyển khoản được khớp (null khi KHONG_KHOP).", null=True, pattern=r"^PT\d{6}$"),
    "maChungTu": F(STR, "Chứng từ của phiếu thu (hóa đơn / đơn đặt).", null=True, pattern=P_DOC),
    "tenFile": F(STR, "Tên file sao kê đã tải.", null=True, maxLength=200),
    "nguon": F(STR, "Nguồn dòng tiền (DMC-30): SAO_KE = file sao kê; SEPAY = giao dịch SePay (API / webhook). Thiếu = SAO_KE.",
               req=False, enum=["SAO_KE", "SEPAY"]),
    "ghiChu": GHI_CHU,
    "nguoiTao": F(STR, "Người đối soát; null = hệ thống tự đối soát (giao dịch SePay khớp mã RSM + số tiền — DMC-30).",
                  null=True, pattern=P_ND),
    "thoiDiemTao": F(DATE, "Thời điểm đối soát."),
}, [
    ({"khoaGiaoDich": 1}, U),
    ({"maPhieu": 1}, {"unique": True, "name": "mot_dong_moi_phieu", "partialFilterExpression": {"maPhieu": {"$type": "string"}}}),
    ({"ngayGiaoDich": 1}, {}),
])

coll("Phieu_kiem_kho", "Kho", "Kiểm kho: phiếu tạm → cân bằng kho (sinh The_kho loại KIEM_KHO). Phần đếm vượt số đã nhập của lô → phiếu nhập KIEM_KE_THUA tự sinh khi cân bằng (DMC-02).", {
    "_id": ID,
    "maPhieuKiemKho": ma(r"^KK\d{6}$", "Mã phiếu."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "trangThai": F(STR, "Trạng thái.", enum=["PHIEU_TAM", "DA_CAN_BANG", "DA_HUY"]),
    "chiTiet": A("Dòng kiểm theo lô.", O("Một dòng kiểm.", {
        "maSKU": ma(P_SKU, "Mã sản phẩm."),
        "maLoHang": ma(P_LO, "Lô."),
        "tonHeThong": F(DEC, "Tồn hệ thống của lô (lúc lưu phiếu tạm; chốt lại lúc cân bằng).", minimum=0),
        "tonThucTe": F(DEC, "Tồn đếm thực tế; null = chưa đếm (chỉ khi PHIEU_TAM / DA_HUY) — DMC-01.", null=True, minimum=0),
        "chenhLech": F(DEC, "= tonThucTe − tonHeThong; null khi chưa đếm.", null=True),
        "giaVonDonVi": money("Giá vốn / đơn vị cơ bản."),
        "giaTriChenhLech": money("= round(chenhLech × giaVonDonVi); null khi chưa đếm.", null=True, minimum=None),
        "maLoHangThua": F(STR, "Lô mới nhận phần đếm vượt số đã nhập của lô (= tonThucTe − soLuongNhap), tạo bằng phiếu nhập maPhieuNhapThua khi cân bằng; null nếu không vượt (DMC-02).", null=True, pattern=P_LO),
    }), minItems=1),
    "tongChenhLechTang": F(DEC, "Σ chênh lệch dương.", minimum=0),
    "tongChenhLechGiam": F(DEC, "Σ |chênh lệch âm|.", minimum=0),
    "tongGiaTriChenhLech": money("Σ giaTriChenhLech.", minimum=None),
    "maPhieuNhapThua": F(STR, "Phiếu nhập loại KIEM_KE_THUA sinh khi cân bằng (null nếu không có dòng đếm vượt số đã nhập của lô).", null=True, pattern=r"^PN\d{6}$"),
    "ngayNghiepVu": date_str("Ngày kiểm."),
    "thoiDiemCanBang": F(DATE, "Thời điểm cân bằng.", null=True),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
    "thoiDiemTao": F(DATE, "Thời điểm tạo."),
}, [({"maPhieuKiemKho": 1}, U), ({"ngayNghiepVu": 1}, {})])

coll("Phieu_xuat_huy", "Kho", "Xuất hủy theo lô kèm lý do — dữ liệu waste để đo hiệu quả AI-03/AI-04.", {
    "_id": ID,
    "maPhieuXuatHuy": ma(r"^XH\d{6}$", "Mã phiếu."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "lyDo": F(STR, "Lý do.", enum=["HET_HAN", "HONG", "MAT", "KHAC"]),
    "trangThai": F(STR, "Trạng thái.", enum=["PHIEU_TAM", "HOAN_THANH", "DA_HUY"]),
    "chiTiet": A("Dòng hủy.", O("Một dòng hủy.", {
        "maSKU": ma(P_SKU, "Mã sản phẩm."),
        "maLoHang": ma(P_LO, "Lô."),
        "soLuongQuyDoi": positive_dec("Số lượng hủy (đơn vị cơ bản)."),
        "giaVonDonVi": money("Giá vốn / đơn vị cơ bản."),
        "giaTri": money("= round(soLuongQuyDoi × giaVonDonVi)."),
    }), minItems=1),
    "tongGiaTri": money("Σ giaTri."),
    "ngayNghiepVu": date_str("Ngày hủy."),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
    "thoiDiemTao": F(DATE, "Thời điểm tạo."),
}, [({"maPhieuXuatHuy": 1}, U), ({"ngayNghiepVu": 1, "lyDo": 1}, {})])

# ===== Mua hàng
coll("Dat_hang_nhap", "Mua hàng", "Đơn đặt hàng nhà cung cấp (PO). Có thể tạo nháp từ đề xuất AI-04 sau khi duyệt.", {
    "_id": ID,
    "maDatHangNhap": ma(r"^DHN\d{6}$", "Mã đơn."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maNhaCungCap": ma(P_NCC, "NCC."),
    "trangThai": F(STR, "Trạng thái.", enum=["NHAP", "DA_GUI", "NHAN_MOT_PHAN", "HOAN_THANH", "DA_HUY"]),
    "nguonDeXuat": F(STR, "Nguồn tạo.", enum=["THU_CONG", "AI-04"]),
    "maDeXuatAI": F(STR, "Khóa bản ghi đề xuất AI.", null=True),
    "ngayDatHang": F(DATE, "Thời điểm đặt."),
    "ngayDuKienGiao": date_str("Ngày dự kiến giao.", null=True),
    "chiTiet": A("Dòng đặt.", O("Một dòng đặt.", common_line({
        "donGiaDuKien": money("Đơn giá dự kiến / đơn vị giao dịch."),
        "soLuongQuyDoiDaNhan": F(DEC, "Đã nhận (đơn vị cơ bản).", minimum=0),
    })), minItems=1),
    "tongTienDuKien": money("Σ soLuong × donGiaDuKien."),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
    "thoiDiemTao": F(DATE, "Thời điểm tạo."),
}, [({"maDatHangNhap": 1}, U), ({"maNhaCungCap": 1, "trangThai": 1}, {})])

coll("Phieu_nhap", "Mua hàng", "Phiếu nhập hàng (tạo lô, tăng tồn, cập nhật giá vốn). TON_DAU_KY = tồn đầu kỳ khi khởi tạo; KIEM_KE_THUA = hàng kiểm kho đếm thừa (DMC-02). Phiếu đã hoàn thành không hủy được — điều chỉnh bằng Trả hàng nhập (DMC-16).", {
    "_id": ID,
    "maPhieuNhap": ma(r"^PN\d{6}$", "Mã phiếu."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "loaiPhieu": F(STR, "NHAP_MUA (mua của NCC) · TON_DAU_KY (tồn đầu kỳ khi khởi tạo) · KIEM_KE_THUA (sinh tự động khi cân bằng kho cho phần đếm vượt số đã nhập của lô: lô mới cùng NSX/HSD lô được đếm, giá nhập = giá vốn bình quân lúc cân bằng, không NCC, không tiền/công nợ).", enum=["NHAP_MUA", "TON_DAU_KY", "KIEM_KE_THUA"]),
    "maNhaCungCap": F(STR, "NCC (null với KIEM_KE_THUA).", null=True, pattern=P_NCC),
    "maPhieuKiemKho": F(STR, "Phiếu kiểm kho sinh ra phiếu này (chỉ KIEM_KE_THUA, còn lại null).", null=True, pattern=r"^KK\d{6}$"),
    "maDatHangNhap": F(STR, "Đơn đặt hàng liên quan.", null=True, pattern=r"^DHN\d{6}$"),
    "trangThai": F(STR, "Trạng thái. DA_HUY chỉ từ PHIEU_TAM (phiếu hoàn thành không hủy — DMC-16).", enum=["PHIEU_TAM", "HOAN_THANH", "DA_HUY"]),
    "thoiDiemNhap": F(DATE, "Thời điểm nhập kho."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ."),
    "chiTiet": A("Dòng nhập (mỗi dòng tạo/cộng 1 lô).", O("Một dòng nhập.", common_line({
        "donGia": money("Đơn giá / đơn vị giao dịch."),
        "giamGia": money("Giảm giá trên dòng."),
        "thanhTien": money("= round(soLuong × donGia) − giamGia."),
        "maLoHang": F(STR, "Lô được tạo khi hoàn thành; null khi PHIEU_TAM / DA_HUY (lô chỉ cấp mã lúc nhập kho, phiếu tạm bị hủy không 'đốt' mã lô — DMC-10).", null=True, pattern=P_LO),
        "ngaySanXuat": date_str("NSX.", null=True),
        "hanSuDung": date_str("HSD.", null=True),
        "soLoNhaSanXuat": F(STR, "Số lô NSX.", null=True),
    })), minItems=1),
    "tongTienHang": money("Σ thanhTien."),
    "giamGiaPhieu": money("Giảm giá cả phiếu."),
    "chiPhiNhap": money("Chi phí nhập (vận chuyển...) phân bổ vào giá vốn."),
    "tongCong": money("= tongTienHang − giamGiaPhieu + chiPhiNhap."),
    "daTra": money("Đã trả NCC (NHAP_MUA: daTra + conNo = tongCong; TON_DAU_KY, KIEM_KE_THUA: 0)."),
    "conNo": money("Còn nợ NCC."),
    "ghiNhanCongNo": F(BOOL, "false với TON_DAU_KY và KIEM_KE_THUA (không phát sinh công nợ, sổ quỹ)."),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
    "thoiDiemTao": F(DATE, "Thời điểm tạo."),
    "thoiDiemHuy": F(DATE, "Thời điểm hủy phiếu tạm.", null=True),
    "lyDoHuy": F(STR, "Lý do hủy.", null=True),
}, [({"maPhieuNhap": 1}, U), ({"maNhaCungCap": 1, "ngayNghiepVu": -1}, {}), ({"chiTiet.maLoHang": 1}, {})])

coll("Tra_hang_nhap", "Mua hàng", "Trả hàng cho nhà cung cấp (theo lô).", {
    "_id": ID,
    "maTraHangNhap": ma(r"^THN\d{6}$", "Mã phiếu."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maNhaCungCap": ma(P_NCC, "NCC."),
    "maPhieuNhapGoc": F(STR, "Phiếu nhập gốc.", null=True, pattern=r"^PN\d{6}$"),
    "trangThai": F(STR, "Trạng thái.", enum=["HOAN_THANH", "DA_HUY"]),
    "chiTiet": A("Dòng trả.", O("Một dòng trả.", common_line({
        "maLoHang": ma(P_LO, "Lô trả."),
        "donGiaTra": money("Đơn giá trả / đơn vị giao dịch."),
        "thanhTien": money("= round(soLuong × donGiaTra)."),
    })), minItems=1),
    "tongTien": money("Σ thanhTien."),
    "nccDaHoanTien": money("NCC đã hoàn tiền."),
    "thoiDiem": F(DATE, "Thời điểm trả."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ."),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
}, [({"maTraHangNhap": 1}, U)])

# ===== Bán hàng
coll("Ca_lam_viec", "Bán hàng", "Ca thu ngân: mở ca → bán → kết ca (đối chiếu tiền mặt).", {
    "_id": ID,
    "maCa": ma(r"^CA\d{6}$", "Mã ca."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maNguoiDung": ma(P_ND, "Thu ngân."),
    "thoiDiemMo": F(DATE, "Mở ca."),
    "thoiDiemDong": F(DATE, "Kết ca.", null=True),
    "tienDauCa": money("Tiền mặt đầu ca."),
    "tienMatThuTrongCa": money("Tiền mặt thu (projection từ So_quy)."),
    "tienMatChiTrongCa": money("Tiền mặt chi (projection từ So_quy)."),
    "tienCuoiCaDuKien": money("= đầu ca + thu − chi.", null=True),
    "tienCuoiCaThucTe": money("Tiền đếm thực tế.", null=True),
    "chenhLech": money("= thực tế − dự kiến.", null=True, minimum=None),
    "trangThai": F(STR, "Trạng thái.", enum=["DANG_MO", "DA_DONG"]),
    "nguoiDuyet": F(STR, "Người duyệt chênh lệch.", null=True, pattern=P_ND),
    "ghiChu": GHI_CHU,
}, [
    ({"maCa": 1}, U),
    ({"maNguoiDung": 1}, {"unique": True, "name": "mot_ca_dang_mo_moi_nguoi", "partialFilterExpression": {"trangThai": "DANG_MO"}}),
])

coll("Hoa_don", "Bán hàng", "Hóa đơn bán (header + dòng nhúng). Ghi cùng transaction với The_kho, Lo_hang, Ton_kho, So_quy.", {
    "_id": ID,
    "maHoaDon": ma(r"^HD\d{6}$", "Mã hóa đơn."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maCa": F(STR, "Ca làm việc.", null=True, pattern=r"^CA\d{6}$"),
    "kenhBan": F(STR, "Kênh bán.", enum=["TAI_QUAY", "DAT_HANG", "ONLINE"]),
    "maKhachHang": F(STR, "Khách hàng; null = khách lẻ.", null=True, pattern=P_KH),
    "maNguoiBan": ma(P_ND, "Nhân viên bán."),
    "thoiDiemBan": F(DATE, "Thời điểm thanh toán (UTC)."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ (giờ VN)."),
    "chiTiet": A("Dòng hàng.", O("Một dòng hàng.", common_line({
        "tenSanPham": F(STR, "Tên tại thời điểm bán (snapshot)."),
        "donGia": money("Đơn giá niêm yết / đơn vị giao dịch."),
        "giamGiaDong": money("Giảm thủ công trên dòng."),
        "khuyenMai": A("KM áp dụng trên dòng.", O("Một KM.", {
            "maKhuyenMai": ma(P_KM, "Mã KM."),
            "soTienGiam": money("Số tiền giảm của KM trên dòng.", minimum=1),
        })),
        "laHangTang": F(BOOL, "Dòng quà tặng của KM tặng hàng (MUA_HANG_TANG_HANG) — báo cáo và AI-05 đọc thẳng, không suy luận (DMC-11)."),
        "giamGiaHoaDonPhanBo": money("Phần giảm giá hóa đơn phân bổ xuống dòng (theo tỷ lệ thành tiền)."),
        "thanhTien": money("= round(soLuong × donGia) − giamGiaDong − Σ khuyenMai.soTienGiam."),
        "giaVonDonVi": money("Giá vốn bình quân / đơn vị cơ bản tại thời điểm bán (combo: Σ giá vốn thành phần × định mức)."),
        "lo": line_lo(0, LO_DONG_BAN),
        "thanhPhan": combo_parts("Dòng combo (DMC-27): thành phần đã xuất kho theo lô + giá vốn + doanh thu phân bổ theo tỷ lệ giá "
                                 "bán lẻ (cho AI / báo cáo theo mặt hàng). Vắng với dòng thường.", {
            "dinhMuc": positive_dec("Số lượng thành phần trong 1 combo lúc bán (đơn vị cơ bản) — trả k combo = k × định mức."),
            "giaVonDonVi": money("Giá vốn bình quân / đơn vị cơ bản của thành phần lúc bán."),
            "doanhThuPhanBo": money("Phần doanh thu thực thu của dòng (thành tiền − giảm giá hóa đơn phân bổ) chia cho thành phần."),
        }),
    })), minItems=1),
    "tongTienHang": money("Σ thanhTien các dòng."),
    "giamGiaHoaDon": money("Giảm thủ công cả hóa đơn."),
    "khuyenMaiHoaDon": A("KM cấp hóa đơn.", O("Một KM.", {
        "maKhuyenMai": ma(P_KM, "Mã KM."),
        "soTienGiam": money("Số tiền giảm.", minimum=1),
    })),
    "tongThanhToan": money("= tongTienHang − giamGiaHoaDon − Σ khuyenMaiHoaDon."),
    "thanhToan": A("Các khoản thanh toán (Σ soTien = tongThanhToan − ghiNo − tienCocTru).", O("Một khoản.", {
        "phuongThuc": F(STR, "Phương thức.", enum=PHUONG_THUC_TT),
        "soTien": money("Số tiền.", minimum=1),
        "maGiaoDich": F(STR, "Mã giao dịch ngân hàng/ví.", null=True),
    })),
    "ghiNo": money("Phần khách nợ (cộng vào Khach_hang.congNo)."),
    "tienKhachDua": money("Tiền mặt khách đưa.", null=True),
    "tienThua": money("Tiền thối lại.", null=True),
    "diemCong": F(INT, "Điểm tích lũy được cộng.", minimum=0),
    "trangThai": F(STR, "Trạng thái.", enum=["HOAN_THANH", "DA_HUY"]),
    "lyDoHuy": F(STR, "Lý do hủy.", null=True),
    "banOffline": F(BOOL, "Tạo khi POS mất mạng, đồng bộ sau."),
    "maDatHang": F(STR, "Đơn đặt hàng được lấy bằng hóa đơn này (kenhBan DAT_HANG — DMC-26). Thiếu / null = bán thường.",
                    req=False, null=True, pattern=r"^DH\d{6}$"),
    "tienCocTru": money("Tiền cọc của đơn đặt đã thu trước (phiếu thu COC_DAT_HANG), trừ vào hóa đơn — DMC-26. Thiếu = 0.",
                        req=False),
    "thoiGianBanGiay": F(INT, "Số giây từ lúc POS thêm món đầu tiên tới lúc thanh toán (DMC-25 — đo chạy thử). Thiếu / null = "
                         "không đo (hóa đơn cũ, hóa đơn tạo qua API).", req=False, null=True, minimum=0, maximum=86400),
    "idempotencyKey": F(STR, "UUID do POS sinh (chống ghi trùng khi đồng bộ lại).", minLength=8),
    "ghiChu": GHI_CHU,
    "thoiDiemTao": F(DATE, "Thời điểm ghi vào hệ thống."),
}, [
    ({"maHoaDon": 1}, U),
    ({"idempotencyKey": 1}, U),
    ({"ngayNghiepVu": 1, "trangThai": 1}, {}),
    ({"chiTiet.maSKU": 1, "ngayNghiepVu": 1}, {}),
    ({"maKhachHang": 1, "thoiDiemBan": -1}, {}),
    ({"maCa": 1}, {}),
])

coll("Tra_hang", "Bán hàng", "Khách trả hàng (theo hóa đơn gốc). Hoàn theo giá thực trả; nhập lại đúng lô.", {
    "_id": ID,
    "maTraHang": ma(r"^TH\d{6}$", "Mã phiếu trả."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maHoaDonGoc": F(STR, "Hóa đơn gốc; null = trả không hóa đơn.", null=True, pattern=r"^HD\d{6}$"),
    "maKhachHang": F(STR, "Khách hàng.", null=True, pattern=P_KH),
    "maCa": F(STR, "Ca.", null=True, pattern=r"^CA\d{6}$"),
    "chiTiet": A("Dòng trả.", O("Một dòng trả.", common_line({
        "dongHoaDonGoc": F(INT, "Dòng tương ứng trên hóa đơn gốc.", null=True, minimum=1),
        "donGiaHoan": money("Đơn giá hoàn / đơn vị giao dịch — chỉ để hiển thị (= round(thanhTienHoan / soLuong))."),
        "thanhTienHoan": money("Tiền hoàn của dòng = phân bổ theo tỷ lệ số tiền khách thực trả của dòng gốc (sau KM và giảm giá hóa đơn phân bổ): round(thựcTrả × SL trả / SL mua); lần trả hết phần còn lại hoàn đúng phần dư để Σ các lần hoàn = số khách đã trả (DMC-06)."),
        "nhapLaiKho": F(BOOL, "false = hàng hỏng, chuyển xuất hủy."),
        "lo": line_lo(0, LO_DONG_BAN),
        "thanhPhan": combo_parts("Trả dòng combo (DMC-27): thành phần trả về đúng lô đã bán.", {}),
    })), minItems=1),
    "tongTienHoan": money("Σ thanhTienHoan."),
    "phiTraHang": money("Phí trả hàng."),
    "phuongThucHoan": F(STR, "Phương thức hoàn.", enum=PHUONG_THUC_TT),
    "trangThai": F(STR, "Trạng thái.", enum=["HOAN_THANH", "DA_HUY"]),
    "thoiDiem": F(DATE, "Thời điểm trả."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ."),
    "idempotencyKey": F(STR, "Chống ghi trùng.", minLength=8),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
}, [({"maTraHang": 1}, U), ({"idempotencyKey": 1}, U), ({"maHoaDonGoc": 1}, {})])

coll("Dat_hang", "Bán hàng", "Đơn đặt hàng của khách (giữ chỗ → soLuongDaGiuCho). DMC-26 (19/11/2026): tạo = DA_XAC_NHAN "
     "(giữ hàng theo mặt hàng, giá chốt lúc đặt); lấy hàng ở POS → hóa đơn kenhBan DAT_HANG trừ tiền cọc → HOAN_THANH; hủy → "
     "DA_HUY (hoàn hoặc giữ cọc). PHIEU_TAM / DANG_GIAO chưa dùng (chủ dự án chốt: khách tự đến lấy).", {
    "_id": ID,
    "maDatHang": ma(r"^DH\d{6}$", "Mã đơn."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "maKhachHang": F(STR, "Khách hàng.", null=True, pattern=P_KH),
    "trangThai": F(STR, "Trạng thái.", enum=["PHIEU_TAM", "DA_XAC_NHAN", "DANG_GIAO", "HOAN_THANH", "DA_HUY"]),
    "idempotencyKey": F(STR, "UUID do giao diện sinh (bấm lưu hai lần không tạo hai đơn / thu cọc hai lần — DMC-26).", minLength=8),
    "chiTiet": A("Dòng đặt.", O("Một dòng.", common_line({
        "donGia": money("Đơn giá."),
        "giamGiaDong": money("Giảm trên dòng."),
        "thanhTien": money("Thành tiền."),
        "thanhPhan": combo_parts("Đặt combo (DMC-27): thành phần đang giữ chỗ (chụp lúc đặt).", {}, lo=False),
    })), minItems=1),
    "tongTien": money("Tổng tiền."),
    "tienCoc": money("Tiền cọc."),
    "phuongThucCoc": F(STR, "Phương thức nhận cọc (null khi không cọc) — hoàn cọc bằng đúng phương thức này (DMC-26).", null=True, enum=PHUONG_THUC_TT),
    "ngayHenGiao": F(DATE, "Hẹn giao.", null=True),
    "maHoaDon": F(STR, "Hóa đơn khi hoàn thành.", null=True, pattern=r"^HD\d{6}$"),
    "thoiDiemHoanThanh": F(DATE, "Lúc khách lấy hàng (hóa đơn) — DMC-26.", null=True),
    "lyDoHuy": F(STR, "Lý do hủy (DMC-26).", null=True),
    "xuLyCoc": F(STR, "Khi hủy: HOAN_COC (phiếu chi trả khách) / GIU_COC (quản lý, có lý do) — DMC-26.", null=True, enum=["HOAN_COC", "GIU_COC"]),
    "nguoiHuy": F(STR, "Người hủy (DMC-26).", null=True, pattern=P_ND),
    "thoiDiemHuy": F(DATE, "Thời điểm hủy (DMC-26).", null=True),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
    "thoiDiemTao": F(DATE, "Thời điểm tạo."),
}, [
    ({"maDatHang": 1}, U),
    ({"idempotencyKey": 1}, U),
    ({"trangThai": 1, "ngayHenGiao": 1}, {}),
    ({"maKhachHang": 1, "thoiDiemTao": -1}, {}),
    ({"maHoaDon": 1}, {}),
])

coll("Khuyen_mai", "Bán hàng", "Chương trình khuyến mại (quy tắc có cấu trúc, máy tính được).", {
    "_id": ID,
    "maKhuyenMai": ma(P_KM, "Mã KM."),
    "tenKhuyenMai": F(STR, "Tên.", minLength=3, maxLength=150),
    "moTa": F(STR, "Mô tả (sinh từ quy tắc).", null=True),
    "hinhThuc": F(STR, "Hình thức.", enum=["GIAM_GIA_HANG", "GIAM_GIA_HOA_DON", "MUA_HANG_TANG_HANG", "GIA_THEO_SO_LUONG", "TANG_DIEM"]),
    "apDungCho": O("Phạm vi hàng hóa.", {
        "loai": F(STR, "Loại phạm vi.", enum=["TAT_CA", "DANH_MUC", "SAN_PHAM"]),
        "maDanhMuc": A("Nhóm hàng áp dụng.", ma(P_DM, "Mã nhóm."), uniqueItems=True),
        "baoGomDanhMucCon": F(BOOL, "Áp dụng cả nhóm con."),
        "maDanhMucLoaiTru": A("Nhóm hàng loại trừ.", ma(P_DM, "Mã nhóm."), uniqueItems=True),
        "maSKU": A("SKU áp dụng.", ma(P_SKU, "Mã SKU."), uniqueItems=True),
    }),
    "dieuKien": O("Điều kiện kích hoạt.", {
        "soLuongToiThieuMoiDong": F(DEC, "SL tối thiểu. Với MUA_HANG_TANG_HANG: X tính theo SKU (cộng mọi dòng cùng SKU, quy về đơn vị cơ bản), số lần tặng = ⌊SL mua / X⌋ — nhân bội (DMC-11).", null=True, minimum=0),
        "giaTriDonToiThieu": money("Giá trị hóa đơn tối thiểu.", null=True),
    }),
    "uuDai": O("Ưu đãi.", {
        "phanTramGiam": F(DEC, "% giảm (0–100).", null=True, minimum=0, exclusiveMinimum=True, maximum=100),
        "soTienGiam": money("Số tiền giảm cố định.", null=True, minimum=1),
        "giamToiDaMoiDong": money("Trần giảm mỗi dòng.", null=True, minimum=1),
        "giamToiDaHoaDon": money("Trần giảm cả hóa đơn.", null=True, minimum=1),
        "hangTang": A("Hàng tặng (MUA_HANG_TANG_HANG).", O("Một hàng tặng.", {
            "maSKU": ma(P_SKU, "SKU tặng."),
            "soLuong": positive_dec("Số lượng tặng."),
        }), null=True),
        "giaTheoSoLuong": A("Bậc giá (GIA_THEO_SO_LUONG).", O("Một bậc.", {
            "tuSoLuong": positive_dec("Từ số lượng."),
            "donGia": money("Đơn giá áp dụng.", minimum=100, multipleOf=100),
        }), null=True),
        "soDiemTang": F(INT, "Điểm tặng (TANG_DIEM).", null=True, minimum=1),
    }),
    "hieuLucTu": F(DATE, "Bắt đầu (00:00 giờ VN của ngày bắt đầu)."),
    "hieuLucDen": F(DATE, "Kết thúc (23:59:59.999 giờ VN của ngày kết thúc)."),
    "lichApDung": O("Lịch chi tiết.", {
        "thuTrongTuan": A("Thứ áp dụng (1 = Thứ Hai … 7 = CN); null = mọi ngày.", F(INT, "Thứ.", minimum=1, maximum=7), null=True, uniqueItems=True),
        "khungGio": A("Khung giờ (giờ VN); null = cả ngày.", O("Một khung.", {
            "tu": F(STR, "Từ HH:mm.", pattern=TIME_STR),
            "den": F(STR, "Đến HH:mm.", pattern=TIME_STR),
        }), null=True),
    }),
    "nhomKhachHangApDung": A("Nhóm KH; null = mọi khách.", F(STR, "Mã nhóm.", pattern=r"^NKH_[A-Z_]+$"), null=True),
    "choPhepCongDon": F(BOOL, "Cho phép cộng dồn với KM khác."),
    "uuTien": F(INT, "Ưu tiên (số lớn hơn xét trước).", minimum=0),
    "gioiHanLuotMoiKhach": F(INT, "Số lượt mỗi khách.", null=True, minimum=1),
    "tongLuotToiDa": F(INT, "Tổng lượt.", null=True, minimum=1),
    "soLuotDaDung": F(INT, "Số lượt đã dùng (projection).", minimum=0),
    "maLoHangApDung": A("Chỉ áp dụng cho các lô này (giảm giá cận hạn AI-03).", ma(P_LO, "Mã lô."), uniqueItems=True),
    "nguonDeXuat": F(STR, "Nguồn tạo.", enum=["THU_CONG", "AI-03"]),
    "maDeXuatAI": F(STR, "Khóa đề xuất AI.", null=True),
    "trangThai": F(STR, "NHAP / KICH_HOAT / TAM_DUNG / KET_THUC.", enum=["NHAP", "KICH_HOAT", "TAM_DUNG", "KET_THUC"]),
    "loaiDuLieu": LOAI_DL,
    "nguoiTao": NGUOI_TAO,
    "ngayTao": NGAY_TAO,
    "ngayCapNhat": NGAY_CAP_NHAT,
}, [({"maKhuyenMai": 1}, U), ({"trangThai": 1, "hieuLucTu": 1, "hieuLucDen": 1}, {})])

# ===== Tài chính
coll("So_quy", "Tài chính", "Sổ quỹ: phiếu thu/chi (tiền mặt & ngân hàng). Tự sinh từ chứng từ hoặc nhập tay.", {
    "_id": ID,
    "maPhieu": ma(r"^(PT|PC)\d{6}$", "PT = thu, PC = chi."),
    "maCuaHang": ma(P_CH, "Cửa hàng."),
    "loaiPhieu": F(STR, "Thu/chi.", enum=["THU", "CHI"]),
    "nhomThuChi": F(STR, "Nhóm. CHENH_LECH_KET_CA = tiền mặt thừa (THU) / thiếu (CHI) khi kết ca, maChungTuLienQuan = mã ca (DMC-12). COC_DAT_HANG = nhận cọc (THU) / hoàn cọc (CHI) của đơn đặt, maChungTuLienQuan = mã đơn DH (DMC-26).", enum=["BAN_HANG", "THU_NO_KHACH", "THU_KHAC", "TRA_HANG_KHACH", "NHAP_HANG", "TRA_NO_NCC", "NCC_HOAN_TIEN", "CHI_PHI_VAN_HANH", "CHI_KHAC", "CHENH_LECH_KET_CA", "COC_DAT_HANG"]),
    "phuongThuc": F(STR, "Phương thức.", enum=PHUONG_THUC_TT),
    "soTien": money("Số tiền (> 0).", minimum=1),
    "maChungTuLienQuan": F(STR, "Chứng từ gốc.", null=True, pattern=P_DOC),
    "doiTac": O("Đối tác.", {
        "loai": F(STR, "Loại.", enum=["KHACH_HANG", "NHA_CUNG_CAP", "NHAN_VIEN", "KHAC"]),
        "ma": F(STR, "Mã đối tác.", null=True),
        "ten": F(STR, "Tên.", null=True),
    }, null=True),
    "maCa": F(STR, "Ca.", null=True, pattern=r"^CA\d{6}$"),
    "thoiDiem": F(DATE, "Thời điểm."),
    "ngayNghiepVu": date_str("Ngày nghiệp vụ."),
    "hachToanKetQuaKinhDoanh": F(BOOL, "Tính vào báo cáo kết quả kinh doanh."),
    "trangThai": F(STR, "Trạng thái.", enum=["HOAN_THANH", "DA_HUY"]),
    "ghiChu": GHI_CHU,
    "nguoiTao": NGUOI_TAO,
}, [({"maPhieu": 1}, U), ({"ngayNghiepVu": 1, "loaiPhieu": 1}, {}), ({"maChungTuLienQuan": 1}, {})])

# ===== AI
coll("AI_phan_hoi", "AI", "Phản hồi của người duyệt với đề xuất AI (backend ghi; AI chỉ đọc).", {
    "_id": ID,
    "moduleId": F(STR, "Module AI.", enum=["AI-01", "AI-02", "AI-03", "AI-04", "AI-05"]),
    "maBanGhi": F(STR, "Khóa bản ghi của envelope tại generatedAt đó, giữ nguyên như AI xuất (AI-02/AI-04: mã SKU của envelope; AI-03: batchId). Envelope hiện còn mã cũ SP_xxx; khi AI đọc DB rsmart thì là mã mới (DMC-17). Duyệt nhiều dòng một lần → mỗi dòng một bản ghi, cùng maChungTuTao."),
    "generatedAt": F(DATE, "generatedAt của envelope."),
    "modelVersion": F(STR, "modelVersion của envelope."),
    "hanhDong": F(STR, "Quyết định.", enum=["DUYET", "SUA", "TU_CHOI"]),
    "giaTriDeXuat": free_obj("Giá trị AI đề xuất."),
    "giaTriCuoi": free_obj("Giá trị sau khi người dùng sửa.", null=True),
    "lyDo": F(STR, "Lý do sửa/từ chối.", null=True),
    "maChungTuTao": F(STR, "Chứng từ được tạo (DHN/KM...).", null=True),
    "maNguoiDung": ma(P_ND, "Người duyệt."),
    "thoiDiem": F(DATE, "Thời điểm."),
}, [({"moduleId": 1, "maBanGhi": 1, "generatedAt": -1}, {})])


AI_TEN_FILE = [
    "ai01_demand_forecast.json", "ai02_inventory_alerts.json", "ai03_markdown_recommendations.json",
    "ai04_replenishment_recommendations.json", "ai05_promotion_effectiveness.json",
    "export_status.json", "ai_monitoring.json",
]
coll("AI_ket_qua", "AI", "Kết quả lớp AI chạy ở máy khác (máy tại cửa hàng) để máy chủ không có ổ đĩa (Render) đọc — DMC-31. "
     "Lớp AI (Python) vẫn CHỈ ĐỌC DB và ghi file envelope (INV-01/02); công cụ backend `npm run ai-atlas` đẩy nguyên văn "
     "từng file lên đây (nén gzip), mỗi file một document, ghi đè bản trước.", {
    "_id": ID,
    "tenFile": F(STR, "Tên file trong ai/outputs (khóa).", enum=AI_TEN_FILE),
    "moduleId": F(STR, "Module của envelope; null với file vận hành (export_status / ai_monitoring).",
                  null=True, enum=["AI-01", "AI-02", "AI-03", "AI-04", "AI-05"]),
    "noiDungGzip": F(BIN, "Nội dung JSON nguyên văn (UTF-8) nén gzip — giữ đúng định dạng envelope."),
    "kichThuoc": F(INT, "Số byte JSON trước khi nén.", minimum=2),
    "sha256": F(STR, "SHA-256 (hex) của JSON trước khi nén — máy chủ dùng để biết nội dung đổi.", pattern=r"^[0-9a-f]{64}$"),
    "generatedAt": F(DATE, "generatedAt của envelope (null với file vận hành).", null=True),
    "taiLenLuc": F(DATE, "Thời điểm đẩy lên (UTC)."),
    "nguon": F(STR, "Nơi chạy lớp AI.", enum=["MAY_CUA_HANG"]),
}, [({"tenFile": 1}, U)])


def build_validators() -> Dict[str, Dict[str, Any]]:
    out = {}
    for name, _group, purpose, fields, _idx in COLLECTIONS:
        out[name] = {
            "bsonType": "object",
            "title": name,
            "description": purpose,
            "required": [k for k, v in fields.items() if v.req],
            "properties": {k: v.to_schema() for k, v in fields.items()},
            "additionalProperties": False,
        }
    return out


def build_indexes() -> Dict[str, List[Dict[str, Any]]]:
    return {name: [{"key": k, "options": o} for k, o in idx] for name, _g, _p, _f, idx in COLLECTIONS}


def _type_label(f: F) -> str:
    ts = [t for t in f.bson_types() if t != "null"]
    m = {"int": "int", "long": "long", "decimal": "Decimal128", "string": "string", "bool": "bool",
         "date": "Date", "objectId": "ObjectId", "object": "object", "array": "array"}
    label = "/".join(m.get(t, t) for t in ts)
    if label == "int/long":
        label = "int (VND)" if "VND" in f.desc or "tiền" in f.desc.lower() or "giá" in f.desc.lower() else "int"
    if f.items is not None:
        inner = _type_label(f.items)
        label = f"array<{inner}>"
    if f.t == STR and f.kw.get("pattern") == DATE_STR:
        label = "string (YYYY-MM-DD)"
    return label


def _constraint(f: F) -> str:
    parts = []
    kw = f.kw
    if "enum" in kw:
        vals = [v for v in kw["enum"] if v is not None]
        parts.append("∈ {" + ", ".join(str(v) for v in vals) + "}")
    if "pattern" in kw and kw["pattern"] not in (DATE_STR,):
        parts.append(f"`{kw['pattern']}`")
    if "minimum" in kw:
        op = ">" if kw.get("exclusiveMinimum") else "≥"
        parts.append(f"{op} {kw['minimum']}")
    if "maximum" in kw:
        op = "<" if kw.get("exclusiveMaximum") else "≤"
        parts.append(f"{op} {kw['maximum']}")
    if "multipleOf" in kw:
        parts.append(f"bội {kw['multipleOf']}")
    if "minLength" in kw or "maxLength" in kw:
        parts.append(f"dài {kw.get('minLength', 0)}–{kw.get('maxLength', '∞')}")
    if "minItems" in kw:
        parts.append(f"≥ {kw['minItems']} phần tử")
    if kw.get("uniqueItems"):
        parts.append("không trùng")
    return "; ".join(parts)


def render_markdown() -> str:
    """Bảng field cho DATA_MODEL.md, sinh từ chính định nghĩa validator."""
    lines: List[str] = []
    idx_map = build_indexes()
    current_group = None
    for name, group, purpose, fields, _idx in COLLECTIONS:
        if group != current_group:
            lines.append(f"\n### Nhóm {group}\n")
            current_group = group
        lines.append(f"#### `{name}`\n")
        lines.append(f"{purpose}\n")
        lines.append("| Field | Kiểu | Bắt buộc | Null | Ràng buộc | Mô tả |")
        lines.append("|---|---|:-:|:-:|---|---|")

        def walk(prefix: str, flds: Dict[str, F]):
            for k, f in flds.items():
                path = f"{prefix}{k}"
                lines.append(
                    f"| `{path}` | {_type_label(f)} | {'✓' if f.req else ''} | {'✓' if f.null else ''} | "
                    f"{_constraint(f)} | {f.desc} |"
                )
                if f.props:
                    walk(path + ".", f.props)
                if f.items is not None and f.items.props:
                    walk(path + "[].", f.items.props)

        walk("", fields)
        idx = idx_map[name]
        if idx:
            lines.append("")
            lines.append("**Index:** " + " · ".join(
                ("🔑 " if i["options"].get("unique") else "") + "`" + json_key(i["key"]) + "`"
                + (" (partial)" if "partialFilterExpression" in i["options"] else "")
                for i in idx))
        lines.append("")
    return "\n".join(lines)


def json_key(k: Dict[str, Any]) -> str:
    return "{" + ", ".join(f"{a}: {b if not isinstance(b, str) else repr(b)}" for a, b in k.items()) + "}"
