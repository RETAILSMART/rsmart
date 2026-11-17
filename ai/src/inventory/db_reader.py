"""Nạp dữ liệu tồn kho cho AI-02 từ DB rsmart — CHỈ ĐỌC (rsmart_data; sửa F-13, F-14, F-02).

- San_pham, Ton_kho, Lo_hang, NCC_San_pham, Phieu_nhap/Dat_hang_nhap (lead time đo được) qua `rsmart_data.load_snapshot`.
- Mã hàng mới (SP000201), HSD là ngày nghiệp vụ giờ VN, lead time: đo được → NCC_San_pham → nhóm hàng (catalog_facts).
- Không ghi, không tạo collection, không sửa document.
"""

from __future__ import annotations

from datetime import date
from typing import Dict, List, Optional

from catalog_facts import LeadTimeBook, pending_receipts
from rsmart_adapter import legacy_lots, legacy_products, legacy_stock
from rsmart_data import RsmartSnapshot, load_snapshot

from inventory.schemas import BatchInfo, IncomingShipment, LeadTimeInfo, SKUInventory

NO_EXPIRY = date(2099, 1, 1)


def load_inventory_snapshot(
    snapshot: Optional[RsmartSnapshot] = None,
    current_date: Optional[date] = None,
    days_since_last_sale: Optional[Dict[str, int]] = None,
) -> List[SKUInventory]:
    """Tồn kho đã đối chiếu theo SKU (Ton_kho + lô) cho mô phỏng FEFO của AI-02.

    S4: hàng chờ nhập = Dat_hang_nhap đã gửi / nhận một phần, về đúng ngày dự kiến giao (cần `current_date`);
    `days_since_last_sale` (từ hóa đơn thật — rsmart_sales_history) → cảnh báo DEAD_STOCK.
    """
    snap = snapshot or load_snapshot()
    products = {p["maSKU"]: p for p in legacy_products(snap)}
    lead_times = LeadTimeBook(snap)
    pending = pending_receipts(snap, current_date, lead_times) if current_date else {}
    idle = days_since_last_sale or {}

    batches_by_sku: Dict[str, List[BatchInfo]] = {}
    for lot in legacy_lots(snap):
        batches_by_sku.setdefault(lot["maSKU"], []).append(BatchInfo(
            batch_id=lot["maLoHang"],
            sku=lot["maSKU"],
            quantity=lot["soLuongTon"],
            expiry_date=date.fromisoformat(lot["hanSuDung"]) if lot["hanSuDung"] else NO_EXPIRY,
            status=lot["trangThaiLo"],
        ))

    out: List[SKUInventory] = []
    for tk in legacy_stock(snap):
        sku = tk["maSKU"]
        sp = products.get(sku, {})
        lt = lead_times.lead_time_for(sku)
        out.append(SKUInventory(
            sku=sku,
            sku_name=sp.get("tenSanPham", sku),
            category=sp.get("maDanhMuc", "DM_KHAC"),
            physical_stock=tk["soLuongTon"],
            reserved_stock=tk["soLuongDaGiuCho"],
            batches=batches_by_sku.get(sku, []),
            incoming_shipments=[
                IncomingShipment(quantity=r.quantity, expected_date=r.expected_date, source_tag=f"DAT_HANG_NHAP:{r.order_code}")
                for r in pending.get(sku, [])
            ],
            lead_time=LeadTimeInfo(days=lt.value, status=lt.status),
            days_since_last_sale=idle.get(sku),
        ))
    return out
