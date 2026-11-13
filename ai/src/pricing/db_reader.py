"""Read-only database reader for AI-03 Near-Expiry Discount System."""

import json
import subprocess
from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

from ai_mongo_env import build_node_env  # read-only AI credentials

import pricing.config as cfg
from pricing.schemas import NearExpiryBatch


PROMOTIONS_SNAPSHOT_FILE = cfg.PROCESSED_DATA_DIR / "promotions_snapshot.json"


def fetch_mongodb_data_via_node() -> Optional[Dict]:
    """Execute safe read-only node script to extract products, batches, and promotions."""
    backend_dir = cfg.PROJECT_ROOT / "backend"
    if not (backend_dir / "src" / "config" / "database.js").exists():
        return None

    cfg.PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    target_inv = str(cfg.SNAPSHOT_FILE)
    target_promos = str(PROMOTIONS_SNAPSHOT_FILE)

    node_script = f"""
const fs = require('fs');
const {{ normalizeQuantities }} = require('./src/shared/utils/micro.units'); // Decimal128 quantities -> numbers (schema-contract §4)
const {{ connectDB }} = require('./src/config/database');
(async () => {{
  try {{
    const db = await connectDB();
    const sanPham = await db.collection('San_pham').find({{}}).toArray();
    const tonKho = await db.collection('Ton_kho').find({{}}).toArray();
    const loHang = await db.collection('Lo_hang').find({{}}).toArray();
    const khuyenMai = await db.collection('Khuyen_mai').find({{}}).toArray();

    const invResult = {{
      timestamp: new Date().toISOString(),
      database: 'Chuoi_Ban_le',
      sanPham,
      tonKho,
      loHang
    }};
    fs.writeFileSync('{target_inv}', JSON.stringify(normalizeQuantities(invResult), null, 2), 'utf-8');
    fs.writeFileSync('{target_promos}', JSON.stringify(normalizeQuantities(khuyenMai), null, 2), 'utf-8');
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

        inv_data = None
        promo_data = []

        if cfg.SNAPSHOT_FILE.exists():
            with open(cfg.SNAPSHOT_FILE, "r", encoding="utf-8") as f:
                inv_data = json.load(f)
        if PROMOTIONS_SNAPSHOT_FILE.exists():
            with open(PROMOTIONS_SNAPSHOT_FILE, "r", encoding="utf-8") as f:
                promo_data = json.load(f)

        if inv_data:
            inv_data["khuyenMai"] = promo_data
            return inv_data
    except Exception:
        return None

    return None


def load_pricing_data(
    use_cache_if_available: bool = True
) -> Tuple[List[NearExpiryBatch], List[Dict], Dict[str, float]]:
    """Load products, batches, and promotions into domain objects.

    Returns:
        (batches, promotions_data, reserved_stock_by_sku)
    """
    data = None

    # Try live MongoDB extraction (Read-Only)
    live_data = fetch_mongodb_data_via_node()
    if live_data:
        data = live_data
    elif use_cache_if_available and cfg.SNAPSHOT_FILE.exists():
        with open(cfg.SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        promos = []
        if PROMOTIONS_SNAPSHOT_FILE.exists():
            with open(PROMOTIONS_SNAPSHOT_FILE, "r", encoding="utf-8") as f:
                promos = json.load(f)
        data["khuyenMai"] = promos

    if not data:
        raise RuntimeError("Không thể tải dữ liệu: MongoDB không phản hồi và không có tệp đệm hợp lệ.")

    # Parse San_pham map
    sku_map: Dict[str, Dict] = {}
    for sp in data.get("sanPham", []):
        sku = sp.get("maSKU")
        if sku:
            sku_map[sku] = sp

    # Parse Ton_kho reserved stock
    reserved_map: Dict[str, float] = {}
    for tk in data.get("tonKho", []):
        sku = tk.get("maSKU")
        if sku:
            reserved_map[sku] = float(tk.get("soLuongDaGiuCho", 0.0) or 0.0)

    # Parse Lo_hang
    batches: List[NearExpiryBatch] = []
    for lh in data.get("loHang", []):
        sku = lh.get("maSKU")
        if not sku:
            continue

        sp_info = sku_map.get(sku, {})
        raw_expiry = lh.get("hanSuDung")
        if isinstance(raw_expiry, str):
            exp_date = datetime.fromisoformat(raw_expiry.replace("Z", "+00:00")).date()
        elif isinstance(raw_expiry, datetime):
            exp_date = raw_expiry.date()
        elif isinstance(raw_expiry, date):
            exp_date = raw_expiry
        else:
            # Null expiry
            exp_date = date(2099, 1, 1)

        b = NearExpiryBatch(
            batch_id=lh.get("maLoHang", "UNKNOWN"),
            sku=sku,
            sku_name=sp_info.get("tenSanPham", sku),
            category=sp_info.get("maDanhMuc", "DM_KHAC"),
            expiry_date=exp_date,
            days_until_expiry=0,  # Will be calculated dynamically based on evaluation date
            quantity=float(lh.get("soLuongTon", 0.0) or 0.0),
            unit_cost=float(lh.get("giaNhapMoiDonVi", 0.0) or sp_info.get("giaVonThamKhao", 0.0) or 0.0),
            original_price=float(sp_info.get("giaBanHienTai", 0.0) or sp_info.get("giaNiemYet", 0.0) or 0.0),
            status="HOAT_DONG" if lh.get("trangThaiLo") != "HONG" else "HONG",
            is_active_product=bool(sp_info.get("dangKinhDoanh", True)),
            reserved_quantity=reserved_map.get(sku, 0.0),
        )
        batches.append(b)

    promotions_data = data.get("khuyenMai", [])
    return batches, promotions_data, reserved_map
