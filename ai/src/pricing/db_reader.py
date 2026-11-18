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


def load_product_facts(snapshot: Optional[RsmartSnapshot] = None) -> Dict[str, Dict]:
    """S5: thông tin mặt hàng cho tồn chậm / giờ vàng / độ co giãn: nhóm lá + cấp 1, dễ hỏng, giá, giá vốn, tồn khả dụng."""
    snap = snapshot or load_snapshot()
    stock = {t["maSKU"]: t for t in legacy_stock(snap)}
    out: Dict[str, Dict] = {}
    for p in legacy_products(snap):
        tk = stock.get(p["maSKU"], {})
        out[p["maSKU"]] = {
            "name": p["tenSanPham"],
            "leaf": p["maDanhMuc"],
            "level1": p["maDanhMucCap1"],
            "perishable": bool(p.get("deHong")),
            "active": bool(p.get("dangKinhDoanh", True)) and p.get("loaiHang", "HANG_HOA") == "HANG_HOA",
            "price": float(p.get("giaBanHienTai") or 0.0),
            "cost": float(tk.get("giaVonBinhQuan") or p.get("giaVonThamKhao") or 0.0),
            "reserved": float(tk.get("soLuongDaGiuCho") or 0.0),
        }
    return out


def stop_selling_days(snapshot: Optional[RsmartSnapshot] = None) -> int:
    """Cau_hinh.tonKho.soNgayNgungBanTruocHSD (lô ngừng bán N ngày trước HSD), mặc định 0."""
    snap = snapshot or load_snapshot()
    docs = snap.collections.get("Cau_hinh") or []
    try:
        return int(((docs[0] if docs else {}).get("tonKho") or {}).get("soNgayNgungBanTruocHSD") or 0)
    except (TypeError, ValueError):
        return 0


def golden_hour_share(snapshot: Optional[RsmartSnapshot], history, leaf_categories, start_hour: int,
                      default_share: float, min_invoice_days: int) -> Tuple[float, str]:
    """Phần lượng bán sau `start_hour` (giờ VN) của các nhóm giờ vàng trong 28 ngày hóa đơn gần nhất; chưa đủ → cấu hình."""
    from datetime import timedelta
    from rsmart_data import VN_TZ, num
    from rsmart_sales_history import _instant

    snap = snapshot or load_snapshot()
    if history is None or not history.has_real_data:
        return default_share, "CONFIGURED"
    if (history.data_end - history.store_start).days + 1 < min_invoice_days:
        return default_share, "CONFIGURED"
    leaf = {p["maSKU"] for p in legacy_products(snap) if p["maDanhMuc"] in set(leaf_categories)}
    since = history.data_end - timedelta(days=27)
    late = total = 0.0
    for h in snap.collections.get("Hoa_don") or []:
        t = _instant(h.get("thoiDiemBan"))
        if h.get("trangThai") != "HOAN_THANH" or t is None:
            continue
        local = t.astimezone(VN_TZ)
        if not (since <= local.date() <= history.data_end):
            continue
        for line in h.get("chiTiet") or []:
            if line.get("maSKU") in leaf:
                q = num(line.get("soLuongQuyDoi"))
                total += q
                late += q if local.hour >= start_hour else 0.0
    if total < 30:
        return default_share, "CONFIGURED"
    return round(late / total, 4), "MEASURED_FROM_INVOICES"
