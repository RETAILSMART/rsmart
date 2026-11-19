"""Dữ liệu huấn luyện AI-01 theo MÃ HÀNG MỚI của DB rsmart (sửa F-03 cùng với bảng mã lưu trong model).

Nguồn lịch sử bán vẫn là bộ mô phỏng `sku_daily_sales.csv` (synthetic_mini_store_v2, mã cũ SP_201 — F-01 chưa có hóa đơn
thật). Hàm này đổi sang mã của rsmart qua `San_pham.maSKUCu`:
- 691 mã cũ → 673 mã mới: 18 cặp hàng trùng đã được seed gộp → cộng sản lượng theo ngày (giá: trung bình; KM: có nếu
  một trong hai có).
- Nhóm hàng = nhóm lá thật của Danh_muc, đơn vị = maDonVi của rsmart (không còn mã nhóm của hệ thống cũ — F-02).
- 23 mặt hàng rsmart chưa từng có lịch sử bán → không có trong dữ liệu → cold-start (AI-01 báo, không đoán).
Phase 6 · S2: có hóa đơn thật trong DB → `load_sales_frame` dùng lịch sử dựng từ `Hoa_don` (rsmart_sales_history), cùng
định dạng cột; không bao giờ ghép với lịch sử mô phỏng (hai nguồn khác thời gian — luật F-04 cấm dời ngày).
"""

from __future__ import annotations

from datetime import date
from typing import Any, Dict, Optional, Tuple

import pandas as pd

from retailsmart_forecast_config import DATA_CSV_PATH
from rsmart_adapter import category_tree
from rsmart_data import RsmartSnapshot, load_snapshot
from rsmart_sales_history import REAL_PROVENANCE, WARM_START_PROVENANCE, SalesHistory, build_sales_history

COLUMNS = [
    "date", "sku", "category_id", "unit_id", "sales_units", "price_vnd", "is_weekend", "is_holiday",
    "temperature", "rainfall", "on_promotion", "data_provenance", "category_l1",
]


def sku_maps(snap: RsmartSnapshot) -> Tuple[Dict[str, str], Dict[str, Dict[str, str]]]:
    """(mã cũ → mã mới, mã mới → {category_id, unit_id})."""
    old_to_new: Dict[str, str] = {}
    meta: Dict[str, Dict[str, str]] = {}
    for p in snap.coll("San_pham"):
        meta[p["maSKU"]] = {"category_id": p["maDanhMuc"], "unit_id": p["maDonVi"]}
        for old in p.get("maSKUCu") or []:
            old_to_new[old] = p["maSKU"]
    return old_to_new, meta


def load_training_frame(
    data_path=DATA_CSV_PATH,
    snapshot: Optional[RsmartSnapshot] = None,
    raw_df: Optional[pd.DataFrame] = None,
) -> pd.DataFrame:
    """Lịch sử bán theo ngày × mã hàng rsmart (một dòng / ngày / SKU), cột giống file gốc."""
    snap = snapshot or load_snapshot()
    raw = raw_df if raw_df is not None else pd.read_csv(data_path)
    old_to_new, meta = sku_maps(snap)
    df = raw.copy()
    df["sku"] = df["sku"].map(old_to_new)
    df = df[df["sku"].notna()]
    grouped = df.groupby(["date", "sku"], sort=True).agg(
        sales_units=("sales_units", "sum"),
        price_vnd=("price_vnd", "mean"),
        is_weekend=("is_weekend", "first"),
        is_holiday=("is_holiday", "first"),
        temperature=("temperature", "first"),
        rainfall=("rainfall", "first"),
        on_promotion=("on_promotion", "max"),
        data_provenance=("data_provenance", "first"),
    ).reset_index()
    grouped["price_vnd"] = grouped["price_vnd"].round().astype(int)
    grouped["category_id"] = grouped["sku"].map(lambda s: meta[s]["category_id"])
    grouped["unit_id"] = grouped["sku"].map(lambda s: meta[s]["unit_id"])
    tree = category_tree(snap)
    grouped["category_l1"] = grouped["category_id"].map(lambda c: tree.level1(c) or c)  # đặc trưng nhóm cấp 1 (v4)
    return grouped[COLUMNS]


def products_without_history(snap: RsmartSnapshot, frame: pd.DataFrame) -> list:
    """Mã hàng đang kinh doanh, quản lý tồn kho nhưng chưa có dòng lịch sử nào (cold-start)."""
    seen = set(frame["sku"].unique())
    return sorted(
        p["maSKU"]
        for p in snap.coll("San_pham")
        if p.get("dangKinhDoanh", True) and p.get("loaiHang", "HANG_HOA") == "HANG_HOA" and p["maSKU"] not in seen
    )


def load_sales_frame(
    snapshot: Optional[RsmartSnapshot] = None,
    data_path=DATA_CSV_PATH,
    as_of: Optional[date] = None,
) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    """Lịch sử bán cho AI-01: HÓA ĐƠN THẬT nếu DB đã có hóa đơn, ngược lại bộ mô phỏng (đến khi POS bán thật).

    Trả (frame, {"source": "RSMART_HOA_DON" | "SYNTHETIC", "history": SalesHistory | None}). Với hóa đơn thật, frame chỉ
    gồm mặt hàng đủ 28 ngày lịch sử, ngày bị kiểm duyệt (hết hàng ≥ 2 giờ) có sales_units = NaN.
    """
    snap = snapshot or load_snapshot()
    history: SalesHistory = build_sales_history(snap, as_of=as_of)
    # S8 (chủ dự án chốt 19/11/2026): dữ liệu cửa hàng thật có < 28 ngày hóa đơn → lịch sử KHỞI ĐỘNG (mô phỏng gần đây
    # trước ngày mở bán + hóa đơn thật); đủ 28 ngày → chỉ hóa đơn thật như S2
    from rsmart_warmstart import build_ai_history
    ai_history = build_ai_history(snap, as_of=as_of, real=history)
    if ai_history.warm_start:
        return ai_history.forecast_frame(), {"source": WARM_START_PROVENANCE, "history": ai_history}
    if history.has_real_data:
        return history.forecast_frame(), {"source": REAL_PROVENANCE, "history": history}
    return load_training_frame(data_path, snapshot=snap), {"source": "SYNTHETIC", "history": None}
