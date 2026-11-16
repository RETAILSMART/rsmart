"""Nạp tồn kho, lô, NCC cho AI-04 từ DB rsmart — CHỈ ĐỌC (rsmart_data; sửa F-02, F-13, F-14).

- HSD còn lại khi nhận & lead time: catalog_facts (đo được từ lô / phiếu nhập → NCC_San_pham → nhóm hàng).
- Nhóm hàng: mã lá thật + nhóm cấp 1 (tồn an toàn theo nhóm cấp 1 trong category_config).
- MOQ / quy cách: chưa dùng NCC_San_pham ở S1 (F-09, sprint S4) → pack_size = 1, moq = 0 như trước.
"""

from __future__ import annotations

from datetime import date
from typing import Dict, List, Optional, Tuple

import category_config as cc
from catalog_facts import LeadTimeBook, shelf_life_table
from rsmart_adapter import legacy_snapshot
from rsmart_data import RsmartSnapshot, load_snapshot
from replenishment.schemas import BatchStock, IncomingOrder, SKUReplenishmentContext
from replenishment.supplier_selector import parse_date_safely, select_candidate_supplier

NO_SHELF_LIFE_DAYS = 3650  # hàng không theo dõi HSD: không có chốt chặn hạn dùng


def load_raw_replenishment_data(snapshot: Optional[RsmartSnapshot] = None) -> Dict:
    """Dữ liệu dạng engine (sanPham/tonKho/loHang/nhaCungCap) kèm snapshot gốc để tính HSD & lead time."""
    snap = snapshot or load_snapshot()
    data = legacy_snapshot(snap)
    data["_snapshot"] = snap
    return data


def build_replenishment_contexts(
    raw_data: Optional[Dict] = None,
    evaluation_date: Optional[date] = None,
) -> Tuple[List[SKUReplenishmentContext], List[str]]:
    """Ngữ cảnh nhập hàng cho từng SKU. Trả (contexts, lỗi đối chiếu kho)."""
    data = raw_data or load_raw_replenishment_data()
    snap: RsmartSnapshot = data["_snapshot"]
    eval_date = evaluation_date or date.today()
    shelf = shelf_life_table(snap)
    lead_times = LeadTimeBook(snap)

    sku_sp_map: Dict[str, Dict] = {sp["maSKU"]: sp for sp in data["sanPham"]}
    ncc_map: Dict[str, Dict] = {n["maNhaCungCap"]: n for n in data["nhaCungCap"]}
    raw_batches_by_sku: Dict[str, List[Dict]] = {}
    for lot in data["loHang"]:
        raw_batches_by_sku.setdefault(lot["maSKU"], []).append(lot)

    contexts: List[SKUReplenishmentContext] = []
    errors: List[str] = []
    for tk in data["tonKho"]:
        sku = tk["maSKU"]
        sp_info = sku_sp_map.get(sku, {})
        physical_stock = tk["soLuongTon"]
        reserved_stock = tk["soLuongDaGiuCho"]
        sku_raw_batches = raw_batches_by_sku.get(sku, [])

        batch_sum = sum(b["soLuongTon"] for b in sku_raw_batches)
        if physical_stock < 0 or batch_sum < 0:
            errors.append(f"SKU {sku}: Tồn kho âm bất thường (Ton_kho={physical_stock}, Lo_hang={batch_sum}).")
        elif abs(physical_stock - batch_sum) > 0.01:
            errors.append(f"SKU {sku}: Lệch tồn kho giữa Ton_kho ({physical_stock}) và tổng Lo_hang ({batch_sum}).")

        typed_batches = [
            BatchStock(
                batch_id=b["maLoHang"],
                sku=sku,
                quantity=b["soLuongTon"],
                expiry_date=parse_date_safely(b["hanSuDung"]) or date(2099, 1, 1),
                status=b["trangThaiLo"],
                unit_cost=float(b.get("giaNhapMoiDonVi") or sp_info.get("giaVonThamKhao") or 0.0),
            )
            for b in sku_raw_batches
        ]

        supplier = select_candidate_supplier(sku, sku_raw_batches, ncc_map)
        lt = lead_times.lead_time_for(sku, supplier.supplier_id if supplier else None)
        sl = shelf[sku] if sku in shelf else None

        unit_cost = float(sp_info.get("giaVonThamKhao") or 0.0)
        if not unit_cost and typed_batches:
            unit_cost = typed_batches[0].unit_cost
        selling_price = float(sp_info.get("giaBanHienTai") or 0.0)

        incoming_orders: List[IncomingOrder] = []
        if tk["soLuongDatHangChoNhap"] > 0:
            # Chưa có ngày về theo từng đơn ở S1 → coi như về đúng ngày đánh giá (đọc Dat_hang_nhap ở S4)
            incoming_orders.append(IncomingOrder(
                order_id=f"INC_{sku}",
                sku=sku,
                quantity=tk["soLuongDatHangChoNhap"],
                expected_delivery_date=eval_date,
                is_confirmed=True,
            ))

        contexts.append(SKUReplenishmentContext(
            sku=sku,
            sku_name=sp_info.get("tenSanPham", sku),
            category=sp_info.get("maDanhMuc", "DM_KHAC"),
            category_level1=sp_info.get("maDanhMucCap1"),
            unit=sp_info.get("maDonVi", "CAI"),
            current_physical_stock=physical_stock,
            reserved_stock=reserved_stock,
            batches=typed_batches,
            incoming_orders=incoming_orders,
            supplier=supplier,
            unit_cost=unit_cost,
            selling_price=selling_price,
            lead_time_days=max(0, int(round(lt.value if lt.value is not None else cc.DEFAULT_LEAD_TIME_DAYS))),
            lead_time_status=lt.status,
            shelf_life_days=int(round(sl.value)) if sl and sl.value is not None else NO_SHELF_LIFE_DAYS,
            shelf_life_status=sl.status if sl else "NOT_TRACKED",
            pack_size=1,
            moq=0.0,
        ))
    return contexts, errors
