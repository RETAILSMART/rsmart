"""Lịch sử bán theo NGÀY × MẶT HÀNG dựng từ HÓA ĐƠN THẬT của DB rsmart (Phase 6 · S2 — sửa F-01; CLAUDE.md §12 AI-01.1).

Quy tắc:
- Chỉ hóa đơn HOAN_THANH (hóa đơn đã hủy bị loại). Số lượng theo đơn vị cơ bản (`soLuongQuyDoi`: 1 thùng 24 lon → 24).
  Dòng quà tặng (KM mua X tặng Y) tính vào lượng bán ra (hàng rời kệ — AI-02/04 cần biết) và đánh dấu có KM.
- Ngày = ngày nghiệp vụ giờ VN của hóa đơn (`ngayNghiepVu`; thiếu thì đổi `thoiDiemBan` sang giờ VN — không cắt [:10]).
  Hóa đơn bán offline mang ngày lúc bán (máy chủ đã ghi theo `thoiDiemBan`).
- Trả hàng (phiếu HOAN_THANH): trừ vào NGÀY BÁN GỐC nếu trả trong 7 ngày, quá 7 ngày bỏ qua (CLAUDE.md §8.3). Phiếu trả
  sau ngày dữ liệu cuối không dùng (thông tin tương lai — INV-10).
- "Chưa mở bán" ≠ "không bán được": mỗi mặt hàng bắt đầu từ max(ngày đầu có hóa đơn của cửa hàng, ngày đầu có hàng —
  nhập lô còn hạn đầu tiên hoặc lần bán đầu tiên). Từ đó tới ngày dữ liệu cuối, ngày không bán = 0.
- Ngày bị kiểm duyệt (`is_censored`): tổng thời gian không còn hàng bán được (Su_kien_het_hang) trong ngày VN ≥ 2 giờ —
  bán 0 hôm đó không có nghĩa là không có cầu. Dự báo bỏ các ngày này khỏi thống kê trượt.
  Ngày có ghi "khách hỏi mà hết hàng" (Nhu_cau_bi_mat — hết, hoặc còn nhưng không đủ số khách cần) cũng là ngày bị kiểm
  duyệt (chủ dự án chốt 18/11/2026): KHÔNG cộng số lượng khách nói vào cầu (chưa chắc chắn), chỉ không để ngày đó kéo
  trung bình xuống. Hàng chưa kinh doanh (chỉ có mô tả) không vào lịch sử.
- Mặt hàng cần ≥ 28 ngày lịch sử (từ lúc mở bán) mới được dự báo; ít hơn → "chưa đủ dữ liệu" (chủ dự án chốt 17/11/2026).
- Ngày dữ liệu cuối = min(ngày hóa đơn cuối, ngày đánh giá − 1): ngày đang bán dở không vào lịch sử.
- Giá = giá bán đơn vị cơ bản có hiệu lực lúc 12:00 ngày đó (Lich_su_gia). Ngày lễ / thời tiết quá khứ từ file đã có.

Không đọc khách hàng, nhân viên (rsmart_data không lấy các field này). Không ghi gì vào DB.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import pandas as pd

from rsmart_adapter import category_tree
from rsmart_data import VN_TZ, RsmartSnapshot, num, parse_local_date

AI_DIR = Path(__file__).resolve().parent.parent
HOLIDAYS_CSV = AI_DIR / "data" / "processed" / "vietnam_holidays.csv"
WEATHER_CSV = AI_DIR / "data" / "processed" / "danang_weather_cleaned.csv"

# POC heuristic, chưa kiểm chứng trên dữ liệu thật (CLAUDE.md §11.3) — "ví dụ ≥ 2 giờ" theo CLAUDE.md §12 AI-01.1
CENSOR_MIN_HOURS = 2.0
RETURN_WINDOW_DAYS = 7          # CLAUDE.md §8.3
MIN_HISTORY_DAYS = 28           # chủ dự án chốt 17/11/2026 (đủ cho trễ 4 tuần + trung bình 28 ngày của AI-01)
REAL_PROVENANCE = "RSMART_HOA_DON"
WARM_START_PROVENANCE = "MO_PHONG_KHOI_DONG"   # S8 — lịch sử khởi động (rsmart_warmstart)

FRAME_COLUMNS = [
    "date", "sku", "category_id", "unit_id", "sales_units", "price_vnd", "is_weekend", "is_holiday",
    "temperature", "rainfall", "on_promotion", "data_provenance", "category_l1", "is_censored",
]


@dataclass
class SalesHistory:
    frame: pd.DataFrame                      # một dòng / ngày / mặt hàng đang kinh doanh (FRAME_COLUMNS)
    store_start: Optional[date]              # ngày đầu có hóa đơn
    data_end: Optional[date]                 # ngày dữ liệu cuối (đủ ngày)
    sku_start: Dict[str, date]               # ngày mở bán của từng mặt hàng
    stats: Dict[str, Any] = field(default_factory=dict)
    # S8 (19/11/2026): lịch sử KHỞI ĐỘNG (rsmart_warmstart) — mô phỏng trước ngày mở bán + hóa đơn thật; chỉ AI-01 dùng
    warm_start: bool = False
    real_start: Optional[date] = None        # ngày đầu có hóa đơn thật (None = chưa bán)
    real_days: int = 0                       # số ngày hóa đơn thật trong lịch sử khởi động

    @property
    def has_real_data(self) -> bool:
        return self.data_end is not None

    @property
    def history_days(self) -> Dict[str, int]:
        if self.data_end is None:
            return {}
        return {s: (self.data_end - d).days + 1 for s, d in self.sku_start.items()}

    @property
    def eligible_skus(self) -> List[str]:
        return sorted(s for s, n in self.history_days.items() if n >= MIN_HISTORY_DAYS)

    @property
    def insufficient(self) -> Dict[str, int]:
        """Mặt hàng mới có < 28 ngày lịch sử → số ngày đã có."""
        return {s: n for s, n in sorted(self.history_days.items()) if n < MIN_HISTORY_DAYS}

    def days_since_last_sale(self) -> Dict[str, int]:
        """Số ngày liền tới ngày dữ liệu cuối mà mặt hàng không bán được (0 = có bán ngày cuối) — AI-02 DEAD_STOCK."""
        if not self.has_real_data:
            return {}
        sold = self.frame[self.frame["sales_units"] > 0]
        last = {s: pd.Timestamp(d).date() for s, d in sold.groupby("sku")["date"].max().items()}
        return {
            s: (self.data_end - last[s]).days if s in last else (self.data_end - start).days + 1
            for s, start in self.sku_start.items()
        }

    def forecast_frame(self) -> pd.DataFrame:
        """Dữ liệu cho AI-01: chỉ mặt hàng đủ 28 ngày; ngày bị kiểm duyệt → sales_units = NaN (bỏ khỏi thống kê trượt)."""
        df = self.frame[self.frame["sku"].isin(set(self.eligible_skus))].copy()
        df.loc[df["is_censored"], "sales_units"] = float("nan")
        return df.reset_index(drop=True)

    def summary(self) -> Dict[str, Any]:
        if self.warm_start:
            source = WARM_START_PROVENANCE + (f"+{REAL_PROVENANCE}" if self.real_days else "")
        else:
            source = REAL_PROVENANCE if self.has_real_data else "NONE"
        return {
            "source": source,
            "storeStart": (self.real_start if self.warm_start else self.store_start).isoformat()
            if (self.real_start if self.warm_start else self.store_start) else None,
            "dataEnd": self.data_end.isoformat() if self.data_end else None,
            "realDays": self.real_days if self.warm_start else
            ((self.data_end - self.store_start).days + 1 if self.has_real_data else 0),
            "minHistoryDays": MIN_HISTORY_DAYS,
            "skuWithHistory": len(self.sku_start),
            "eligibleSkuCount": len(self.eligible_skus),
            "insufficientHistoryCount": len(self.insufficient),
            "censorMinHours": CENSOR_MIN_HOURS,
            **self.stats,
        }


def _instant(value: Any) -> Optional[datetime]:
    if not value:
        return None
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _vn_midnight(d: date) -> datetime:
    return datetime.combine(d, time(0), VN_TZ)


@lru_cache(maxsize=4)
def _holidays(path: Path) -> Dict[date, int]:
    if not path.exists():
        return {}
    df = pd.read_csv(path, usecols=["date", "is_holiday"])
    return {date.fromisoformat(d): int(v) for d, v in zip(df["date"], df["is_holiday"])}


@lru_cache(maxsize=4)
def _weather(path: Path) -> Dict[date, Tuple[float, float]]:
    if not path.exists():
        return {}
    df = pd.read_csv(path, usecols=["date", "temperature_2m_mean", "precipitation_sum"])
    return {
        date.fromisoformat(d): (float(t), float(r))
        for d, t, r in zip(df["date"], df["temperature_2m_mean"], df["precipitation_sum"])
    }


def lost_sales_records(snap: RsmartSnapshot) -> List[Dict[str, Any]]:
    """Các lần "khách hỏi mà hết hàng" có mã hàng: {date (ngày VN), sku, qty (None nếu không ghi)}."""
    out: List[Dict[str, Any]] = []
    for r in snap.collections.get("Nhu_cau_bi_mat") or []:
        sku = r.get("maSKU")
        d = parse_local_date(r.get("ngayNghiepVu") or r.get("thoiDiem"))
        if sku and d is not None:
            q = r.get("soLuongUocTinh")
            out.append({"date": d, "sku": sku, "qty": num(q) if q is not None else None})
    return out


def lost_sales_counts(snap: RsmartSnapshot, end: date, days: int = 7) -> Dict[str, int]:
    """Số lần khách hỏi mà hết hàng theo mặt hàng trong `days` ngày tới hết ngày `end` (giờ VN)."""
    start = end - timedelta(days=days - 1)
    counts: Dict[str, int] = defaultdict(int)
    for r in lost_sales_records(snap):
        if start <= r["date"] <= end:
            counts[r["sku"]] += 1
    return dict(counts)


def _empty(stats: Dict[str, Any]) -> SalesHistory:
    return SalesHistory(pd.DataFrame(columns=FRAME_COLUMNS), None, None, {}, stats)


def _line_units(line: Dict[str, Any]) -> List[Tuple[Any, float]]:
    """(mã hàng, số lượng cơ bản) của một dòng hóa đơn / phiếu trả. Dòng combo (DMC-27) → nhu cầu của từng thành phần
    (combo không có tồn riêng, không dự báo riêng)."""
    parts = line.get("thanhPhan")
    if parts:
        return [(p.get("maSKU"), num(p.get("soLuongQuyDoi"))) for p in parts]
    return [(line.get("maSKU"), num(line.get("soLuongQuyDoi")))]


def build_sales_history(
    snap: RsmartSnapshot,
    as_of: Optional[date] = None,
    holidays_path: Path = HOLIDAYS_CSV,
    weather_path: Path = WEATHER_CSV,
) -> SalesHistory:
    """Dựng lịch sử bán từ hóa đơn trong snapshot. `as_of` = ngày đánh giá (mặc định: ngày đọc dữ liệu, giờ VN)."""
    invoices = snap.collections.get("Hoa_don") or []
    dated = [(parse_local_date(h.get("ngayNghiepVu") or h.get("thoiDiemBan")), h) for h in invoices]
    dated = [(d, h) for d, h in dated if d is not None]
    if not dated:
        return _empty({"invoiceCount": 0})
    as_of = as_of or parse_local_date(snap.read_at) or datetime.now(VN_TZ).date()
    store_start = min(d for d, _ in dated)
    data_end = min(max(d for d, _ in dated), as_of - timedelta(days=1))
    if data_end < store_start:
        return _empty({"invoiceCount": len(dated), "note": "Chưa có ngày bán nào trọn vẹn trước ngày đánh giá."})

    products = {p["maSKU"]: p for p in snap.coll("San_pham") if p.get("loaiHang", "HANG_HOA") == "HANG_HOA"}

    # 1. Lượng bán theo (ngày, mặt hàng) — đơn vị cơ bản
    units: Dict[Tuple[date, str], float] = defaultdict(float)
    promo: Set[Tuple[date, str]] = set()
    first_sale: Dict[str, date] = {}
    by_code: Dict[str, date] = {}
    done = cancelled = offline = outside_catalog = 0
    for d, h in dated:
        if h.get("trangThai") != "HOAN_THANH":
            cancelled += 1
            continue
        by_code[h.get("maHoaDon")] = d
        if d > data_end:
            continue
        done += 1
        offline += 1 if h.get("banOffline") else 0
        for line in h.get("chiTiet") or []:
            for sku, qty in _line_units(line):
                if sku not in products:
                    outside_catalog += 1
                    continue
                units[(d, sku)] += qty
                if line.get("khuyenMai") or line.get("laHangTang"):
                    promo.add((d, sku))
                first_sale[sku] = min(first_sale.get(sku, d), d)

    # 2. Trả hàng trong 7 ngày → trừ vào ngày bán gốc
    returns_applied = returns_ignored = 0
    for t in snap.collections.get("Tra_hang") or []:
        if t.get("trangThai") != "HOAN_THANH":
            continue
        sale_d = by_code.get(t.get("maHoaDonGoc"))
        ret_d = parse_local_date(t.get("ngayNghiepVu") or t.get("thoiDiem"))
        if (
            sale_d is None or ret_d is None or sale_d > data_end or ret_d > data_end
            or (ret_d - sale_d).days > RETURN_WINDOW_DAYS
        ):
            returns_ignored += 1
            continue
        for line in t.get("chiTiet") or []:
            for sku, qty in _line_units(line):
                key = (sale_d, sku)
                if key in units:
                    units[key] = max(0.0, units[key] - qty)
        returns_applied += 1

    # 3. Ngày mở bán: lô còn hạn tại ngày bắt đầu của cửa hàng (nhập trước hoặc sau đó) hoặc lần bán đầu tiên
    first_avail: Dict[str, date] = dict(first_sale)
    for lot in snap.coll("Lo_hang"):
        sku = lot.get("maSKU")
        hsd = parse_local_date(lot.get("hanSuDung"))
        nhap = parse_local_date(lot.get("ngayNhap"))
        if sku not in products or nhap is None or (hsd is not None and hsd < store_start):
            continue
        first_avail[sku] = min(first_avail.get(sku, nhap), nhap)
    sku_start = {
        s: max(store_start, d) for s, d in first_avail.items() if max(store_start, d) <= data_end
    }

    # 4. Ngày bị kiểm duyệt: hết hàng bán được ≥ 2 giờ trong ngày VN
    censored: Set[Tuple[date, str]] = set()
    window_end = _vn_midnight(data_end + timedelta(days=1))
    by_sku_events: Dict[str, List[Tuple[datetime, datetime]]] = defaultdict(list)
    for e in snap.collections.get("Su_kien_het_hang") or []:
        b, k = _instant(e.get("batDau")), _instant(e.get("ketThuc"))
        if e.get("maSKU") in sku_start and b is not None:
            by_sku_events[e["maSKU"]].append((b, min(k, window_end) if k else window_end))
    for sku, events in by_sku_events.items():
        hours: Dict[date, float] = defaultdict(float)
        for b, k in events:
            d = max(b.astimezone(VN_TZ).date(), sku_start[sku])
            while d <= data_end and _vn_midnight(d) < k:
                start, end = _vn_midnight(d), _vn_midnight(d + timedelta(days=1))
                overlap = (min(end, k) - max(start, b)).total_seconds() / 3600
                if overlap > 0:
                    hours[d] += overlap
                d += timedelta(days=1)
        censored.update((d, sku) for d, h in hours.items() if h >= CENSOR_MIN_HOURS)

    # 4b. Khách hỏi mà hết hàng → ngày đó bị kiểm duyệt (không cộng số lượng khách nói vào cầu)
    lost: Set[Tuple[date, str]] = set()
    for r in lost_sales_records(snap):
        d, sku = r["date"], r["sku"]
        if sku in sku_start and sku_start[sku] <= d <= data_end:
            lost.add((d, sku))
    lost_only = lost - censored
    censored |= lost

    # 5. Giá đơn vị cơ bản theo ngày (Lich_su_gia), lịch, thời tiết
    prices: Dict[str, List[Tuple[datetime, Optional[datetime], int]]] = defaultdict(list)
    for r in snap.collections.get("Lich_su_gia") or []:
        p = products.get(r.get("maSKU"))
        if p and r.get("maDonVi") == p.get("maDonVi") and r.get("hieuLucTu"):
            prices[p["maSKU"]].append((_instant(r["hieuLucTu"]), _instant(r.get("hieuLucDen")), int(r["giaBan"])))
    for rows in prices.values():
        rows.sort(key=lambda x: x[0])

    def price_on(sku: str, d: date) -> int:
        noon = datetime.combine(d, time(12), VN_TZ)
        rows = prices.get(sku) or []
        for f, t, g in rows:
            if f <= noon and (t is None or t > noon):
                return g
        if rows and noon < rows[0][0]:
            return rows[0][2]  # trước bản ghi lịch sử đầu tiên (dữ liệu khởi tạo) → giá đầu tiên đã biết
        return int(products[sku].get("giaBan") or 0)

    holidays, weather = _holidays(holidays_path), _weather(weather_path)
    tree = category_tree(snap)
    rows = []
    for sku in sorted(sku_start):
        p = products[sku]
        d = sku_start[sku]
        while d <= data_end:
            temp, rain = weather.get(d, (float("nan"), float("nan")))
            rows.append((
                d.isoformat(), sku, p.get("maDanhMuc"), p.get("maDonVi"), round(units.get((d, sku), 0.0), 3),
                price_on(sku, d), int(d.weekday() >= 5), holidays.get(d, 0), temp, rain,
                int((d, sku) in promo), REAL_PROVENANCE, tree.level1(p.get("maDanhMuc")) or p.get("maDanhMuc"),
                (d, sku) in censored,
            ))
            d += timedelta(days=1)
    frame = pd.DataFrame(rows, columns=FRAME_COLUMNS)
    real_days = (data_end - store_start).days + 1
    stats = {
        "invoiceCount": done,
        "cancelledInvoiceCount": cancelled,
        "offlineInvoiceCount": offline,
        "returnsApplied": returns_applied,
        "returnsIgnored": returns_ignored,
        "linesOutsideCatalog": outside_catalog,
        "censoredSkuDays": len(censored),
        "lostSalesSkuDays": len(lost),
        "lostSalesOnlyCensoredSkuDays": len(lost_only),
        "weatherMissingDays": sum(1 for i in range(real_days) if store_start + timedelta(days=i) not in weather),
    }
    return SalesHistory(frame, store_start, data_end, sku_start, stats)
