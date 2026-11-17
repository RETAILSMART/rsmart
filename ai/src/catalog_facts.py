"""HSD còn lại khi nhận và lead time cho từng SKU — ưu tiên dữ liệu đo được (sửa F-02; CLAUDE.md §11.3, §12 AI-04).

HSD (`shelf_life_table`), theo thứ tự:
1. MEASURED_FROM_LOTS — median(hanSuDung − ngày nhập) các lô của chính SKU (HSD CÒN LẠI khi nhận, không phải tổng HSD).
2. CATEGORY_MEDIAN_FROM_LOTS — median của các SKU cùng nhóm lá, cùng cờ dễ hỏng; rồi cùng nhóm cấp 1.
3. CONFIGURED_BY_CATEGORY — category_config.SHELF_LIFE_DAYS_AT_RECEIPT (nhóm cấp 1).
4. DEFAULT — category_config.DEFAULT_SHELF_LIFE_DAYS. Hàng dễ hỏng KHÔNG được rơi xuống đây (test F-02).
SKU không theo dõi HSD → NOT_TRACKED (không có chốt chặn hạn dùng).

Lead time (`lead_time_for`), theo thứ tự:
1. MEASURED — median(ngày nhập kho − ngày đặt) của ≥ 3 phiếu nhập theo đơn đặt hàng, cùng NCC × SKU.
2. Theo NCC_San_pham.leadTimeNgay với nhãn nguonLeadTime (CONTRACTED / ESTIMATED / …).
3. ESTIMATED theo nhóm cấp 1 (category_config.LEAD_TIME_DAYS), rồi mặc định.
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import category_config as cc
from rsmart_adapter import category_tree
from rsmart_data import RsmartSnapshot, vn_date

MIN_RECEIPTS_FOR_MEASURED_LEAD_TIME = 3


@dataclass(frozen=True)
class Fact:
    value: Optional[float]
    status: str
    detail: str


def _days(a: Optional[str], b: Optional[str]) -> Optional[int]:
    if not a or not b:
        return None
    return (date.fromisoformat(a) - date.fromisoformat(b)).days


def shelf_life_table(snap: RsmartSnapshot) -> Dict[str, Fact]:
    tree = category_tree(snap)
    products = snap.coll("San_pham")
    per_sku: Dict[str, List[int]] = defaultdict(list)
    for lot in snap.coll("Lo_hang"):
        remaining = _days(lot.get("hanSuDung"), vn_date(lot.get("ngayNhap")))
        if remaining is not None and remaining > 0:
            per_sku[lot["maSKU"]].append(remaining)
    sku_median = {s: float(statistics.median(v)) for s, v in per_sku.items()}

    by_leaf: Dict[Tuple[str, bool], List[float]] = defaultdict(list)
    by_l1: Dict[Tuple[str, bool], List[float]] = defaultdict(list)
    for p in products:
        m = sku_median.get(p["maSKU"])
        if m is None:
            continue
        de = bool(p.get("deHong"))
        by_leaf[(p["maDanhMuc"], de)].append(m)
        l1 = tree.level1(p["maDanhMuc"])
        if l1:
            by_l1[(l1, de)].append(m)

    out: Dict[str, Fact] = {}
    for p in products:
        sku = p["maSKU"]
        if not p.get("theoDoiHanSuDung"):
            out[sku] = Fact(None, "NOT_TRACKED", "Hàng không theo dõi hạn sử dụng")
            continue
        de = bool(p.get("deHong"))
        l1 = tree.level1(p["maDanhMuc"])
        if sku in sku_median:
            n = len(per_sku[sku])
            out[sku] = Fact(sku_median[sku], "MEASURED_FROM_LOTS", f"median HSD còn lại khi nhận của {n} lô")
        elif by_leaf.get((p["maDanhMuc"], de)):
            vals = by_leaf[(p["maDanhMuc"], de)]
            out[sku] = Fact(float(statistics.median(vals)), "CATEGORY_MEDIAN_FROM_LOTS",
                            f"median {len(vals)} SKU cùng nhóm {p['maDanhMuc']}")
        elif l1 and by_l1.get((l1, de)):
            vals = by_l1[(l1, de)]
            out[sku] = Fact(float(statistics.median(vals)), "CATEGORY_MEDIAN_FROM_LOTS",
                            f"median {len(vals)} SKU cùng nhóm cấp 1 {l1}")
        elif l1 in cc.SHELF_LIFE_DAYS_AT_RECEIPT:
            out[sku] = Fact(float(cc.SHELF_LIFE_DAYS_AT_RECEIPT[l1]), "CONFIGURED_BY_CATEGORY",
                            f"cấu hình nhóm {l1} (POC heuristic)")
        else:
            out[sku] = Fact(float(cc.DEFAULT_SHELF_LIFE_DAYS), "DEFAULT", "mặc định — chưa có lô để đo")
    return out


class LeadTimeBook:
    """Lead time theo NCC × SKU (đo được → NCC_San_pham → nhóm hàng)."""

    def __init__(self, snap: RsmartSnapshot):
        self.tree = category_tree(snap)
        self.level1 = {p["maSKU"]: self.tree.level1(p["maDanhMuc"]) for p in snap.coll("San_pham")}
        self.terms = {(r["maNhaCungCap"], r["maSKU"]): r for r in snap.coll("NCC_San_pham")}
        self.main_supplier = {r["maSKU"]: r["maNhaCungCap"] for r in snap.coll("NCC_San_pham") if r.get("laNhaCungCapChinh")}
        orders = {d["maDatHangNhap"]: d for d in snap.coll("Dat_hang_nhap")}
        samples: Dict[Tuple[str, str], List[int]] = defaultdict(list)
        for pn in snap.coll("Phieu_nhap"):
            if pn.get("loaiPhieu") != "NHAP_MUA" or pn.get("trangThai") != "HOAN_THANH" or not pn.get("maDatHangNhap"):
                continue
            po = orders.get(pn["maDatHangNhap"])
            days = _days(vn_date(pn.get("thoiDiemNhap")), vn_date(po.get("ngayDatHang")) if po else None)
            if days is None or days < 0:
                continue
            for sku in {l.get("maSKU") for l in pn.get("chiTiet") or [] if l.get("maSKU")}:
                samples[(pn.get("maNhaCungCap"), sku)].append(days)
        self.measured = {
            k: (float(statistics.median(v)), len(v))
            for k, v in samples.items()
            if len(v) >= MIN_RECEIPTS_FOR_MEASURED_LEAD_TIME
        }

    def lead_time_for(self, sku: str, supplier_id: Optional[str] = None) -> Fact:
        ncc = supplier_id or self.main_supplier.get(sku)
        if ncc and (ncc, sku) in self.measured:
            days, n = self.measured[(ncc, sku)]
            return Fact(days, "MEASURED", f"median {n} lần nhập theo đơn đặt hàng ({ncc})")
        term = self.terms.get((ncc, sku)) if ncc else None
        if term and term.get("leadTimeNgay") is not None:
            return Fact(float(term["leadTimeNgay"]), str(term.get("nguonLeadTime") or "ESTIMATED"), f"NCC_San_pham {ncc}")
        l1 = self.level1.get(sku)
        if l1 in cc.LEAD_TIME_DAYS:
            return Fact(float(cc.LEAD_TIME_DAYS[l1]), "ESTIMATED", f"theo nhóm {l1} (POC heuristic)")
        return Fact(float(cc.DEFAULT_LEAD_TIME_DAYS), "ESTIMATED", "mặc định (POC heuristic)")


def safety_buffer_days(level1: Optional[str]) -> float:
    return float(cc.SAFETY_BUFFER_DAYS.get(level1 or "", cc.DEFAULT_SAFETY_BUFFER_DAYS))


@dataclass(frozen=True)
class PendingReceipt:
    """Hàng chờ nhập của một dòng đơn đặt hàng nhập đã gửi NCC (đơn vị cơ bản)."""
    order_code: str
    supplier_id: Optional[str]
    quantity: float
    expected_date: date      # ngày dự kiến giao (giờ VN); đơn trễ hạn → ngày đánh giá
    date_status: str         # ON_SCHEDULE | LATE (quá ngày dự kiến, chưa giao đủ) | ESTIMATED_FROM_LEAD_TIME (đơn không ghi ngày)


def pending_receipts(snap: RsmartSnapshot, today: date, lead_times: Optional["LeadTimeBook"] = None) -> Dict[str, List[PendingReceipt]]:
    """Hàng chờ nhập theo SKU từ Dat_hang_nhap đã gửi / nhận một phần: còn lại = soLuongQuyDoi − soLuongQuyDoiDaNhan.

    Phase 6 · S4 (CLAUDE.md §12 AI-02/AI-04): trước đây AI bỏ qua (AI-02) hoặc coi mọi hàng chờ nhập về ngay hôm nay (AI-04).
    """
    from rsmart_data import num
    lead_times = lead_times or LeadTimeBook(snap)
    out: Dict[str, List[PendingReceipt]] = defaultdict(list)
    for po in snap.coll("Dat_hang_nhap"):
        if po.get("trangThai") not in ("DA_GUI", "NHAN_MOT_PHAN"):
            continue
        expected = po.get("ngayDuKienGiao")
        status = "ON_SCHEDULE"
        for line in po.get("chiTiet") or []:
            sku = line.get("maSKU")
            remaining = num(line.get("soLuongQuyDoi")) - num(line.get("soLuongQuyDoiDaNhan"))
            if not sku or remaining <= 0:
                continue
            if expected:
                d = date.fromisoformat(expected)
            else:
                ordered = vn_date(po.get("ngayDatHang"))
                lt = lead_times.lead_time_for(sku, po.get("maNhaCungCap")).value or 0
                d = (date.fromisoformat(ordered) if ordered else today) + timedelta(days=int(round(lt)))
                status = "ESTIMATED_FROM_LEAD_TIME"
            line_status = status
            if d < today:
                d, line_status = today, "LATE"
            out[sku].append(PendingReceipt(po.get("maDatHangNhap"), po.get("maNhaCungCap"), remaining, d, line_status))
    return dict(out)
