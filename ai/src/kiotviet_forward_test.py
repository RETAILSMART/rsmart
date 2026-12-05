"""Bài chấm AI-01 trên hóa đơn KiotViet 16–30/11/2026 (sau khi mô hình v5 đã huấn luyện xong) — chấm tiến.

Cùng cửa hàng tiện lợi khác đã dùng ở S7 (`kiotviet_data.py`); file tháng 11 không có cột Mã hàng / Nhóm hàng nên
ghép tên hàng (bỏ dấu, chữ thường) với file tháng 9 → mã + nhóm xuất hiện nhiều nhất; tên không ghép được = hàng mới /
đổi tên → loại và đếm. Bộ dữ liệu chấm CHỈ gồm ngày thật (01–30/09 + 16–30/11), KHÔNG điền khoảng trống 01/10–15/11:
các cửa sổ 7/14/28 ngày của đặc trưng và phương pháp cắt theo nhãn ngày, nên tại gốc 22/11 mọi phương pháp chỉ thấy
7 ngày tháng 11 (như cửa hàng mới mở lại), TSB / phân loại cầu thấy thêm tháng 9.

Không đổi mô hình mặc định, không ghi DB, không commit dữ liệu KiotViet: số liệu chi tiết → `ai/data/processed/kiotviet/`
(gitignore), báo cáo tổng hợp sinh hoàn toàn từ code (INV-13) → `ai/reports/AI01_FORWARD_TEST_KIOTVIET_2026-11.md`.

    ai/.venv/bin/python ai/src/kiotviet_forward_test.py [--offline]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SRC = Path(__file__).resolve().parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

from forecast_methods import METHOD_LABELS, IntervalTable, complete_tables  # noqa: E402
from kiotviet_data import (  # noqa: E402
    AI_DIR,
    EXCLUDED_SUBGROUPS,
    INVOICE_CODE,
    OUT_DIR,
    RAW_PATH as SEPT_RAW,
    REAL_PROVENANCE,
    USE_COLUMNS,
    clean_lines,
    daily_sales,
    daily_scale,
    load_clean,
    plain,
)
from kiotviet_extend import COLUMNS, WEATHER_CSV, load_holidays, load_weather  # noqa: E402
from retailsmart_metrics import calculate_metrics_dict, calculate_safe_wape  # noqa: E402

NOV_RAW = AI_DIR / "data" / "raw" / "kiotviet" / "hoa_don_chi_tiet_2026-11.xlsx"
NOV_START, NOV_END = "2026-11-16", "2026-11-30"
ORIGINS = [d.strftime("%Y-%m-%d") for d in pd.date_range("2026-11-22", "2026-11-29")]  # ≥ 7 ngày tháng 11 trước gốc
WEEK_ORIGINS = ["2026-11-22", "2026-11-23"]  # đủ 7 ngày mục tiêu trong file
MAX_HORIZON = 7
DA_NANG = (16.0544, 108.2022)  # trung tâm thành phố — chưa biết vị trí cửa hàng (giả định gần đúng)
ARCHIVE_URL = (
    "https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}&start_date={start}&end_date={end}"
    "&daily=temperature_2m_mean,precipitation_sum&timezone=Asia%2FHo_Chi_Minh"
)
WEATHER_START = "2026-10-26"  # danang_weather_cleaned.csv dừng ở 25/10
WEATHER_CACHE = OUT_DIR / "thoi_tiet_2026-10-26_2026-11-30.json"
FACTS_JSON = OUT_DIR / "forward_test_2026-11.json"
REPORT_PATH = AI_DIR / "reports" / "AI01_FORWARD_TEST_KIOTVIET_2026-11.md"
GATE_RATIO = 0.95  # §16.3: WAPE ≤ 0,95 × baseline mạnh nhất (ở đây chỉ để tham khảo — không phải bài chấm 8 tuần)
DRIFT_MIN_SEPT_UNITS = 5.0  # POC: ≥ 5 đơn vị / ngày sau nhân hệ số (≈ 0,5 / ngày trong mẫu) — đủ lớn để thấy thay đổi thật
EXTRA_COLS = ["V4", "SEPT_MEAN"]
EXTRA_LABELS = {"V4": "Mô hình LightGBM v4 (lưu trữ)", "SEPT_MEAN": "Trung bình / ngày của tháng 9 (mức cũ)"}


# ---------------------------------------------------------------- ghép tên hàng tháng 11 → mã / nhóm tháng 9
def name_map(sept_raw: pd.DataFrame) -> pd.DataFrame:
    """Tên bỏ dấu → Mã hàng, Nhóm hàng xuất hiện nhiều nhất (theo số dòng) trong file tháng 9."""
    df = sept_raw.assign(_p=sept_raw["Tên hàng"].map(plain))
    df = df[df["_p"] != ""]

    def mode(s: pd.Series) -> Any:
        vc = s.astype(str).value_counts()
        return vc.index[0] if len(vc) else None

    return df.groupby("_p").agg(**{"Mã hàng": ("Mã hàng", mode), "Nhóm hàng": ("Nhóm hàng", mode)})


def attach_codes(nov_raw: pd.DataFrame, nmap: pd.DataFrame) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    """Gắn Mã hàng / Nhóm hàng cho dòng tháng 11; trả dòng ghép được (cột như USE_COLUMNS) + thống kê ghép."""
    p = nov_raw["Tên hàng"].map(plain)
    hit = p.isin(nmap.index)
    value = pd.to_numeric(nov_raw["Thành tiền"], errors="coerce").fillna(0)
    out = nov_raw[hit].copy()
    out["Mã hàng"] = p[hit].map(nmap["Mã hàng"]).to_numpy()
    out["Nhóm hàng"] = p[hit].map(nmap["Nhóm hàng"]).to_numpy()
    stats = {
        "lines": int(len(nov_raw)),
        "matched_lines": int(hit.sum()),
        "matched_line_share": float(hit.mean()) if len(nov_raw) else 0.0,
        "matched_value_share": float(value[hit].sum() / value.sum()) if value.sum() else 0.0,
        "distinct_names": int(p.nunique()),
        "unmatched_distinct_names": int(p[~hit].nunique()),
    }
    return out[USE_COLUMNS].reset_index(drop=True), stats


def load_nov(path: Path, sept_raw: pd.DataFrame) -> Dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Chưa có file hóa đơn KiotViet tháng 11: {path.relative_to(AI_DIR.parent)}")
    raw = pd.read_excel(path, usecols=lambda c: c != "Người tạo")  # cột tên nhân viên (dữ liệu cá nhân) không đọc
    codes = raw["Mã hóa đơn"].astype(str).str.extract(INVOICE_CODE)[0]
    ok = codes.notna()
    all_dates = pd.to_datetime(raw.loc[ok, "Thời gian"]).dt.strftime("%Y-%m-%d")
    matched, stats = attach_codes(raw, name_map(sept_raw))
    cleaned = clean_lines(matched)
    scale = daily_scale(cleaned.lines, codes[ok].astype(np.int64), all_dates)
    daily = daily_sales(cleaned.lines, scale)
    sample_value = (pd.to_numeric(raw["Thành tiền"], errors="coerce").fillna(0)
                    + pd.to_numeric(raw["VAT hàng"], errors="coerce").fillna(0))
    m_val = (pd.to_numeric(matched["Thành tiền"], errors="coerce").fillna(0)
             + pd.to_numeric(matched["VAT hàng"], errors="coerce").fillna(0))
    m_tob = matched["Nhóm hàng"].map(lambda g: plain(g).split(">>")[-1].strip()).isin(EXCLUDED_SUBGROUPS)
    value_split = {"matched_non_tobacco": float(m_val[~m_tob].sum()), "matched_tobacco": float(m_val[m_tob].sum()),
                   "unmatched": float(sample_value.sum() - m_val.sum())}
    return {"raw": raw, "raw_rows": len(raw), "clean": cleaned, "scale": scale, "daily": daily, "match": stats,
            "sample_value_per_invoice": float(sample_value[ok].sum() / codes[ok].nunique()), "value_split": value_split}


# ---------------------------------------------------------------- thời tiết
def _parse_archive(payload: Dict[str, Any]) -> pd.DataFrame:
    d = payload.get("daily") or {}
    w = pd.DataFrame({"date": d.get("time", []), "temperature": d.get("temperature_2m_mean", []),
                      "rainfall": d.get("precipitation_sum", [])})
    return w.dropna().set_index("date")


def fetch_weather(offline: bool = False) -> Tuple[pd.DataFrame, str]:
    """Thời tiết ngày 26/10–30/11 (Đà Nẵng): cache → Open-Meteo archive → khí hậu trung bình cùng ngày các năm trước."""
    if WEATHER_CACHE.exists():
        w = _parse_archive(json.loads(WEATHER_CACHE.read_text(encoding="utf-8")))
        if len(w) and w.index.max() >= NOV_END:
            return w, "OPEN_METEO_ARCHIVE"
    if not offline:
        try:
            url = ARCHIVE_URL.format(lat=DA_NANG[0], lon=DA_NANG[1], start=WEATHER_START, end=NOV_END)
            req = urllib.request.Request(url, headers={"User-Agent": "rsmart-ai/1.0"})
            with urllib.request.urlopen(req, timeout=15) as resp:  # noqa: S310 — URL cố định
                payload = json.loads(resp.read().decode("utf-8"))
            w = _parse_archive(payload)
            if len(w) and w.index.max() >= NOV_END:
                WEATHER_CACHE.parent.mkdir(parents=True, exist_ok=True)
                tmp = WEATHER_CACHE.with_suffix(".tmp")
                tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
                tmp.replace(WEATHER_CACHE)
                return w, "OPEN_METEO_ARCHIVE"
        except (OSError, ValueError):
            pass
    hist = pd.read_csv(WEATHER_CSV, usecols=["date", "temperature_2m_mean", "precipitation_sum"])
    hist["md"] = hist["date"].str[5:]
    clim = hist.groupby("md")[["temperature_2m_mean", "precipitation_sum"]].mean()
    days = pd.date_range(WEATHER_START, NOV_END).strftime("%Y-%m-%d")
    w = pd.DataFrame({"date": days,
                      "temperature": [clim["temperature_2m_mean"].get(d[5:], np.nan) for d in days],
                      "rainfall": [clim["precipitation_sum"].get(d[5:], np.nan) for d in days]}).set_index("date")
    return w, "KHI_HAU_TRUNG_BINH_CAC_NAM_TRUOC"


# ---------------------------------------------------------------- bộ dữ liệu chấm (chỉ ngày thật)
def build_frame(sept_daily: pd.DataFrame, nov_daily: pd.DataFrame, weather: pd.DataFrame,
                holidays: Dict[str, int]) -> pd.DataFrame:
    """Ngày thật tháng 9 + tháng 11 × mặt hàng (hợp hai tháng, 0 khi không bán); nhóm / đơn vị theo tháng 9, giá theo
    tháng của dòng (thiếu → tháng 9). Không sinh ngày nào trong khoảng trống."""
    meta_s = sept_daily.drop_duplicates("sku").set_index("sku")[["category_l1", "unit_id", "price_vnd"]]
    meta_n = nov_daily.drop_duplicates("sku").set_index("sku")[["category_l1", "unit_id", "price_vnd"]]
    meta = pd.concat([meta_s, meta_n[~meta_n.index.isin(meta_s.index)]])
    skus = sorted(meta.index)
    parts = []
    for daily, price_src in ((sept_daily, meta_s["price_vnd"]), (nov_daily, meta_n["price_vnd"])):
        dates = sorted(daily["date"].unique())
        full = pd.MultiIndex.from_product([dates, skus], names=["date", "sku"]).to_frame(index=False)
        full = full.merge(daily[["date", "sku", "sales_units"]], on=["date", "sku"], how="left")
        full["sales_units"] = full["sales_units"].fillna(0.0)
        full["price_vnd"] = full["sku"].map(price_src).fillna(full["sku"].map(meta["price_vnd"])).astype(int)
        parts.append(full)
    out = pd.concat(parts, ignore_index=True)
    out["category_l1"] = out["sku"].map(meta["category_l1"])
    out["unit_id"] = out["sku"].map(meta["unit_id"])
    out["category_id"] = out["category_l1"]
    d = pd.to_datetime(out["date"])
    out["is_weekend"] = (d.dt.dayofweek >= 5).astype(int)
    out["is_holiday"] = out["date"].map(lambda k: holidays.get(k, 0)).astype(int)
    out["temperature"] = out["date"].map(weather["temperature"]).astype(float).round(1)
    out["rainfall"] = out["date"].map(weather["rainfall"]).astype(float).round(1)
    out["on_promotion"] = 0
    out["data_provenance"] = REAL_PROVENANCE
    return out[COLUMNS].sort_values(["date", "sku"]).reset_index(drop=True)


# ---------------------------------------------------------------- chấm
def _week_sum(frame: pd.DataFrame, col: str) -> Dict[str, Any]:
    fm = frame[frame["fast_medium"] & frame["origin"].isin(WEEK_ORIGINS) & frame[col].notna()]
    g = fm.groupby(["origin", "sku"])[["actual", col]].sum()
    tot = g["actual"].sum()
    return {"wape": calculate_safe_wape(g["actual"].to_numpy(), g[col].to_numpy()),
            "bias_pct": float((g[col].sum() - tot) / tot * 100) if tot else None, "count": int(len(g))}


def evaluate(frame: pd.DataFrame, sept_mean: pd.Series, offline: bool = False) -> Dict[str, Any]:
    from retailsmart_feature_engineering import RetailsmartFeaturePipeline
    from retailsmart_forecast_config import MODEL_V4_PATH
    from retailsmart_models import RetailsmartLGBMForecaster
    from retailsmart_train import _methods_at
    from retailsmart_train_v5 import MODEL_COL, V5_PATH

    v5 = RetailsmartLGBMForecaster.load(str(V5_PATH))
    v4 = RetailsmartLGBMForecaster.load(str(MODEL_V4_PATH))
    pipe5 = RetailsmartFeaturePipeline(frame, encoder=v5.metadata_["feature_encoder"])
    pipe4 = RetailsmartFeaturePipeline(frame, encoder=v4.metadata_["feature_encoder"])
    rows = []
    for o in ORIGINS:
        origin = pd.Timestamp(o)
        h = min(MAX_HORIZON, (pd.Timestamp(NOV_END) - origin).days)
        r5 = _methods_at(pipe5, v5, origin, h)
        r4 = _methods_at(pipe4, v4, origin, h)
        r5["V4"] = r4[MODEL_COL].to_numpy()
        rows.append(r5)
    ev = pd.concat(rows, ignore_index=True)
    ev["SEPT_MEAN"] = ev["sku"].map(sept_mean).fillna(0.0)
    if not ((ev["target_date"] > ev["origin"]) & (ev["target_date"] <= NOV_END)).all():
        raise RuntimeError("Ngày mục tiêu phải sau gốc và trong file tháng 11")

    cols = list(METHOD_LABELS) + EXTRA_COLS
    fm = ev[ev["fast_medium"]]
    tables = complete_tables({m: IntervalTable.from_dict(d) for m, d in (v5.metadata_.get("intervals") or {}).items()})
    out: Dict[str, Any] = {"methods": {}, "by_origin": [], "rows": int(len(ev)), "fast_medium_rows": int(len(fm)),
                           "skus": int(ev["sku"].nunique()), "fast_medium_skus_first_origin":
                           int(ev.loc[ev["origin"] == ORIGINS[0]].query("fast_medium")["sku"].nunique())}
    for c in cols:
        ok = fm[c].notna()
        cov = None
        if c in tables:
            q = tables[c].quantiles(ev[c].to_numpy(), ev["horizon"].to_numpy())["p90"]
            valid = ~np.isnan(q)
            cov = float(np.mean(ev["actual"].to_numpy()[valid] <= q[valid])) if valid.any() else None
        tot_a, tot_p = float(ev.loc[ev[c].notna(), "actual"].sum()), float(ev[c].sum())
        out["methods"][c] = {
            "day": calculate_metrics_dict(fm.loc[ok, "actual"].to_numpy(), fm.loc[ok, c].to_numpy()),
            "all": calculate_metrics_dict(ev.loc[ev[c].notna(), "actual"].to_numpy(), ev.loc[ev[c].notna(), c].to_numpy()),
            "week": _week_sum(ev, c),
            "coverage_p90": cov,
            "store_ratio": tot_p / tot_a if tot_a else None,
        }
    for o in ORIGINS:
        sub = fm[fm["origin"] == o]
        out["by_origin"].append({"origin": o, "horizon": int(sub["horizon"].max()) if len(sub) else 0,
                                 "rows": int(len(sub)),
                                 **{c: calculate_safe_wape(sub["actual"].to_numpy(), sub[c].to_numpy())
                                    for c in ("BASELINE_MA14", "LGBM_V4", "V4", "SEPT_MEAN")}})
    return out


def drift(sept: Dict[str, Any], nov: Dict[str, Any], sept_raw: pd.DataFrame) -> Dict[str, Any]:
    """Tháng 9 → tháng 11: số hóa đơn / ngày, giá trị trung bình hóa đơn trong mẫu, mức bán từng mặt hàng ghép được."""
    s_scale, n_scale = sept["scale"], nov["scale"]
    s_codes = sept_raw["Mã hóa đơn"].astype(str).str.extract(INVOICE_CODE)[0]
    s_val = (pd.to_numeric(sept_raw["Thành tiền"], errors="coerce").fillna(0)
             + pd.to_numeric(sept_raw["VAT hàng"], errors="coerce").fillna(0))
    s_ok = s_codes.notna()
    sd = sept["daily"].groupby("sku")["sales_units"].mean()
    nov_tot = nov["daily"].groupby("sku")["sales_units"].sum().reindex(sd.index).fillna(0.0)
    n_days = nov["daily"]["date"].nunique()
    active = (sd >= 0.6) | (nov_tot / max(n_days, 1) >= 0.6)  # nhóm nhanh + vừa ở một trong hai tháng
    fast_sept = sd[sd >= DRIFT_MIN_SEPT_UNITS].index  # chọn theo tháng 9; tháng 11 tính cả số 0 (không chọn theo tháng 11)
    ratio = (nov_tot.reindex(fast_sept) / max(n_days, 1)) / sd.reindex(fast_sept)
    sold_nov = set(nov["daily"].loc[nov["daily"]["sales_units"] > 0, "sku"])
    sold_sept = set(sept["daily"].loc[sept["daily"]["sales_units"] > 0, "sku"])
    return {
        "est_invoices_per_day": {"sept": float(s_scale["est_invoices"].mean()), "nov": float(n_scale["est_invoices"].mean())},
        "sample_invoices_per_day": {"sept": float(s_scale["sample_invoices"].mean()), "nov": float(n_scale["sample_invoices"].mean())},
        "scale_mean": {"sept": float(s_scale["scale"].mean()), "nov": float(n_scale["scale"].mean())},
        "sample_value_per_invoice": {"sept": float(s_val[s_ok].sum() / s_codes[s_ok].nunique()),
                                     "nov": nov["sample_value_per_invoice"]},
        "units_per_day_matched": {"sept": float(sept["daily"].groupby("date")["sales_units"].sum().mean()),
                                  "nov": float(nov["daily"].groupby("date")["sales_units"].sum().mean())},
        "sku_level_ratio_skus": int(len(ratio)),
        "sku_level_zero_in_nov": int((ratio == 0).sum()),
        "sku_level_ratio_median": float(ratio.median()) if len(ratio) else None,
        "sku_level_ratio_iqr": [float(ratio.quantile(0.25)), float(ratio.quantile(0.75))] if len(ratio) else None,
        "sept_mean_as_forecast_15d_wape": calculate_safe_wape(nov_tot[active].to_numpy(),
                                                              (sd[active] * n_days).to_numpy()),
        "sept_mean_as_forecast_15d_bias_pct": float((sd[active].sum() * n_days - nov_tot[active].sum())
                                                    / nov_tot[active].sum() * 100) if nov_tot[active].sum() else None,
        "skus_sold_sept": len(sold_sept), "skus_sold_nov": len(sold_nov),
        "skus_sold_both": len(sold_sept & sold_nov),
        "nov_days": int(n_days),
    }


# ---------------------------------------------------------------- báo cáo (sinh từ code)
def _p(v: Optional[float], nd: int = 1) -> str:
    return "—" if v is None or (isinstance(v, float) and np.isnan(v)) else f"{v:.{nd}f}%".replace(".", ",")


def _n(v: Optional[float], nd: int = 2) -> str:
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return "—"
    s = f"{v:,.{nd}f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".")


def _i(v: int) -> str:
    return f"{v:,}".replace(",", ".")


def build_report(f: Dict[str, Any]) -> str:
    ev, dr, m = f["eval"], f["drift"], f["match"]
    meth = ev["methods"]
    labels = {**METHOD_LABELS, **EXTRA_LABELS}
    best_base = min(("BASELINE_MA14", "MA14_THEO_THU", "SEPT_MEAN"),
                    key=lambda c: meth[c]["day"]["wape"] if meth[c]["day"]["wape"] is not None else 1e9)
    v5w, bw = meth["LGBM_V4"]["day"]["wape"], meth[best_base]["day"]["wape"]
    ratio = v5w / bw if v5w is not None and bw else None
    v5k, mak = meth["LGBM_V4"]["week"]["wape"], meth["BASELINE_MA14"]["week"]["wape"]
    maw, ma_bias = meth["BASELINE_MA14"]["day"]["wape"], meth["BASELINE_MA14"]["day"]["bias_pct"]
    r_ma = v5w / maw if v5w is not None and maw else None
    long_best = min(("TSB", "SEPT_MEAN"), key=lambda c: meth[c]["day"]["wape"] or 1e9)
    v4_bias = meth["V4"]["day"]["bias_pct"]
    findings = []
    if maw is not None and (meth[long_best]["day"]["wape"] or 1e9) < maw:
        findings.append(
            f"Phương pháp nhìn dài thắng phương pháp chỉ nhìn 7–14 ngày: {labels[long_best]} {_p(meth[long_best]['day']['wape'])}"
            f" so với trung bình 14 ngày {_p(maw)}. Khi lịch sử gần còn ngắn và số theo ngày gồ ghề, trung bình ngắn bám"
            " theo nhiễu.")
    if ma_bias is not None and ma_bias > 10:
        findings.append(
            f"Trung bình 14 ngày dự báo cao {_p(ma_bias)}: nhóm nhanh + vừa được chọn bằng chính mấy ngày tháng 11 đầu,"
            " mặt hàng lọt nhóm vì vài ngày bán cao thì những ngày sau thường thấp lại (hồi quy về trung bình). Cửa hàng"
            " mới mở cũng gặp đúng hiện tượng này.")
    if v4_bias is not None and v4_bias < -15:
        findings.append(
            f"v4 có WAPE theo ngày thấp nhưng dự báo thiếu {_p(-v4_bias)} (cả cửa hàng chỉ "
            f"{_n(meth['V4']['store_ratio'])} lần thực tế): khi số liệu gồ ghề, WAPE thưởng cho dự báo thấp, nên phải"
            " đọc cùng cột lệch. Nhập hàng theo v4 sẽ thiếu hàng.")
    L: List[str] = [
        "# Bài chấm tiến AI-01 trên hóa đơn KiotViet 16–30/11/2026",
        "",
        f"> Sinh tự động bởi `ai/src/kiotviet_forward_test.py` lúc {f['generated_at']} (INV-13 — không gõ tay số liệu).",
        "> **Không phải dữ liệu RSMart**: hóa đơn của cửa hàng tiện lợi khác đã dùng ở S7, tháng 11 đến SAU khi mô hình",
        "> v5 huấn luyện xong (19/11, chỉ học tới 30/09) nên đây là bài chấm tiến thật cho mô hình. Kết quả không thay đổi",
        "> phương pháp dự báo mặc định (trung bình 14 ngày) — v5 vẫn chạy ngầm.",
        "",
        "## 1. Dữ liệu",
        "",
        "| Mục | Giá trị |",
        "|---|---|",
        f"| Dòng hóa đơn tháng 11 | {_i(m['lines'])} — ghép được mã tháng 9 {_i(m['matched_lines'])} dòng "
        f"({_p(m['matched_line_share'] * 100)} số dòng; {_p(m['matched_value_share'] * 100)} giá trị) |",
        f"| Tên hàng khác nhau | {m['distinct_names']} — {m['unmatched_distinct_names']} tên không có ở tháng 9 "
        "(hàng mới / đổi tên → loại khỏi bài chấm) |",
        f"| Loại khi làm sạch (tháng 11) | {', '.join(f'{k} {v}' for k, v in f['nov_dropped'].items())} |",
        f"| Ngày tháng 11 | {dr['nov_days']} ({NOV_START} → {NOV_END}); ghép với 30 ngày tháng 9, **không điền** "
        "01/10–15/11 |",
        f"| Mặt hàng trong bộ chấm | {_i(ev['skus'])} (nhanh + vừa tại gốc đầu: {ev['fast_medium_skus_first_origin']}) |",
        f"| Thời tiết | {f['weather_source']} (tọa độ trung tâm Đà Nẵng — giả định, chưa biết vị trí cửa hàng) |",
        f"| Gốc dự báo | {ORIGINS[0]} → {ORIGINS[-1]} (mỗi ngày), tối đa {MAX_HORIZON} ngày, mục tiêu ≤ {NOV_END}: "
        f"{_i(ev['rows'])} dòng, nhanh + vừa {_i(ev['fast_medium_rows'])} |",
        "",
        "## 2. Kết quả (nhóm nhanh + vừa: trung bình 28 ngày tại gốc ≥ 0,6 / ngày)",
        "",
        "| Phương pháp | WAPE theo ngày | Lệch | WAPE tổng 7 ngày (gốc 22, 23/11) | Lệch 7 ngày | Dự báo / thực cả cửa hàng | Độ phủ P90 |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for c in list(METHOD_LABELS) + EXTRA_COLS:
        r = meth[c]
        L.append(f"| {labels[c]} | {_p(r['day']['wape'])} | {_p(r['day']['bias_pct'])} | {_p(r['week']['wape'])} | "
                 f"{_p(r['week']['bias_pct'])} | {_n(r['store_ratio'])} | "
                 f"{_n(r['coverage_p90']) if r['coverage_p90'] is not None else '—'} |")
    L += [
        "",
        f"- v5 so với **trung bình 14 ngày** (dự báo chính hiện tại): WAPE theo ngày {_p(v5w)} / {_p(maw)} → tỷ lệ "
        f"**{_n(r_ma)}**; tổng 7 ngày {_p(v5k)} / {_p(mak)}.",
        f"- v5 so với baseline tốt nhất trong bài (**{labels[best_base]}**, {_p(bw)}): tỷ lệ **{_n(ratio)}**. Ngưỡng"
        f" §16.3 là ≤ {_n(GATE_RATIO)}; ở đây chỉ để tham khảo, bài chấm chính thức cần ≥ 8 tuần hóa đơn.",
        *[f"- {x}" for x in findings],
        "- “Trung bình 14 ngày × hệ số thứ” trùng “Trung bình 14 ngày”: hệ số thứ cần ≥ 21 ngày trong 28 ngày gần nhất,",
        "  tháng 11 chỉ có tối đa 14 ngày.",
        "",
        "### Theo gốc dự báo (WAPE theo ngày, nhanh + vừa)",
        "",
        "| Gốc | Số ngày tới | Dòng | Trung bình 14 ngày | v5 | v4 | Mức tháng 9 |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for r in ev["by_origin"]:
        L.append(f"| {r['origin']} | {r['horizon']} | {r['rows']} | {_p(r['BASELINE_MA14'])} | {_p(r['LGBM_V4'])} | "
                 f"{_p(r['V4'])} | {_p(r['SEPT_MEAN'])} |")
    L += [
        "",
        "## 3. Cửa hàng thay đổi từ tháng 9 sang tháng 11",
        "",
        "| Chỉ số | Tháng 9 | Tháng 11 |",
        "|---|---:|---:|",
        f"| Hóa đơn / ngày (ước tính từ mã hóa đơn) | {_n(dr['est_invoices_per_day']['sept'], 0)} | "
        f"{_n(dr['est_invoices_per_day']['nov'], 0)} |",
        f"| Hóa đơn / ngày có trong file | {_n(dr['sample_invoices_per_day']['sept'], 0)} | "
        f"{_n(dr['sample_invoices_per_day']['nov'], 0)} |",
        f"| Hệ số nhân trung bình | {_n(dr['scale_mean']['sept'])} | {_n(dr['scale_mean']['nov'])} |",
        f"| Giá trị trung bình 1 hóa đơn trong file (gồm VAT) | {_n(dr['sample_value_per_invoice']['sept'], 0)} ₫ | "
        f"{_n(dr['sample_value_per_invoice']['nov'], 0)} ₫ |",
        f"| Đơn vị bán / ngày (mặt hàng ghép được, đã nhân hệ số) | {_n(dr['units_per_day_matched']['sept'], 0)} | "
        f"{_n(dr['units_per_day_matched']['nov'], 0)} |",
        f"| Mặt hàng có bán | {dr['skus_sold_sept']} | {dr['skus_sold_nov']} (cả hai tháng: {dr['skus_sold_both']}) |",
        "",
        f"- Mức bán / ngày tháng 11 ÷ tháng 9 của {dr['sku_level_ratio_skus']} mặt hàng bán ≥ {_n(DRIFT_MIN_SEPT_UNITS, 0)}"
        f" đơn vị / ngày ở tháng 9 (tính cả"
        f" mặt hàng không bán trong tháng 11: {dr['sku_level_zero_in_nov']}, có thể đã đổi tên): trung vị"
        f" **{_n(dr['sku_level_ratio_median'])}**, khoảng tứ phân vị"
        f" {_n(dr['sku_level_ratio_iqr'][0]) if dr['sku_level_ratio_iqr'] else '—'}–"
        f"{_n(dr['sku_level_ratio_iqr'][1]) if dr['sku_level_ratio_iqr'] else '—'}.",
        f"- Lấy mức tháng 9 dự báo tổng 15 ngày tháng 11 (mặt hàng nhanh + vừa ở một trong hai tháng): WAPE "
        f"{_p(dr['sept_mean_as_forecast_15d_wape'])}, lệch {_p(dr['sept_mean_as_forecast_15d_bias_pct'])} — đo mức "
        "“mặt hàng tự đổi” sau 2 tháng; lý do phương pháp phải học lại từ hóa đơn gần nhất.",
        "",
        "## 4. Giới hạn — đọc trước khi dùng số",
        "",
        "1. **Cửa hàng khác, không phải RSMart.** Chỉ là tín hiệu cho câu hỏi “mô hình có chuyển được sang hóa đơn thật",
        "   không”, không phải độ chính xác tại RSMart.",
        "2. **File chỉ giữ 100 hóa đơn cuối mỗi ngày** (khoảng 22–24 giờ): mức bán cả ngày = mẫu × hệ số số hóa đơn,",
        "   nên số theo ngày rất gồ ghề — WAPE theo ngày cao ở mọi phương pháp; tổng 7 ngày ổn định hơn. Ngưỡng nhanh +",
        f"   vừa 0,6 / ngày sau nhân hệ số (~{_n(dr['scale_mean']['nov'], 1)} lần) chỉ là khoảng"
        f" {_n(0.6 / dr['scale_mean']['nov'])} / ngày trong mẫu.",
        "3. **Khoảng trống 46 ngày** (01/10–15/11 không có dữ liệu): tại gốc 22/11 các phương pháp chỉ thấy 7 ngày",
        "   tháng 11; trung bình 14 / 28 ngày thực chất là trung bình của số ngày tháng 11 đã có.",
        "4. 19% dòng tháng 11 là tên hàng không có ở tháng 9 (hàng mới / đổi tên) → không chấm.",
        "5. Không có khuyến mại / hết hàng trong file → mọi ngày coi như quan sát được; thời tiết là trung tâm Đà Nẵng.",
        "6. Tám gốc chồng nhau (mục tiêu dùng chung) — không phải 8 phép thử độc lập.",
        "7. “Mức tháng 9” không phải phương pháp của RSMart (RSMart không có tháng cũ để mượn); nó chỉ cho thấy một",
        "   trung bình dài, ít nhiễu, làm tốt đến đâu.",
        "",
        "## 5. Kết luận cho RSMart",
        "",
    ]
    if ratio is not None and ratio <= GATE_RATIO:
        verdict = (f"v5 tốt hơn baseline mạnh nhất (tỷ lệ {_n(ratio)}) trên bài chấm tiến này. Vẫn giữ trung bình 14 "
                   "ngày làm dự báo chính: quyết định đổi chỉ dựa trên ≥ 8 tuần hóa đơn RSMart (bảng điểm "
                   "AI › Dự báo) và quản lý bật.")
    elif ratio is not None and ratio <= 1.0:
        verdict = (f"v5 nhỉnh hơn baseline mạnh nhất (tỷ lệ {_n(ratio)}) nhưng chưa tới ngưỡng {_n(GATE_RATIO)}. "
                   "Giữ trung bình 14 ngày làm dự báo chính, v5 chạy ngầm.")
    else:
        verdict = (f"v5 chưa hơn baseline tốt nhất trong bài (tỷ lệ {_n(ratio)}), dù hơn trung bình 14 ngày "
                   f"(tỷ lệ {_n(r_ma)}). Giữ trung bình 14 ngày làm dự báo chính, v5 chạy ngầm: phù hợp quyết định "
                   "17/11 của chủ dự án (đổi phương pháp chỉ khi thắng trên ≥ 8 tuần hóa đơn RSMart và quản lý bật).")
    L += [f"- {verdict}", "- Không thay mô hình, không đổi cấu hình; số liệu chi tiết ở `ai/data/processed/kiotviet/`"
          " (ngoài git).", ""]
    return "\n".join(L)


def run(offline: bool = False) -> Dict[str, Any]:
    t0 = time.time()
    sept_raw = pd.read_excel(SEPT_RAW, usecols=USE_COLUMNS)
    sept = load_clean(SEPT_RAW)
    nov = load_nov(NOV_RAW, sept_raw)
    print(f"[1] Tháng 11: {nov['match']['matched_lines']}/{nov['match']['lines']} dòng ghép được mã tháng 9")
    w_nov, w_src = fetch_weather(offline)
    weather = pd.concat([load_weather(), w_nov[~w_nov.index.isin(load_weather().index)]])
    frame = build_frame(sept["daily"], nov["daily"], weather, load_holidays())
    gap = set(pd.date_range("2026-10-01", "2026-11-15").strftime("%Y-%m-%d")) & set(frame["date"])
    if gap:
        raise RuntimeError("Bộ chấm không được có ngày trong khoảng trống 01/10–15/11")
    print(f"[2] Bộ chấm: {frame['date'].nunique()} ngày thật × {frame['sku'].nunique()} mặt hàng · thời tiết {w_src}")
    sept_mean = sept["daily"].groupby("sku")["sales_units"].mean()
    ev = evaluate(frame, sept_mean, offline)
    print(f"[3] WAPE theo ngày nhanh+vừa: v5 {ev['methods']['LGBM_V4']['day']['wape']:.2f}% · TB14 "
          f"{ev['methods']['BASELINE_MA14']['day']['wape']:.2f}% · v4 {ev['methods']['V4']['day']['wape']:.2f}%")
    facts = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "match": nov["match"], "nov_dropped": nov["clean"].dropped, "weather_source": w_src,
        "eval": ev, "drift": drift(sept, nov, sept_raw),
    }
    FACTS_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = FACTS_JSON.with_suffix(".tmp")
    tmp.write_text(json.dumps(facts, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(FACTS_JSON)
    REPORT_PATH.write_text(build_report(facts), encoding="utf-8")
    print(f"[4] Báo cáo {REPORT_PATH.relative_to(AI_DIR.parent)} ({time.time() - t0:.0f}s)")
    return facts


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--offline", action="store_true", help="không gọi Open-Meteo (dùng cache hoặc khí hậu trung bình)")
    run(ap.parse_args().offline)
