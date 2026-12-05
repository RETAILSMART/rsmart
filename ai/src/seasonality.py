"""Mùa vụ, lễ tết & thời tiết → hệ số nhu cầu theo nhóm hàng (Phase 6 · S9 — chủ dự án chốt 19/11/2026).

Dự báo chính khi chạy trên dữ liệu cửa hàng là trung bình 14 ngày: nó phản ánh mức bán của 14 ngày vừa qua nhưng KHÔNG biết
Tết, Trung thu, rằm tháng Bảy hay mùa mưa sắp tới. Module này nhân dự báo với hệ số TƯƠNG ĐỐI:

    hệ số(ngày t) = F(t) / trung bình F(d) trên 14 ngày gốc (không tính thời tiết)

trong đó F = Π (1 + % mùa) × Π (1 + % lễ tết theo giai đoạn) × (1 + % thời tiết dự báo), giới hạn trong `gioiHanHeSo`.
Chia cho mức của 14 ngày gốc để mùa hiện tại (đã có sẵn trong trung bình) không bị tính hai lần.

Nguồn hệ số: `ai/data/reference/mua_vu_mac_dinh.json` (POC heuristic, chưa kiểm chứng) ghép với phần chủ cửa hàng đã sửa
(`Cau_hinh.ai.muaVu`, DMC-29 — AI chỉ đọc). Thời tiết: dự báo Open-Meteo tối đa 16 ngày (INV-10: phát hành ≤ ngày gốc),
chỉ gửi tọa độ trung tâm Đà Nẵng; không lấy được → bỏ phần thời tiết (không đoán). Chỉ gọi mạng khi chạy trên dữ liệu
cửa hàng (MONGO / CACHE); tắt: RSMART_AI_THOI_TIET=off.
"""

from __future__ import annotations

import copy
import json
import os
import urllib.request
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

import pandas as pd

from vn_lunar import tet, to_lunar

SRC = Path(__file__).resolve().parent
REFERENCE_JSON = SRC.parent / "data" / "reference" / "mua_vu_mac_dinh.json"
WEATHER_HISTORY_CSV = SRC.parent / "data" / "processed" / "danang_weather_cleaned.csv"
WEATHER_FORECAST_CACHE = SRC.parent / "data" / "processed" / "thoi_tiet_du_bao.json"
DA_NANG = (16.0544, 108.2022)          # trung tâm thành phố (không phải địa chỉ cửa hàng)
OPEN_METEO_URL = (
    "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
    "&daily=temperature_2m_max,precipitation_sum&timezone=Asia%2FHo_Chi_Minh&forecast_days=16"
)
WEATHER_CACHE_MAX_AGE_HOURS = 36       # POC heuristic: dự báo cũ hơn thì không dùng
BASE_WINDOW_DAYS = 14                  # khớp trung bình 14 ngày
CALENDAR_DAYS = 60                     # màn Lịch mùa vụ
SEASONAL_PROVENANCE = "MUA_VU_LE_TET_UOC_LUONG"


# ------------------------------------------------------------------------------------------------ bảng hệ số

def load_defaults(path: Path = REFERENCE_JSON) -> Dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _pct_map(rows: Iterable[Dict[str, Any]]) -> Dict[str, int]:
    return {r["maDanhMuc"]: int(r["phanTram"]) for r in rows}


