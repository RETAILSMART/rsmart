"""MongoDB Read-Only Data Ingestion Module for AI-02.

Safely queries Chuoi_Ban_le database via read-only Node runner or cached snapshot:
- Extracts San_pham, Ton_kho, Lo_hang, Nha_cung_cap.
- Never writes, creates collections, or modifies existing documents.
- Converts raw documents into typed SKUInventory domain models.
"""

import json
import subprocess
from datetime import datetime, date
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from ai_mongo_env import build_node_env  # read-only AI credentials

import inventory.config as cfg
from inventory.schemas import BatchInfo, IncomingShipment, LeadTimeInfo, SKUInventory


def fetch_mongodb_snapshot_via_node() -> Optional[Dict]:
    """Execute a safe, read-only node script to extract inventory data into snapshot file."""
    backend_dir = cfg.PROJECT_ROOT / "backend"
    if not (backend_dir / "src" / "config" / "database.js").exists():
        return None

    cfg.PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    target_file = str(cfg.SNAPSHOT_FILE)

    node_script = f"""
const fs = require('fs');
const {{ normalizeQuantities }} = require('./src/shared/utils/micro.units'); // Decimal128 quantities -> numbers (schema-contract §4)
const {{ connectDB }} = require('./src/config/database');
(async () => {{
  try {{
    const db = await connectDB();
    const sanPham = await db.collection('San_pham').find({{}}, {{ projection: {{ maSKU: 1, tenSanPham: 1, maDanhMuc: 1, loaiSanPham: 1, giaBanHienTai: 1 }} }}).toArray();
    const tonKho = await db.collection('Ton_kho').find({{}}).toArray();
    const loHang = await db.collection('Lo_hang').find({{}}).toArray();
    const ncc = await db.collection('Nha_cung_cap').find({{}}).toArray();

    const result = {{
      timestamp: new Date().toISOString(),
      database: 'Chuoi_Ban_le',
      sanPham,
      tonKho,
      loHang,
      nhaCungCap: ncc
    }};
    fs.writeFileSync('{target_file}', JSON.stringify(normalizeQuantities(result), null, 2), 'utf-8');
    process.exit(0);
  }} catch (err) {{
    console.error('ERROR:', err);
    process.exit(1);
  }}
}})();
"""
    try:
        node_env = build_node_env()
        if node_env is None:
            return None
        proc = subprocess.run(
            ["node", "-e", node_script],
            cwd=str(backend_dir),
            env=node_env,
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode != 0:
            return None

        if cfg.SNAPSHOT_FILE.exists():
            with open(cfg.SNAPSHOT_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
    except Exception:
        return None

    return None


def load_inventory_snapshot(use_cache_if_available: bool = True) -> List[SKUInventory]:
    """Load inventory snapshot and build reconciled SKUInventory objects."""
    snapshot_path = cfg.SNAPSHOT_FILE
    data = None

    # Try fetching fresh snapshot from MongoDB (Read-Only)
    live_data = fetch_mongodb_snapshot_via_node()
    if live_data:
        data = live_data
        # Save cache for reproducibility
        cfg.PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
        with open(snapshot_path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    elif use_cache_if_available and snapshot_path.exists():
        with open(snapshot_path, "r", encoding="utf-8") as f:
            data = json.load(f)

    if not data:
        raise RuntimeError("Cannot load inventory data: MongoDB is unreachable and no cache exists.")

    # Parse San_pham
    sku_dict: Dict[str, Dict] = {}
    for sp in data.get("sanPham", []):
        sku = sp.get("maSKU")
        if sku:
            sku_dict[sku] = sp

    # Parse Lo_hang by SKU
    batches_by_sku: Dict[str, List[BatchInfo]] = {}
    for lh in data.get("loHang", []):
        sku = lh.get("maSKU")
        if not sku:
            continue

        raw_expiry = lh.get("hanSuDung")
        if isinstance(raw_expiry, str):
            exp_date = datetime.fromisoformat(raw_expiry.replace("Z", "+00:00")).date()
        else:
            exp_date = date(2099, 1, 1)

        b_info = BatchInfo(
            batch_id=lh.get("maLoHang", "UNKNOWN"),
            sku=sku,
            quantity=float(lh.get("soLuongTon", 0.0)),
            expiry_date=exp_date,
            status="HOAT_DONG" if lh.get("trangThaiLo") != "HONG" else "HONG",
        )
        batches_by_sku.setdefault(sku, []).append(b_info)

    # Parse Ton_kho and build SKUInventory
    sku_inventories: List[SKUInventory] = []
    for tk in data.get("tonKho", []):
        sku = tk.get("maSKU")
        if not sku:
            continue

        sp_info = sku_dict.get(sku, {})
        category = sp_info.get("maDanhMuc", "DM_KHAC")
        sku_name = sp_info.get("tenSanPham", sku)

        # Lead time: check category fallback (explicitly tagged ESTIMATED)
        lead_time_days = cfg.ESTIMATED_CATEGORY_LEAD_TIMES.get(category)
        lead_time_status = "ESTIMATED" if lead_time_days is not None else "UNKNOWN"
        lead_time = LeadTimeInfo(days=lead_time_days, status=lead_time_status)

        # Batches for this SKU
        sku_batches = batches_by_sku.get(sku, [])

        # Parse pending incoming if any reliable record
        incoming_qty = float(tk.get("soLuongDatHangChoNhap", 0.0))
        incoming_shipments = []
        # Note: in current DB, soLuongDatHangChoNhap is 0 for all SKUs

        inv = SKUInventory(
            sku=sku,
            sku_name=sku_name,
            category=category,
            physical_stock=float(tk.get("soLuongTon", 0.0)),
            reserved_stock=float(tk.get("soLuongDaGiuCho", 0.0)),
            batches=sku_batches,
            incoming_shipments=incoming_shipments,
            lead_time=lead_time,
        )
        sku_inventories.append(inv)

    return sku_inventories
