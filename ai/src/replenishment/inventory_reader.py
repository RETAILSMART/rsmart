"""Nạp tồn kho, lô, NCC cho AI-04 từ DB rsmart — CHỈ ĐỌC (rsmart_data; sửa F-02, F-13, F-14).

- HSD còn lại khi nhận & lead time: catalog_facts (đo được từ lô / phiếu nhập → NCC_San_pham → nhóm hàng).
- Nhóm hàng: mã lá thật + nhóm cấp 1 (tồn an toàn theo nhóm cấp 1 trong category_config).
- S4 (F-09): NCC = NCC chính trong NCC_San_pham (còn hợp tác) → NCC của lô nhập gần nhất; MOQ (đơn vị cơ bản), quy cách
  (quyCachDongGoi, hoặc hệ số đơn vị nhập khi > 1), lịch giao (lichGiao) lấy từ NCC_San_pham của NCC đó.
- S4: hàng chờ nhập = dòng Dat_hang_nhap đã gửi / nhận một phần, về đúng ngày dự kiến giao (catalog_facts.pending_receipts);
  đơn trễ hạn coi như về hôm nay. Ton_kho còn hàng chờ nhập mà không có đơn → coi như về hôm nay (như trước).
"""

from __future__ import annotations

from datetime import date
from typing import Dict, List, Optional, Tuple

import category_config as cc
from catalog_facts import LeadTimeBook, pending_receipts, shelf_life_table
from rsmart_adapter import legacy_snapshot
from rsmart_data import RsmartSnapshot, load_snapshot, num
from replenishment.schemas import BatchStock, IncomingOrder, SKUReplenishmentContext, SupplierCandidate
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
    pending = pending_receipts(snap, eval_date, lead_times)
    terms = {(r["maNhaCungCap"], r["maSKU"]): r for r in snap.coll("NCC_San_pham")}
    main_supplier = {r["maSKU"]: r["maNhaCungCap"] for r in snap.coll("NCC_San_pham") if r.get("laNhaCungCapChinh")}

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

        supplier = _main_supplier(main_supplier.get(sku), ncc_map) or select_candidate_supplier(sku, sku_raw_batches, ncc_map)
        term = terms.get((supplier.supplier_id, sku)) if supplier else None
        pack_size, pack_source, moq, moq_source, unit_factor = _purchase_terms(term)
        lt = lead_times.lead_time_for(sku, supplier.supplier_id if supplier else None)
        sl = shelf[sku] if sku in shelf else None

        unit_cost = float(sp_info.get("giaVonThamKhao") or 0.0)
        if not unit_cost and typed_batches:
            unit_cost = typed_batches[0].unit_cost
        selling_price = float(sp_info.get("giaBanHienTai") or 0.0)

        incoming_orders: List[IncomingOrder] = [
            IncomingOrder(order_id=r.order_code, sku=sku, quantity=r.quantity, expected_delivery_date=r.expected_date)
            for r in pending.get(sku, [])
        ]
        if not incoming_orders and tk["soLuongDatHangChoNhap"] > 0:
            # Ton_kho ghi hàng chờ nhập nhưng không tìm thấy đơn đã gửi → coi như về đúng ngày đánh giá (thận trọng)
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
            pack_size=pack_size,
            moq=moq,
            pack_source=pack_source,
            moq_source=moq_source,
            delivery_weekdays=list(term.get("lichGiao") or []) if term else None,
            purchase_unit=term.get("maDonViNhap") if term else None,
            purchase_unit_factor=unit_factor,
        ))
    return contexts, errors


def _main_supplier(ncc_id: Optional[str], ncc_map: Dict[str, Dict]) -> Optional[SupplierCandidate]:
    """NCC chính của mặt hàng (NCC_San_pham.laNhaCungCapChinh) nếu còn hợp tác."""
    info = ncc_map.get(ncc_id) if ncc_id else None
    if not info or info.get("dangKinhDoanh") is False:
        return None
    return SupplierCandidate(
        supplier_id=ncc_id,
        supplier_name=info.get("tenNhaCungCap", ncc_id),
        address=info.get("diaChi", ""),
        email=info.get("email", ""),
        phone=info.get("soDienThoai", ""),
        is_active=True,
        verification_level=info.get("mucDoXacMinh", "CHUA_XAC_MINH"),
        selection_reason="Nhà cung cấp chính của mặt hàng (Đối tác › điều kiện mua).",
    )


def _purchase_terms(term: Optional[Dict]) -> Tuple[int, str, float, str, float]:
    """(quy cách, nguồn, MOQ, nguồn, hệ số đơn vị nhập) từ NCC_San_pham — đơn vị cơ bản."""
    if not term:
        return 1, "CHUA_BIET", 0.0, "CHUA_BIET", 1.0
    factor = num(term.get("heSoQuyDoi")) or 1.0
    pack_raw = num(term.get("quyCachDongGoi")) if term.get("quyCachDongGoi") is not None else 0.0
    if pack_raw > 0:
        pack, pack_src = max(1, int(round(pack_raw))), "NCC_SAN_PHAM"
    elif factor > 1:
        pack, pack_src = max(1, int(round(factor))), "DON_VI_NHAP"
    else:
        pack, pack_src = 1, "CHUA_BIET"
    if term.get("moq") is not None:
        moq, moq_src = max(0.0, num(term.get("moq"))), "NCC_SAN_PHAM"
    else:
        moq, moq_src = 0.0, "CHUA_BIET"
    return pack, pack_src, moq, moq_src, factor
