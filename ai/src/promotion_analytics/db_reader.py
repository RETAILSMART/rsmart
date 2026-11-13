"""Read-Only Ingestion Module for AI-05 Promotion Analytics.

Safely queries Chuoi_Ban_le database via read-only Node runner or cached snapshot:
- Extracts Khuyen_mai, San_pham, Danh_muc, Lo_hang, Ton_kho.
- Reads AI-03 near-expiry discount recommendations snapshot.
- Never writes, creates collections, or modifies existing documents.
"""

import csv
import json
import subprocess
from datetime import datetime, date
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from ai_mongo_env import build_node_env  # read-only AI credentials

import promotion_analytics.config as cfg


def fetch_mongodb_promotions_via_node() -> Optional[Dict]:
    """Execute safe read-only node script to extract promotions and catalog data."""
    backend_dir = cfg.PROJECT_ROOT / "backend"
    if not (backend_dir / "src" / "config" / "database.js").exists():
        return None

    cfg.PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    target_promos = str(cfg.PROMOTIONS_SNAPSHOT_FILE)
    target_inv = str(cfg.INVENTORY_SNAPSHOT_FILE)

    node_script = f"""
const fs = require('fs');
const {{ normalizeQuantities }} = require('./src/shared/utils/micro.units'); // Decimal128 quantities -> numbers (schema-contract §4)
const {{ connectDB }} = require('./src/config/database');
(async () => {{
  try {{
    const db = await connectDB();
    const khuyenMai = await db.collection('Khuyen_mai').find({{}}).toArray();
    const sanPham = await db.collection('San_pham').find({{}}).toArray();
    const danhMuc = await db.collection('Danh_muc').find({{}}).toArray();
    const loHang = await db.collection('Lo_hang').find({{}}).toArray();
    const tonKho = await db.collection('Ton_kho').find({{}}).toArray();
    const donViTinh = await db.collection('Don_vi_tinh').find({{}}).toArray();

    fs.writeFileSync('{target_promos}', JSON.stringify(normalizeQuantities(khuyenMai), null, 2), 'utf-8');

    // Save local inventory snapshot for offline execution
    const invData = {{
      timestamp: new Date().toISOString(),
      database: 'Chuoi_Ban_le',
      sanPham,
      danhMuc,
      loHang,
      tonKho,
      donViTinh
    }};
    fs.writeFileSync('{target_inv}', JSON.stringify(normalizeQuantities(invData), null, 2), 'utf-8');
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
    except Exception:
        return None

    return load_cached_data()


def load_cached_data() -> Optional[Dict]:
    """Load promotions and inventory from local JSON snapshot files."""
    if not cfg.PROMOTIONS_SNAPSHOT_FILE.exists() or not cfg.INVENTORY_SNAPSHOT_FILE.exists():
        return None

    try:
        with open(cfg.PROMOTIONS_SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            promos = json.load(f)
        with open(cfg.INVENTORY_SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            inv = json.load(f)
        return {
            "khuyenMai": promos,
            "sanPham": inv.get("sanPham", []),
            "danhMuc": inv.get("danhMuc", []),
            "loHang": inv.get("loHang", []),
            "tonKho": inv.get("tonKho", []),
            "donViTinh": inv.get("donViTinh", []),
        }
    except Exception:
        return None


def load_ai03_recommendations() -> List[Dict]:
    """Load AI-03 near-expiry discount recommendations snapshot CSV."""
    if not cfg.AI03_SNAPSHOT_FILE.exists():
        return []

    recommendations = []
    try:
        with open(cfg.AI03_SNAPSHOT_FILE, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                recommendations.append(row)
    except Exception:
        pass
    return recommendations


def parse_date(date_str: Optional[str]) -> Optional[date]:
    """Parse ISO date string into python date."""
    if not date_str:
        return None
    try:
        if "T" in str(date_str):
            return datetime.fromisoformat(str(date_str).replace("Z", "+00:00")).date()
        return datetime.strptime(str(date_str)[:10], "%Y-%m-%d").date()
    except Exception:
        return None


def get_promotion_catalog_data() -> Tuple[List[Dict], Dict[str, Dict], Dict[str, List[str]], List[Dict]]:
    """Ingest catalog and promotion data in read-only mode.

    Returns:
        (promotions_list, products_map, category_to_skus_map, ai03_recommendations)
    """
    data = fetch_mongodb_promotions_via_node()
    if not data:
        data = load_cached_data()

    if not data:
        raise RuntimeError("Không thể tải dữ liệu: MongoDB không phản hồi và không có tệp đệm hợp lệ.")

    promotions_list = data.get("khuyenMai", [])
    products_list = data.get("sanPham", [])
    uom_list = data.get("donViTinh", [])

    uom_map = {}
    for u in uom_list:
        code = u.get("maDonVi")
        if code:
            uom_map[code] = u

    products_map: Dict[str, Dict] = {}
    category_to_skus_map: Dict[str, List[str]] = {}

    for p in products_list:
        sku = p.get("maSKU")
        if not sku:
            continue
        uom_code = p.get("maDonVi")
        uom_info = uom_map.get(uom_code, {})
        if "choPhepSoLe" in uom_info:
            p["choPhepSoLe"] = bool(uom_info["choPhepSoLe"])
        elif uom_code:
            p["choPhepSoLe"] = (uom_code in cfg.DECIMAL_UOM_CODES)
        else:
            p["choPhepSoLe"] = False

        if "tenDonVi" in uom_info:
            p["tenDonVi"] = uom_info["tenDonVi"]

        products_map[sku] = p
        cat = p.get("maDanhMuc", "UNCLASSIFIED")
        if cat not in category_to_skus_map:
            category_to_skus_map[cat] = []
        category_to_skus_map[cat].append(sku)

    ai03_recommendations = load_ai03_recommendations()

    return promotions_list, products_map, category_to_skus_map, ai03_recommendations
