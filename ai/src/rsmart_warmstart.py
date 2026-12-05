"""Khởi động AI khi cửa hàng chưa đủ lịch sử bán thật (Phase 6 · S8 — chủ dự án chốt 19/11/2026).

Chủ dự án ĐỔI quyết định 17/11 ("không ghép lịch sử mô phỏng với hóa đơn thật"): khi DB rsmart có < 28 ngày hóa đơn thật,
AI-01 dùng LỊCH SỬ KHỞI ĐỘNG = 90 ngày gần nhất, ngày trước khi mở bán là MÔ PHỎNG (`MO_PHONG_KHOI_DONG`), từ ngày mở bán là
hóa đơn thật; mỗi ngày bán thật thay một ngày mô phỏng; đủ 28 ngày thật → chỉ dùng hóa đơn (hành vi S2). Ràng buộc chốt:
- Chỉ trong dữ liệu của AI — KHÔNG ghi gì vào DB rsmart (sổ kho, báo cáo, sổ quỹ giữ sạch).
- Đầu ra AI mang nhãn mô phỏng (isSynthetic = true); đề xuất AI-02/03/04 mặc định CHẠY NGẦM (web: aiVanHanh.cheDoHieuLuc).
- AI-05, học lại (retrain_real), theo dõi vận hành, độ co giãn, DEAD_STOCK vẫn CHỈ dùng hóa đơn thật (build_sales_history).
- Chỉ bật cho dữ liệu cửa hàng thật (nguồn MONGO / CACHE); bản demo / test (SEED) giữ nguyên. Tắt: RSMART_AI_KHOI_DONG=off.

Cách sinh (POC heuristic, chưa kiểm chứng — độ chính xác chỉ đo được khi có hóa đơn thật, bảng điểm hằng tuần):
- Mức bán gốc từng mặt hàng = trung bình 91 ngày cuối của bộ mô phỏng v2 (hiệu chỉnh theo danh mục RSMart); mặt hàng
  chưa có trong v2 → trung vị nhóm lá → nhóm cấp 1.
- Tổng doanh thu / ngày và nhịp theo thứ = hóa đơn THẬT của một cửa hàng tiện lợi Việt Nam (KiotViet 09/2026 —
  `ai/data/reference/khoi_dong_hieu_chinh.json`, chỉ số tổng hợp). KHÔNG lấy tỷ trọng nhóm hàng của cửa hàng đó (gần như
  không bán rau / thịt — sẽ kéo sai nhóm hàng tươi của RSMart).
- Hệ số ngày: thứ × lễ (vietnam_holidays.csv) × tuần lương × rằm / mùng 1 (trái cây) × thời tiết Đà Nẵng (quá khứ).
- Nhiễu Gamma–Poisson cố định theo (mặt hàng, ngày) → chạy lại cùng kết quả; đơn vị rời = số nguyên.

CLI:
  python ai/src/rsmart_warmstart.py --calibrate          # sinh lại file hiệu chỉnh từ hóa đơn KiotViet (cần file gốc)
  python ai/src/rsmart_warmstart.py --export [--date D]  # xuất lịch sử khởi động ra CSV để xem
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import zlib
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from rsmart_adapter import category_tree  # noqa: E402
from rsmart_data import RsmartSnapshot  # noqa: E402
from rsmart_sales_history import (  # noqa: E402
    FRAME_COLUMNS,
    HOLIDAYS_CSV,
    MIN_HISTORY_DAYS,
    REAL_PROVENANCE,
    WEATHER_CSV,
    WARM_START_PROVENANCE,
    SalesHistory,
    _holidays,
    _weather,
    build_sales_history,
)
from vn_lunar import calendar_features  # noqa: E402

WARM_PROVENANCE = WARM_START_PROVENANCE
WINDOW_DAYS = 90                      # chủ dự án: "lịch sử tầm 3 tháng"
BASE_WINDOW_DAYS = 91                 # mức bán gốc = trung bình 13 tuần cuối của bộ v2
GAMMA_SHAPE = 2.0                     # POC heuristic: độ phân tán ngày
PAYDAY_LIFT = 1.04                    # POC heuristic: tuần lương (ngày 1–5, 25–cuối tháng)
MUNG1_RAM_LIFT = {"DM_RAU_CU_TRAI_CAY": 1.10}   # POC heuristic: trái cây ngày rằm / mùng 1
HOLIDAY_LIFT = {"DM_DO_UONG": 1.25, "DM_BANH_KEO": 1.25, "DM_THIT_HAI_SAN": 1.2}  # POC (theo bộ sinh v2)
HOLIDAY_LIFT_DEFAULT = 1.08
COLD_DEFAULT_LEVEL = 0.2              # mặt hàng không có số liệu nhóm
REFERENCE_JSON = SRC.parent / "data" / "reference" / "khoi_dong_hieu_chinh.json"
EXPORT_DIR = SRC.parent / "data" / "processed" / "rsmart_khoi_dong"


def enabled(snap: RsmartSnapshot) -> bool:
    """Chỉ dữ liệu cửa hàng thật (MONGO / CACHE); tắt bằng RSMART_AI_KHOI_DONG=off."""
    if os.environ.get("RSMART_AI_KHOI_DONG", "").strip().lower() in ("off", "0", "false"):
        return False
    return snap.source in ("MONGO", "CACHE")


# ------------------------------------------------------------------------------------------------ hiệu chỉnh

def _month_stats(label: str, lines: pd.DataFrame, scale: pd.DataFrame, revenue_factor: float = 1.0) -> Dict[str, Any]:
    """Một tháng: số hóa đơn / ngày, doanh thu / ngày (bỏ thuốc lá, × hệ số ngày × hệ số phần không ghép được)."""
    days = len(scale)
    revenue = float((lines["value_vnd"] * lines["date"].map(scale["scale"])).sum()) * revenue_factor / days
    return {"thang": label, "soNgay": days, "hoaDonMoiNgay": round(float(scale["est_invoices"].mean()), 1),
            "doanhThuMoiNgayVnd": int(round(revenue, -3))}


def calibrate(path: Path = REFERENCE_JSON) -> Dict[str, Any]:
    """Chỉ số tổng hợp từ hóa đơn KiotViet thật (không tên người, không mã hóa đơn) → file tham chiếu (commit được).

    Tháng 09/2026 (bắt buộc) + 16–30/11/2026 (khi có file — 06/12/2026). Tháng 11 không có cột Mã / Nhóm hàng: dòng ghép
    được tên với tháng 9 biết nhóm (bỏ thuốc lá); phần không ghép được (~20% giá trị) giả định cùng tỷ lệ thuốc lá với
    phần ghép được. Nhịp theo thứ: số hóa đơn mỗi ngày ÷ trung bình tháng đó (khử chênh mức giữa hai tháng) rồi trung
    bình theo thứ; mức / ngày = trung bình theo số ngày của các tháng."""
    from kiotviet_data import RAW_PATH, USE_COLUMNS, load_clean
    clean = load_clean()
    months = [_month_stats("2026-09", clean["clean"].lines, clean["scale"])]
    rel = [clean["scale"]["est_invoices"] / clean["scale"]["est_invoices"].mean()]
    import kiotviet_forward_test as ft
    if ft.NOV_RAW.exists():
        nov = ft.load_nov(ft.NOV_RAW, pd.read_excel(RAW_PATH, usecols=USE_COLUMNS))
        v = nov["value_split"]
        known = v["matched_non_tobacco"] + v["matched_tobacco"]
        factor = 1.0 + (v["unmatched"] / known if known else 0.0)  # phần không ghép được, cùng tỷ lệ thuốc lá
        months.append(_month_stats("2026-11", nov["clean"].lines, nov["scale"], factor))
        rel.append(nov["scale"]["est_invoices"] / nov["scale"]["est_invoices"].mean())
    r = pd.concat(rel)
    by = r.groupby(pd.to_datetime(r.index).dayofweek).mean()
    days = sum(m["soNgay"] for m in months)
    ref = {
        "nguon": "Hóa đơn KiotViet " + " + ".join(m["thang"] for m in months)
                 + " của một cửa hàng tiện lợi Việt Nam (KHÔNG phải RSMart) — chỉ số tổng hợp",
        "soNgay": days,
        "hoaDonMoiNgay": round(sum(m["hoaDonMoiNgay"] * m["soNgay"] for m in months) / days, 1),
        "doanhThuMoiNgayVnd": int(round(sum(m["doanhThuMoiNgayVnd"] * m["soNgay"] for m in months) / days, -3)),
        "ghiChuDoanhThu": "Đã bỏ thuốc lá; số trong file × hệ số số hóa đơn (file chỉ có ~10% hóa đơn mỗi ngày). Tháng 11:"
                          " phần tên hàng không ghép được với tháng 9 giả định cùng tỷ lệ thuốc lá.",
        "nhipTheoThu": {str(d): round(float(by.get(d, by.mean()) / by.mean()), 4) for d in range(7)},
        "theoThang": months,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(ref, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return ref


def load_reference(path: Path = REFERENCE_JSON) -> Dict[str, Any]:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {"nhipTheoThu": {str(d): 1.0 for d in range(7)}, "doanhThuMoiNgayVnd": None, "nguon": "mặc định (thiếu file)"}


# ------------------------------------------------------------------------------------------------ mức bán gốc

def base_levels(snap: RsmartSnapshot, products: Dict[str, Dict[str, Any]], tree) -> Dict[str, float]:
    """Mức bán / ngày (đơn vị cơ bản) của từng mặt hàng đang kinh doanh, trước khi chỉnh tổng doanh thu."""
    from retailsmart_forecast_config import DATA_CSV_PATH
    from rsmart_training_data import load_training_frame
    v2 = load_training_frame(raw_df=pd.read_csv(DATA_CSV_PATH), snapshot=snap)
    v2["date"] = pd.to_datetime(v2["date"])
    recent = v2[v2["date"] > v2["date"].max() - pd.Timedelta(days=BASE_WINDOW_DAYS)]
    level = recent.groupby("sku")["sales_units"].mean().to_dict()
    by_leaf: Dict[str, list] = {}
    by_l1: Dict[str, list] = {}
    for sku, v in level.items():
        p = products.get(sku)
        if not p:
            continue
        by_leaf.setdefault(p.get("maDanhMuc"), []).append(v)
        by_l1.setdefault(tree.level1(p.get("maDanhMuc")) or p.get("maDanhMuc"), []).append(v)
    out: Dict[str, float] = {}
    for sku, p in products.items():
        if sku in level:
            out[sku] = float(level[sku])
            continue
        leaf = by_leaf.get(p.get("maDanhMuc"))
        l1 = by_l1.get(tree.level1(p.get("maDanhMuc")) or p.get("maDanhMuc"))
        out[sku] = float(np.median(leaf)) if leaf else float(np.median(l1)) if l1 else COLD_DEFAULT_LEVEL
    return out


def _rng(sku: str, d: date) -> np.random.Generator:
    return np.random.default_rng(zlib.crc32(f"{WARM_PROVENANCE}|{sku}|{d.isoformat()}".encode()))


def generate(snap: RsmartSnapshot, start: date, end: date, reference: Optional[Dict[str, Any]] = None) -> pd.DataFrame:
    """Lịch sử bán mô phỏng theo ngày × mặt hàng (hàng thường đang kinh doanh) cho [start, end] — FRAME_COLUMNS."""
    from kiotviet_extend import weather_multiplier
    ref = reference or load_reference()
    tree = category_tree(snap)
    units = {u["maDonVi"]: u for u in snap.coll("Don_vi_tinh")}
    products = {
        p["maSKU"]: p for p in snap.coll("San_pham")
        if p.get("loaiHang", "HANG_HOA") == "HANG_HOA" and p.get("dangKinhDoanh", True)
    }
    if end < start or not products:
        return pd.DataFrame(columns=FRAME_COLUMNS)
    level = base_levels(snap, products, tree)
    target = ref.get("doanhThuMoiNgayVnd")
    revenue = sum(level[s] * float(p.get("giaBan") or 0) for s, p in products.items())
    k_store = float(target) / revenue if target and revenue > 0 else 1.0
    dow_idx = {int(k): float(v) for k, v in (ref.get("nhipTheoThu") or {}).items()}
    holidays, weather = _holidays(HOLIDAYS_CSV), _weather(WEATHER_CSV)
    rows = []
    d = start
    while d <= end:
        hol = holidays.get(d, 0)
        cal = calendar_features(d)
        temp, rain = weather.get(d, (float("nan"), float("nan")))
        for sku in sorted(products):
            p = products[sku]
            l1 = tree.level1(p.get("maDanhMuc")) or p.get("maDanhMuc")
            m = dow_idx.get(d.weekday(), 1.0)
            if hol:
                m *= HOLIDAY_LIFT.get(l1, HOLIDAY_LIFT_DEFAULT)
            if cal["is_payday"]:
                m *= PAYDAY_LIFT
            if cal["is_mung1_ram"]:
                m *= MUNG1_RAM_LIFT.get(l1, 1.0)
            if not np.isnan(temp):
                m *= weather_multiplier(temp, 0.0 if np.isnan(rain) else rain, l1)
            mu = level[sku] * k_store * m
            g = _rng(sku, d)
            lam = mu * g.gamma(GAMMA_SHAPE, 1.0 / GAMMA_SHAPE)
            u = units.get(p.get("maDonVi"), {})
            qty = round(float(lam), 2) if u.get("choPhepSoLe") else float(g.poisson(lam))
            rows.append((
                d.isoformat(), sku, p.get("maDanhMuc"), p.get("maDonVi"), qty, int(p.get("giaBan") or 0),
                int(d.weekday() >= 5), hol, temp, rain, 0, WARM_PROVENANCE, l1, False,
            ))
        d += timedelta(days=1)
    return pd.DataFrame(rows, columns=FRAME_COLUMNS)


# ------------------------------------------------------------------------------------------------ lịch sử cho AI-01

def build_ai_history(snap: RsmartSnapshot, as_of: Optional[date] = None, real: Optional[SalesHistory] = None) -> SalesHistory:
    """Lịch sử cho AI-01: hóa đơn thật nếu đủ 28 ngày; ngược lại (dữ liệu cửa hàng thật) ghép lịch sử khởi động 90 ngày."""
    real = real if real is not None else build_sales_history(snap, as_of=as_of)
    real_days = (real.data_end - real.store_start).days + 1 if real.has_real_data else 0
    if real_days >= MIN_HISTORY_DAYS or not enabled(snap):
        return real
    if as_of is None:  # như build_sales_history: ngày đọc dữ liệu (giờ VN)
        from datetime import datetime
        from rsmart_data import VN_TZ, parse_local_date
        as_of = parse_local_date(snap.read_at) or datetime.now(VN_TZ).date()
    end = real.data_end if real.has_real_data else as_of - timedelta(days=1)
    start = end - timedelta(days=WINDOW_DAYS - 1)
    syn_end = (real.store_start - timedelta(days=1)) if real.has_real_data else end
    syn = generate(snap, start, syn_end)
    frame = pd.concat([syn, real.frame], ignore_index=True) if real.has_real_data else syn
    sku_start = {s: start for s in syn["sku"].unique()} if len(syn) else {}
    for s, d in real.sku_start.items():
        sku_start.setdefault(s, d)
    stats = dict(real.stats)
    stats["warmStart"] = {
        "nguon": WARM_PROVENANCE,
        "windowDays": WINDOW_DAYS,
        "syntheticDays": (syn_end - start).days + 1 if syn_end >= start else 0,
        "realDays": real_days,
        "realStart": real.store_start.isoformat() if real.store_start else None,
        "tatKhiDuNgayThat": MIN_HISTORY_DAYS,
        "thamChieu": load_reference().get("nguon"),
    }
    return SalesHistory(frame, start, end, sku_start, stats, warm_start=True,
                        real_start=real.store_start, real_days=real_days)


def recent_history(history: SalesHistory, days: int = 28) -> Dict[str, Any]:
    """28 ngày gần nhất (theo mặt hàng) để màn dự báo vẽ cạnh dự báo khi đang khởi động."""
    end = history.data_end
    start = end - timedelta(days=days - 1)
    f = history.frame[pd.to_datetime(history.frame["date"]) >= pd.Timestamp(start)]
    piv = f.pivot_table(index="date", columns="sku", values="sales_units", aggfunc="sum").reindex(
        [(start + timedelta(days=i)).isoformat() for i in range(days)]
    ).fillna(0.0)
    return {"tuNgay": start.isoformat(), "soNgay": days,
            "sku": {s: [round(float(x), 2) for x in piv[s].tolist()] for s in piv.columns}}


def main() -> None:
    ap = argparse.ArgumentParser(description="Lịch sử khởi động AI (MO_PHONG_KHOI_DONG)")
    ap.add_argument("--calibrate", action="store_true", help="Sinh lại file hiệu chỉnh từ hóa đơn KiotViet")
    ap.add_argument("--export", action="store_true", help="Xuất lịch sử khởi động ra CSV")
    ap.add_argument("--date", type=str, default=None, help="Ngày đánh giá YYYY-MM-DD (mặc định hôm nay giờ VN)")
    ap.add_argument("--source", type=str, default=None)
    args = ap.parse_args()
    if args.calibrate:
        print(json.dumps(calibrate(), ensure_ascii=False, indent=2))
    if args.export:
        from rsmart_data import load_snapshot
        snap = load_snapshot(args.source)
        as_of = date.fromisoformat(args.date) if args.date else None
        h = build_ai_history(snap, as_of=as_of)
        if not getattr(h, "warm_start", False):
            print("Không ở chế độ khởi động (đủ 28 ngày hóa đơn thật, nguồn seed, hoặc đã tắt).")
            return
        EXPORT_DIR.mkdir(parents=True, exist_ok=True)
        out = EXPORT_DIR / f"lich_su_khoi_dong_{h.data_end.isoformat()}.csv.gz"
        h.frame.to_csv(out, index=False, compression={"method": "gzip", "mtime": 0})
        daily = h.frame.groupby("date")["sales_units"].sum()
        print(json.dumps({"file": str(out.relative_to(SRC.parent.parent)), "rows": len(h.frame),
                          "skus": int(h.frame["sku"].nunique()), "from": h.store_start.isoformat(),
                          "to": h.data_end.isoformat(), "unitsPerDay": round(float(daily.mean()), 1),
                          **h.stats["warmStart"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
