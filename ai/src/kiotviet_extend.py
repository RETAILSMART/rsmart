"""Kéo dài bộ KiotViet thành ~1 năm để AI-01 học (Phase 6 · S7, chủ dự án chốt 19/11/2026).

- 01/09 → 30/09/2026: số THẬT (sản lượng trong file × hệ số số hóa đơn — kiotviet_data), nhãn `KIOTVIET_THAT_NHAN_HE_SO`.
- 01/10/2025 → 31/08/2026: SINH từ mức bán thật của từng mặt hàng, nhãn `MO_PHONG_NEO_KIOTVIET`:
  y = Poisson(λ_sku × m(ngày, nhóm) × G), G ~ Gamma(k, 1/k) (cầu phân tán quá mức, có ngày 0 tự nhiên).
  λ_sku và nhịp theo thứ CHỈ lấy từ 01–16/09 (BASE_END) — 17–30/09 giữ làm bài chấm điểm mô hình chưa từng thấy.
  m = nhịp thứ (lượng hóa đơn thật của cửa hàng theo thứ) × lễ/Tết × thời tiết Đà Nẵng (hệ số POC lấy theo bộ sinh
  synthetic_mini_store_v2, đổi sang nhóm cấp 1 của RSMart) — chưa kiểm chứng, chỉ để mô hình thấy mùa vụ.
- Không dời ngày, không trộn với lịch sử RSMart; mọi dòng mang nhãn nguồn (CLAUDE.md §0.8).

CLI: python ai/src/kiotviet_extend.py  → ai/data/processed/kiotviet/kiotviet_sku_daily.csv.gz + metadata.json
"""

from __future__ import annotations

import hashlib
import json
import sys
from datetime import date, datetime
from pathlib import Path
from typing import Dict

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from kiotviet_data import EXTENDED_PROVENANCE, OUT_DIR, RAW_PATH, REAL_PROVENANCE, load_clean  # noqa: E402

DATASET_VERSION = "kiotviet_neo_v1"
START = "2025-10-01"
REAL_START = "2026-09-01"
BASE_END = "2026-09-16"          # λ và nhịp theo thứ chỉ từ 01–16/09; 17–30/09 = bài chấm điểm
END = "2026-09-30"
RANDOM_SEED = 42
GAMMA_SHAPE = 2.0                # POC heuristic: độ phân tán ngày (k nhỏ = dao động nhiều)
TET = date(2026, 2, 17)          # mùng 1 Tết Bính Ngọ (âm lịch VN)
DATA_CSV = OUT_DIR / "kiotviet_sku_daily.csv.gz"
META_JSON = OUT_DIR / "metadata.json"
WEATHER_CSV = SRC.parent / "data" / "processed" / "danang_weather_cleaned.csv"
HOLIDAYS_CSV = SRC.parent / "data" / "processed" / "vietnam_holidays.csv"

COLUMNS = [
    "date", "sku", "category_id", "unit_id", "sales_units", "price_vnd", "is_weekend", "is_holiday",
    "temperature", "rainfall", "on_promotion", "data_provenance", "category_l1",
]
CONTINUOUS_UNITS = {"KG", "G", "L", "ML"}

# Hệ số mùa vụ theo nhóm cấp 1 (POC heuristic — theo synthetic_time_series_generator.py, đổi sang mã RSMart)
TET_PEAK = {"DM_BANH_KEO": (1.3, 1.1), "DM_DO_UONG": (1.2, 0.8), "DM_GIA_VI": (1.1, 0.4), "DM_THUC_PHAM_KHO": (1.1, 0.4)}
TET_PEAK_DEFAULT = (1.1, 0.15)
HOLIDAY_LIFT = {"DM_DO_UONG": 1.3, "DM_BANH_KEO": 1.3, "DM_THIT_HAI_SAN": 1.3}
HOLIDAY_LIFT_DEFAULT = 1.1


