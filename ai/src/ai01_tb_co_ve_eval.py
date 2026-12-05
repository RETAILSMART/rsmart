"""Đánh giá phương pháp TB_CO_VE (trung bình 14 ngày co về trung bình 91 ngày) — báo cáo sinh từ code (INV-13).

Bốn bộ dữ liệu, cùng cách chấm (nhóm nhanh + vừa: trung bình 28 ngày tại gốc ≥ 0,6 / ngày):
- CHỌN THAM SỐ: bộ mô phỏng v2 (holdout 8/2026), KiotViet 09/2026 (gốc 08, 10, 16, 23/09), bộ hóa đơn mẫu RSMart.
- XÁC NHẬN: KiotViet 16–30/11/2026 có tháng 9 trước đó, và KHÔNG có tháng 9 (như cửa hàng mới mở) — ý tưởng phương pháp
  đến từ chính bài chấm tiến tháng 11 nên phần này không hoàn toàn độc lập (ghi trong báo cáo).
Phần KiotViet tự bỏ qua khi không có file gốc (ngoài git). Không ghi DB, không đổi cấu hình / mô hình.

    ai/.venv/bin/python ai/src/ai01_tb_co_ve_eval.py
"""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

SRC = Path(__file__).resolve().parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

from forecast_methods import (  # noqa: E402
    BORROWED_INTERVALS,
    SHRINK_K_LONG,
    IntervalTable,
    complete_tables,
    ma14,
    tb_co_ve,
    tsb,
    weekday_index,
)
from retailsmart_metrics import calculate_safe_wape  # noqa: E402

REPORT_PATH = SRC.parent / "reports" / "AI01_TB_CO_VE.md"
FAST_MEDIUM_MIN = 0.6
HORIZON = 7
K_LONG_GRID = (0.0, 14.0, 28.0, 56.0)
K_GROUP_GRID = (0.0, 2.0, 4.0, 7.0, 14.0)
BIAS_LIMIT = 5.0  # §16.3 |lệch| ≤ 5% — ràng buộc khi chọn tham số (bộ v2 và bộ hóa đơn mẫu: số theo ngày tin được)
BIAS_SETS = ("v2", "sample")
K_LONG_MAX = 28.0  # ràng buộc đặt TRƯỚC khi chọn: TB 14 ngày giữ ≥ 1/3 trọng số để còn phản ứng khi mức bán đổi thật
#                   (bộ mô phỏng gần như không có xu hướng nên không đo được cái giá của k lớn)
METHOD_COLS = ("BASELINE_MA14", "MA14_THEO_THU", "TSB", "TB_CO_VE")
METHOD_NAMES = {"BASELINE_MA14": "Trung bình 14 ngày (mặc định)", "MA14_THEO_THU": "TB 14 ngày × hệ số thứ",
                "TSB": "TSB", "TB_CO_VE": "TB 14 ngày co về TB 91 ngày (mới)"}


# ---------------------------------------------------------------- chấm một bộ
def tb_variant(p: pd.DataFrame, o: pd.Timestamp, groups: Dict[str, str], k_long: float, k_group: float) -> pd.Series:
    """TB_CO_VE (k_group = 0, bản đang dùng) hoặc biến thể co thêm về mức trung bình nhóm hàng với trọng số
    k_group / (n91 + k_group) — chỉ để so sánh trong bảng độ nhạy, không có trong code chạy thật."""
    own = tb_co_ve(p, o, k_long)
    if k_group <= 0:
        return own
    nl = p.loc[o - pd.Timedelta(days=90):o].count()
    gm = own.groupby(pd.Series(groups, dtype=object).reindex(p.columns)).transform("mean")
    return ((nl * own + k_group * gm) / (nl + k_group)).where(gm.notna(), own)


def _forecasts(p: pd.DataFrame, o: pd.Timestamp, groups: Dict[str, str], k_long: float, k_group: float) -> Dict[str, pd.Series]:
    wd = weekday_index(p, o)
    base = ma14(p, o)
    return {"BASELINE_MA14": base, "MA14_THEO_THU": base, "_wd": wd,  # type: ignore[dict-item]
            "TSB": tsb(p, o), "TB_CO_VE": tb_variant(p, o, groups, k_long, k_group)}


