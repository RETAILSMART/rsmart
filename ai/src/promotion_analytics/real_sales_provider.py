"""Dòng bán THẬT cho AI-05 từ hóa đơn của DB rsmart (Phase 6 · S2 — sửa F-01; thay MockSalesHistoryProvider).

Chủ dự án chốt 17/11/2026: KM không có đủ hóa đơn thật quanh thời gian chạy → "Thiếu số liệu nền" (INSUFFICIENT_BASELINE),
BỎ HẲN doanh số mô phỏng. Bộ mô phỏng chỉ còn dùng trong test thuật toán.

Mỗi dòng hóa đơn HOAN_THANH → một SalesLineItem theo ĐƠN VỊ CƠ BẢN:
- doanh thu = thành tiền dòng − phần giảm giá hóa đơn phân bổ (khách thực trả);
- tiền giảm = số lượng × đơn giá − doanh thu (giảm dòng + KM + giảm hóa đơn phân bổ);
- giá vốn = `giaVonDonVi` ghi trên dòng lúc bán (bình quân gia quyền / đơn vị cơ bản);
- dòng quà tặng (KM mua X tặng Y): doanh thu 0, giá vốn tính vào lợi nhuận; KHÔNG coi là "dòng có KM" khi kiểm trần giảm
  theo dòng (quà tặng giảm 100% theo định nghĩa — chi phí của nó đã nằm trong lợi nhuận gộp của chương trình).
Trả hàng trong 7 ngày → dòng âm vào ngày bán gốc (cùng quy tắc lịch sử bán — CLAUDE.md §8.3); phiếu trả sau ngày dữ liệu
cuối không dùng.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from typing import Dict, List, Tuple

from promotion_analytics.schemas import SalesLineItem
from rsmart_data import RsmartSnapshot, num, parse_local_date
from rsmart_sales_history import RETURN_WINDOW_DAYS


def real_sales_lines(snap: RsmartSnapshot, data_end: date) -> Dict[str, List[SalesLineItem]]:
    """{mã hàng: [dòng bán]} từ hóa đơn tới hết `data_end` (ngày nghiệp vụ giờ VN)."""
    out: Dict[str, List[SalesLineItem]] = defaultdict(list)
    lines_of: Dict[Tuple[str, int], SalesLineItem] = {}
    sale_date: Dict[str, date] = {}
    for h in snap.collections.get("Hoa_don") or []:
        if h.get("trangThai") != "HOAN_THANH":
            continue
        d = parse_local_date(h.get("ngayNghiepVu") or h.get("thoiDiemBan"))
        if d is None or d > data_end:
            continue
        code = h.get("maHoaDon")
        sale_date[code] = d
        for line in h.get("chiTiet") or []:
            qty = num(line.get("soLuongQuyDoi"))
            if qty <= 0:
                continue
            gross = num(line.get("soLuong")) * float(line.get("donGia") or 0)
            revenue = float(line.get("thanhTien") or 0) - float(line.get("giamGiaHoaDonPhanBo") or 0)
            discount = gross - revenue
            cost = float(line.get("giaVonDonVi") or 0)
            gift = bool(line.get("laHangTang"))
            lots = line.get("lo") or []
            item = SalesLineItem(
                line_id=f"{code}-{line.get('dong')}",
                invoice_id=code,
                sale_date=d,
                sku_id=line.get("maSKU"),
                batch_id=lots[0].get("maLoHang") if lots else None,
                quantity=qty,
                original_unit_price=gross / qty,
                discount_unit_amount=discount / qty,
                actual_unit_price=revenue / qty,
                unit_cost=cost,
                total_revenue=revenue,
                total_cogs=cost * qty,
                line_discount_cost=discount,
                is_promo_applied=bool(line.get("khuyenMai")) and not gift,
                line_margin_pct=round((revenue - cost * qty) / revenue * 100.0, 2) if revenue > 0 else 0.0,
                promo_ids=[k.get("maKhuyenMai") for k in line.get("khuyenMai") or [] if k.get("maKhuyenMai")],
                is_gift=gift,
            )
            out[item.sku_id].append(item)
            lines_of[(code, int(line.get("dong") or 0))] = item

    for t in snap.collections.get("Tra_hang") or []:
        if t.get("trangThai") != "HOAN_THANH":
            continue
        d = sale_date.get(t.get("maHoaDonGoc"))
        ret = parse_local_date(t.get("ngayNghiepVu") or t.get("thoiDiem"))
        if d is None or ret is None or ret > data_end or (ret - d).days > RETURN_WINDOW_DAYS:
            continue
        for line in t.get("chiTiet") or []:
            orig = lines_of.get((t.get("maHoaDonGoc"), int(line.get("dongHoaDonGoc") or 0)))
            qty = num(line.get("soLuongQuyDoi"))
            if orig is None or qty <= 0:
                continue
            refund = float(line.get("thanhTienHoan") or 0)
            out[orig.sku_id].append(SalesLineItem(
                line_id=f"{t.get('maTraHang')}-{line.get('dongHoaDonGoc')}",
                invoice_id=orig.invoice_id,
                sale_date=d,
                sku_id=orig.sku_id,
                batch_id=orig.batch_id,
                quantity=-qty,
                original_unit_price=orig.original_unit_price,
                discount_unit_amount=0.0,
                actual_unit_price=refund / qty,
                unit_cost=orig.unit_cost,
                total_revenue=-refund,
                total_cogs=-orig.unit_cost * qty,
                line_discount_cost=0.0,
                is_promo_applied=False,
                line_margin_pct=orig.line_margin_pct,
            ))
    return out