def load_weather() -> pd.DataFrame:
    w = pd.read_csv(WEATHER_CSV, usecols=["date", "temperature_2m_mean", "precipitation_sum"])
    return w.rename(columns={"temperature_2m_mean": "temperature", "precipitation_sum": "rainfall"}).set_index("date")


def load_holidays() -> Dict[str, int]:
    h = pd.read_csv(HOLIDAYS_CSV, usecols=["date", "is_holiday"])
    return dict(zip(h["date"], h["is_holiday"].astype(int)))


def season_multiplier(d: date, l1: str, is_holiday: int) -> float:
    delta = (d - TET).days
    if -15 <= delta < 0:
        base, amp = TET_PEAK.get(l1, TET_PEAK_DEFAULT)
        return base + amp * (15 + delta) / 15.0
    if 0 <= delta <= 3:
        return 0.15
    if 4 <= delta <= 14:
        return 0.70 if l1 in ("DM_BANH_KEO", "DM_DO_UONG") else 0.88
    return HOLIDAY_LIFT.get(l1, HOLIDAY_LIFT_DEFAULT) if is_holiday else 1.0


def weather_multiplier(temp: float, rain: float, l1: str) -> float:
    m = 1.0
    if temp >= 32.0:
        m *= {"DM_DO_UONG": 1.2, "DM_SUA": 1.1}.get(l1, 1.0)
    elif temp <= 20.0:
        m *= {"DM_THUC_PHAM_KHO": 1.15, "DM_DO_UONG": 0.9}.get(l1, 1.0)
    if rain >= 25.0:
        m *= 1.15 if l1 == "DM_THUC_PHAM_KHO" else 0.85
    return m


def weekday_index(scale: pd.DataFrame) -> Dict[int, float]:
    """Lượng hóa đơn thật theo thứ (01–16/09) / trung bình → nhịp thứ của cửa hàng."""
    s = scale.loc[REAL_START:BASE_END, "est_invoices"]
    dow = pd.to_datetime(s.index).dayofweek
    by = s.groupby(dow).mean()
    idx = (by / by.mean()).to_dict()
    return {d: float(idx.get(d, 1.0)) for d in range(7)}


def build_dataset(clean: Dict[str, object]) -> pd.DataFrame:
    daily: pd.DataFrame = clean["daily"]  # type: ignore[assignment]
    scale: pd.DataFrame = clean["scale"]  # type: ignore[assignment]
    weather = load_weather()
    holidays = load_holidays()
    dates = pd.date_range(START, END, freq="D")
    dkeys = dates.strftime("%Y-%m-%d")
    dow_idx = weekday_index(scale)
    meta = daily.drop_duplicates("sku").set_index("sku")[["category_l1", "unit_id", "price_vnd"]]
    groups = sorted(meta["category_l1"].unique())

    # Hệ số tất định theo (ngày, nhóm)
    hol = np.array([holidays.get(k, 0) for k in dkeys])
    temp = weather["temperature"].reindex(dkeys).fillna(26.0).to_numpy()
    rain = weather["rainfall"].reindex(dkeys).fillna(0.0).to_numpy()
    mult = {
        g: np.array([
            dow_idx[d.dayofweek] * season_multiplier(d.date(), g, int(hol[i])) * weather_multiplier(temp[i], rain[i], g)
            for i, d in enumerate(dates)
        ])
        for g in groups
    }
    real = daily.pivot(index="date", columns="sku", values="sales_units").reindex(columns=meta.index)
    base_days = [k for k in dkeys if REAL_START <= k <= BASE_END]
    base_pos = [list(dkeys).index(k) for k in base_days]

    rng = np.random.default_rng(RANDOM_SEED)
    gen_mask = dkeys < REAL_START
    n_gen = int(gen_mask.sum())
    parts = []
    for sku, row in meta.iterrows():
        m = mult[row["category_l1"]]
        lam = float(real.loc[base_days, sku].mean()) / float(m[base_pos].mean())
        mu = lam * m[:n_gen] * rng.gamma(GAMMA_SHAPE, 1.0 / GAMMA_SHAPE, n_gen)
        gen = np.round(mu, 2) if row["unit_id"] in CONTINUOUS_UNITS else rng.poisson(mu).astype(float)
        y = np.concatenate([gen, real[sku].reindex(dkeys[~gen_mask]).fillna(0.0).to_numpy()])
        parts.append(pd.DataFrame({"date": dkeys, "sku": sku, "sales_units": y}))
    out = pd.concat(parts, ignore_index=True)
    out = out.merge(meta.reset_index(), on="sku", how="left")
    by_date = pd.DataFrame({"date": dkeys, "is_holiday": hol, "temperature": np.round(temp, 1), "rainfall": np.round(rain, 1),
                            "is_weekend": (dates.dayofweek >= 5).astype(int)})
    out = out.merge(by_date, on="date", how="left")
    out["category_id"] = out["category_l1"]
    out["on_promotion"] = 0
    out["data_provenance"] = np.where(out["date"] >= REAL_START, REAL_PROVENANCE, EXTENDED_PROVENANCE)
    return out[COLUMNS].sort_values(["date", "sku"]).reset_index(drop=True)


