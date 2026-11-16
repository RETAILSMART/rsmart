"""Nạp lô, giá và khuyến mại cho AI-03 từ DB rsmart — CHỈ ĐỌC (rsmart_data; sửa F-13, F-14).

HSD của lô là ngày nghiệp vụ giờ VN ('YYYY-MM-DD'), không cắt chuỗi UTC. Giá bán = San_pham.giaBan; giá vốn ưu tiên giá
nhập thực của lô, rồi giá vốn tham khảo của sản phẩm. Khuyến mại theo nhóm đã bung ra nhóm lá (rsmart_adapter).
"""

from __future__ import annotations

from datetime import date
from typing import Dict, List, Optional, Tuple

from rsmart_adapter import legacy_lots, legacy_products, legacy_promotions, legacy_stock
from rsmart_data import RsmartSnapshot, load_snapshot

from pricing.schemas import NearExpiryBatch

NO_EXPIRY = date(2099, 1, 1)


def load_pricing_data(
    snapshot: Optional[RsmartSnapshot] = None,
) -> Tuple[List[NearExpiryBatch], List[Dict], Dict[str, float]]:
    """Trả (lô, khuyến mại dạng engine, tồn giữ chỗ theo SKU)."""
    snap = snapshot or load_snapshot()
    products = {p["maSKU"]: p for p in legacy_products(snap)}
    reserved = {t["maSKU"]: t["soLuongDaGiuCho"] for t in legacy_stock(snap)}

    batches: List[NearExpiryBatch] = []
    for lot in legacy_lots(snap):
        sp = products.get(lot["maSKU"], {})
        batches.append(NearExpiryBatch(
            batch_id=lot["maLoHang"],
            sku=lot["maSKU"],
            sku_name=sp.get("tenSanPham", lot["maSKU"]),
            category=sp.get("maDanhMuc", "DM_KHAC"),
            expiry_date=date.fromisoformat(lot["hanSuDung"]) if lot["hanSuDung"] else NO_EXPIRY,
            days_until_expiry=0,  # tính theo ngày đánh giá trong engine
            quantity=lot["soLuongTon"],
            unit_cost=float(lot.get("giaNhapMoiDonVi") or sp.get("giaVonThamKhao") or 0.0),
            original_price=float(sp.get("giaBanHienTai") or 0.0),
            status=lot["trangThaiLo"],
            is_active_product=bool(sp.get("dangKinhDoanh", True)),
            reserved_quantity=reserved.get(lot["maSKU"], 0.0),
        ))
    return batches, legacy_promotions(snap), reserved