def score(p: pd.DataFrame, groups: Dict[str, str], origins: Sequence[str], k_long: float = SHRINK_K_LONG,
          k_group: float = 0.0, tables: Optional[Dict[str, IntervalTable]] = None,
          end: Optional[str] = None) -> Dict[str, Dict[str, Any]]:
    """WAPE / lệch theo ngày và WAPE tổng theo gốc (chỉ gốc đủ 7 ngày) cho nhóm nhanh + vừa; độ phủ P90 (mọi mặt hàng)."""
    last = pd.Timestamp(end) if end else p.index.max()
    acc: Dict[str, Dict[str, List[np.ndarray]]] = {m: {"y": [], "f": [], "wy": [], "wf": [], "cy": [], "cq": []}
                                                   for m in METHOD_COLS}
    for o_s in origins:
        o = pd.Timestamp(o_s)
        h = min(HORIZON, (last - o).days)
        if h <= 0:
            continue
        fut = p.loc[o + pd.Timedelta(days=1):o + pd.Timedelta(days=h)]
        fm = p.loc[o - pd.Timedelta(days=27):o].mean()
        fm = fm[fm >= FAST_MEDIUM_MIN].index
        fc = _forecasts(p.loc[:o], o, groups, k_long, k_group)
        wd = fc.pop("_wd")  # type: ignore[arg-type]
        dows = np.array([d.dayofweek for d in fut.index])
        hs = np.array([(d - o).days for d in fut.index])
        for m in METHOD_COLS:
            lvl = fc[m].reindex(p.columns).to_numpy(dtype=float)
            mult = wd[dows] if m == "MA14_THEO_THU" else np.ones(len(dows))
            pred = np.outer(mult, lvl)  # ngày × mặt hàng
            y = fut.to_numpy(dtype=float)
            cols = p.columns.get_indexer(fm)
            ys, ps = y[:, cols], pred[:, cols]
            ok = ~np.isnan(ys) & ~np.isnan(ps)
            acc[m]["y"].append(ys[ok])
            acc[m]["f"].append(ps[ok])
            if h == HORIZON:
                okc = ok.all(axis=0)
                acc[m]["wy"].append(ys[:, okc].sum(axis=0))
                acc[m]["wf"].append(ps[:, okc].sum(axis=0))
            if tables and m in tables:
                flat_p, flat_y = pred.ravel(), y.ravel()
                flat_h = np.repeat(hs, pred.shape[1])
                v = ~np.isnan(flat_p) & ~np.isnan(flat_y)
                q = tables[m].quantiles(flat_p[v], flat_h[v])["p90"]
                acc[m]["cy"].append(flat_y[v])
                acc[m]["cq"].append(q)
    out = {}
    for m, a in acc.items():
        y, f = (np.concatenate(a[k]) if a[k] else np.array([]) for k in ("y", "f"))
        wy, wf = (np.concatenate(a[k]) if a[k] else np.array([]) for k in ("wy", "wf"))
        cov = None
        if a["cy"]:
            cy, cq = np.concatenate(a["cy"]), np.concatenate(a["cq"])
            cov = float(np.mean(cy <= cq)) if len(cy) else None
        out[m] = {"day": calculate_safe_wape(y, f) if len(y) else None,
                  "bias": float((f.sum() - y.sum()) / y.sum() * 100) if y.sum() else None,
                  "week": calculate_safe_wape(wy, wf) if len(wy) else None,
                  "n": int(len(y)), "coverage_p90": cov}
    return out


# ---------------------------------------------------------------- bộ dữ liệu
def dataset_v2() -> Tuple[pd.DataFrame, Dict[str, str], List[str]]:
    from retailsmart_forecast_config import DATA_CSV_PATH, HOLDOUT_WINDOWS
    df = pd.read_csv(DATA_CSV_PATH, usecols=["date", "sku", "sales_units", "category_id"], parse_dates=["date"])
    p = df.pivot(index="date", columns="sku", values="sales_units")
    groups = df.drop_duplicates("sku").set_index("sku")["category_id"].astype(str).to_dict()
    return p, groups, [w["origin"] for w in HOLDOUT_WINDOWS]


