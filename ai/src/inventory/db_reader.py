"""Nạp dữ liệu tồn kho cho AI-02 từ DB rsmart — CHỈ ĐỌC (rsmart_data; sửa F-13, F-14, F-02).

- San_pham, Ton_kho, Lo_hang, NCC_San_pham, Phieu_nhap/Dat_hang_nhap (lead time đo được) qua `rsmart_data.load_snapshot`.
- Mã hàng mới (SP000201), HSD là ngày nghiệp vụ giờ VN, lead time: đo được → NCC_San_pham → nhóm hàng (catalog_facts).
- Không ghi, không tạo collection, không sửa document.
"""

from __future__ import annotations

from datetime import date
from typing import Dict, List, Optional

from catalog_facts import LeadTimeBook
from rsmart_adapter import legacy_lots, legacy_products, legacy_stock
from rsmart_data import RsmartSnapshot, load_snapshot

from inventory.schemas import BatchInfo, LeadTimeInfo, SKUInventory

NO_EXPIRY = date(2099, 1, 1)


def load_inventory_snapshot(snapshot: Optional[RsmartSnapshot] = None) -> List[SKUInventory]:
    """Tồn kho đã đối chiếu theo SKU (Ton_kho + lô) cho mô phỏng FEFO của AI-02."""
    snap = snapshot or load_snapshot()
    products = {p["maSKU"]: p for p in legacy_products(snap)}
    lead_times = LeadTimeBook(snap)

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
            # Hàng chờ nhập chưa có ngày về theo lô trong DB → chưa đưa vào mô phỏng (S4: đọc Dat_hang_nhap.ngayDuKienGiao)
            incoming_shipments=[],
            lead_time=LeadTimeInfo(days=lt.value, status=lt.status),
        ))
    return out
