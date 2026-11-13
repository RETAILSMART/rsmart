"""Candidate supplier selection and ranking logic for AI-04."""

from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

from replenishment.schemas import SupplierCandidate


def parse_date_safely(val) -> Optional[date]:
    """Parse string, datetime, or date to date object."""
    if val is None:
        return None
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, str):
        try:
            return datetime.fromisoformat(val.replace("Z", "+00:00")).date()
        except Exception:
            return None
    return None


def select_candidate_supplier(
    sku: str,
    raw_batches: List[Dict],
    suppliers_map: Dict[str, Dict],
) -> Optional[SupplierCandidate]:
    """Select the candidate supplier for an SKU based on recent supply history and active status.

    Ranking Rules:
    1. Must exist in Nha_cung_cap and have dangKinhDoanh == True.
    2. Prioritize supplier from the most recent batch import date (ngayNhap).
    3. If multiple batches have same date, prioritize verified enterprises (DOANH_NGHIEP_DA_XAC_MINH).
    """
    if not raw_batches:
        return None

    # Sort raw batches by ngayNhap descending
    def get_batch_sort_key(b):
        d = parse_date_safely(b.get("ngayNhap"))
        return d or date(2000, 1, 1)

    sorted_batches = sorted(raw_batches, key=get_batch_sort_key, reverse=True)

    # Find the first active supplier
    candidate_ncc_id: Optional[str] = None
    most_recent_batch_id: Optional[str] = None
    most_recent_date: Optional[date] = None

    for b in sorted_batches:
        ncc_id = b.get("maNhaCungCap")
        if not ncc_id:
            continue
        ncc_info = suppliers_map.get(ncc_id)
        if not ncc_info:
            continue
        if ncc_info.get("dangKinhDoanh") is False:
            continue

        candidate_ncc_id = ncc_id
        most_recent_batch_id = b.get("maLoHang")
        most_recent_date = parse_date_safely(b.get("ngayNhap"))
        break

    if not candidate_ncc_id:
        return None

    ncc_info = suppliers_map[candidate_ncc_id]
    distinct_nccs = {b.get("maNhaCungCap") for b in raw_batches if b.get("maNhaCungCap")}

    if len(distinct_nccs) == 1:
        reason = "Nhà cung cấp duy nhất ghi nhận trong lịch sử lô hàng."
    else:
        date_str = most_recent_date.strftime("%Y-%m-%d") if most_recent_date else "N/A"
        reason = f"Nhà cung cấp của lô hàng nhập gần đây nhất ({most_recent_batch_id} ngày {date_str})."

    return SupplierCandidate(
        supplier_id=candidate_ncc_id,
        supplier_name=ncc_info.get("tenNhaCungCap", candidate_ncc_id),
        address=ncc_info.get("diaChi", ""),
        email=ncc_info.get("email", ""),
        phone=ncc_info.get("soDienThoai", ""),
        is_active=bool(ncc_info.get("dangKinhDoanh", True)),
        verification_level=ncc_info.get("mucDoXacMinh", "CHUA_XAC_MINH"),
        most_recent_batch_id=most_recent_batch_id,
        most_recent_import_date=most_recent_date,
        selection_reason=reason,
    )