def dataset_sample() -> Optional[Tuple[pd.DataFrame, Dict[str, str], List[str]]]:
    from rsmart_sales_history import build_sales_history
    from sample_invoices import FIXTURE, SAMPLE_EVAL_DATE, sample_snapshot
    if not FIXTURE.exists():
        return None
    ff = build_sales_history(sample_snapshot(), as_of=SAMPLE_EVAL_DATE).forecast_frame()
    ff["date"] = pd.to_datetime(ff["date"])
    p = ff.pivot(index="date", columns="sku", values="sales_units")
    col = "category_l1" if "category_l1" in ff.columns else "category_id"
    groups = ff.drop_duplicates("sku").set_index("sku")[col].astype(str).to_dict()
    end = p.index.max()
    return p, groups, [(end - pd.Timedelta(days=d)).strftime("%Y-%m-%d") for d in (14, 7)]


def datasets_kiotviet() -> Optional[Dict[str, Any]]:
    import kiotviet_data as kd
    import kiotviet_forward_test as ft
    if not (kd.RAW_PATH.exists() and ft.NOV_RAW.exists()):
        return None
    sep = kd.load_clean()
    sept_raw = pd.read_excel(kd.RAW_PATH, usecols=kd.USE_COLUMNS)
    nov = ft.load_nov(ft.NOV_RAW, sept_raw)
    both = pd.concat([sep["daily"], nov["daily"]], ignore_index=True)
    groups = both.drop_duplicates("sku").set_index("sku")["category_l1"].astype(str).to_dict()
    ps = sep["daily"].assign(date=lambda d: pd.to_datetime(d["date"])).pivot(index="date", columns="sku", values="sales_units")
    pn = (both.assign(date=lambda d: pd.to_datetime(d["date"]))
          .pivot_table(index="date", columns="sku", values="sales_units", aggfunc="sum")
          .reindex(columns=sorted(groups)).fillna(0.0))
    return {"sept": (ps, groups, ["2026-09-08", "2026-09-10", "2026-09-16", "2026-09-23"]),
            "nov": (pn, groups, ft.ORIGINS), "nov_new": (pn.loc[ft.NOV_START:], groups, ft.ORIGINS)}


def load_tables() -> Optional[Dict[str, IntervalTable]]:
    try:
        from retailsmart_models import RetailsmartLGBMForecaster
        from retailsmart_train_v5 import V5_PATH
        meta = RetailsmartLGBMForecaster.load(str(V5_PATH)).metadata_
    except (OSError, ImportError):
        return None
    return complete_tables({m: IntervalTable.from_dict(d) for m, d in (meta.get("intervals") or {}).items()})


# ---------------------------------------------------------------- báo cáo
def _p(v: Optional[float]) -> str:
    return "—" if v is None else f"{v:.1f}%".replace(".", ",")


def _r(v: Optional[float]) -> str:
    return "—" if v is None else f"{v:.2f}".replace(".", ",")


def run() -> Dict[str, Any]:
    sets: Dict[str, Tuple[str, str, Any]] = {}  # khóa → (nhãn, vai trò, bộ dữ liệu)
    sets["v2"] = ("Mô phỏng v2 — holdout 8/2026 (4 gốc)", "CHỌN", dataset_v2())
    kv = datasets_kiotviet()
    if kv:
        sets["sept"] = ("KiotViet 09/2026 — gốc 08, 10 (8–10 ngày lịch sử), 16, 23/09", "CHỌN", kv["sept"])
    smp = dataset_sample()
    if smp:
        sets["sample"] = ("Bộ hóa đơn mẫu RSMart (35 ngày, 2 gốc)", "CHỌN", smp)
    if kv:
        sets["nov"] = ("KiotViet 16–30/11 có tháng 9 trước đó (8 gốc 22–29/11)", "XÁC NHẬN", kv["nov"])
        sets["nov_new"] = ("KiotViet 16–30/11 KHÔNG có tháng 9 — như cửa hàng mới mở", "XÁC NHẬN", kv["nov_new"])
    tables = load_tables()
    main = {k: score(*d[2], tables=tables) for k, d in sets.items()}
    grid: Dict[Tuple[float, float], Dict[str, Dict[str, Any]]] = {}
    for kl in K_LONG_GRID:
        for kg in K_GROUP_GRID:
            grid[(kl, kg)] = {k: score(*d[2], k_long=kl, k_group=kg)["TB_CO_VE"] for k, d in sets.items()}
    report, best = build_report(sets, main, grid, tables)
    REPORT_PATH.write_text(report, encoding="utf-8")
    print(f"Báo cáo {REPORT_PATH.relative_to(SRC.parent.parent)} · cặp theo quy tắc {best} · đang dùng ({SHRINK_K_LONG}, 0.0)")
    return {"main": main, "grid": grid, "best": best}


