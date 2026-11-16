"""Nạp khuyến mại & danh mục hàng cho AI-05 từ DB rsmart — CHỈ ĐỌC (rsmart_data; sửa F-13, F-14).

- Khuyen_mai (schema có cấu trúc) → dạng engine qua rsmart_adapter: hiệu lực là ngày nghiệp vụ giờ VN (KM "từ 15/01"
  lưu 2025-01-14T17:00Z → đọc đúng 15/01), KM theo nhóm đã bung ra nhóm lá (gồm nhóm con, trừ nhóm loại trừ).
- San_pham + Don_vi_tinh: mã hàng mới, cờ số lẻ theo đơn vị tính.
- Đề xuất AI-03 (CSV báo cáo) để dựng kịch bản xả hàng giả định (Nhóm B).
- Không ghi, không tạo collection, không sửa document. Chỉ dùng find() (rsmart_data).
"""

from __future__ import annotations

import csv
from datetime import date
from typing import Dict, List, Optional, Tuple

from rsmart_adapter import legacy_products, legacy_promotions, legacy_units
from rsmart_data import RsmartSnapshot, load_snapshot

import promotion_analytics.config as cfg


def load_ai03_recommendations() -> List[Dict]:
    """Đề xuất giảm giá cận hạn của AI-03 (CSV báo cáo gần nhất), rỗng nếu chưa chạy AI-03."""
    if not cfg.AI03_SNAPSHOT_FILE.exists():
        return []
    try:
        with open(cfg.AI03_SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            return list(csv.DictReader(f))
    except Exception:
        return []


def parse_date(date_str: Optional[str]) -> Optional[date]:
    """'YYYY-MM-DD' (ngày nghiệp vụ) hoặc ISO → date. Chuỗi ISO có giờ được đổi sang giờ VN, không cắt [:10]."""
    if not date_str:
        return None
    from rsmart_data import parse_local_date

    try:
        return parse_local_date(str(date_str))
    except Exception:
        return None


def get_promotion_catalog_data(
    snapshot: Optional[RsmartSnapshot] = None,
) -> Tuple[List[Dict], Dict[str, Dict], Dict[str, List[str]], List[Dict]]:
    """Trả (khuyến mại, sản phẩm theo mã, mã nhóm lá → SKU, đề xuất AI-03)."""
    snap = snapshot or load_snapshot()
    units = {u["maDonVi"]: u for u in legacy_units(snap)}
    products_map: Dict[str, Dict] = {}
    category_to_skus_map: Dict[str, List[str]] = {}
    for p in legacy_products(snap):
        u = units.get(p["maDonVi"], {})
        p["choPhepSoLe"] = bool(u.get("choPhepSoLe", p["maDonVi"] in cfg.DECIMAL_UOM_CODES))
        p["tenDonVi"] = u.get("tenDonVi", p["maDonVi"])
        products_map[p["maSKU"]] = p
        category_to_skus_map.setdefault(p["maDanhMuc"], []).append(p["maSKU"])
    return legacy_promotions(snap), products_map, category_to_skus_map, load_ai03_recommendations()