def effective_table(snap=None, defaults: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Bảng mặc định ghép phần chủ cửa hàng đã sửa (Cau_hinh.ai.muaVu: [{ma, bat, heSo?, giaiDoan?, ...}])."""
    table = copy.deepcopy(defaults or load_defaults())
    overrides: Dict[str, Dict[str, Any]] = {}
    if snap is not None:
        try:
            cfg = (snap.coll("Cau_hinh") or [{}])[0]
        except KeyError:
            cfg = {}
        for o in ((cfg.get("ai") or {}).get("muaVu") or []):
            overrides[o["ma"]] = o
    edited = 0

    def apply(item: Dict[str, Any]) -> None:
        nonlocal edited
        item.setdefault("bat", True)
        item["daSua"] = False
        o = overrides.get(item["ma"])
        if not o:
            return
        edited += 1
        item["daSua"] = True
        item["bat"] = bool(o.get("bat", True))
        if o.get("heSo") is not None and "giaiDoan" not in item:
            item["heSo"] = _pct_map(o["heSo"])
        if o.get("giaiDoan") is not None and "giaiDoan" in item:
            item["giaiDoan"] = [
                {"tu": int(g["tu"]), "den": int(g["den"]), "ten": g.get("ten") or "", "heSo": _pct_map(g["heSo"])}
                for g in o["giaiDoan"]
            ]
        if o.get("ngaySua"):
            item["ngaySua"] = str(o["ngaySua"])

    for it in table["mua"]:
        apply(it)
    for it in table["suKien"]:
        apply(it)
    for it in table["thoiTiet"]["quyTac"]:
        apply(it)
    table["soMucDaSua"] = edited
    return table


def category_codes(table: Dict[str, Any]) -> List[str]:
    """Mọi mã nhóm hàng xuất hiện trong bảng (trừ '*')."""
    out = set()
    for it in table["mua"] + table["thoiTiet"]["quyTac"]:
        out |= set(it["heSo"])
    for it in table["suKien"]:
        for g in it["giaiDoan"]:
            out |= set(g["heSo"])
    out.discard("*")
    return sorted(out)


# ------------------------------------------------------------------------------------------------ ngày lễ

@lru_cache(maxsize=256)
def lunar_to_solar(lunar_year: int, month: int, day: int) -> Optional[date]:
    """Ngày dương của (ngày, tháng) âm lịch thường (không nhuận) trong năm âm `lunar_year`."""
    d = tet(lunar_year)
    for _ in range(390):
        lu = to_lunar(d)
        if lu.month == month and lu.day == day and not lu.leap:
            return d
        d += timedelta(days=1)
    return None


def event_dates(item: Dict[str, Any], start: date, end: date) -> List[date]:
    """Ngày diễn ra sự kiện (mốc 0) sao cho mọi giai đoạn của nó có thể chạm khoảng [start, end]."""
    lo = min(g["tu"] for g in item["giaiDoan"])
    hi = max(g["den"] for g in item["giaiDoan"])
    a, b = start - timedelta(days=hi), end - timedelta(days=lo)
    out: List[date] = []
    if item["lich"] == "DUONG":
        for y in range(a.year, b.year + 1):
            try:
                d = date(y, item["thang"], item["ngay"])
            except ValueError:
                continue
            if a <= d <= b:
                out.append(d)
    elif item["lich"] == "AM":
        for y in range(a.year - 1, b.year + 1):
            d = lunar_to_solar(y, item["thang"], item["ngay"])
            if d and a <= d <= b:
                out.append(d)
    elif item["lich"] == "AM_HANG_THANG":
        d = a
        days = set(item["ngayAm"])
        while d <= b:
            if to_lunar(d).day in days:
                out.append(d)
            d += timedelta(days=1)
    return sorted(set(out))


# ------------------------------------------------------------------------------------------------ thời tiết

@lru_cache(maxsize=2)
def monthly_normal_tmax(path: Path = WEATHER_HISTORY_CSV) -> Dict[int, float]:
    if not path.exists():
        return {}
    df = pd.read_csv(path, usecols=["date", "temperature_2m_max"])
    df["m"] = pd.to_datetime(df["date"]).dt.month
    return {int(m): float(v) for m, v in df.groupby("m")["temperature_2m_max"].mean().items()}


def _weather_enabled(snap) -> bool:
    if os.environ.get("RSMART_AI_THOI_TIET", "").strip().lower() in ("off", "0", "false"):
        return False
    return snap is not None and getattr(snap, "source", "") in ("MONGO", "CACHE")


def _parse_open_meteo(payload: Dict[str, Any]) -> Dict[str, Tuple[float, float]]:
    d = payload.get("daily") or {}
    out = {}
    for day, tmax, rain in zip(d.get("time") or [], d.get("temperature_2m_max") or [], d.get("precipitation_sum") or []):
        if tmax is None:
            continue
        out[str(day)] = (float(tmax), float(rain or 0.0))
    return out


def load_weather_forecast(snap=None, now: Optional[datetime] = None, fetch=None) -> Dict[str, Any]:
    """{'nguon', 'layLuc', 'ngay': {YYYY-MM-DD: (nhiệt cao, lượng mưa)}, 'lyDo'?}. Không lấy được → ngay rỗng + lý do."""
    now = now or datetime.now(timezone.utc)
    if not _weather_enabled(snap):
        return {"nguon": None, "layLuc": None, "ngay": {}, "lyDo": "Chỉ lấy dự báo thời tiết khi chạy trên dữ liệu cửa hàng."}
    err = None
    try:
        if fetch is None:
            url = OPEN_METEO_URL.format(lat=DA_NANG[0], lon=DA_NANG[1])
            req = urllib.request.Request(url, headers={"User-Agent": "rsmart-ai/1.0"})
            with urllib.request.urlopen(req, timeout=8) as resp:  # noqa: S310 — URL cố định
                payload = json.loads(resp.read().decode("utf-8"))
        else:
            payload = fetch()
        days = _parse_open_meteo(payload)
        if days:
            data = {"nguon": "OPEN_METEO", "layLuc": now.isoformat().replace("+00:00", "Z"), "ngay": days}
            WEATHER_FORECAST_CACHE.parent.mkdir(parents=True, exist_ok=True)
            tmp = WEATHER_FORECAST_CACHE.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            tmp.replace(WEATHER_FORECAST_CACHE)
            return {**data, "ngay": {k: tuple(v) for k, v in days.items()}}
        err = "dịch vụ thời tiết trả về rỗng"
    except Exception as e:  # mạng / dịch vụ lỗi — không làm hỏng lượt chạy AI
        err = type(e).__name__
    if WEATHER_FORECAST_CACHE.exists():
        try:
            data = json.loads(WEATHER_FORECAST_CACHE.read_text(encoding="utf-8"))
            at = datetime.fromisoformat(str(data["layLuc"]).replace("Z", "+00:00"))
            if (now - at).total_seconds() <= WEATHER_CACHE_MAX_AGE_HOURS * 3600:
                return {"nguon": "OPEN_METEO_BAN_LUU", "layLuc": data["layLuc"],
                        "ngay": {k: tuple(v) for k, v in data["ngay"].items()}, "lyDo": f"Không lấy mới được ({err})."}
        except Exception:
            pass
    return {"nguon": None, "layLuc": None, "ngay": {}, "lyDo": f"Không lấy được dự báo thời tiết ({err}) — bỏ phần thời tiết."}


# ------------------------------------------------------------------------------------------------ hệ số

class SeasonalModel:
    def __init__(self, table: Dict[str, Any], parents: Dict[str, Optional[str]],
                 weather: Optional[Dict[str, Tuple[float, float]]] = None, normals: Optional[Dict[int, float]] = None):
        self.table = table
        self.parents = parents
        self.weather = weather or {}
        self.normals = normals if normals is not None else monthly_normal_tmax()
        self.lo, self.hi = table.get("gioiHanHeSo") or (0.3, 3.0)
        self._events: Dict[Tuple[date, date], List[Tuple[Dict, Dict, date]]] = {}
        self._base: Dict[Tuple[Optional[str], date, Tuple[Tuple[int, float], ...]], float] = {}

    def chain(self, cat: Optional[str]) -> List[str]:
        out, seen = [], set()
        while cat and cat not in seen:
            out.append(cat)
            seen.add(cat)
            cat = self.parents.get(cat)
        return out + ["*"]

    @staticmethod
    def pct_for(he_so: Dict[str, int], chain: List[str]) -> Optional[int]:
        for c in chain:
            if c in he_so:
                return he_so[c]
        return None

    def _phases_on(self, d: date) -> List[Tuple[Dict, Dict]]:
        key = (date(d.year, 1, 1), date(d.year, 12, 31))
        if key not in self._events:
            occ = []
            for it in self.table["suKien"]:
                if not it.get("bat", True):
                    continue
                for e in event_dates(it, key[0] - timedelta(days=40), key[1] + timedelta(days=40)):
                    occ.append((it, e))
            self._events[key] = occ
        out = []
        for it, e in self._events[key]:
            off = (d - e).days
            for g in it["giaiDoan"]:
                if g["tu"] <= off <= g["den"]:
                    out.append((it, g))
        return out

    def weather_rules(self, d: date) -> List[Dict[str, Any]]:
        w = self.weather.get(d.isoformat())
        if not w:
            return []
        tmax, rain = w
        normal = self.normals.get(d.month)
        out = []
        for r in self.table["thoiTiet"]["quyTac"]:
            if not r.get("bat", True):
                continue
            hit = False
            if ("nhietCaoTrenTrungBinh" in r and normal is not None and tmax >= normal + r["nhietCaoTrenTrungBinh"]
                    and tmax >= r.get("vaNhietCaoTu", float("-inf"))):
                hit = True
            if "hoacNhietCaoTu" in r and tmax >= r["hoacNhietCaoTu"]:
                hit = True
            if "luongMuaTu" in r and rain >= r["luongMuaTu"]:
                hit = True
            if "nhietCaoDuoiTrungBinh" in r and normal is not None and tmax <= normal - r["nhietCaoDuoiTrungBinh"]:
                hit = True
            if hit:
                out.append(r)
        return out

    def contributions(self, cat: Optional[str], d: date, weather: bool = True) -> List[Dict[str, Any]]:
        """Các mục đang tác động lên nhóm hàng `cat` ngày `d`: [{ma, ten, loai, phanTram}]."""
        ch = self.chain(cat)
        out = []
        for it in self.table["mua"]:
            if it.get("bat", True) and d.month in it["thang"]:
                p = self.pct_for(it["heSo"], ch)
                if p:
                    out.append({"ma": it["ma"], "ten": it["ten"], "loai": "MUA", "phanTram": p})
        for it, g in self._phases_on(d):
            p = self.pct_for(g["heSo"], ch)
            if p:
                out.append({"ma": it["ma"], "ten": f"{it['ten']} — {g.get('ten') or ''}".rstrip(" —"), "loai": "LE_TET",
                            "phanTram": p})
        if weather:
            for r in self.weather_rules(d):
                p = self.pct_for(r["heSo"], ch)
                if p:
                    out.append({"ma": r["ma"], "ten": r["ten"], "loai": "THOI_TIET", "phanTram": p})
        return out

    def level(self, cat: Optional[str], d: date, weather: bool = True) -> float:
        f = 1.0
        for c in self.contributions(cat, d, weather):
            f *= 1.0 + c["phanTram"] / 100.0
        return min(max(f, self.lo), self.hi)

    def relative_factor(self, cat: Optional[str], target: date, origin: date,
                        base_days: int = BASE_WINDOW_DAYS,
                        base_mix: Optional[Sequence[Tuple[int, float]]] = None) -> float:
        """Mức ngày mục tiêu ÷ mức trung bình của cửa sổ gốc; `base_mix` = [(số ngày, trọng số)…] cho phương pháp trộn
        nhiều cửa sổ (TB_CO_VE)."""
        mix = tuple(base_mix) if base_mix else ((base_days, 1.0),)
        key = (cat, origin, mix)
        if key not in self._base:
            total = 0.0
            for days, w in mix:
                base = [self.level(cat, origin - timedelta(days=i), weather=False) for i in range(days)]
                total += w * sum(base) / len(base)
            self._base[key] = total / sum(w for _, w in mix)
        ref = self._base[key]
        return min(max(self.level(cat, target) / ref, self.lo), self.hi)

    def calendar(self, start: date, days: int = CALENDAR_DAYS) -> List[Dict[str, Any]]:
        """Lịch theo ngày: mùa, lễ tết (giai đoạn), thời tiết, nhóm hàng tăng / giảm (%)."""
        codes = category_codes(self.table)
        out = []
        for i in range(days):
            d = start + timedelta(days=i)
            w = self.weather.get(d.isoformat())
            groups = {}
            for c in codes:
                f = self.level(c, d)
                if abs(f - 1.0) >= 0.005:
                    groups[c] = round((f - 1.0) * 100)
            out.append({
                "ngay": d.isoformat(),
                "mua": [it["ma"] for it in self.table["mua"] if it.get("bat", True) and d.month in it["thang"]],
                "suKien": [{"ma": it["ma"], "ten": it["ten"], "giaiDoan": g.get("ten") or ""} for it, g in self._phases_on(d)],
                "thoiTiet": ({"nhietCao": w[0], "luongMua": w[1], "quyTac": [r["ma"] for r in self.weather_rules(d)]}
                             if w else None),
                "nhom": groups,
            })
        return out


def category_parents(snap) -> Dict[str, Optional[str]]:
    return {c["maDanhMuc"]: c.get("maDanhMucCha") for c in snap.coll("Danh_muc")}


def build_model(snap, weather: Optional[Dict[str, Any]] = None) -> Tuple[SeasonalModel, Dict[str, Any]]:
    table = effective_table(snap)
    weather = weather if weather is not None else load_weather_forecast(snap)
    return SeasonalModel(table, category_parents(snap), weather.get("ngay") or {}), weather


def public_table(table: Dict[str, Any]) -> Dict[str, Any]:
    """Bảng hiệu lực gửi kèm envelope (màn Lịch mùa vụ hiện + sửa)."""
    return {
        "phienBan": table.get("phienBan"),
        "ghiChu": table.get("ghiChu"),
        "soMucDaSua": table.get("soMucDaSua", 0),
        "mua": table["mua"],
        "suKien": table["suKien"],
        "thoiTiet": table["thoiTiet"],
    }
