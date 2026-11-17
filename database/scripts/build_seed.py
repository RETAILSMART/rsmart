#!/usr/bin/env python3
"""RSMart — dựng bộ dữ liệu seed từ snapshot cũ (deterministic, chỉ dùng thư viện chuẩn).

Đầu vào : ai/data/processed/inventory_snapshot.json, promotions_snapshot.json (DB cũ Chuoi_Ban_le)
Đầu ra  : database/seed/<Collection>.json      (Extended JSON, nạp bằng mongoimport --jsonArray)
          database/schema/<Collection>.json    ($jsonSchema validator)
          database/schema/indexes.json
          database/reports/SEED_REPORT.md, database/reports/sku_mapping.csv
          Các mục tự sinh trong DATA_MODEL.md (giữa marker BEGIN/END)

Chạy:  python3 database/scripts/build_seed.py
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
import sys
from collections import Counter, OrderedDict, defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import schema_def  # noqa: E402

ROOT = HERE.parents[1]
SRC = ROOT / "ai" / "data" / "processed"
OUT = ROOT / "database"
DATA_MODEL_MD = ROOT / "DATA_MODEL.md"

VN = timezone(timedelta(hours=7))
CUTOVER_DATE = date(2026, 11, 12)
CUTOVER = datetime(2026, 11, 12, tzinfo=VN).astimezone(timezone.utc)   # 2026-11-11T17:00:00Z
CUTOVER_STR = CUTOVER_DATE.isoformat()
STORE = "CH001"
SYSTEM_USER = "ND001"
SEED_VERSION = "rsmart_seed_v2"  # v2 (15/11/2026): áp DMC đã duyệt ở Phase 3 — xem docs/data-model-changes.md


# ============================================================ typed values
class Oid(str):
    pass


def oid(collection: str, key: str) -> Oid:
    return Oid(hashlib.md5(f"{collection}:{key}".encode()).hexdigest()[:24])


def D(x) -> Decimal:
    return Decimal(str(x))


def round_vnd(x: Decimal) -> int:
    return int(Decimal(x).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def fmt_dec(d: Decimal) -> str:
    s = format(d.normalize(), "f")
    return s if s != "-0" else "0"


def to_ejson(v):
    if isinstance(v, Oid):
        return {"$oid": str(v)}
    if isinstance(v, bool) or v is None or isinstance(v, str):
        return v
    if isinstance(v, Decimal):
        return {"$numberDecimal": fmt_dec(v)}
    if isinstance(v, datetime):
        u = v.astimezone(timezone.utc)
        return {"$date": u.strftime("%Y-%m-%dT%H:%M:%S.") + f"{u.microsecond // 1000:03d}Z"}
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        raise TypeError("Không được dùng float trong seed (tiền = int, số lượng = Decimal).")
    if isinstance(v, dict):
        return {k: to_ejson(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [to_ejson(x) for x in v]
    raise TypeError(f"Kiểu không hỗ trợ: {type(v)}")


def parse_instant(s: str) -> datetime:
    return datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(timezone.utc)


def vn_date(s) -> str | None:
    if not s:
        return None
    return parse_instant(s).astimezone(VN).date().isoformat()


def ean13(body12: str) -> str:
    assert len(body12) == 12 and body12.isdigit()
    s = sum((3 if i % 2 else 1) * int(c) for i, c in enumerate(body12))
    return body12 + str((10 - s % 10) % 10)


def vnd(n: int) -> str:
    return f"{n:,}".replace(",", ".") + "đ"


# ============================================================ catalog constants
CATEGORIES = [
    ("DM_SUA", "Sữa & Sản phẩm từ sữa", None),
    ("DM_SUA_TUOI", "Sữa tươi", "DM_SUA"),
    ("DM_SUA_CHUA", "Sữa chua & Váng sữa", "DM_SUA"),
    ("DM_SUA_DAC_BOT", "Sữa đặc & Sữa bột", "DM_SUA"),
    ("DM_SUA_HAT", "Sữa hạt & Sữa đậu nành", "DM_SUA"),
    ("DM_BO_PHO_MAI", "Bơ, Phô mai & Kem chua", "DM_SUA"),
    ("DM_RAU_CU_TRAI_CAY", "Rau - Củ - Trái cây", None),
    ("DM_RAU_LA", "Rau xanh ăn lá", "DM_RAU_CU_TRAI_CAY"),
    ("DM_CU_QUA", "Củ quả tươi", "DM_RAU_CU_TRAI_CAY"),
    ("DM_TRAI_CAY", "Trái cây tươi", "DM_RAU_CU_TRAI_CAY"),
    ("DM_NAM_TUOI", "Nấm tươi", "DM_RAU_CU_TRAI_CAY"),
    ("DM_RAU_GIA_VI", "Rau thơm & Gia vị tươi", "DM_RAU_CU_TRAI_CAY"),
    ("DM_THIT_HAI_SAN", "Thịt - Hải sản - Trứng", None),
    ("DM_THIT_TUOI", "Thịt tươi sống & Cắt thái", "DM_THIT_HAI_SAN"),
    ("DM_HAI_SAN", "Hải sản tươi & Đông lạnh", "DM_THIT_HAI_SAN"),
    ("DM_TRUNG", "Trứng gia cầm", "DM_THIT_HAI_SAN"),
    ("DM_THUC_PHAM_CHE_BIEN", "Thực phẩm chế biến", None),
    ("DM_MON_CHE_BIEN_SAN", "Món ăn chế biến sẵn", "DM_THUC_PHAM_CHE_BIEN"),
    ("DM_GIO_CHA", "Giò chả, Nem & Xúc xích", "DM_THUC_PHAM_CHE_BIEN"),
    ("DM_DAU_HU", "Đậu hũ", "DM_THUC_PHAM_CHE_BIEN"),
    ("DM_DONG_LANH_CHE_BIEN", "Thực phẩm đông lạnh chế biến", "DM_THUC_PHAM_CHE_BIEN"),
    ("DM_BANH_KEO", "Bánh kẹo & Đồ ăn vặt", None),
    ("DM_BANH_QUY", "Bánh quy, Bánh xốp & Bánh gạo", "DM_BANH_KEO"),
    ("DM_BANH_MI_NGOT", "Bánh mì tươi, Bánh ngọt & Tráng miệng", "DM_BANH_KEO"),
    ("DM_KEO_SOCOLA", "Kẹo & Socola", "DM_BANH_KEO"),
    ("DM_SNACK", "Snack & Đồ ăn vặt", "DM_BANH_KEO"),
    ("DM_HAT_SAY", "Hạt dinh dưỡng & Trái cây sấy", "DM_BANH_KEO"),
    ("DM_BANH_TRUYEN_THONG", "Bánh trung thu & Bánh truyền thống", "DM_BANH_KEO"),
    ("DM_DO_UONG", "Đồ uống", None),
    ("DM_NUOC_NGOT", "Nước ngọt có gas", "DM_DO_UONG"),
    ("DM_NUOC_SUOI", "Nước suối & Nước khoáng", "DM_DO_UONG"),
    ("DM_NUOC_EP", "Nước ép, Nước trái cây & Nước yến", "DM_DO_UONG"),
    ("DM_TRA_CAFE_CHAI", "Trà & Cà phê đóng chai", "DM_DO_UONG"),
    ("DM_TANG_LUC", "Nước tăng lực", "DM_DO_UONG"),
    ("DM_TRA_CA_PHE", "Trà & Cà phê pha (hòa tan, túi lọc)", "DM_DO_UONG"),
    ("DM_BIA", "Bia", "DM_DO_UONG"),
    ("DM_GIA_VI", "Gia vị", None),
    ("DM_DAU_AN", "Dầu ăn & Bơ thực vật", "DM_GIA_VI"),
    ("DM_NUOC_MAM_TUONG", "Nước mắm, Mắm & Nước tương", "DM_GIA_VI"),
    ("DM_GIA_VI_NEM", "Hạt nêm, Bột ngọt, Muối & Đường", "DM_GIA_VI"),
    ("DM_TUONG_SOT", "Tương, Sốt, Giấm & Nước cốt lẩu", "DM_GIA_VI"),
    ("DM_BOT_CAC_LOAI", "Bột chiên & Bột làm bánh", "DM_GIA_VI"),
    ("DM_GIA_VI_KHO", "Gia vị khô & Gia vị chấm", "DM_GIA_VI"),
    ("DM_THUC_PHAM_KHO", "Thực phẩm khô", None),
    ("DM_GAO", "Gạo & Nếp", "DM_THUC_PHAM_KHO"),
    ("DM_MI_BUN_PHO", "Mì, Bún, Phở, Miến & Cháo", "DM_THUC_PHAM_KHO"),
    ("DM_DO_HOP", "Đồ hộp & Patê", "DM_THUC_PHAM_KHO"),
    ("DM_HAT_NGU_COC", "Đậu, Hạt khô & Ngũ cốc", "DM_THUC_PHAM_KHO"),
    ("DM_DO_KHO_KHAC", "Nấm khô, Măng khô & Bánh tráng", "DM_THUC_PHAM_KHO"),
    ("DM_MUT_MAT_ONG", "Mứt, Bơ phết & Mật ong", "DM_THUC_PHAM_KHO"),
    ("DM_HOA_PHAM", "Hóa phẩm - Tẩy rửa", None),
    ("DM_BOT_NUOC_GIAT", "Bột giặt & Nước giặt", "DM_HOA_PHAM"),
    ("DM_NUOC_XA", "Nước xả vải", "DM_HOA_PHAM"),
    ("DM_NUOC_RUA_CHEN", "Nước rửa chén bát", "DM_HOA_PHAM"),
    ("DM_TAY_RUA", "Nước lau sàn, Lau kính & Tẩy rửa", "DM_HOA_PHAM"),
    ("DM_KHU_MUI_CON_TRUNG", "Khử mùi & Diệt côn trùng", "DM_HOA_PHAM"),
    ("DM_CHAM_SOC_CA_NHAN", "Chăm sóc cá nhân", None),
    ("DM_DAU_GOI", "Dầu gội & Dầu xả", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_SUA_TAM", "Sữa tắm & Xà phòng", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_RANG_MIENG", "Vệ sinh răng miệng", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_CHAM_SOC_DA", "Chăm sóc da & Tẩy trang", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_KHU_MUI_CAO_RAU", "Khử mùi, Cạo râu & Tạo kiểu tóc", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_KHAN_UOT_BONG", "Khăn ướt & Tăm bông", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_VE_SINH_PHU_NU", "Vệ sinh phụ nữ", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_Y_TE", "Y tế & Chăm sóc sức khỏe", "DM_CHAM_SOC_CA_NHAN"),
    ("DM_GIA_DUNG", "Đồ gia dụng & Đời sống", None),
    ("DM_DAO_KEO", "Dao, Kéo & Thớt", "DM_GIA_DUNG"),
    ("DM_NOI_CHAO", "Nồi, Chảo & Dụng cụ nấu", "DM_GIA_DUNG"),
    ("DM_BEP_BAN_AN", "Hộp đựng, Chén bát & Dụng cụ bàn ăn", "DM_GIA_DUNG"),
    ("DM_DO_DUNG_MOT_LAN", "Màng bọc, Túi & Đồ dùng một lần", "DM_GIA_DUNG"),
    ("DM_GIAY", "Giấy vệ sinh & Khăn giấy", "DM_GIA_DUNG"),
    ("DM_VE_SINH_NHA", "Dụng cụ vệ sinh nhà cửa", "DM_GIA_DUNG"),
    ("DM_DO_DUNG_GIA_DINH", "Đồ dùng gia đình", "DM_GIA_DUNG"),
    ("DM_CHAN_GA_KHAN", "Chăn, Ga, Gối & Khăn", "DM_GIA_DUNG"),
    ("DM_DIEN_GIA_DUNG", "Đồ điện gia dụng", "DM_GIA_DUNG"),
    ("DM_DIEN_CHIEU_SANG", "Pin, Bóng đèn & Thiết bị điện", "DM_GIA_DUNG"),
    ("DM_THOI_TRANG", "Thời trang & Phụ kiện", "DM_GIA_DUNG"),
    ("DM_ME_BE", "Mẹ & Bé", None),
    ("DM_TA_BIM", "Tã bỉm", "DM_ME_BE"),
    ("DM_CHAM_SOC_BE", "Chăm sóc bé", "DM_ME_BE"),
    ("DM_VAN_PHONG_PHAM", "Văn phòng phẩm", None),
    ("DM_VPP_BUT", "Bút các loại", "DM_VAN_PHONG_PHAM"),
    ("DM_VPP_GIAY", "Tập vở, Giấy & Bìa hồ sơ", "DM_VAN_PHONG_PHAM"),
    ("DM_VPP_DUNG_CU", "Dụng cụ văn phòng", "DM_VAN_PHONG_PHAM"),
]
CAT_PARENT = {c: p for c, _n, p in CATEGORIES}
CAT_NAME = {c: n for c, n, _p in CATEGORIES}


def root_of(cat: str) -> str:
    while CAT_PARENT.get(cat):
        cat = CAT_PARENT[cat]
    return cat


# Gộp SKU trùng (mã bị gộp -> mã giữ lại)
MERGE = {
    "SP_124": "SP_06", "SP_570": "SP_205", "SP_715": "SP_233", "SP_523": "SP_265",
    "SP_525": "SP_267", "SP_708": "SP_282", "SP_709": "SP_283", "SP_639": "SP_301",
    "SP_640": "SP_303", "SP_696": "SP_387", "SP_650": "SP_482", "SP_471": "SP_231",
    # Gần trùng — chủ cửa hàng xác nhận gộp (12/11/2026)
    "SP_139": "SP_20", "SP_711": "SP_236", "SP_714": "SP_288",
    "SP_131": "SP_119", "SP_268": "SP_22", "SP_633": "SP_296",
}
OWNER_CONFIRMED_MERGES = {"SP_139", "SP_711", "SP_714", "SP_131", "SP_268", "SP_633"}
# Gần trùng — cần chủ cửa hàng xác nhận, KHÔNG tự gộp
NEAR_DUPLICATES: list = []   # đã gộp toàn bộ theo xác nhận của chủ cửa hàng

OVERRIDES = {
    "SP_507": "DM_HAT_NGU_COC", "SP_508": "DM_HAT_NGU_COC", "SP_509": "DM_HAT_NGU_COC",
    "SP_565": "DM_MUT_MAT_ONG", "SP_566": "DM_MUT_MAT_ONG", "SP_567": "DM_MUT_MAT_ONG",
    "SP_714": "DM_GIO_CHA", "SP_299": "DM_SNACK",
    "SP_537": "DM_MUT_MAT_ONG", "SP_704": "DM_Y_TE", "SP_352": "DM_NUOC_EP", "SP_361": "DM_TRA_CA_PHE",
    "SP_435": "DM_THOI_TRANG", "SP_436": "DM_THOI_TRANG", "SP_437": "DM_THOI_TRANG", "SP_438": "DM_THOI_TRANG",
    "SP_688": "DM_DO_DUNG_GIA_DINH", "SP_689": "DM_DO_DUNG_GIA_DINH",
    "SP_392": "DM_CHAM_SOC_BE", "SP_393": "DM_CHAM_SOC_BE", "SP_395": "DM_CHAM_SOC_BE", "SP_371": "DM_CHAM_SOC_BE",
    "SP_85": "DM_DO_HOP", "SP_101": "DM_MON_CHE_BIEN_SAN", "SP_235": "DM_DAU_HU", "SP_236": "DM_DAU_HU",
    "SP_73": "DM_DONG_LANH_CHE_BIEN", "SP_74": "DM_DONG_LANH_CHE_BIEN",
    "SP_711": "DM_DAU_HU", "SP_715": "DM_TRUNG", "SP_716": "DM_TRUNG",
    "SP_712": "DM_GIO_CHA", "SP_713": "DM_GIO_CHA", "SP_717": "DM_MON_CHE_BIEN_SAN",
    "SP_06": "DM_GIO_CHA", "SP_124": "DM_GIO_CHA", "SP_91": "DM_GIO_CHA", "SP_92": "DM_GIO_CHA",
    "SP_286": "DM_GIO_CHA", "SP_287": "DM_GIO_CHA", "SP_288": "DM_GIO_CHA",
}

# Phân loại tường minh cho 2 nhóm cũ lộn xộn nhất (mỗi SKU đúng 1 lần — script tự kiểm tra)
EXPLICIT = {
    "DM_GIA_DUNG": {
        "DM_DAO_KEO": [7, 8, 10, 11, 614, 615],
        "DM_NOI_CHAO": [142, 143, 144, 145, 146, 409, 410],
        "DM_DO_DUNG_MOT_LAN": [119, 120, 121, 131, 132, 379, 380, 381, 596],
        "DM_GIAY": [216, 217, 274, 372, 398, 399, 400, 594, 595],
        "DM_BEP_BAN_AN": [9, 382, 383, 384, 600, 601, 602, 603, 609, 610, 611, 612, 613, 616, 617, 684, 686],
        "DM_DIEN_GIA_DUNG": [147, 407, 408, 411, 412, 413, 414, 419, 597, 598, 599, 681, 682, 683, 690, 691],
        "DM_DIEN_CHIEU_SANG": [415, 416, 417, 418, 607, 608, 680],
        "DM_VE_SINH_NHA": [377, 378, 427, 428, 429, 604, 672, 673, 674, 687],
        "DM_DO_DUNG_GIA_DINH": [420, 421, 422, 423, 424, 425, 426, 430, 431, 605, 606, 675, 676, 677, 685],
        "DM_CHAN_GA_KHAN": [385, 386, 432, 433, 434, 678, 679],
        "DM_THOI_TRANG": [439, 440, 441],
        "DM_TA_BIM": [396, 397, 665, 666],
        "DM_VPP_BUT": [445, 447, 455],
        "DM_VPP_GIAY": [446, 448, 449, 450],
        "DM_VPP_DUNG_CU": [442, 443, 444, 451, 452, 453, 454, 456, 457],
        "DM_Y_TE": [692, 693, 694, 695, 700],
    },
    "DM_CHAM_SOC_CA_NHAN": {
        "DM_DAU_GOI": [212, 279, 368, 391, 589],
        "DM_SUA_TAM": [213, 278, 366, 367, 390, 590, 663],
        "DM_RANG_MIENG": [214, 215, 369, 370, 388, 389, 591],
        "DM_CHAM_SOC_DA": [276, 653, 654, 655, 656, 657, 658, 659, 706],
        "DM_KHU_MUI_CAO_RAU": [277, 660, 661, 662],
        "DM_KHAN_UOT_BONG": [275, 394, 664],
        "DM_Y_TE": [387, 696, 697, 698, 699, 701, 702, 703, 705],
    },
}

BRAND_RENAME = {
    "TH_WINMART_GOOD": "TH_RSMART_GOOD", "TH_WINMART_HOME": "TH_RSMART_HOME",
    "TH_WINMART_COOK": "TH_RSMART_COOK", "TH_VINMART_CARE": "TH_RSMART_CARE",
    "TH_VINMART": "TH_RSMART", "TH_LADOFER": "TH_LADOPHAR",
    "TH_LEADER_PRICE": "TH_RSMART_GOOD",   # nhãn riêng của chuỗi khác → nhãn riêng RSMart (chủ cửa hàng chốt)
}
BRAND_OVERRIDE = {"SP_559": "TH_TU_HUU", "SP_560": "TH_HAI_CHAU", "SP_704": "TH_EFFER_C", "SP_01": "TH_LA_GUSTOSA"}
PRIVATE_LABELS = {"TH_RSMART", "TH_RSMART_GOOD", "TH_RSMART_HOME", "TH_RSMART_COOK", "TH_RSMART_CARE"}
NAME_FIXES = {"SP_638": ("Ladofer", "Ladophar")}

BRAND_NAMES = {
    "TH_RSMART_GOOD": "RSMart Good", "TH_RSMART_HOME": "RSMart Home", "TH_RSMART_COOK": "RSMart Cook",
    "TH_RSMART_CARE": "RSMart Care", "TH_RSMART": "RSMart",
    "TH_SUNHOUSE": "Sunhouse", "TH_MAZZETTO": "Mazzetto", "TH_VINAMILK": "Vinamilk",
    "TH_L_ANGFARM": "L'angfarm", "TH_THIEN_LONG": "Thiên Long", "TH_CHIN_SU": "Chin-su", "TH_HERBAFIELD": "Herbafield",
    "TH_MENTINA": "Mentina", "TH_CREMOSI": "Cremosi", "TH_DIEN_QUANG": "Điện Quang", "TH_COSY": "Cosy",
    "TH_SUNLIGHT": "Sunlight", "TH_LOCK_LOCK": "Lock&Lock", "TH_BOBBY": "Bobby", "TH_KNORR": "Knorr",
    "TH_BARILLA": "Barilla", "TH_COCA_COLA": "Coca-Cola", "TH_MEADOW_FRESH": "Meadow Fresh", "TH_MATEO": "Mateo",
    "TH_LIPTON": "Lipton", "TH_LA_VACHE_QUI_RIT": "Con Bò Cười (La Vache Qui Rit)", "TH_OMACHI": "Omachi",
    "TH_HAO_HAO": "Hảo Hảo", "TH_VIFON": "Vifon", "TH_PHU_HUONG": "Phú Hương", "TH_OMO": "OMO", "TH_DOWNY": "Downy",
    "TH_LIFEBUOY": "Lifebuoy", "TH_CLOSEUP": "Closeup", "TH_COLGATE": "Colgate", "TH_PULPPY": "Pulppy",
    "TH_GLADE": "Glade", "TH_VIM": "Vim", "TH_SONG_WOL": "Songwol", "TH_ENCHANTEUR": "Enchanteur",
    "TH_JOHNSON_S_BABY": "Johnson's Baby", "TH_E_MOS": "E'mos", "TH_ARIEL": "Ariel", "TH_COMFORT": "Comfort",
    "TH_PHILIPS": "Philips", "TH_PANASONIC": "Panasonic", "TH_DEXI": "Dexi", "TH_AJINOMOTO": "Ajinomoto",
    "TH_MAGGI": "Maggi", "TH_QUAKER": "Quaker", "TH_LU": "LU", "TH_TEA_PLUS": "TEA+ Plus", "TH_ANCHOR": "Anchor",
    "TH_LA_VIE": "La Vie", "TH_AQUAFINA": "Aquafina", "TH_TRUNG_NGUYEN": "Trung Nguyên", "TH_KINH_DO": "Kinh Đô",
    "TH_KLEEN": "Kleen", "TH_MINH_LONG": "Minh Long", "TH_ME_KONG": "Mê Kông", "TH_BIORE": "Bioré",
    "TH_INNISFREE": "Innisfree", "TH_HUGGIES": "Huggies", "TH_REMUS": "Remus", "TH_KOHL": "Kohl", "TH_KEAN": "Kean",
    "TH_PURE_CHOICE": "Pure Choice", "TH_JELLY_FUN": "Jelly Fun", "TH_TUONG_AN": "Tường An", "TH_ONE_ONE": "One One",
    "TH_ICHI": "Ichi", "TH_OREO": "Oreo", "TH_SOLITE": "Solite", "TH_ORION": "Orion", "TH_HAI_HA": "Hải Hà",
    "TH_BISCAFUN": "Biscafun", "TH_KEWPIE": "Kewpie", "TH_HEINZ": "Heinz", "TH_CJ": "CJ", "TH_KOKOMI": "Kokomi",
    "TH_7UP": "7Up", "TH_MIRINDA": "Mirinda", "TH_PEPSI": "Pepsi", "TH_RED_BULL": "Red Bull", "TH_STING": "Sting",
    "TH_WONDERFARM": "Wonderfarm", "TH_SANEST": "Sanest", "TH_TH_TRUE_MILK": "TH true MILK", "TH_DANISA": "Danisa",
    "TH_CLEAR": "Clear", "TH_TIDE": "Tide", "TH_VIEW": "View", "TH_SCOTCH_BRITE": "Scotch-Brite",
    "TH_LASPALM": "Laspalm", "TH_ALASKA": "Alaska", "TH_LUMINARC": "Luminarc", "TH_LISTERINE": "Listerine",
    "TH_MERRIES": "Merries", "TH_WATERSILK": "Watersilk", "TH_GIFT": "Gift", "TH_JUMBO_VAPE": "Jumbo Vape",
    "TH_RAID": "Raid", "TH_CAMPUS": "Campus", "TH_KING_JIM": "King Jim", "TH_BIEN_HOA": "Biên Hòa",
    "TH_NEPTUNE": "Neptune", "TH_SIMPLY": "Simply", "TH_NAM_NGU": "Nam Ngư", "TH_GOODY": "Goody",
    "TH_VINAQUICK": "VinaQuick", "TH_CALBEE": "Calbee", "TH_WALKERS": "Walkers", "TH_M_M_S": "M&M's",
    "TH_HARIBO": "Haribo", "TH_NESTLE": "Nestlé", "TH_FERRERO_ROCHER": "Ferrero Rocher", "TH_EVIAN": "Evian",
    "TH_PERRIER": "Perrier", "TH_S_PELLEGRINO": "S.Pellegrino", "TH_KHONG_DO": "Không Độ", "TH_KIRIN": "Kirin",
    "TH_HANH_PHUC": "Hạnh Phúc", "TH_NESTEA": "Nestea", "TH_NESCAFE": "Nescafé", "TH_LAY_S": "Lay's",
    "TH_O_STAR": "O'Star", "TH_LOTTE": "Lotte", "TH_RICOLA": "Ricola", "TH_TAN_HUE_VIEN": "Tân Huê Viên",
    "TH_LA_MOLISANA": "La Molisana", "TH_SKIPPY": "Skippy", "TH_RICHY": "Richy", "TH_COLUSA": "Colusa",
    "TH_MONSTER_ENERGY": "Monster Energy", "TH_HEAD_SHOULDERS": "Head & Shoulders", "TH_DOVE": "Dove",
    "TH_VIET_NHAT": "Việt Nhật", "TH_LIOA": "LiOA", "TH_RANG_DONG": "Rạng Đông", "TH_RITZ": "Ritz",
    "TH_FRUIT_TELLA": "Fruit-tella", "TH_MINTFUL": "Mintful", "TH_HILLWAY": "Hillway", "TH_LADOPHAR": "Ladophar",
    "TH_FAMI": "Fami", "TH_YOMOST": "Yomost", "TH_BETAGEN": "Betagen", "TH_SAN_REMO": "San Remo",
    "TH_CETAPHIL": "Cetaphil", "TH_GARNIER": "Garnier", "TH_SILCOT": "Silcot", "TH_VASELINE": "Vaseline",
    "TH_NIVEA": "Nivea", "TH_ROMANO": "Romano", "TH_X_MEN": "X-Men", "TH_SAFEGUARD": "Safeguard",
    "TH_AN_AN": "An An", "TH_SENKO": "Senko", "TH_URGO": "Urgo", "TH_EAGLE_BRAND": "Eagle Brand (Con Ó)",
    "TH_CAO_SAO_VANG": "Cao Sao Vàng",
    # thương hiệu sửa gán / bổ sung
    "TH_TU_HUU": "Tư Hựu", "TH_HAI_CHAU": "Hải Châu", "TH_EFFER_C": "Effer-C", "TH_LA_GUSTOSA": "La Gustosa",
    "TH_BIA_SAI_GON": "Bia Sài Gòn", "TH_TIGER": "Tiger", "TH_HEINEKEN": "Heineken", "TH_BIA_HA_NOI": "Bia Hà Nội",
    "TH_LARUE": "Larue", "TH_DIANA": "Diana", "TH_KOTEX": "Kotex",
}

# Đơn vị quy đổi theo quy cách phổ biến (mã cũ -> [(đơn vị, hệ số)])
CONVERSIONS = {
    **{k: [("THUNG", 24)] for k in ["SP_580", "SP_581", "SP_582", "SP_348", "SP_346", "SP_347", "SP_349",
                                     "SP_350", "SP_540", "SP_538", "SP_193", "SP_194", "SP_195", "SP_196"]},
    **{k: [("THUNG", 12)] for k in ["SP_541", "SP_539", "SP_522", "SP_585", "SP_353"]},
    "SP_342": [("THUNG", 6)],
}

# Sản phẩm bổ sung (giá tham khảo, chưa xác minh)
NEW_PRODUCTS = [
    # tên, nhóm lá, đơn vị, giá bán, giá vốn, thương hiệu, dễ hỏng, theo dõi HSD, hạn chế tuổi, quy đổi
    ("Bia Sài Gòn Lager lon 330ml", "DM_BIA", "LON", 12000, 10500, "TH_BIA_SAI_GON", False, True, 18, [("THUNG", 24)]),
    ("Bia Sài Gòn Special lon 330ml", "DM_BIA", "LON", 16000, 14000, "TH_BIA_SAI_GON", False, True, 18, [("THUNG", 24)]),
    ("Bia Tiger lon 330ml", "DM_BIA", "LON", 19000, 16700, "TH_TIGER", False, True, 18, [("THUNG", 24)]),
    ("Bia Heineken lon 330ml", "DM_BIA", "LON", 22000, 19400, "TH_HEINEKEN", False, True, 18, [("THUNG", 24)]),
    ("Bia Hà Nội lon 330ml", "DM_BIA", "LON", 12000, 10500, "TH_BIA_HA_NOI", False, True, 18, [("THUNG", 24)]),
    ("Bia Larue lon 330ml", "DM_BIA", "LON", 12000, 10500, "TH_LARUE", False, True, 18, [("THUNG", 24)]),
    ("Băng vệ sinh Diana siêu mỏng cánh gói 8 miếng", "DM_VE_SINH_PHU_NU", "GOI", 22000, 16500, "TH_DIANA", False, True, None, []),
    ("Băng vệ sinh Kotex Style lưới siêu mỏng cánh gói 8 miếng", "DM_VE_SINH_PHU_NU", "GOI", 23000, 17000, "TH_KOTEX", False, True, None, []),
    ("Trứng gà công nghiệp RSMart Good vỉ 10 quả", "DM_TRUNG", "VI", 32000, 25000, "TH_RSMART_GOOD", True, True, None, []),
    ("Trứng cút RSMart Good hộp 30 quả", "DM_TRUNG", "HOP", 26000, 19000, "TH_RSMART_GOOD", True, True, None, []),
    ("Bắp cải trắng Đà Lạt RSMart Good kg", "DM_RAU_LA", "KG", 22000, 15000, "TH_RSMART_GOOD", True, True, None, []),
    ("Cải thìa RSMart Good gói 300g", "DM_RAU_LA", "GOI", 14000, 9500, "TH_RSMART_GOOD", True, True, None, []),
    ("Rau mồng tơi RSMart Good gói 300g", "DM_RAU_LA", "GOI", 12000, 8000, "TH_RSMART_GOOD", True, True, None, []),
    ("Xà lách lô lô xanh RSMart Good gói 200g", "DM_RAU_LA", "GOI", 18000, 12500, "TH_RSMART_GOOD", True, True, None, []),
    ("Sữa tươi tiệt trùng Vinamilk 100% có đường lốc 4 hộp 180ml", "DM_SUA_TUOI", "LOC", 36000, 29000, "TH_VINAMILK", False, True, None, [("THUNG", 12)]),
    ("Sữa tươi tiệt trùng TH true MILK có đường lốc 4 hộp 180ml", "DM_SUA_TUOI", "LOC", 38000, 30500, "TH_TH_TRUE_MILK", False, True, None, [("THUNG", 12)]),
    ("Nước ngọt có gas Coca-Cola chai 1.5L", "DM_NUOC_NGOT", "CHAI", 22000, 17000, "TH_COCA_COLA", False, True, None, [("THUNG", 12)]),
    ("Nước ngọt có gas Pepsi chai 1.5L", "DM_NUOC_NGOT", "CHAI", 21000, 16500, "TH_PEPSI", False, True, None, [("THUNG", 12)]),
    ("Mì Hảo Hảo tôm chua cay gói 75g", "DM_MI_BUN_PHO", "GOI", 5000, 4000, "TH_HAO_HAO", False, True, None, [("THUNG", 30)]),
    ("Kéo cắt thực phẩm đa năng RSMart Home cái", "DM_DAO_KEO", "CAI", 45000, 30000, "TH_RSMART_HOME", False, False, None, []),
    ("Bánh bao nhân thịt trứng cút RSMart Cook cái", "DM_MON_CHE_BIEN_SAN", "CAI", 15000, 10000, "TH_RSMART_COOK", True, True, None, []),
    ("Bánh bao nhân xá xíu RSMart Cook cái", "DM_MON_CHE_BIEN_SAN", "CAI", 15000, 10000, "TH_RSMART_COOK", True, True, None, []),
    ("Xúc xích heo tiệt trùng RSMart Good gói 5 cây 175g", "DM_GIO_CHA", "GOI", 22000, 15500, "TH_RSMART_GOOD", False, True, None, []),
]

CHILLED = {"DM_THIT_TUOI", "DM_HAI_SAN", "DM_SUA_CHUA", "DM_BO_PHO_MAI", "DM_RAU_LA", "DM_CU_QUA", "DM_TRAI_CAY",
           "DM_NAM_TUOI", "DM_RAU_GIA_VI", "DM_MON_CHE_BIEN_SAN", "DM_GIO_CHA", "DM_DAU_HU"}
LEAD_TIME_BY_ROOT = {"DM_SUA": 2, "DM_DO_UONG": 2, "DM_BANH_KEO": 3, "DM_GIA_VI": 3, "DM_THUC_PHAM_KHO": 3,
                     "DM_THUC_PHAM_CHE_BIEN": 1, "DM_THIT_HAI_SAN": 1, "DM_RAU_CU_TRAI_CAY": 1, "DM_HOA_PHAM": 4,
                     "DM_CHAM_SOC_CA_NHAN": 4, "DM_GIA_DUNG": 5, "DM_ME_BE": 4, "DM_VAN_PHONG_PHAM": 5}
ROOT_LABEL = {"DM_SUA": "Sữa", "DM_RAU_CU_TRAI_CAY": "Rau củ quả", "DM_THIT_HAI_SAN": "Thực phẩm tươi sống",
              "DM_THUC_PHAM_CHE_BIEN": "Thực phẩm chế biến", "DM_BANH_KEO": "Bánh kẹo", "DM_DO_UONG": "Đồ uống",
              "DM_GIA_VI": "Gia vị", "DM_THUC_PHAM_KHO": "Thực phẩm khô", "DM_HOA_PHAM": "Hóa phẩm",
              "DM_CHAM_SOC_CA_NHAN": "Hóa mỹ phẩm", "DM_GIA_DUNG": "Đồ gia dụng", "DM_ME_BE": "Mẹ & bé",
              "DM_VAN_PHONG_PHAM": "Văn phòng phẩm"}

WIN_RE = re.compile(r"(?i)\b(?:vin|win)\s?mart\b")
LEADER_RE = re.compile(r"(?i)\bleader\s+price\b")
FORBIDDEN_RE = re.compile(r"(?i)\b(?:vin|win)\s?mart\b|\bleader\s+price\b")
QC_RE = re.compile(
    r"(?:lốc|hộp|gói|vỉ|túi|khay|chục|bộ|hũ|lọ|thùng)\s+\d+\s+(?:túi lọc|hộp nhỏ|gói|hộp|miếng|cái|quả|cuộn|viên|tờ|thanh|cây|đôi|túi|bắp|hũ|lon|chai|khoanh|quyển)(?:\s+\d+(?:[.,]\d+)?\s?(?:kg|g|ml|lít|L|l)\b)?"
    r"|(?:lốc|hộp|gói|vỉ|túi|khay|hũ|lọ|thùng|cuộn|bình|can|chai|lon|ly|cây|đòn|tuýp)\s+\d+(?:[.,]\d+)?\s?(?:kg|g|ml|lít|L|l)\b"
    r"|\b\d+(?:[.,]\d+)?\s?(?:kg|g|ml|lít|L|l)\b"
)


def clean_text(s):
    if s is None:
        return None
    s = LEADER_RE.sub("RSMart Good", WIN_RE.sub("RSMart", s))
    return re.sub(r"\s+", " ", s).strip()


def clean_name(old_sku: str, n: str) -> str:
    m = re.match(r"(?i)^leader\s+price\s+(.+)$", n.strip())
    if m:   # "Leader Price Bánh quy bơ" -> "Bánh quy bơ RSMart Good" (cùng cách đặt tên nhãn riêng)
        n = f"{m.group(1)} RSMart Good"
    n = clean_text(n)
    n = re.sub(r"^Thực phẩm bổ sung:\s*", "", n)
    if n == n.upper() and re.search(r"[A-ZÀ-Ỹ]", n):
        n = n.capitalize()
    n = n.replace("Bánh mỳ", "Bánh mì").replace("bánh mỳ", "bánh mì")
    if old_sku in NAME_FIXES:
        a, b = NAME_FIXES[old_sku]
        n = n.replace(a, b)
    return n


def extract_quy_cach(name: str):
    parts = [m.group(0) for m in QC_RE.finditer(name)]
    return " · ".join(parts) if parts else None


def classify(old_sku: str, old_cat: str, name: str, unit: str, loai: str) -> str:
    if old_sku in OVERRIDES:
        return OVERRIDES[old_sku]
    num = int(old_sku.split("_")[1])
    if old_cat in EXPLICIT:
        hits = [leaf for leaf, nums in EXPLICIT[old_cat].items() if num in nums]
        if len(hits) != 1:
            raise ValueError(f"{old_sku} ({name}) có {len(hits)} phân loại tường minh trong {old_cat}")
        return hits[0]
    l = name.lower()
    if old_cat == "DM_BANH_KEO":
        if "trung thu" in l or "pía" in l:
            return "DM_BANH_TRUYEN_THONG"
        if l.startswith(("kẹo", "socola")) or " kẹo " in f" {l} " or "marshmallow" in l:
            return "DM_KEO_SOCOLA"
        if ("bánh mì" in l and "sấy" not in l) or any(k in l for k in ["sandwich lạt", "nhân kem trứng", "bông lan", "rau câu", "thạch", "flan"]):
            return "DM_BANH_MI_NGOT"
        if l.startswith("hạt ") or "đậu phộng" in l or ("sấy" in l and not l.startswith(("cơm", "bánh"))):
            return "DM_HAT_SAY"
        if any(k in l for k in ["snack", "rong biển", "bánh tráng", "khô gà", "khô bò", "khô mực", "da heo", "cơm cháy", "cơm sấy"]):
            return "DM_SNACK"
        return "DM_BANH_QUY"
    if old_cat == "DM_DO_UONG":
        if "tăng lực" in l:
            return "DM_TANG_LUC"
        if l.startswith(("nước khoáng", "nước tinh khiết")):
            return "DM_NUOC_SUOI"
        if l.startswith("nước ngọt"):
            return "DM_NUOC_NGOT"
        if l.startswith(("nước ép", "nước trái")):
            return "DM_NUOC_EP"
        if l.startswith(("trà", "cà phê")):
            return "DM_TRA_CAFE_CHAI" if unit in ("CHAI", "LON") else "DM_TRA_CA_PHE"
    if old_cat == "DM_GIA_VI":
        if l.startswith("dầu hào"):
            return "DM_TUONG_SOT"
        if l.startswith(("dầu ăn", "dầu thực vật", "dầu đậu nành", "dầu hướng dương", "dầu mè", "bơ thực phẩm")):
            return "DM_DAU_AN"
        if l.startswith(("nước mắm", "nước tương", "mắm")):
            return "DM_NUOC_MAM_TUONG"
        if l.startswith(("hạt nêm", "bột ngọt", "đường", "muối i-ốt", "bột canh")):
            return "DM_GIA_VI_NEM"
        if l.startswith(("bột chiên", "bột bắp", "bột năng", "bột gạo", "bột nếp")):
            return "DM_BOT_CAC_LOAI"
        if l.startswith(("tương", "sốt", "xốt", "giấm", "sa tế", "nước cốt lẩu")):
            return "DM_TUONG_SOT"
        if l.startswith(("leader price lá", "lá oregano", "tiêu", "bột nghệ", "bột ngũ vị", "muối", "hành phi", "tỏi phi", "nước cốt dừa")):
            return "DM_GIA_VI_KHO"
    if old_cat == "DM_HOA_PHAM":
        if "nước giặt" in l or "bột giặt" in l:
            return "DM_BOT_NUOC_GIAT"
        if "nước xả" in l:
            return "DM_NUOC_XA"
        if "rửa chén" in l:
            return "DM_NUOC_RUA_CHEN"
        if any(k in l for k in ["khử mùi", "sáp thơm", "côn trùng", "nhang muỗi"]):
            return "DM_KHU_MUI_CON_TRUNG"
        if any(k in l for k in ["lau sàn", "lau kính", "tẩy"]):
            return "DM_TAY_RUA"
    if old_cat in ("DM_MI_BUN_PHO", "DM_GAO", "DM_DO_HOP", "DM_MON_CHE_BIEN_SAN"):
        return old_cat
    if old_cat == "DM_THUC_PHAM_CHE_BIEN":
        return "DM_MON_CHE_BIEN_SAN"
    if old_cat == "DM_RAU_CU_TRAI_CAY":
        if loai == "Trái cây":
            return "DM_TRAI_CAY"
        if l.startswith("nấm"):
            return "DM_NAM_TUOI"
        if l.startswith(("rau cải", "rau muống", "xà lách")):
            return "DM_RAU_LA"
        if l.startswith(("tỏi", "gừng", "ớt sừng", "chanh", "sả", "rau mùi", "hành lá", "húng quế", "rau răm")):
            return "DM_RAU_GIA_VI"
        return "DM_CU_QUA"
    if old_cat == "DM_SUA":
        if "sữa chua" in l:
            return "DM_SUA_CHUA"
        if "sữa đặc" in l:
            return "DM_SUA_DAC_BOT"
        if any(k in l for k in ["sữa hạt", "hạt óc chó", "hạt điều", "đậu nành", "sữa bắp", "đậu xanh"]):
            return "DM_SUA_HAT"
        if any(k in l for k in ["phô mai", "bơ lạt", "kem chua"]):
            return "DM_BO_PHO_MAI"
        if "sữa tươi" in l:
            return "DM_SUA_TUOI"
    if old_cat == "DM_THIT_HAI_SAN":
        if "trứng" in l and not l.startswith("cá "):
            return "DM_TRUNG"
        if l.startswith(("cá ", "tôm", "mực", "phi lê cá")):
            return "DM_HAI_SAN"
        return "DM_THIT_TUOI"
    if old_cat == "DM_THUC_PHAM_KHO":
        if any(k in l for k in ["hủ tiếu", "cháo", "nui", "bánh đa"]):
            return "DM_MI_BUN_PHO"
        if l.startswith("bánh tráng"):
            return "DM_DO_KHO_KHAC"
        if any(k in l for k in ["đậu xanh", "đậu đỏ", "đậu đen", "đậu nành", "mè đen", "hạt sen"]):
            return "DM_HAT_NGU_COC"
        return "DM_DO_KHO_KHAC"
    raise ValueError(f"Không phân loại được {old_sku} '{name}' (nhóm cũ {old_cat})")


def storage_of(leaf: str, name: str, de_hong: bool, old_loai: str | None) -> str:
    l = name.lower()
    if "đông lạnh" in l or leaf == "DM_DONG_LANH_CHE_BIEN" or old_loai == "Đông lạnh":
        return "DONG_LANH"
    if leaf == "DM_BANH_MI_NGOT":
        return "MAT" if any(k in l for k in ["rau câu", "thạch", "flan"]) else "THUONG"
    if de_hong and leaf in CHILLED:
        return "MAT"
    return "THUONG"


# ============================================================ build
def main() -> int:
    inv = json.loads((SRC / "inventory_snapshot.json").read_text(encoding="utf-8"))
    promos_raw = json.loads((SRC / "promotions_snapshot.json").read_text(encoding="utf-8"))
    promos_raw = promos_raw if isinstance(promos_raw, list) else list(promos_raw.values())

    old_products = {s["maSKU"]: s for s in inv["sanPham"]}
    old_cats = {c["maDanhMuc"]: c for c in inv["danhMuc"]}
    units = {u["maDonVi"]: u for u in inv["donViTinh"]}
    report = defaultdict(list)
    stats = Counter()

    def new_code(old_sku: str) -> str:
        return f"SP{int(old_sku.split('_')[1]):06d}"

    def canonical(old_sku: str) -> str:
        return new_code(MERGE.get(old_sku, old_sku))

    # ---------- Danh_muc
    children = defaultdict(list)
    for c, _n, p in CATEGORIES:
        if p:
            children[p].append(c)
    order_in_parent = {}
    counters = Counter()
    for c, _n, p in CATEGORIES:
        order_in_parent[c] = counters[p]
        counters[p] += 1
    danh_muc = []
    for c, n, p in CATEGORIES:
        old = old_cats.get(c)
        danh_muc.append(OrderedDict([
            ("_id", oid("Danh_muc", c)), ("maDanhMuc", c), ("tenDanhMuc", n), ("maDanhMucCha", p),
            ("capDo", 1 if p is None else 2), ("laDanhMucLa", c not in children), ("thuTu", order_in_parent[c]),
            ("moTa", None), ("anhDanhMuc", None), ("dangKinhDoanh", True),
            ("ngayTao", parse_instant(old["ngayTao"]) if old and old.get("ngayTao") else CUTOVER),
        ]))
    leaves = {d["maDanhMuc"] for d in danh_muc if d["laDanhMucLa"]}

    # ---------- San_pham (cũ)
    groups = defaultdict(list)
    for old_sku in old_products:
        groups[MERGE.get(old_sku, old_sku)].append(old_sku)
    for dup, keep in MERGE.items():
        a, b = old_products[dup], old_products[keep]
        if a["maDonVi"] != b["maDonVi"]:
            raise ValueError(f"Không gộp được {dup}->{keep}: khác đơn vị")
        report["merges"].append((dup, keep, clean_name(dup, a["tenSanPham"]), a["giaBanHienTai"], b["giaBanHienTai"]))

    san_pham, sku_rows = [], []
    for keep_old, members in sorted(groups.items(), key=lambda kv: int(kv[0].split("_")[1])):
        src = old_products[keep_old]
        code = new_code(keep_old)
        name = clean_name(keep_old, src["tenSanPham"])
        if name != src["tenSanPham"]:
            stats["ten_da_sua"] += 1
        if extract_quy_cach(name) is None:   # gộp: bổ sung quy cách từ mã bị gộp nếu mã giữ lại thiếu
            for m in members:
                qc = extract_quy_cach(clean_name(m, old_products[m]["tenSanPham"])) if m != keep_old else None
                if qc:
                    name = f"{name} {qc}"
                    report["name_enriched"].append((keep_old, m, name))
                    break
        leaf = classify(keep_old, src["maDanhMuc"], name, src["maDonVi"], src.get("loaiSanPham"))
        for m in members:
            if m != keep_old:
                other = classify(m, old_products[m]["maDanhMuc"], clean_name(m, old_products[m]["tenSanPham"]),
                                 old_products[m]["maDonVi"], old_products[m].get("loaiSanPham"))
                if other != leaf:
                    report["merge_category_note"].append((m, keep_old, other, leaf))
        brand_old = src["maThuongHieu"]
        brand = BRAND_OVERRIDE.get(keep_old, BRAND_RENAME.get(brand_old, brand_old))
        if brand not in BRAND_NAMES:
            raise ValueError(f"Thiếu tên thương hiệu cho {brand}")
        # Giá sau gộp = giá cao nhất trong nhóm, giá vốn TK = giá vốn cao nhất -> không lô nào bị bán dưới sàn biên
        price = max(old_products[m]["giaBanHienTai"] for m in members)
        cost_ref = max(old_products[m]["giaVonThamKhao"] for m in members)
        if len(members) > 1:
            report["merge_price"].append((code, src["giaBanHienTai"], price))
        de_hong = any(old_products[m]["deHong"] for m in members)
        hsd = any(old_products[m]["theoDoiHanSuDung"] for m in members)
        num = int(keep_old.split("_")[1])
        conv = []
        for u, f in CONVERSIONS.get(keep_old, []):
            conv.append(OrderedDict([("maDonVi", u), ("heSoQuyDoi", D(f)), ("giaBan", price * f),
                                     ("maVach", ean13(f"201{num:06d}{f:03d}"))]))
        doc = OrderedDict([
            ("_id", oid("San_pham", code)), ("maSKU", code), ("maSKUCu", sorted(members, key=lambda s: int(s.split("_")[1]))),
            ("tenSanPham", name), ("maVach", ean13(f"200{num:09d}")), ("maVachPhu", []),
            ("maPLU", f"{num:05d}" if src["maDonVi"] == "KG" else None),
            ("maDanhMuc", leaf), ("maThuongHieu", brand), ("maDonVi", src["maDonVi"]), ("donViQuyDoi", conv),
            ("loaiHang", "HANG_HOA"), ("giaBan", price), ("giaVonThamKhao", cost_ref),
            ("quyCach", extract_quy_cach(name)), ("theoDoiHanSuDung", hsd), ("deHong", de_hong),
            ("dieuKienBaoQuan", storage_of(leaf, name, de_hong, src.get("loaiSanPham"))),
            ("soNgayCanhBaoHSD", None), ("hanCheDoTuoi", None), ("thueSuatGTGT", None),
            ("moTa", clean_text(src.get("moTa"))), ("anhSanPham", []), ("dangKinhDoanh", True),
            ("loaiDuLieu", "MO_PHONG"), ("giaDaXacMinh", False), ("nguonGia", src.get("nguonGia") or "MO_PHONG"),
            ("ngayTao", parse_instant(src["ngayTao"])), ("ngayCapNhat", CUTOVER),
        ])
        san_pham.append(doc)
        sku_rows.append([code, "|".join(doc["maSKUCu"]), name, src["maDanhMuc"], leaf, brand_old, brand])
        if src["maDanhMuc"] != leaf:
            stats["doi_nhom"] += 1
        if brand != brand_old:
            stats["doi_thuong_hieu"] += 1

    # ---------- San_pham (bổ sung)
    next_num = max(int(s.split("_")[1]) for s in old_products) + 1
    new_list = []
    for (ten, leaf, dv, gia, von, th, de_hong, hsd, tuoi, qd) in NEW_PRODUCTS:
        num = next_num
        next_num += 1
        code = f"SP{num:06d}"
        conv = [OrderedDict([("maDonVi", u), ("heSoQuyDoi", D(f)), ("giaBan", gia * f), ("maVach", ean13(f"201{num:06d}{f:03d}"))]) for u, f in qd]
        san_pham.append(OrderedDict([
            ("_id", oid("San_pham", code)), ("maSKU", code), ("maSKUCu", []), ("tenSanPham", ten),
            ("maVach", ean13(f"200{num:09d}")), ("maVachPhu", []), ("maPLU", f"{num:05d}" if dv == "KG" else None),
            ("maDanhMuc", leaf), ("maThuongHieu", th), ("maDonVi", dv), ("donViQuyDoi", conv), ("loaiHang", "HANG_HOA"),
            ("giaBan", gia), ("giaVonThamKhao", von), ("quyCach", extract_quy_cach(ten)), ("theoDoiHanSuDung", hsd),
            ("deHong", de_hong), ("dieuKienBaoQuan", storage_of(leaf, ten, de_hong, None)), ("soNgayCanhBaoHSD", None),
            ("hanCheDoTuoi", tuoi), ("thueSuatGTGT", None), ("moTa", None), ("anhSanPham", []), ("dangKinhDoanh", True),
            ("loaiDuLieu", "MO_PHONG"), ("giaDaXacMinh", False), ("nguonGia", "GIA_THAM_KHAO_THI_TRUONG_CHUA_XAC_MINH"),
            ("ngayTao", CUTOVER), ("ngayCapNhat", CUTOVER),
        ]))
        new_list.append((code, ten, leaf, gia, von))
        sku_rows.append([code, "", ten, "", leaf, "", th])
    last_sku_num = next_num - 1
    sp_by_code = {s["maSKU"]: s for s in san_pham}
    for s in san_pham:
        if s["maDanhMuc"] not in leaves:
            raise ValueError(f"{s['maSKU']} gắn vào nhóm không phải lá {s['maDanhMuc']}")

    # ---------- Thuong_hieu, Don_vi_tinh
    used_brands = sorted({s["maThuongHieu"] for s in san_pham if s["maThuongHieu"]})
    thuong_hieu = [OrderedDict([("_id", oid("Thuong_hieu", b)), ("maThuongHieu", b), ("tenThuongHieu", BRAND_NAMES[b]),
                                ("laNhanHangRieng", b in PRIVATE_LABELS), ("dangKinhDoanh", True), ("ngayTao", CUTOVER)])
                   for b in used_brands]
    don_vi_tinh = [OrderedDict([("_id", oid("Don_vi_tinh", u["maDonVi"])), ("maDonVi", u["maDonVi"]), ("tenDonVi", u["tenDonVi"]),
                                ("choPhepSoLe", bool(u["choPhepSoLe"])), ("soChuSoThapPhan", 3 if u["choPhepSoLe"] else 0),
                                ("dangKinhDoanh", True)]) for u in inv["donViTinh"]]

    # ---------- Lô hàng (gán vào SKU mới; gộp SKU trùng)
    lots_by_sku = defaultdict(list)
    lo_hang = []
    for l in sorted(inv["loHang"], key=lambda x: x["maLoHang"]):
        code = canonical(l["maSKU"])
        q = D(l["soLuongTon"])
        doc = OrderedDict([
            ("_id", oid("Lo_hang", l["maLoHang"])), ("maLoHang", l["maLoHang"]), ("maSKU", code), ("maCuaHang", STORE),
            ("maNhaCungCap", l["maNhaCungCap"]), ("soLoNhaSanXuat", None), ("ngayNhap", parse_instant(l["ngayNhap"])),
            ("ngaySanXuat", vn_date(l.get("ngaySanXuat"))), ("hanSuDung", vn_date(l.get("hanSuDung"))),
            ("soLuongNhap", q), ("soLuongNhapGoc", D(l["soLuongNhapQuyDoi"])), ("soLuongTon", q),
            ("giaNhap", int(l["giaNhapMoiDonVi"])), ("maChungTuNhap", None), ("trangThai", "HOAT_DONG"),
            ("loaiDuLieu", "MO_PHONG"),
            ("ghiChu", "Lô mô phỏng chuyển từ dữ liệu cũ; soLuongNhap = tồn tại thời điểm khởi tạo 12/11/2026."),
        ])
        if doc["hanSuDung"] is None and sp_by_code[code]["theoDoiHanSuDung"]:
            raise ValueError(f"Lô {l['maLoHang']} thiếu HSD dù SKU theo dõi HSD")
        lo_hang.append(doc)
        lots_by_sku[code].append(doc)

    # ---------- Nha_cung_cap & phiếu nhập tồn đầu kỳ
    sup_roots = defaultdict(Counter)
    for lot in lo_hang:
        sup_roots[lot["maNhaCungCap"]][root_of(sp_by_code[lot["maSKU"]]["maDanhMuc"])] += 1
    nha_cung_cap = []
    for sup in sorted(sup_roots):
        top, cnt = sup_roots[sup].most_common(1)[0]
        nha_cung_cap.append(OrderedDict([
            ("_id", oid("Nha_cung_cap", sup)), ("maNhaCungCap", sup),
            ("tenNhaCungCap", f"Nhà phân phối {ROOT_LABEL[top]} – {sup}"), ("soDienThoai", None), ("email", None),
            ("diaChi", None), ("maSoThue", None), ("congNo", 0), ("dangHopTac", True),
            ("ghiChu", f"Tên mô phỏng theo nhóm hàng chủ lực ({cnt}/{sum(sup_roots[sup].values())} lô). Cần cập nhật tên pháp nhân, MST, liên hệ."),
            ("loaiDuLieu", "MO_PHONG"), ("ngayTao", CUTOVER),
        ]))

    phieu_nhap = []
    lots_by_sup = defaultdict(list)
    for lot in lo_hang:
        lots_by_sup[lot["maNhaCungCap"]].append(lot)
    for i, sup in enumerate(sorted(lots_by_sup), start=1):
        code = f"PN{i:06d}"
        lines = []
        for j, lot in enumerate(sorted(lots_by_sup[sup], key=lambda x: (x["maSKU"], x["maLoHang"])), start=1):
            lot["maChungTuNhap"] = code
            tt = round_vnd(lot["soLuongNhap"] * lot["giaNhap"])
            lines.append(OrderedDict([
                ("dong", j), ("maSKU", lot["maSKU"]), ("maDonVi", sp_by_code[lot["maSKU"]]["maDonVi"]), ("heSoQuyDoi", D(1)),
                ("soLuong", lot["soLuongNhap"]), ("soLuongQuyDoi", lot["soLuongNhap"]), ("donGia", lot["giaNhap"]),
                ("giamGia", 0), ("thanhTien", tt), ("maLoHang", lot["maLoHang"]), ("ngaySanXuat", lot["ngaySanXuat"]),
                ("hanSuDung", lot["hanSuDung"]), ("soLoNhaSanXuat", None),
            ]))
        total = sum(x["thanhTien"] for x in lines)
        phieu_nhap.append(OrderedDict([
            ("_id", oid("Phieu_nhap", code)), ("maPhieuNhap", code), ("maCuaHang", STORE), ("loaiPhieu", "TON_DAU_KY"),
            ("maNhaCungCap", sup), ("maPhieuKiemKho", None), ("maDatHangNhap", None), ("trangThai", "HOAN_THANH"),
            ("thoiDiemNhap", CUTOVER),
            ("ngayNghiepVu", CUTOVER_STR), ("chiTiet", lines), ("tongTienHang", total), ("giamGiaPhieu", 0),
            ("chiPhiNhap", 0), ("tongCong", total), ("daTra", 0), ("conNo", 0), ("ghiNhanCongNo", False),
            ("ghiChu", "Phiếu nhập tồn đầu kỳ khi khởi tạo hệ thống (không phát sinh công nợ, sổ quỹ)."),
            ("nguoiTao", SYSTEM_USER), ("thoiDiemTao", CUTOVER), ("thoiDiemHuy", None), ("lyDoHuy", None),
        ]))

    # ---------- The_kho, Ton_kho
    the_kho, ton_kho = [], []
    seq = 0
    for s in san_pham:
        code = s["maSKU"]
        running = D(0)
        lots = sorted(lots_by_sku.get(code, []), key=lambda x: x["maLoHang"])
        for lot in lots:
            seq += 1
            running += lot["soLuongNhap"]
            the_kho.append(OrderedDict([
                ("_id", oid("The_kho", f"TDK:{lot['maLoHang']}")), ("maCuaHang", STORE), ("maSKU", code),
                ("maLoHang", lot["maLoHang"]), ("loaiGiaoDich", "TON_DAU_KY"), ("maChungTu", lot["maChungTuNhap"]),
                ("soLuongThayDoi", lot["soLuongNhap"]), ("tonSauGiaoDich", running), ("giaVonDonVi", lot["giaNhap"]),
                ("giaTriThayDoi", round_vnd(lot["soLuongNhap"] * lot["giaNhap"])), ("thoiDiem", CUTOVER),
                ("ngayNghiepVu", CUTOVER_STR), ("thuTu", seq), ("nguoiThucHien", SYSTEM_USER),
                ("idempotencyKey", f"TON_DAU_KY:{lot['maLoHang']}"),
            ]))
        qty = sum((lot["soLuongTon"] for lot in lots), D(0))
        value = sum((lot["soLuongTon"] * lot["giaNhap"] for lot in lots), D(0))
        ton_kho.append(OrderedDict([
            ("_id", oid("Ton_kho", f"{STORE}:{code}")), ("maCuaHang", STORE), ("maSKU", code), ("soLuongTon", qty),
            ("soLuongDaGiuCho", D(0)), ("soLuongDatHangChoNhap", D(0)),
            ("giaVonBinhQuan", round_vnd(value / qty) if qty > 0 else None),
            ("mucTonToiThieu", None), ("mucTonToiDa", None), ("viTriKe", None), ("ngayCapNhat", CUTOVER),
        ]))

    # ---------- Su_kien_het_hang
    su_kien = []
    expired_lots = 0
    for s in san_pham:
        lots = lots_by_sku.get(s["maSKU"], [])
        sellable = D(0)
        for lot in lots:
            if lot["hanSuDung"] is not None and lot["hanSuDung"] <= CUTOVER_STR:
                expired_lots += 1
                continue
            if lot["trangThai"] == "HOAT_DONG":
                sellable += lot["soLuongTon"]
        if lots and sellable == 0:
            su_kien.append(OrderedDict([
                ("_id", oid("Su_kien_het_hang", s["maSKU"])), ("maCuaHang", STORE), ("maSKU", s["maSKU"]),
                ("batDau", CUTOVER), ("ketThuc", None), ("nguyenNhan", "CHI_CON_HANG_HET_HAN"),
                ("ghiChu", "Tại thời điểm khởi tạo, toàn bộ tồn của SKU đã hết hạn — chờ xuất hủy."),
            ]))

    # ---------- NCC_San_pham
    ncc_sp = []
    latest_sup = {}
    for code, lots in lots_by_sku.items():
        latest = max(lots, key=lambda x: (x["ngayNhap"], -int(x["maNhaCungCap"][3:])))
        latest_sup[code] = latest["maNhaCungCap"]
    pairs = defaultdict(list)
    for lot in lo_hang:
        pairs[(lot["maNhaCungCap"], lot["maSKU"])].append(lot)
    for (sup, code), lots in sorted(pairs.items()):
        s = sp_by_code[code]
        last = max(lots, key=lambda x: x["ngayNhap"])
        lt = 1 if s["deHong"] else LEAD_TIME_BY_ROOT[root_of(s["maDanhMuc"])]
        ncc_sp.append(OrderedDict([
            ("_id", oid("NCC_San_pham", f"{sup}:{code}")), ("maNhaCungCap", sup), ("maSKU", code),
            ("giaNhapGanNhat", last["giaNhap"]), ("maDonViNhap", s["maDonVi"]), ("heSoQuyDoi", D(1)),
            ("moq", None), ("quyCachDongGoi", None), ("leadTimeNgay", lt), ("nguonLeadTime", "ESTIMATED"),
            ("lichGiao", None), ("laNhaCungCapChinh", latest_sup[code] == sup), ("ngayCapNhat", CUTOVER),
        ]))

    # ---------- Lich_su_gia
    lich_su_gia = []
    for s in san_pham:
        for dv, gia in [(s["maDonVi"], s["giaBan"])] + [(c["maDonVi"], c["giaBan"]) for c in s["donViQuyDoi"]]:
            lich_su_gia.append(OrderedDict([
                ("_id", oid("Lich_su_gia", f"{s['maSKU']}:{dv}:KHOI_TAO")), ("maSKU", s["maSKU"]), ("maDonVi", dv),
                ("giaBan", gia), ("hieuLucTu", CUTOVER), ("hieuLucDen", None), ("nguon", "KHOI_TAO"),
                ("nguoiThucHien", SYSTEM_USER), ("ghiChu", None),
            ]))

    # ---------- Khuyen_mai
    khuyen_mai = []
    for p in sorted(promos_raw, key=lambda x: x["maKhuyenMai"]):
        start_d = date.fromisoformat(str(p["ngayBatDau"])[:10])
        end_d = date.fromisoformat(str(p["ngayKetThuc"])[:10])
        tu = datetime(start_d.year, start_d.month, start_d.day, tzinfo=VN).astimezone(timezone.utc)
        den = (datetime(end_d.year, end_d.month, end_d.day, tzinfo=VN) + timedelta(days=1) - timedelta(milliseconds=1)).astimezone(timezone.utc)
        cats = list(p["maDanhMucApDung"] or [])
        skus = sorted({canonical(x) for x in (p["maSKUApDung"] or [])})
        excl = ["DM_BIA"] if "DM_DO_UONG" in cats else []
        n = int(p["soLuongToiThieuMoiDong"] or 1)
        is_pct = p["loaiKhuyenMai"] == "GIAM_PHAN_TRAM_THEO_DONG_HANG"
        if is_pct:
            scope = ", ".join(CAT_NAME[c] for c in cats)
            mo_ta = (f"Giảm {p['phanTramGiam']}% trên mỗi dòng hàng thuộc nhóm {scope}"
                     + (" (trừ Bia)" if excl else "") + f" khi mua từ {n} sản phẩm/dòng; tối đa {vnd(p['giamToiDaMoiDong'])}/dòng. Không cộng dồn.")
        else:
            mo_ta = f"Giảm {vnd(p['soTienGiamCoDinh'])} trên mỗi dòng của {len(skus)} sản phẩm chọn lọc khi mua từ {n} sản phẩm/dòng (không vượt tiền hàng). Không cộng dồn."
        khuyen_mai.append(OrderedDict([
            ("_id", oid("Khuyen_mai", p["maKhuyenMai"])), ("maKhuyenMai", p["maKhuyenMai"]),
            ("tenKhuyenMai", clean_text(p["tenKhuyenMai"])), ("moTa", mo_ta), ("hinhThuc", "GIAM_GIA_HANG"),
            ("apDungCho", OrderedDict([("loai", "DANH_MUC" if cats else "SAN_PHAM"), ("maDanhMuc", cats),
                                       ("baoGomDanhMucCon", True), ("maDanhMucLoaiTru", excl), ("maSKU", skus)])),
            ("dieuKien", OrderedDict([("soLuongToiThieuMoiDong", D(n)),
                                      ("giaTriDonToiThieu", p["giaTriDonHangToiThieu"] or None)])),
            ("uuDai", OrderedDict([
                ("phanTramGiam", D(p["phanTramGiam"]) if is_pct else None),
                ("soTienGiam", None if is_pct else int(p["soTienGiamCoDinh"])),
                ("giamToiDaMoiDong", int(p["giamToiDaMoiDong"]) if p.get("giamToiDaMoiDong") else None),
                ("giamToiDaHoaDon", None), ("hangTang", None), ("giaTheoSoLuong", None), ("soDiemTang", None),
            ])),
            ("hieuLucTu", tu), ("hieuLucDen", den),
            ("lichApDung", OrderedDict([("thuTrongTuan", None), ("khungGio", None)])),
            ("nhomKhachHangApDung", None), ("choPhepCongDon", bool(p["choPhepCongDon"])), ("uuTien", int(p["uuTienApDung"])),
            ("gioiHanLuotMoiKhach", None), ("tongLuotToiDa", p.get("soLuotSuDungToiDa")), ("soLuotDaDung", 0),
            ("maLoHangApDung", []), ("nguonDeXuat", "THU_CONG"), ("maDeXuatAI", None),
            ("trangThai", "KET_THUC" if den < CUTOVER else "KICH_HOAT"), ("loaiDuLieu", "MO_PHONG"),
            ("nguoiTao", SYSTEM_USER), ("ngayTao", CUTOVER), ("ngayCapNhat", CUTOVER),
        ]))

    # ---------- Hệ thống
    cua_hang = [OrderedDict([
        ("_id", oid("Cua_hang", STORE)), ("maCuaHang", STORE), ("tenCuaHang", "RSMart"), ("diaChi", "120 Tôn Đức Thắng"),
        ("tinhThanh", "Đà Nẵng"), ("soDienThoai", None), ("maSoThue", None), ("muiGio", "Asia/Ho_Chi_Minh"),
        ("tienTe", "VND"), ("hoatDong24h", True), ("gioMoCua", None), ("gioDongCua", None), ("trangThai", "HOAT_DONG"),
        ("taiKhoanNhanTien", None), ("ngayTao", CUTOVER),
    ])]
    cau_hinh = [OrderedDict([
        ("_id", oid("Cau_hinh", STORE)), ("maCuaHang", STORE),
        ("quyTacGiamGia", OrderedDict([("tranGiamToiDaPhanTram", 30), ("bienLaiGopToiThieuPhanTram", 5), ("donViLamTronGia", 100),
                                        ("nguongGiamGiaThuNganPhanTram", 30)])),
        ("tonKho", OrderedDict([("choPhepBanAm", False), ("soNgayCanhBaoHetHan", 7), ("soNgayNgungBanTruocHSD", 0),
                                ("phuongPhapGiaVon", "BINH_QUAN_DI_DONG")])),
        ("tichDiem", OrderedDict([("batTichDiem", False), ("soTienQuyDoi1Diem", None), ("giaTri1DiemKhiDoi", None)])),
        ("thue", OrderedDict([("phuongPhapKeKhai", "HO_KINH_DOANH"), ("nhomNganhNghe", "PHAN_PHOI_CUNG_CAP_HANG_HOA"),
                              ("tyLeGTGTTrenDoanhThuPhanTram", D("1")), ("tyLeTNCNTrenDoanhThuPhanTram", D("0.5")),
                              ("giaBanDaGomThue", True)])),
        ("ai", OrderedDict([("soGioCanhBaoDuLieuCu", 36), ("phuongPhapDuBao", "BASELINE_MA14"), ("ngayDoiPhuongPhap", None),
                            ("nguoiDoiPhuongPhap", None)])),
        ("mauIn", OrderedDict([("khoGiay", "80"), ("hienDiaChi", True), ("hienSoDienThoai", True), ("hienMaSoThue", False),
                               ("loiCamOn", "Cảm ơn quý khách — hẹn gặp lại!"),
                               ("ghiChuCuoi", "Giá đã gồm thuế. Hàng đã mua đổi/trả kèm hóa đơn.")])),
        ("ngayKhoiTao", CUTOVER_STR), ("phienBanDuLieu", SEED_VERSION), ("ngayCapNhat", CUTOVER),
    ])]
    all_q = list(schema_def.QUYEN)
    roles_def = [
        ("CHU_CUA_HANG", "Chủ cửa hàng", "Toàn quyền.", all_q),
        ("QUAN_LY", "Quản lý", "Vận hành, duyệt đề xuất AI; không sửa cấu hình & người dùng.",
         [q for q in all_q if q not in ("CAU_HINH_SUA", "NGUOI_DUNG_QUAN_LY")]),
        ("THU_NGAN", "Thu ngân", "Bán hàng, trả hàng, khách hàng, kết ca. Không xem giá vốn.",
         ["HANG_HOA_XEM", "BAN_HANG", "GIAM_GIA_DONG", "TRA_HANG", "KHACH_HANG_QUAN_LY", "KET_CA"]),
        ("THU_KHO", "Thủ kho", "Nhập hàng, kiểm kho, xuất hủy, nhà cung cấp.",
         ["HANG_HOA_XEM", "GIA_VON_XEM", "DAT_HANG_NHAP", "NHAP_HANG", "TRA_HANG_NHAP", "KIEM_KHO", "XUAT_HUY",
          "NHA_CUNG_CAP_QUAN_LY", "AI_XEM"]),
    ]
    vai_tro = [OrderedDict([("_id", oid("Vai_tro", r)), ("maVaiTro", r), ("tenVaiTro", t), ("moTa", m), ("quyen", q),
                            ("laVaiTroHeThong", True), ("ngayTao", CUTOVER)]) for r, t, m, q in roles_def]
    users_def = [("ND001", "chu_cua_hang", "Chủ cửa hàng", "CHU_CUA_HANG"), ("ND002", "quan_ly", "Quản lý cửa hàng", "QUAN_LY"),
                 ("ND003", "thu_ngan_1", "Thu ngân 1", "THU_NGAN"), ("ND004", "thu_kho", "Thủ kho", "THU_KHO")]
    nguoi_dung = [OrderedDict([("_id", oid("Nguoi_dung", c)), ("maNguoiDung", c), ("tenDangNhap", u), ("hoTen", h),
                               ("maVaiTro", r), ("matKhauHash", None), ("batBuocDoiMatKhau", True), ("soDienThoai", None),
                               ("trangThai", "CHO_KICH_HOAT"), ("lanDangNhapCuoi", None), ("ngayTao", CUTOVER)])
                  for c, u, h, r in users_def]
    nhom_kh = [OrderedDict([("_id", oid("Nhom_khach_hang", m)), ("maNhom", m), ("tenNhom", t),
                            ("moTa", mt), ("ngayTao", CUTOVER)])
               for m, t, mt in [("NKH_THANH_VIEN", "Thành viên", "Khách đăng ký số điện thoại."),
                                ("NKH_VIP", "Khách VIP", "Khách mua thường xuyên; ưu đãi do quản lý cấu hình.")]]
    max_ncc = max(int(n["maNhaCungCap"][3:]) for n in nha_cung_cap)
    bo_dem_def = [
        ("SP", last_sku_num, 6, "Mã hàng SPxxxxxx"), ("PN", len(phieu_nhap), 6, "Phiếu nhập"), ("HD", 0, 6, "Hóa đơn"),
        ("TH", 0, 6, "Trả hàng"), ("DH", 0, 6, "Đặt hàng khách"), ("DHN", 0, 6, "Đặt hàng nhập"),
        ("THN", 0, 6, "Trả hàng nhập"), ("KK", 0, 6, "Kiểm kho"), ("XH", 0, 6, "Xuất hủy"), ("PT", 0, 6, "Phiếu thu"),
        ("PC", 0, 6, "Phiếu chi"), ("CA", 0, 6, "Ca làm việc"), ("KH", 0, 6, "Khách hàng"),
        ("ND", len(nguoi_dung), 3, "Người dùng"), ("NCC", max_ncc, 3, "Nhà cung cấp"),
        ("KM_CH001", len(khuyen_mai), 3, "Khuyến mại KM_CH001_xxx"), ("LH202611", 0, 4, "Lô hàng tháng 11/2026 (LH202611_xxxx)"),
        ("THE_KHO", seq, 9, "Số thứ tự bút toán The_kho.thuTu"),
    ]
    bo_dem = [OrderedDict([("_id", k), ("giaTri", v), ("doDai", dd), ("moTa", m)]) for k, v, dd, m in bo_dem_def]
    audit = [OrderedDict([
        ("_id", oid("Audit_log", "KHOI_TAO")), ("thoiDiem", CUTOVER), ("maNguoiDung", None), ("hanhDong", "KHOI_TAO_DU_LIEU"),
        ("doiTuong", OrderedDict([("collection", "*"), ("ma", SEED_VERSION)])), ("truoc", None),
        ("sau", OrderedDict([("sanPham", len(san_pham)), ("loHang", len(lo_hang)), ("phieuNhapTonDauKy", len(phieu_nhap))])),
        ("diaChiIP", None), ("ghiChu", "Khởi tạo dữ liệu demo từ snapshot Chuoi_Ban_le (đã chuẩn hóa)."),
    ])]

    # ---------- ghi file
    seed = OrderedDict([
        ("Cua_hang", cua_hang), ("Cau_hinh", cau_hinh), ("Vai_tro", vai_tro), ("Nguoi_dung", nguoi_dung), ("Bo_dem", bo_dem),
        ("Audit_log", audit), ("Danh_muc", danh_muc), ("Thuong_hieu", thuong_hieu), ("Don_vi_tinh", don_vi_tinh),
        ("San_pham", san_pham), ("Lich_su_gia", lich_su_gia), ("Nha_cung_cap", nha_cung_cap), ("NCC_San_pham", ncc_sp),
        ("Nhom_khach_hang", nhom_kh), ("Lo_hang", lo_hang), ("Ton_kho", ton_kho), ("The_kho", the_kho),
        ("Su_kien_het_hang", su_kien), ("Phieu_nhap", phieu_nhap), ("Khuyen_mai", khuyen_mai),
    ])
    for d in [OUT / "seed", OUT / "schema", OUT / "reports"]:
        d.mkdir(parents=True, exist_ok=True)
    for old in (OUT / "seed").glob("*.json"):
        old.unlink()
    for name, docs in seed.items():
        (OUT / "seed" / f"{name}.json").write_text(
            json.dumps(to_ejson(docs), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    validators = schema_def.build_validators()
    for name, v in validators.items():
        (OUT / "schema" / f"{name}.json").write_text(json.dumps(v, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (OUT / "schema" / "indexes.json").write_text(
        json.dumps(schema_def.build_indexes(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    with open(OUT / "reports" / "sku_mapping.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["maSKU", "maSKUCu", "tenSanPham", "danhMucCu", "danhMucMoi", "thuongHieuCu", "thuongHieuMoi"])
        w.writerows(sku_rows)

    # ---------- báo cáo
    counts = OrderedDict((n, len(validators) and len(seed.get(n, []))) for n in validators)
    leaf_count = Counter(s["maDanhMuc"] for s in san_pham)
    missing_qc = [s for s in san_pham if not s["quyCach"]]
    win_left = sum(len(FORBIDDEN_RE.findall(json.dumps(to_ejson(docs), ensure_ascii=False))) for docs in seed.values())
    lot_qty = sum((l["soLuongTon"] for l in lo_hang), D(0))
    stock_value = sum(round_vnd(l["soLuongTon"] * l["giaNhap"]) for l in lo_hang)
    summary = OrderedDict([
        ("Sản phẩm", f"{len(san_pham)} ({len(san_pham) - len(NEW_PRODUCTS)} từ dữ liệu cũ sau khi gộp {len(MERGE)} mã trùng + {len(NEW_PRODUCTS)} bổ sung)"),
        ("Nhóm hàng", f"{len(danh_muc)} ({sum(1 for d in danh_muc if d['capDo'] == 1)} gốc, {len(leaves)} lá)"),
        ("Thương hiệu", f"{len(thuong_hieu)} ({sum(1 for t in thuong_hieu if t['laNhanHangRieng'])} nhãn riêng RSMart)"),
        ("Đơn vị tính", str(len(don_vi_tinh))),
        ("Sản phẩm có đơn vị quy đổi", str(sum(1 for s in san_pham if s["donViQuyDoi"]))),
        ("Lô hàng", f"{len(lo_hang)} (tổng {fmt_dec(lot_qty)} đơn vị cơ bản; giá trị tồn {vnd(stock_value)})"),
        ("Lô đã hết hạn tại 12/11/2026 (chờ xuất hủy)", str(expired_lots)),
        ("SKU chỉ còn hàng hết hạn (Su_kien_het_hang mở)", str(len(su_kien))),
        ("SKU chưa có tồn (sản phẩm bổ sung)", str(sum(1 for t in ton_kho if t["soLuongTon"] == 0))),
        ("Nhà cung cấp / cặp NCC–SKU", f"{len(nha_cung_cap)} / {len(ncc_sp)}"),
        ("Phiếu nhập tồn đầu kỳ / bút toán sổ kho", f"{len(phieu_nhap)} / {len(the_kho)}"),
        ("Khuyến mại", f"{len(khuyen_mai)} (đều KET_THUC tại thời điểm khởi tạo)"),
        ("Tên sản phẩm đã chuẩn hóa", str(stats["ten_da_sua"])),
        ("Sản phẩm đổi nhóm hàng", str(stats["doi_nhom"])),
        ("Sản phẩm đổi mã thương hiệu", str(stats["doi_thuong_hieu"])),
        ("Sản phẩm chưa có quy cách trong tên", str(len(missing_qc))),
        ("Số lần còn xuất hiện 'WinMart/VinMart/Leader Price'", str(win_left)),
    ])
    write_report(summary, counts, report, new_list, missing_qc, leaf_count, danh_muc)
    update_data_model(summary, counts, leaf_count, danh_muc)
    print("Seed đã sinh:")
    for k, v in summary.items():
        print(f"  - {k}: {v}")
    return 0 if win_left == 0 else 1


def tree_markdown(leaf_count: Counter, danh_muc) -> str:
    lines = []
    roots = [d for d in danh_muc if d["capDo"] == 1]
    for r in roots:
        kids = [d for d in danh_muc if d["maDanhMucCha"] == r["maDanhMuc"]]
        total = sum(leaf_count[k["maDanhMuc"]] for k in kids)
        lines.append(f"- **{r['tenDanhMuc']}** `{r['maDanhMuc']}` — {total} SP")
        for k in kids:
            lines.append(f"  - {k['tenDanhMuc']} `{k['maDanhMuc']}` — {leaf_count[k['maDanhMuc']]}")
    return "\n".join(lines)


def write_report(summary, counts, report, new_list, missing_qc, leaf_count, danh_muc):
    L = ["# SEED_REPORT — RSMart (tự sinh bởi build_seed.py, không sửa tay)", "",
         f"Mốc khởi tạo: **{CUTOVER_STR} 00:00 giờ VN** (`{CUTOVER.isoformat().replace('+00:00', 'Z')}`). Phiên bản: `{SEED_VERSION}`.", "",
         "## Tóm tắt", "", "| Hạng mục | Giá trị |", "|---|---|"]
    L += [f"| {k} | {v} |" for k, v in summary.items()]
    L += ["", "## Số bản ghi theo collection", "", "| Collection | Bản ghi seed |", "|---|--:|"]
    L += [f"| `{k}` | {v} |" for k, v in counts.items()]
    L += ["", "## SKU trùng đã gộp (mã bị gộp → mã giữ lại)", "", "| Mã gộp | Mã giữ | Tên | Giá mã gộp | Giá mã giữ |", "|---|---|---|--:|--:|"]
    L += [f"| {a} | {b} | {clean_text(n)} | {vnd(p1)} | {vnd(p2)} |" for a, b, n, p1, p2 in report["merges"]]
    L += ["", "Quy tắc gộp: giữ tên, nhóm của mã giữ lại; **giá bán = giá cao nhất trong nhóm, giá vốn tham khảo = giá vốn cao nhất** "
          "(bảo đảm không lô nào bị bán dưới sàn biên); cờ dễ hỏng/theo dõi HSD lấy OR; lô của mã gộp chuyển sang mã giữ (giá nhập từng lô giữ nguyên).", ""]
    changed = [(c, a, b) for c, a, b in report["merge_price"] if a != b]
    if changed:
        L += ["Giá bán thay đổi do gộp: " + ", ".join(f"{c} {vnd(a)} → {vnd(b)}" for c, a, b in changed), ""]
    L += ["Các mã " + ", ".join(sorted(OWNER_CONFIRMED_MERGES, key=lambda s: int(s.split("_")[1])))
          + " là cặp gần trùng, gộp theo xác nhận của chủ cửa hàng ngày 12/11/2026.", ""]
    if report["name_enriched"]:
        L += ["Tên được bổ sung quy cách từ mã bị gộp:", ""]
        L += [f"- {a} ← {b}: **{n}**" for a, b, n in report["name_enriched"]]
        L += [""]
    L += ["## Cặp gần trùng chờ xác nhận", "", "Không còn." if not NEAR_DUPLICATES else ""]
    L += ["", "## Sản phẩm bổ sung", "", "| Mã | Tên | Nhóm | Giá bán | Giá vốn TK |", "|---|---|---|--:|--:|"]
    L += [f"| {c} | {t} | {CAT_NAME[g]} | {vnd(gb)} | {vnd(gv)} |" for c, t, g, gb, gv in new_list]
    L += ["", "## Cây nhóm hàng", "", tree_markdown(leaf_count, danh_muc), ""]
    L += [f"## Sản phẩm chưa có quy cách trong tên ({len(missing_qc)}) — cần bổ sung khi đối chiếu hàng thật", ""]
    L += [", ".join(f"{s['maSKU']} {s['tenSanPham']}" for s in missing_qc), ""]
    L += ["Ánh xạ đầy đủ mã cũ → mã mới, nhóm cũ → nhóm mới: `database/reports/sku_mapping.csv`.", ""]
    (OUT / "reports" / "SEED_REPORT.md").write_text("\n".join(L), encoding="utf-8")


def replace_block(text: str, tag: str, body: str) -> str:
    pat = re.compile(rf"(<!-- BEGIN:{tag} -->)(.*?)(<!-- END:{tag} -->)", re.S)
    if not pat.search(text):
        return text
    return pat.sub(lambda m: f"{m.group(1)}\n{body}\n{m.group(3)}", text)


def update_data_model(summary, counts, leaf_count, danh_muc):
    if not DATA_MODEL_MD.exists():
        return
    text = DATA_MODEL_MD.read_text(encoding="utf-8")
    stats = "\n".join(["| Hạng mục | Giá trị |", "|---|---|"] + [f"| {k} | {v} |" for k, v in summary.items()])
    cnt = "\n".join(["| Collection | Bản ghi seed |", "|---|--:|"] + [f"| `{k}` | {v} |" for k, v in counts.items()])
    text = replace_block(text, "SEED_STATS", stats)
    text = replace_block(text, "SEED_COUNTS", cnt)
    text = replace_block(text, "CATEGORY_TREE", tree_markdown(leaf_count, danh_muc))
    text = replace_block(text, "SCHEMA_REFERENCE", schema_def.render_markdown())
    DATA_MODEL_MD.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