def build_report(sets, main, grid, tables) -> Tuple[str, Optional[Tuple[float, float]]]:
    gen = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    tune = [k for k, d in sets.items() if d[1] == "CHỌN"]
    conf = [k for k, d in sets.items() if d[1] == "XÁC NHẬN"]
    L = [
        "# AI-01 · Phương pháp “Trung bình 14 ngày co về trung bình 91 ngày” (TB_CO_VE)",
        "",
        f"> Sinh tự động bởi `ai/src/ai01_tb_co_ve_eval.py` lúc {gen} (INV-13). Không có số nào là của RSMart bán thật:",
        "> bộ v2 là mô phỏng, KiotViet là hóa đơn của một cửa hàng khác, bộ hóa đơn mẫu sinh qua API POS.",
        "> Phương pháp chỉ là **một lựa chọn** trên bảng điểm AI-01 — mặc định vẫn là trung bình 14 ngày (chủ dự án chốt",
        "> 17/11); quản lý chỉ bật được khi nó đạt điều kiện trên ≥ 8 tuần hóa đơn RSMart (§16.3).",
        "",
        "## 1. Công thức",
        "",
        "- `dự báo = (n14 × TB14 + k × TB91) / (n14 + k)` — n14 = số ngày quan sát được trong 14 ngày gần nhất (bỏ ngày",
        "  hết hàng / chưa mở bán); TB91 = trung bình 91 ngày quan sát được.",
        f"- **k = {SHRINK_K_LONG:g}**: đủ lịch sử → {14 / (14 + SHRINK_K_LONG) * 100:.0f}% TB14 + "
        f"{SHRINK_K_LONG / (14 + SHRINK_K_LONG) * 100:.0f}% TB91; ít ngày gần đây quan sát được → nghiêng về TB91.",
        "- Đã thử thêm biến thể co về mức trung bình nhóm hàng (k_nhóm > 0, bảng §3): giúp khi mới có ~7 ngày lịch sử,",
        "  nhưng khi chạy thật AI không dự báo mặt hàng < 28 ngày lịch sử (lịch sử khởi động S8 luôn đủ 90 ngày), trong",
        "  khi trên bộ hóa đơn mẫu RSMart nó làm dự báo thấp quá ngưỡng 5% → không đưa vào.",
        "- Hệ số mùa vụ / lễ tết (S9) áp tương đối với cửa sổ gốc trộn 14 + 91 ngày theo cùng trọng số.",
        f"- Khoảng dự báo P50/P90/P95: mượn bảng của {BORROWED_INTERVALS['TB_CO_VE']} (mô hình đã lưu không có bảng cho "
        "phương pháp mới; không ghi lại mô hình — INV-12); bảng điểm trên hóa đơn thay bằng bảng đo được.",
        "",
        "## 2. Kết quả với tham số đã chọn (nhóm nhanh + vừa)",
        "",
        "| Bộ dữ liệu | Vai trò | Phương pháp | WAPE theo ngày | Lệch | WAPE tổng 7 ngày | Độ phủ P90 |",
        "|---|---|---|---:|---:|---:|---:|",
    ]
    for k, (label, role, _) in sets.items():
        for m in METHOD_COLS:
            r = main[k][m]
            L.append(f"| {label} | {role} | {METHOD_NAMES[m]} | {_p(r['day'])} | {_p(r['bias'])} | {_p(r['week'])} | "
                     f"{_r(r['coverage_p90'])} |")
    L += ["", "### Tỷ lệ WAPE theo ngày: TB_CO_VE ÷ trung bình 14 ngày", "",
          "| Bộ dữ liệu | Vai trò | Tỷ lệ theo ngày | Tỷ lệ tổng 7 ngày |", "|---|---|---:|---:|"]
    ratios = {}
    for k, (label, role, _) in sets.items():
        a, b = main[k]["TB_CO_VE"], main[k]["BASELINE_MA14"]
        rd = a["day"] / b["day"] if a["day"] is not None and b["day"] else None
        rw = a["week"] / b["week"] if a["week"] is not None and b["week"] else None
        ratios[k] = rd
        L.append(f"| {label} | {role} | {_r(rd)} | {_r(rw)} |")
    L += ["", "## 3. Độ nhạy tham số (WAPE theo ngày / lệch của TB_CO_VE)", "",
          f"Quy tắc (đặt trước): k_dài ≤ {K_LONG_MAX:g}; |lệch| ≤ {BIAS_LIMIT:g}% trên bộ mô phỏng v2 và bộ hóa đơn mẫu;",
          "trong các cặp còn lại, WAPE theo ngày trung bình thấp nhất trên các bộ CHỌN. Bộ XÁC NHẬN không dùng để chọn.", "",
          "| k_dài | k_nhóm | " + " | ".join(sets[k][0].split(" — ")[0] + (" (xác nhận)" if k in conf else "") for k in sets) + " |",
          "|---:|---:|" + "---:|" * len(sets)]
    best, best_val = None, None
    for (kl, kg), res in grid.items():
        L.append(f"| {kl:g} | {kg:g} | " + " | ".join(f"{_p(res[k]['day'])} / {_p(res[k]['bias'])}" for k in sets) + " |")
        ok_bias = all(res[k]["bias"] is not None and abs(res[k]["bias"]) <= BIAS_LIMIT for k in BIAS_SETS if k in res)
        if kl <= K_LONG_MAX and ok_bias:
            v = float(np.mean([res[k]["day"] for k in tune if res[k]["day"] is not None]))
            if best_val is None or v < best_val - 1e-9:
                best, best_val = (kl, kg), v
    L += ["", f"- Cặp tốt nhất theo quy tắc trên: k_dài = {best[0]:g}, k_nhóm = {best[1]:g} (WAPE trung bình các bộ "
          f"chọn {_p(best_val)})." if best else "- Không cặp nào thỏa quy tắc.",
          (f"- Code đang dùng k_dài = {SHRINK_K_LONG:g}, không co về nhóm hàng — "
           + ("**khớp** quy tắc." if best == (SHRINK_K_LONG, 0.0) else "**KHÔNG khớp** quy tắc — cần xem lại hằng số.")),
          "", "## 4. Giới hạn", "",
          "1. Không có số liệu RSMart bán thật; KiotViet chỉ giữ 100 hóa đơn cuối mỗi ngày (số theo ngày gồ ghề).",
          "2. Ý tưởng đến từ bài chấm tiến tháng 11 (`AI01_FORWARD_TEST_KIOTVIET_2026-11.md`) → phần xác nhận tháng 11 không",
          "   hoàn toàn độc lập, dù tham số chọn trên bộ khác.",
          "3. Trung bình dài phản ứng chậm hơn khi mức bán đổi thật (mặt hàng mới nổi, đổi giá, đổi trưng bày); hệ số mùa",
          "   vụ S9 bù phần mùa / lễ. Bảng điểm hằng tuần trên hóa đơn RSMart là nơi quyết định.",
          "4. Bộ mô phỏng v2 dùng nhóm lá (category_id), KiotViet và RSMart dùng nhóm cấp 1.",
          "", "## 5. Kết luận", ""]
    win = [k for k in sets if ratios.get(k) is not None and ratios[k] < 1.0]
    worse = [sets[k][0] for k in sets if ratios.get(k) is not None and ratios[k] > 1.005]
    L.append(f"- TB_CO_VE tốt hơn trung bình 14 ngày trên {len(win)}/{len(sets)} bộ dữ liệu theo WAPE theo ngày; "
             + ("không tệ hơn ở bộ nào." if not worse else f"tệ hơn ở: {', '.join(worse)}."))
    L.append("- Khi chưa có lịch sử dài hơn 14 ngày (cửa hàng mới, tháng 11 không có tháng 9), TB91 = TB14 nên hai"
             " phương pháp cho cùng kết quả — lợi ích chỉ đến khi có đủ vài tháng hóa đơn.")
    L += ["- Đã thêm vào bảng điểm AI-01 như một lựa chọn (`Cau_hinh.ai.phuongPhapDuBao = TB_CO_VE`); không đổi mặc định.",
          "- Khi cửa hàng mới bán (< 28 ngày hóa đơn), AI vẫn dùng lịch sử khởi động (S8) và trung bình 14 ngày.", ""]
    return "\n".join(L), best


if __name__ == "__main__":
    run()
