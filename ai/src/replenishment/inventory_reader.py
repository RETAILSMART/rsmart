"""Read-only inventory and product ingestion module for AI-04."""

import json
from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

import replenishment.config as cfg
from replenishment.schemas import (
    BatchStock,
    IncomingOrder,
    SKUReplenishmentContext,
    SupplierCandidate,
)
from replenishment.supplier_selector import parse_date_safely, select_candidate_supplier


def load_raw_replenishment_data(
    use_cache_if_available: bool = True,
) -> Dict:
    """Load raw inventory snapshot data in READ-ONLY mode."""
    if cfg.SNAPSHOT_FILE.exists() and use_cache_if_available:
        with open(cfg.SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            if data.get("nhaCungCap"):
                return data

    # If snapshot does not exist or lacks nhaCungCap, attempt safe node reader
    import sys
    if str(cfg.SRC_DIR) not in sys.path:
        sys.path.insert(0, str(cfg.SRC_DIR))
    from inventory.db_reader import fetch_mongodb_snapshot_via_node
    live_data = fetch_mongodb_snapshot_via_node()
    if live_data:
        cfg.PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
        with open(cfg.SNAPSHOT_FILE, "w", encoding="utf-8") as f:
            json.dump(live_data, f, ensure_ascii=False, indent=2)
        return live_data

    # Fallback to existing snapshot even if nhaCungCap missing
    if cfg.SNAPSHOT_FILE.exists():
        with open(cfg.SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            return json.load(f)

    raise RuntimeError("Không thể tải dữ liệu: MongoDB không phản hồi và không có tệp đệm snapshot.")


def build_replenishment_contexts(
    raw_data: Optional[Dict] = None,
    evaluation_date: Optional[date] = None,
) -> Tuple[List[SKUReplenishmentContext], List[str]]:
    """Build typed SKUReplenishmentContext objects for all SKUs.

    Returns:
        (contexts, reconciliation_errors)
    """
    data = raw_data or load_raw_replenishment_data()
    eval_date = evaluation_date or date.today()

    san_pham_list = data.get("sanPham", [])
    ton_kho_list = data.get("tonKho", [])
    lo_hang_list = data.get("loHang", [])
    ncc_list = data.get("nhaCungCap", [])

    # Maps
    sku_sp_map: Dict[str, Dict] = {sp["maSKU"]: sp for sp in san_pham_list if "maSKU" in sp}
    ncc_map: Dict[str, Dict] = {ncc["maNhaCungCap"]: ncc for ncc in ncc_list if "maNhaCungCap" in ncc}

    # Group raw batches by SKU
    raw_batches_by_sku: Dict[str, List[Dict]] = {}
    for lh in lo_hang_list:
        sku = lh.get("maSKU")
        if sku:
            raw_batches_by_sku.setdefault(sku, []).append(lh)

    contexts: List[SKUReplenishmentContext] = []
    errors: List[str] = []

    for tk in ton_kho_list:
        sku = tk.get("maSKU")
        if not sku:
            continue

        sp_info = sku_sp_map.get(sku, {})
        category = sp_info.get("maDanhMuc", "DM_KHAC")
        sku_name = sp_info.get("tenSanPham", sku)
        unit = sp_info.get("maDonVi", "CAI")

        physical_stock = float(tk.get("soLuongTon", 0.0) or 0.0)
        reserved_stock = float(tk.get("soLuongDaGiuCho", 0.0) or 0.0)

        # Raw batches for this SKU
        sku_raw_batches = raw_batches_by_sku.get(sku, [])

        # Reconciliation check
        batch_sum = sum(float(b.get("soLuongTon", 0.0) or 0.0) for b in sku_raw_batches)
        if physical_stock < 0 or batch_sum < 0:
            errors.append(f"SKU {sku}: Tồn kho âm bất thường (Ton_kho={physical_stock}, Lo_hang={batch_sum}).")
        elif abs(physical_stock - batch_sum) > 0.01:
            errors.append(f"SKU {sku}: Lệch tồn kho giữa Ton_kho ({physical_stock}) và tổng Lo_hang ({batch_sum}).")

        # Parse typed batches
        typed_batches: List[BatchStock] = []
        for b in sku_raw_batches:
            raw_exp = b.get("hanSuDung")
            exp_date = parse_date_safely(raw_exp) or date(2099, 1, 1)
            b_stock = BatchStock(
                batch_id=b.get("maLoHang", "UNKNOWN"),
                sku=sku,
                quantity=float(b.get("soLuongTon", 0.0) or 0.0),
                expiry_date=exp_date,
                status="HOAT_DONG" if b.get("trangThaiLo") != "HONG" else "HONG",
                unit_cost=float(b.get("giaNhapMoiDonVi", 0.0) or sp_info.get("giaVonThamKhao", 0.0) or 0.0),
            )
            typed_batches.append(b_stock)

        # Supplier candidate resolution
        supplier = select_candidate_supplier(sku, sku_raw_batches, ncc_map)

        # Lead time (category fallback, explicitly tagged ESTIMATED)
        lead_time = cfg.ESTIMATED_CATEGORY_LEAD_TIMES.get(category, cfg.DEFAULT_ESTIMATED_LEAD_TIME)
        lead_time_status = cfg.LEAD_TIME_STATUS_ESTIMATED

        # Shelf life days
        shelf_life = cfg.ESTIMATED_SHELF_LIFE_DAYS.get(category, cfg.DEFAULT_SHELF_LIFE_DAYS)

        # Costs and prices
        unit_cost = float(sp_info.get("giaVonThamKhao", 0.0) or 0.0)
        if not unit_cost and typed_batches:
            unit_cost = typed_batches[0].unit_cost
        selling_price = float(sp_info.get("giaBanHienTai", 0.0) or sp_info.get("giaNiemYet", 0.0) or 0.0)

        # Incoming orders (currently 0 in DB)
        incoming_orders: List[IncomingOrder] = []
        incoming_qty = float(tk.get("soLuongDatHangChoNhap", 0.0) or 0.0)
        if incoming_qty > 0:
            # If DB records pending orders without date, default to expected arrival date
            incoming_orders.append(IncomingOrder(
                order_id=f"INC_{sku}",
                sku=sku,
                quantity=incoming_qty,
                expected_delivery_date=eval_date,
                is_confirmed=True,
            ))

        ctx = SKUReplenishmentContext(
            sku=sku,
            sku_name=sku_name,
            category=category,
            unit=unit,
            current_physical_stock=physical_stock,
            reserved_stock=reserved_stock,
            batches=typed_batches,
            incoming_orders=incoming_orders,
            supplier=supplier,
            unit_cost=unit_cost,
            selling_price=selling_price,
            lead_time_days=lead_time,
            lead_time_status=lead_time_status,
            shelf_life_days=shelf_life,
            pack_size=1,
            moq=0.0,
        )
        contexts.append(ctx)

    return contexts, errors