def export(path_csv: Path = DATA_CSV, meta_path: Path = META_JSON) -> Dict[str, object]:
    clean = load_clean(RAW_PATH)
    df = build_dataset(clean)
    path_csv.parent.mkdir(parents=True, exist_ok=True)
    tmp = path_csv.with_suffix(".tmp.gz")
    df.to_csv(tmp, index=False, compression={"method": "gzip", "mtime": 0})
    tmp.replace(path_csv)
    sha = hashlib.sha256(path_csv.read_bytes()).hexdigest()
    cleaned = clean["clean"]
    scale: pd.DataFrame = clean["scale"]  # type: ignore[assignment]
    meta = {
        "dataset_version": DATASET_VERSION,
        "source": "Hóa đơn chi tiết KiotViet tháng 9/2026 của một cửa hàng tiện lợi Việt Nam (KHÔNG phải RSMart)",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "csv": path_csv.name, "sha256": sha, "rows": len(df), "skus": int(df["sku"].nunique()),
        "date_range": [START, END], "real_range": [REAL_START, END], "base_range": [REAL_START, BASE_END],
        "provenance": {"real": REAL_PROVENANCE, "extended": EXTENDED_PROVENANCE},
        "raw_rows": clean["raw_rows"], "clean_lines": len(cleaned.lines), "dropped": cleaned.dropped,  # type: ignore[attr-defined]
        "scale": {"mean": round(float(scale["scale"].mean()), 2), "min": round(float(scale["scale"].min()), 2),
                  "max": round(float(scale["scale"].max()), 2),
                  "est_invoices_per_day": round(float(scale["est_invoices"].mean()), 1)},
        "weekday_index": {str(k): round(v, 3) for k, v in weekday_index(scale).items()},
        "random_seed": RANDOM_SEED, "gamma_shape": GAMMA_SHAPE,
        "by_category_l1": df.drop_duplicates("sku")["category_l1"].value_counts().to_dict(),
        "limitations": [
            "File chỉ có 100 hóa đơn cuối mỗi ngày (≈ 22:00–24:00): nhóm bán đêm bị phóng to, không sửa được vì thiếu dữ liệu ban ngày.",
            "Số tháng 9 = số trong file × hệ số ≈ 10 → chuỗi ngày gồ ghề (bội số ≈ 10).",
            "Phần 10/2025–08/2026 là mô phỏng neo theo mức bán thật; hệ số lễ / Tết / thời tiết là POC chưa kiểm chứng.",
        ],
    }
    tmpm = meta_path.with_suffix(".tmp")
    tmpm.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    tmpm.replace(meta_path)
    return meta


if __name__ == "__main__":
    m = export()
    print(json.dumps({k: m[k] for k in ("dataset_version", "rows", "skus", "date_range", "dropped", "scale")}, ensure_ascii=False))
