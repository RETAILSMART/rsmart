"""Bộ dữ liệu huấn luyện neo theo hóa đơn THẬT của một cửa hàng tiện lợi Việt Nam (xuất từ KiotViet) — Phase 6 · S7.

Chủ dự án cung cấp 19/11/2026: file "Danh sách chi tiết hóa đơn" tháng 9/2026 của MỘT CỬA HÀNG KHÁC (không phải RSMart),
dùng để AI học dáng cầu thực tế của tạp hóa Việt Nam. File chỉ chứa 100 hóa đơn CUỐI mỗi ngày (≈ 22:00–24:00) trên
≈ 976 hóa đơn/ngày (ước từ số thứ tự mã hóa đơn) → mỗi hóa đơn trong file đại diện ≈ 10 hóa đơn thật.

Bước 1 (file này) — làm sạch + ẩn danh + quy về ngày × mặt hàng:
- Bỏ cột cá nhân (người bán, mã khách hàng) ngay khi đọc; không ghi tên người ra đâu cả (CLAUDE.md §17).
- Bỏ hóa đơn có mã lạ (không phải HD + số: hóa đơn đặt hàng / đổi trả), bỏ thuốc lá (RSMart không bán — chủ dự án chốt
  19/11), nhóm hàng không ghép được → bỏ và đếm.
- Mã hàng = "KV_" + mã KiotViet (không đụng bảng mã RSMart); nhóm cấp 1 + đơn vị theo mã RSMart (bộ đặc trưng v4 học
  theo nhóm cấp 1 + đơn vị, không theo mã hàng).
- Sản lượng ngày = sản lượng trong file × (số hóa đơn thật trong ngày / số hóa đơn trong file). Số hóa đơn thật trong
  ngày = mã hóa đơn cuối ngày − mã hóa đơn cuối ngày trước (KiotViet cấp mã tăng dần cho cả cửa hàng).
- Giá = giá đã gồm VAT (thành tiền + VAT hàng) / số lượng, trung vị theo mặt hàng.

GIỚI HẠN (ghi trong báo cáo): chỉ thấy khung cuối ngày → nhóm bán đêm (bia, mì, snack) bị phóng to; nhân hệ số làm
chuỗi ngày "gồ ghề" (bội số ≈ 10). Không tự bịa hệ số sửa lệch giờ (không có dữ liệu ban ngày).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import pandas as pd

AI_DIR = Path(__file__).resolve().parent.parent
RAW_PATH = AI_DIR / "data" / "raw" / "kiotviet" / "hoa_don_chi_tiet_2026-09.xlsx"
OUT_DIR = AI_DIR / "data" / "processed" / "kiotviet"

SKU_PREFIX = "KV_"
REAL_PROVENANCE = "KIOTVIET_THAT_NHAN_HE_SO"     # tháng 9 thật × hệ số số hóa đơn
EXTENDED_PROVENANCE = "MO_PHONG_NEO_KIOTVIET"     # phần kéo dài sinh từ mức bán thật

# Cột được đọc — cột cá nhân (Người bán, Mã khách hàng) và cột hóa đơn điện tử KHÔNG đọc.
USE_COLUMNS = ["Mã hóa đơn", "Thời gian", "Nhóm hàng", "Mã hàng", "Tên hàng", "ĐVT", "Số lượng", "Thành tiền", "VAT hàng"]
INVOICE_CODE = re.compile(r"^HD(\d+)$")

EXCLUDED_SUBGROUPS = {"thuoc la"}  # chủ dự án chốt 19/11/2026: RSMart không bán thuốc lá

# Nhóm con KiotViet (không dấu, chữ thường) → nhóm cấp 1 RSMart (Danh_muc). Kiểm ở test: mọi mã đích có trong Danh_muc.
SUBGROUP_TO_L1: Dict[str, str] = {
    "bia, nuoc co con": "DM_DO_UONG",
    "ruou": "DM_DO_UONG",
    "nuoc suoi, nuoc bu khoang, nuoc khoang": "DM_DO_UONG",
    "nuoc ngot": "DM_DO_UONG",
    "nuoc tang luc": "DM_DO_UONG",
    "nuoc tra": "DM_DO_UONG",
    "nuoc trai cay, nuoc ep trai cay": "DM_DO_UONG",
    "sua trai cay, ca phe lon": "DM_DO_UONG",
    "nuoc yen": "DM_DO_UONG",
    "ca phe cac loai": "DM_DO_UONG",
    "tra kho, tra tui loc": "DM_DO_UONG",
    "kem": "DM_BANH_KEO",  # RSMart: tráng miệng nằm trong Bánh kẹo
    "snack, banh ca, banh gau, do an vat...": "DM_BANH_KEO",
    "banh tuoi, sanwich...": "DM_BANH_KEO",
    "thach, keo, socola...": "DM_BANH_KEO",
    "banh quy, banh xop, banh bong lan...": "DM_BANH_KEO",
    "banh gao": "DM_BANH_KEO",
    "trai cay say, dac san": "DM_BANH_KEO",
    "mi tom": "DM_THUC_PHAM_KHO",
    "bun, pho, hu tieu, mien an lien": "DM_THUC_PHAM_KHO",
    "chao an lien": "DM_THUC_PHAM_KHO",
    "do hop": "DM_THUC_PHAM_KHO",
    "do kho": "DM_THUC_PHAM_KHO",
    "gao luc,yen mach, hat, thuc pham dinh duong": "DM_THUC_PHAM_KHO",
    "rong bien": "DM_THUC_PHAM_KHO",
    "bot cac loai": "DM_GIA_VI",
    "do dong lanh": "DM_THUC_PHAM_CHE_BIEN",
    "sua chua uong, sua trai cay": "DM_SUA",
    "sua tuoi": "DM_SUA",
    "sua chua an, vang sua": "DM_SUA",
    "sua cacao, lua mach": "DM_SUA",
    "sua dau nanh, sua hat cac loai": "DM_SUA",
    "sua dac": "DM_SUA",
    "sua bot pha san": "DM_SUA",
    "cham soc rang mieng": "DM_CHAM_SOC_CA_NHAN",
    "bang ve sinh, dung dich ve sinh, ta nguoi lon": "DM_CHAM_SOC_CA_NHAN",
    "dau goi": "DM_CHAM_SOC_CA_NHAN",
    "sua tam": "DM_CHAM_SOC_CA_NHAN",
    "dau xa": "DM_CHAM_SOC_CA_NHAN",
    "bot, dao cao rau": "DM_CHAM_SOC_CA_NHAN",
    "gel, sua rua mat": "DM_CHAM_SOC_CA_NHAN",
    "nuoc rua tay": "DM_CHAM_SOC_CA_NHAN",
    "do dung gia dinh": "DM_GIA_DUNG",
    "san pham su dung mot lan": "DM_GIA_DUNG",
    "giay an, giay bo tui": "DM_GIA_DUNG",
    "giay ve sinh, khan uot da nang": "DM_GIA_DUNG",
    "khan uot": "DM_CHAM_SOC_CA_NHAN",  # RSMart: Khăn ướt & Tăm bông thuộc Chăm sóc cá nhân
    "van phong pham": "DM_VAN_PHONG_PHAM",
    "bot giat, nuoc giat": "DM_HOA_PHAM",
    "nuoc rua chen": "DM_HOA_PHAM",
    "nuoc xa vai": "DM_HOA_PHAM",
    "gel, nuoc tay rua": "DM_HOA_PHAM",
    "nuoc lau san": "DM_HOA_PHAM",
    "tuong ot, tuong ca, sot mayonnaise....": "DM_GIA_VI",
    "sot, gia vi nem san": "DM_GIA_VI",
    "muoi, bot canh": "DM_GIA_VI",
    "nuoc mam, nuoc cham...": "DM_GIA_VI",
    "hat nem, bot ngot": "DM_GIA_VI",
    "dau an": "DM_GIA_VI",
    "tieu, sa te, bo, giam ...": "DM_GIA_VI",
    "duong": "DM_GIA_VI",
    "nuoc tuong, dau hao": "DM_GIA_VI",
    "dau an, gia vi, thuc pham dinh duong": "DM_ME_BE",
    "ta, bim danh cho be": "DM_ME_BE",
}
# Ngoại lệ theo tên hàng (ưu tiên hơn nhóm): trứng KiotViet xếp ở "Đồ khô", nước đá không có nhóm con.
NAME_TO_L1 = [
    (re.compile(r"^trung (ga|vit|cut)\b"), "DM_THIT_HAI_SAN"),
    (re.compile(r"^nuoc da\b"), "DM_DO_UONG"),
]

# ĐVT KiotViet (không dấu, chữ thường) → mã Don_vi_tinh RSMart. Kiểm ở test: mọi mã đích có trong Don_vi_tinh.
UNIT_MAP: Dict[str, str] = {
    "goi": "GOI", "chai": "CHAI", "lon": "LON", "cai": "CAI", "cay": "CAY", "cay le": "CAY", "loc": "LOC",
    "loc 4 chai": "LOC", "hop": "HOP", "thung": "THUNG", "ly": "LY", "to": "LY", "bich": "TUI", "tui": "TUI",
    "qua": "QUA", "hu": "HU", "thanh": "THANH", "can": "CAN", "ong": "TUYP", "tuyp": "TUYP", "day": "VI", "vi": "VI",
    "thoi": "THOI", "vien": "VIEN", "khay": "KHAY", "cuon": "CUON", "lo": "LO", "binh": "BINH", "bo": "BO_SP",
    "kg": "KG",
}
NAME_UNIT = [(re.compile(r"\b1 ?kg\b"), "KG")]  # nước đá 1 kg: ĐVT trống, bán theo kg (số lẻ 2,5)
# ĐVT trống (16 mặt hàng trong file) → đơn vị phổ biến của nhóm
DEFAULT_UNIT_BY_L1 = {"DM_BANH_KEO": "GOI"}
DEFAULT_UNIT = "CAI"


def plain(s: object) -> str:
    """Chữ thường, bỏ dấu, gộp khoảng trắng ("Đồ Khô" → "do kho")."""
    t = unicodedata.normalize("NFD", str(s or "")).replace("đ", "d").replace("Đ", "D")
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn").lower()
    return re.sub(r"\s+", " ", t).strip()


@dataclass
class CleanResult:
    lines: pd.DataFrame
    dropped: Dict[str, int] = field(default_factory=dict)
    unmapped_groups: Dict[str, int] = field(default_factory=dict)


def read_raw(path: Path = RAW_PATH) -> pd.DataFrame:
    if not path.exists():
        raise FileNotFoundError(f"Chưa có file hóa đơn KiotViet: {path.relative_to(AI_DIR.parent)}")
    return pd.read_excel(path, usecols=USE_COLUMNS)


def _l1(group: str, name: str) -> Optional[str]:
    n = plain(name)
    for rx, code in NAME_TO_L1:
        if rx.search(n):
            return code
    sub = plain(group).split(">>")[-1].strip()
    return SUBGROUP_TO_L1.get(sub)


def _unit(dvt: object, name: str, l1: Optional[str] = None) -> Optional[str]:
    u = plain(dvt) if isinstance(dvt, str) else ""
    if u:
        return UNIT_MAP.get(u)
    n = plain(name)
    for rx, code in NAME_UNIT:
        if rx.search(n):
            return code
    return DEFAULT_UNIT_BY_L1.get(l1 or "", DEFAULT_UNIT)


def clean_lines(raw: pd.DataFrame) -> CleanResult:
    """Dòng hóa đơn đã làm sạch: invoice_no, ts, date, sku, category_l1, unit_id, qty, value_vnd (gồm VAT)."""
    df = raw.copy()
    dropped: Dict[str, int] = {}
    m = df["Mã hóa đơn"].astype(str).str.extract(INVOICE_CODE)[0]
    dropped["ma_hoa_don_la"] = int(df.loc[m.isna(), "Mã hóa đơn"].nunique())
    df = df[m.notna()].assign(invoice_no=m[m.notna()].astype(np.int64))
    sub = df["Nhóm hàng"].map(lambda g: plain(g).split(">>")[-1].strip())
    excl = sub.isin(EXCLUDED_SUBGROUPS)
    dropped["thuoc_la_dong"] = int(excl.sum())
    df = df[~excl]
    df = df.assign(category_l1=[_l1(g, n) for g, n in zip(df["Nhóm hàng"], df["Tên hàng"])])
    df = df.assign(unit_id=[_unit(u, n, c) for u, n, c in zip(df["ĐVT"], df["Tên hàng"], df["category_l1"])])
    unmapped = df[df["category_l1"].isna()]["Nhóm hàng"].astype(str).value_counts().to_dict()
    dropped["khong_ghep_nhom_dong"] = int(df["category_l1"].isna().sum())
    dropped["khong_ghep_don_vi_dong"] = int((df["category_l1"].notna() & df["unit_id"].isna()).sum())
    df = df[df["category_l1"].notna() & df["unit_id"].notna()]
    qty = pd.to_numeric(df["Số lượng"], errors="coerce")
    dropped["so_luong_khong_duong"] = int((~(qty > 0)).sum())
    df = df[qty > 0]
    ts = pd.to_datetime(df["Thời gian"])  # KiotViet xuất giờ địa phương (giờ VN) — ngày nghiệp vụ = ngày của giờ VN
    value = pd.to_numeric(df["Thành tiền"], errors="coerce").fillna(0) + pd.to_numeric(df["VAT hàng"], errors="coerce").fillna(0)
    lines = pd.DataFrame({
        "invoice_no": df["invoice_no"].to_numpy(),
        "ts": ts.to_numpy(),
        "date": ts.dt.strftime("%Y-%m-%d").to_numpy(),
        "sku": (SKU_PREFIX + df["Mã hàng"].astype(str).str.strip()).to_numpy(),
        "category_l1": df["category_l1"].to_numpy(),
        "unit_id": df["unit_id"].to_numpy(),
        "qty": pd.to_numeric(df["Số lượng"]).astype(float).to_numpy(),
        "value_vnd": value.round().astype(np.int64).to_numpy(),
    })
    # Một mã hàng KiotViet có thể đổi nhóm / đơn vị giữa các dòng → lấy giá trị xuất hiện nhiều nhất
    for col in ("category_l1", "unit_id"):
        mode = lines.groupby("sku")[col].agg(lambda s: s.value_counts().index[0])
        lines[col] = lines["sku"].map(mode)
    return CleanResult(lines=lines.reset_index(drop=True), dropped=dropped, unmapped_groups=unmapped)


def daily_scale(lines: pd.DataFrame, all_invoice_nos: pd.Series, all_dates: pd.Series) -> pd.DataFrame:
    """Theo ngày: số hóa đơn trong file, số hóa đơn thật ước tính, hệ số nhân.

    Số hóa đơn thật ngày d = mã cuối ngày d − mã cuối ngày d−1 (dùng mọi hóa đơn HD+số của file, kể cả hóa đơn chỉ có
    thuốc lá). Ngày đầu tiên không có ngày trước → trung vị các ngày còn lại.
    """
    inv = pd.DataFrame({"no": all_invoice_nos.to_numpy(), "date": all_dates.to_numpy()}).drop_duplicates("no")
    g = inv.groupby("date").agg(sample_invoices=("no", "size"), last_no=("no", "max")).sort_index()
    g["est_invoices"] = g["last_no"].diff()
    med = float(g["est_invoices"].median())
    g["est_invoices"] = g["est_invoices"].fillna(med)
    g["scale"] = (g["est_invoices"] / g["sample_invoices"]).clip(lower=1.0)
    return g.drop(columns="last_no")


def daily_sales(lines: pd.DataFrame, scale: pd.DataFrame) -> pd.DataFrame:
    """Ngày × mặt hàng (đủ mọi ngày của file, 0 khi không bán trong mẫu): sales_units = SL trong file × hệ số ngày."""
    agg = lines.groupby(["date", "sku"], as_index=False)["qty"].sum()
    agg["sales_units"] = (agg["qty"] * agg["date"].map(scale["scale"])).round(2)
    skus = sorted(lines["sku"].unique())
    full = pd.MultiIndex.from_product([sorted(scale.index), skus], names=["date", "sku"]).to_frame(index=False)
    out = full.merge(agg[["date", "sku", "sales_units"]], on=["date", "sku"], how="left").fillna({"sales_units": 0.0})
    meta = sku_meta(lines)
    return out.merge(meta, on="sku", how="left")


def sku_meta(lines: pd.DataFrame) -> pd.DataFrame:
    """Nhóm cấp 1, đơn vị, giá (gồm VAT, trung vị theo dòng, làm tròn 100đ) của từng mặt hàng."""
    unit_price = lines["value_vnd"] / lines["qty"]
    price = unit_price.groupby(lines["sku"]).median()
    meta = lines.drop_duplicates("sku").set_index("sku")[["category_l1", "unit_id"]]
    meta["price_vnd"] = (np.round(price.reindex(meta.index) / 100) * 100).clip(lower=100).astype(int)
    return meta.reset_index()


def load_clean(path: Path = RAW_PATH) -> Dict[str, object]:
    """Đọc + làm sạch + hệ số ngày + bảng ngày × mặt hàng (trả mọi thứ để báo cáo / test dùng)."""
    raw = read_raw(path)
    codes = raw["Mã hóa đơn"].astype(str).str.extract(INVOICE_CODE)[0]
    ok = codes.notna()
    all_dates = pd.to_datetime(raw.loc[ok, "Thời gian"]).dt.strftime("%Y-%m-%d")
    cleaned = clean_lines(raw)
    scale = daily_scale(cleaned.lines, codes[ok].astype(np.int64), all_dates)
    daily = daily_sales(cleaned.lines, scale)
    return {"raw_rows": len(raw), "clean": cleaned, "scale": scale, "daily": daily}
