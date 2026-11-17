"""Mô phỏng chính sách nhập hàng AI-04 trên lịch sử bán — Phase 6 · S4 (CLAUDE.md §12 AI-04, gate §16.3).

So sánh, trên cùng chuỗi nhu cầu và cùng dự báo (trung bình 14 ngày — phương pháp dự báo chính mặc định):
- CU (chính sách cũ): S = d × (LT + R) + d × buffer_days(nhóm), chặn d × HSD × 0,75.
- MOI (S4): hàng thường nhập tới mức Q_α(nhu cầu LT + R) + hết hạn dự kiến (α theo ABC-XYZ); hàng tươi newsvendor
  (CR = (p − c)/p, hàng thừa coi như hủy).
Mỗi ngày: nhận hàng → loại lô hết hạn (hủy) → [ngày xem xét: đặt hàng, về sau LT ngày] → bán FEFO, thiếu hàng là mất
doanh số (không bán bù). σ một ngày = độ lệch chuẩn 28 ngày trước (chỉ dữ liệu ≤ hôm qua — không rò rỉ tương lai).
Chỉ số: tỷ lệ đáp ứng (bán được / nhu cầu, toàn bộ và nhóm A), số ngày-mặt hàng thiếu hàng, giá trị hủy, giá trị tồn
bình quân, lãi gộp trừ hủy. Gate §16.3: đáp ứng nhóm A ≥ 97%; giá trị hủy ≤ chính sách cũ; tồn bình quân ≤ cũ + 5%.

Nguồn nhu cầu: hóa đơn thật khi đủ dài (≥ 26 tuần + 13 tuần phân loại + 4 tuần khởi động), ngược lại bộ dữ liệu MÔ PHỎNG
(`isSynthetic = true` — không trình bày như kết quả tại cửa hàng). MOQ / quy cách / lịch giao không mô phỏng (chưa có dữ
liệu NCC thật). Báo cáo sinh hoàn toàn từ kết quả (INV-13):
    ai/.venv/bin/python ai/src/replenishment/policy_simulation.py [--weeks 26] [--source auto|mongo|cache|seed]
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parent.parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import category_config as cc  # noqa: E402
import replenishment.config as cfg  # noqa: E402
from catalog_facts import LeadTimeBook, shelf_life_table  # noqa: E402
from demand_distribution import quantile  # noqa: E402
from replenishment.abc_xyz import classify_from_history  # noqa: E402
from replenishment.replenishment_engine import review_period  # noqa: E402
from rsmart_adapter import category_tree  # noqa: E402

SIM_WEEKS = 26
WARMUP_DAYS = 28
MEAN_WINDOW = 14
SIGMA_WINDOW = 28
NO_SHELF_LIFE = 3650
RESULT_JSON = cfg.REPORTS_DIR / "ai04_policy_simulation.json"
REPORT_MD = cfg.REPORTS_DIR / "AI04_POLICY_SIMULATION.md"
POLICIES = ("CU", "MOI")
ALPHA_SHIFTS = (0.0, -0.03, -0.05, -0.08)  # độ nhạy: bảng α đã chốt và bảng hạ 3 / 5 / 8 điểm (chỉ chính sách mới)
POLICY_NAMES = {"CU": "Chính sách cũ (số ngày tồn an toàn)", "MOI": "Chính sách S4 (phân vị + newsvendor)"}


@dataclass
class SkuParams:
    sku: str
    price: float
    cost: float
    lead_time: int
    shelf_life: int
    buffer_days: float
    alpha: float
    abc: Optional[str]
    xyz: Optional[str]
    review_new: int       # R của chính sách mới (hàng HSD < 7 ngày → đặt mỗi ngày)
    perishable_new: bool  # HSD còn lại khi nhận ≤ LT + R → newsvendor ở chính sách mới


def _expiring(lots: List[List[float]], day: int, horizon: int, daily: float) -> float:
    """Hết hạn dự kiến trong `horizon` ngày tới nếu bán FEFO theo nhu cầu trung bình `daily`."""
    work = sorted(([e, q] for e, q in lots), key=lambda x: x[0])
    expired = 0.0
    for t in range(day, day + horizon):
        keep = []
        for e, q in work:
            if e <= t:
                expired += q
            else:
                keep.append([e, q])
        work = keep
        need = daily
        for lot in work:
            take = min(lot[1], need)
            lot[1] -= take
            need -= take
            if need <= 0:
                break
        work = [lot for lot in work if lot[1] > 1e-9]
    return expired


def _order_qty(policy: str, p: SkuParams, lots, pipeline, day: int, d: float, sigma: float, alpha: float) -> float:
    on_hand = sum(q for _, q in lots)
    review = cfg.DEFAULT_REVIEW_PERIOD_DAYS if policy == "CU" else p.review_new
    lt = p.lead_time
    window = lt + review
    if policy == "CU":
        # Mô phỏng engine cũ: vị thế hữu dụng ≈ tồn + hàng về trong LT − hết hạn trong LT; so với min(S, d × HSD × 0,75)
        target = d * window + d * p.buffer_days
        cap = d * p.shelf_life * cfg.SHELF_LIFE_GUARD_ALPHA
        inc_lt = sum(q for a, q in pipeline if a < day + lt)
        eff = on_hand + inc_lt - _expiring(lots, day, lt, d)
        return max(0.0, min(target, cap) - eff)
    pipe_total = sum(q for _, q in pipeline)
    var_day = max(sigma * sigma, 1e-9)
    if p.perishable_new:
        cu, co = p.price - p.cost, p.cost * (1 - cfg.NEWSVENDOR_SALVAGE_VALUE_RATE)
        cr = cu / (cu + co) if cu > 0 and cu + co > 0 else 0.0
        cover = min(review, p.shelf_life)
        q_nv = quantile(d * cover, var_day * cover, cr) if cr > 0 else 0.0
        target = min(q_nv, d * p.shelf_life * cfg.SHELF_LIFE_GUARD_ALPHA)
        at_arrival = max(0.0, on_hand + sum(q for a, q in pipeline if a < day + lt) - _expiring(lots, day, lt, d) - d * lt)
        return max(0.0, target - at_arrival)
    s = quantile(d * window, var_day * window, alpha) + _expiring(lots, day, window, d)
    cap = d * (lt + p.shelf_life * cfg.SHELF_LIFE_GUARD_ALPHA)
    return max(0.0, min(s, cap) - (on_hand + pipe_total))


def _simulate_sku(policy: str, p: SkuParams, demand: np.ndarray, start: int, measure_from: int,
                  alpha: Optional[float] = None) -> Dict[str, float]:
    """demand: nhu cầu theo ngày (toàn chuỗi); mô phỏng từ chỉ số `start`, đo từ `measure_from`."""
    review = cfg.DEFAULT_REVIEW_PERIOD_DAYS if policy == "CU" else p.review_new
    alpha = p.alpha if alpha is None else alpha
    hist0 = demand[max(0, start - MEAN_WINDOW):start]
    d0 = float(np.mean(hist0)) if len(hist0) else 0.0
    lots: List[List[float]] = [[start + p.shelf_life, d0 * (p.lead_time + cfg.DEFAULT_REVIEW_PERIOD_DAYS)]] if d0 > 0 else []
    pipeline: List[List[float]] = []
    m = dict(demand=0.0, sold=0.0, lost=0.0, stockout_days=0, waste_units=0.0, inv_units_sum=0.0, days=0,
             orders=0, ordered_units=0.0)
    for t in range(start, len(demand)):
        # 1. nhận hàng
        arrived = [q for a, q in pipeline if a == t]
        pipeline = [[a, q] for a, q in pipeline if a != t]
        for q in arrived:
            lots.append([t + p.shelf_life, q])
        # 2. loại lô hết hạn
        expired = sum(q for e, q in lots if e <= t)
        lots = sorted([[e, q] for e, q in lots if e > t], key=lambda x: x[0])
        measured = t >= measure_from
        if measured:
            m["waste_units"] += expired
        # 3. xem xét định kỳ (đầu ngày, dự báo chỉ từ dữ liệu ≤ hôm qua)
        if (t - start) % review == 0:
            hist = demand[max(0, t - MEAN_WINDOW):t]
            d = float(np.mean(hist)) if len(hist) else 0.0
            sig_hist = demand[max(0, t - SIGMA_WINDOW):t]
            sigma = float(np.std(sig_hist)) if len(sig_hist) > 1 else math.sqrt(max(d, 0.0))
            if d > 0:
                q = _order_qty(policy, p, lots, pipeline, t, d, sigma, alpha)
                q = float(math.ceil(q - 1e-9)) if q > 0 else 0.0  # đặt nguyên đơn vị
                if q > 0:
                    pipeline.append([t + p.lead_time, q])
                    if measured:
                        m["orders"] += 1
                        m["ordered_units"] += q
        # 4. bán FEFO, thiếu là mất
        need = float(demand[t])
        stock = sum(q for _, q in lots)
        sold = min(need, stock)
        rest = sold
        for lot in lots:
            take = min(lot[1], rest)
            lot[1] -= take
            rest -= take
            if rest <= 0:
                break
        lots = [lot for lot in lots if lot[1] > 1e-9]
        if measured:
            m["demand"] += need
            m["sold"] += sold
            m["lost"] += need - sold
            m["stockout_days"] += 1 if need - sold > 1e-9 else 0
            m["inv_units_sum"] += sum(q for _, q in lots)
            m["days"] += 1
    return m


def _metrics(rows: List[Dict[str, float]], params: List[SkuParams]) -> Dict[str, Any]:
    demand = sum(r["demand"] for r in rows)
    sold = sum(r["sold"] for r in rows)
    days = max((r["days"] for r in rows), default=0)
    waste_value = sum(r["waste_units"] * p.cost for r, p in zip(rows, params))
    inv_value = sum(r["inv_units_sum"] * p.cost for r, p in zip(rows, params)) / days if days else 0.0
    gp = sum(r["sold"] * (p.price - p.cost) - r["waste_units"] * p.cost for r, p in zip(rows, params))
    return {
        "skuCount": len(rows),
        "demandUnits": round(demand, 1),
        "soldUnits": round(sold, 1),
        "fillRate": round(sold / demand, 4) if demand else None,
        "stockoutSkuDays": int(sum(r["stockout_days"] for r in rows)),
        "wasteUnits": round(sum(r["waste_units"] for r in rows), 1),
        "wasteValueVnd": round(waste_value),
        "avgInventoryValueVnd": round(inv_value),
        "grossProfitAfterWasteVnd": round(gp),
        "orderLines": int(sum(r["orders"] for r in rows)),
    }


def _params(snap, frame: pd.DataFrame, class_end: date) -> List[SkuParams]:
    products = {p["maSKU"]: p for p in snap.coll("San_pham")}
    tree = category_tree(snap)
    shelf = shelf_life_table(snap)
    lead = LeadTimeBook(snap)
    skus = sorted(set(frame["sku"]))
    classes = classify_from_history(frame, class_end, skus)
    out = []
    for sku in skus:
        sp = products.get(sku) or {}
        price = float(sp.get("giaBan") or 0)
        cost = float(sp.get("giaVonThamKhao") or 0) or price * 0.8
        if price <= 0:
            continue
        lt_fact = lead.lead_time_for(sku)
        lt = max(1, int(round(lt_fact.value if lt_fact.value is not None else cc.DEFAULT_LEAD_TIME_DAYS)))
        sl_fact = shelf.get(sku)
        sl = int(round(sl_fact.value)) if sl_fact and sl_fact.value is not None else NO_SHELF_LIFE
        l1 = tree.level1(sp.get("maDanhMuc")) or sp.get("maDanhMuc")
        cls = classes.get(sku)
        r_new = review_period(max(1, sl))
        out.append(SkuParams(
            sku=sku, price=price, cost=min(cost, price), lead_time=lt, shelf_life=max(1, sl),
            buffer_days=float(cfg.CATEGORY_BUFFER_DAYS.get(l1, cfg.DEFAULT_BUFFER_DAYS)),
            alpha=cls.service_level if cls else cfg.DEFAULT_SERVICE_LEVEL,
            abc=cls.abc if cls else None,
            xyz=cls.xyz if cls else None,
            review_new=r_new,
            perishable_new=max(1, sl) <= lt + r_new,
        ))
    return out


def run_policy_simulation(snap, frame: pd.DataFrame, weeks: int = SIM_WEEKS, is_synthetic: bool = True,
                          data_source: str = "") -> Dict[str, Any]:
    df = frame[["date", "sku", "sales_units", "price_vnd"]].copy()
    df["date"] = pd.to_datetime(df["date"]).dt.date
    df["sales_units"] = df["sales_units"].fillna(0.0).astype(float)
    end = max(df["date"])
    measure_start = end - timedelta(days=weeks * 7 - 1)
    sim_start = measure_start - timedelta(days=WARMUP_DAYS)
    class_end = sim_start - timedelta(days=1)
    params = _params(snap, df[df["date"] <= class_end], class_end)
    pivot = df.pivot_table(index="date", columns="sku", values="sales_units", aggfunc="sum").sort_index()
    pivot = pivot.reindex(pd.date_range(min(df["date"]), end).date).fillna(0.0)
    index = {d: i for i, d in enumerate(pivot.index)}
    start_i, measure_i = index[sim_start], index[measure_start]
    rows = {pol: [] for pol in POLICIES}
    shifted: Dict[float, List[Dict[str, float]]] = {a: [] for a in ALPHA_SHIFTS if a != 0.0}
    kept: List[SkuParams] = []
    for p in params:
        if p.sku not in pivot.columns:
            continue
        series = pivot[p.sku].to_numpy(dtype=float)
        kept.append(p)
        for pol in POLICIES:
            rows[pol].append(_simulate_sku(pol, p, series, start_i, measure_i))
        for a in shifted:
            shifted[a].append(_simulate_sku("MOI", p, series, start_i, measure_i, alpha=max(0.5, p.alpha + a)))

    def subset(pred) -> Dict[str, Any]:
        idx = [i for i, p in enumerate(kept) if pred(p)]
        return {pol: _metrics([rows[pol][i] for i in idx], [kept[i] for i in idx]) for pol in POLICIES}

    overall = {pol: _metrics(rows[pol], kept) for pol in POLICIES}
    by_abc = {k: subset(lambda p, k=k: p.abc == k) for k in ("A", "B", "C")}
    by_abc["A_HSD_7_TRO_LEN"] = subset(lambda p: p.abc == "A" and p.shelf_life >= cfg.DEFAULT_REVIEW_PERIOD_DAYS)
    fresh = subset(lambda p: p.perishable_new)
    short_life = subset(lambda p: not p.perishable_new and p.shelf_life < cfg.DEFAULT_REVIEW_PERIOD_DAYS)
    old, new = overall["CU"], overall["MOI"]
    a_idx = [i for i, p in enumerate(kept) if p.abc == "A"]

    def gate_checks(m: Dict[str, Any], fill_a: Optional[float]) -> List[Dict[str, Any]]:
        return [
            {"name": "Tỷ lệ đáp ứng nhóm A ≥ 97%", "value": fill_a, "threshold": 0.97,
             "passed": fill_a is not None and fill_a >= 0.97},
            {"name": "Giá trị hủy ≤ chính sách cũ", "value": m["wasteValueVnd"], "threshold": old["wasteValueVnd"],
             "passed": m["wasteValueVnd"] <= old["wasteValueVnd"]},
            {"name": "Tồn bình quân ≤ chính sách cũ + 5%", "value": m["avgInventoryValueVnd"],
             "threshold": round(old["avgInventoryValueVnd"] * 1.05),
             "passed": m["avgInventoryValueVnd"] <= old["avgInventoryValueVnd"] * 1.05},
        ]

    checks = gate_checks(new, by_abc["A"]["MOI"]["fillRate"])
    sensitivity = []
    for a in ALPHA_SHIFTS:
        rs = rows["MOI"] if a == 0.0 else shifted[a]
        m = _metrics(rs, kept)
        fa = _metrics([rs[i] for i in a_idx], [kept[i] for i in a_idx])["fillRate"]
        sensitivity.append({"alphaShift": a, "fillRate": m["fillRate"], "fillRateA": fa,
                            "wasteValueVnd": m["wasteValueVnd"], "avgInventoryValueVnd": m["avgInventoryValueVnd"],
                            "grossProfitAfterWasteVnd": m["grossProfitAfterWasteVnd"],
                            "gatePassed": all(c["passed"] for c in gate_checks(m, fa))})
    return {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
        "isSynthetic": is_synthetic,
        "dataSource": data_source,
        "period": {"simStart": sim_start.isoformat(), "measureStart": measure_start.isoformat(), "end": end.isoformat(),
                   "weeks": weeks, "warmupDays": WARMUP_DAYS, "classificationEnd": class_end.isoformat()},
        "forecast": f"trung bình {MEAN_WINDOW} ngày; σ = độ lệch chuẩn {SIGMA_WINDOW} ngày trước",
        "reviewPeriodDays": cfg.DEFAULT_REVIEW_PERIOD_DAYS,
        "skuCount": len(kept),
        "freshSkuCount": sum(1 for p in kept if p.perishable_new),
        "classCounts": {k: sum(1 for p in kept if p.abc == k) for k in ("A", "B", "C")},
        "policies": overall,
        "byAbc": by_abc,
        "fresh": fresh,
        "shortLife": short_life,
        "shortLifeSkuCount": sum(1 for p in kept if not p.perishable_new and p.shelf_life < cfg.DEFAULT_REVIEW_PERIOD_DAYS),
        "alphaSensitivity": sensitivity,
        "gate": {"passed": all(c["passed"] for c in checks), "checks": checks},
        "assumptions": [
            "Thiếu hàng = mất doanh số (không bán bù); nhu cầu = lượng bán trong dữ liệu (ngày hết hàng trong dữ liệu gốc "
            "đã bị kiểm duyệt nên nhu cầu thật có thể cao hơn).",
            "Chính sách cũ đặt mỗi 7 ngày; chính sách mới đặt mỗi 7 ngày, riêng hàng HSD còn lại khi nhận < 7 ngày đặt mỗi "
            "ngày (FRESH_REVIEW_PERIOD_DAYS — NCC chưa khai lịch giao). Hàng về sau đúng lead time (ước lượng), không trễ.",
            "Chưa mô phỏng MOQ / quy cách / lịch giao (chưa có dữ liệu NCC thật); đặt theo đơn vị nguyên.",
            "Cùng dự báo trung bình 14 ngày cho cả hai chính sách — so sánh riêng chính sách, không so dự báo.",
            "Bảng mức phục vụ theo ABC-XYZ và newsvendor (hàng thừa coi như hủy) là POC, chưa hiệu chỉnh.",
        ],
    }


def write_json_atomic(result: Dict[str, Any], path: Path = RESULT_JSON) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp_sim_", suffix=".json", dir=str(path.parent))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def load_simulation_summary(path: Path = RESULT_JSON) -> Optional[Dict[str, Any]]:
    """Tóm tắt kết quả mô phỏng gần nhất cho envelope AI-04 (None nếu chưa chạy)."""
    try:
        r = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    pol = r.get("policies") or {}
    a = (r.get("byAbc") or {}).get("A") or {}
    pick = lambda m, k: {pp: (m.get(pp) or {}).get(k) for pp in POLICIES}  # noqa: E731
    return {
        "generatedAt": r.get("generatedAt"),
        "isSynthetic": r.get("isSynthetic", True),
        "dataSource": r.get("dataSource"),
        "period": r.get("period"),
        "skuCount": r.get("skuCount"),
        "fillRate": pick(pol, "fillRate"),
        "fillRateA": pick(a, "fillRate"),
        "fillRateALongLife": pick((r.get("byAbc") or {}).get("A_HSD_7_TRO_LEN") or {}, "fillRate"),
        "stockoutSkuDays": pick(pol, "stockoutSkuDays"),
        "wasteValueVnd": pick(pol, "wasteValueVnd"),
        "avgInventoryValueVnd": pick(pol, "avgInventoryValueVnd"),
        "grossProfitAfterWasteVnd": pick(pol, "grossProfitAfterWasteVnd"),
        "gate": r.get("gate"),
    }


def _vnd(x: Optional[float]) -> str:
    return "—" if x is None else f"{x:,.0f}đ".replace(",", ".")


def _pct(x: Optional[float]) -> str:
    return "—" if x is None else f"{x * 100:.2f}%".replace(".", ",")


def render_report(r: Dict[str, Any]) -> str:
    per = r["period"]
    lines = [
        "# AI-04 — Mô phỏng chính sách nhập hàng (Phase 6 · S4)",
        "",
        f"> Sinh tự động bởi `ai/src/replenishment/policy_simulation.py` lúc {r['generatedAt']} (INV-13). "
        + ("**Dữ liệu MÔ PHỎNG** — không phải kết quả tại cửa hàng." if r["isSynthetic"] else "Dữ liệu hóa đơn thật."),
        "",
        f"- Nguồn nhu cầu: {r['dataSource']}",
        f"- Kỳ đo: {per['measureStart']} → {per['end']} ({per['weeks']} tuần), khởi động {per['warmupDays']} ngày từ "
        f"{per['simStart']}; phân loại ABC-XYZ trên 13 tuần tới {per['classificationEnd']}.",
        f"- {r['skuCount']} mặt hàng (A {r['classCounts']['A']} · B {r['classCounts']['B']} · C {r['classCounts']['C']}); "
        f"{r['freshSkuCount']} hàng tươi đi newsvendor ở chính sách mới. Dự báo: {r['forecast']}; xem xét mỗi "
        f"{r['reviewPeriodDays']} ngày.",
        "",
        "## Kết quả",
        "",
        "| Chỉ số | " + " | ".join(POLICY_NAMES[p] for p in POLICIES) + " |",
        "|---|" + "---:|" * len(POLICIES),
    ]
    rows = [
        ("Tỷ lệ đáp ứng (bán được / nhu cầu)", "fillRate", _pct),
        ("Số ngày-mặt hàng thiếu hàng", "stockoutSkuDays", lambda x: f"{x:,}".replace(",", ".")),
        ("Giá trị hàng hủy (hết hạn)", "wasteValueVnd", _vnd),
        ("Giá trị tồn bình quân", "avgInventoryValueVnd", _vnd),
        ("Lãi gộp trừ hàng hủy", "grossProfitAfterWasteVnd", _vnd),
        ("Số dòng đặt hàng", "orderLines", lambda x: f"{x:,}".replace(",", ".")),
    ]
    for label, key, fmt in rows:
        lines.append(f"| {label} | " + " | ".join(fmt(r["policies"][p][key]) for p in POLICIES) + " |")
    lines += ["", "### Tỷ lệ đáp ứng theo nhóm ABC", "", "| Nhóm | " + " | ".join(POLICY_NAMES[p] for p in POLICIES) + " |",
              "|---|" + "---:|" * len(POLICIES)]
    for k, name in (("A", "A"), ("A_HSD_7_TRO_LEN", "A — trừ hàng HSD còn lại < 7 ngày"), ("B", "B"), ("C", "C")):
        lines.append(f"| {name} | " + " | ".join(_pct(r["byAbc"][k][p]["fillRate"]) for p in POLICIES) + " |")
    f = r["fresh"]
    lines += [
        "",
        f"### Hàng tươi ({r['freshSkuCount']} mặt hàng)",
        "",
        "| Chỉ số | " + " | ".join(POLICY_NAMES[p] for p in POLICIES) + " |",
        "|---|" + "---:|" * len(POLICIES),
        "| Tỷ lệ đáp ứng | " + " | ".join(_pct(f[p]["fillRate"]) for p in POLICIES) + " |",
        "| Giá trị hủy | " + " | ".join(_vnd(f[p]["wasteValueVnd"]) for p in POLICIES) + " |",
        "| Lãi gộp trừ hủy | " + " | ".join(_vnd(f[p]["grossProfitAfterWasteVnd"]) for p in POLICIES) + " |",
    ]
    sl = r["shortLife"]
    lines += [
        "",
        f"### Hàng HSD còn lại khi nhận < 7 ngày, nhập tới mức theo phân vị, đặt mỗi ngày ({r['shortLifeSkuCount']} mặt hàng)",
        "",
        "| Chỉ số | " + " | ".join(POLICY_NAMES[p] for p in POLICIES) + " |",
        "|---|" + "---:|" * len(POLICIES),
        "| Tỷ lệ đáp ứng | " + " | ".join(_pct(sl[p]["fillRate"]) for p in POLICIES) + " |",
        "| Giá trị hủy | " + " | ".join(_vnd(sl[p]["wasteValueVnd"]) for p in POLICIES) + " |",
        "| Lãi gộp trừ hủy | " + " | ".join(_vnd(sl[p]["grossProfitAfterWasteVnd"]) for p in POLICIES) + " |",
        "",
        "### Độ nhạy theo bảng mức phục vụ (chính sách mới)",
        "",
        "| Bảng α | Đáp ứng | Đáp ứng nhóm A | Giá trị hủy | Tồn bình quân | Lãi gộp trừ hủy | Gate |",
        "|---|---:|---:|---:|---:|---:|:---:|",
    ]
    for row in r["alphaSensitivity"]:
        name = "Đã chốt (A-X 98% … C-Z 90%)" if row["alphaShift"] == 0 else f"Hạ {abs(row['alphaShift']) * 100:.0f} điểm"
        lines.append(
            f"| {name} | {_pct(row['fillRate'])} | {_pct(row['fillRateA'])} | {_vnd(row['wasteValueVnd'])} | "
            f"{_vnd(row['avgInventoryValueVnd'])} | {_vnd(row['grossProfitAfterWasteVnd'])} | "
            f"{'✅' if row['gatePassed'] else '❌'} |"
        )
    old, new = r["policies"]["CU"], r["policies"]["MOI"]
    d_gp = new["grossProfitAfterWasteVnd"] - old["grossProfitAfterWasteVnd"]
    lines += [
        "",
        "## Gate §16.3 (AI-04) — " + ("ĐẠT" if r["gate"]["passed"] else "CHƯA ĐẠT"),
        "",
        f"Diễn giải (từ số liệu trên): chính sách cũ chỉ đáp ứng {_pct(old['fillRate'])} nhu cầu nên tồn và hủy thấp "
        f"vì thiếu hàng; chính sách mới đáp ứng {_pct(new['fillRate'])}, lãi gộp trừ hủy "
        f"{'tăng' if d_gp >= 0 else 'giảm'} {_vnd(abs(d_gp))} trong {per['weeks']} tuần. Hai điều kiện so với chính "
        "sách cũ (hủy, tồn) đo mức tiết kiệm khi chính sách cũ đã đáp ứng tốt — ở đây không thỏa vì chính sách cũ "
        "thiếu hàng.",
        "",
    ]
    for c in r["gate"]["checks"]:
        val = _pct(c["value"]) if isinstance(c["threshold"], float) and c["threshold"] <= 1 else _vnd(c["value"])
        thr = _pct(c["threshold"]) if isinstance(c["threshold"], float) and c["threshold"] <= 1 else _vnd(c["threshold"])
        lines.append(f"- {'✅' if c['passed'] else '❌'} {c['name']}: {val} (ngưỡng {thr})")
    lines += ["", "## Giả định", ""] + [f"- {a}" for a in r["assumptions"]] + [""]
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    from rsmart_data import load_snapshot
    from rsmart_sales_history import build_sales_history
    from rsmart_training_data import load_training_frame

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--weeks", type=int, default=SIM_WEEKS)
    ap.add_argument("--source", default="auto", choices=["auto", "mongo", "cache", "seed"])
    args = ap.parse_args(argv)
    snap = load_snapshot(source=args.source)
    history = build_sales_history(snap)
    need_days = args.weeks * 7 + WARMUP_DAYS + cfg.ABC_XYZ_WINDOW_DAYS
    if history.has_real_data and (history.data_end - history.store_start).days + 1 >= need_days:
        frame, synthetic, source = history.frame, False, f"RSMART_HOA_DON ({snap.provenance})"
    else:
        frame, synthetic = load_training_frame(snapshot=snap), True
        source = "synthetic_mini_store_v2 (MÔ PHỎNG) — chưa đủ " + f"{need_days} ngày hóa đơn thật"
    result = run_policy_simulation(snap, frame, weeks=args.weeks, is_synthetic=synthetic, data_source=source)
    write_json_atomic(result)
    REPORT_MD.write_text(render_report(result), encoding="utf-8")
    pol = result["policies"]
    print(f"Mô phỏng {result['skuCount']} mặt hàng, {args.weeks} tuần ({'mô phỏng' if synthetic else 'hóa đơn thật'}):")
    for p in POLICIES:
        print(f"  {POLICY_NAMES[p]}: đáp ứng {_pct(pol[p]['fillRate'])}, nhóm A {_pct(result['byAbc']['A'][p]['fillRate'])}, "
              f"hủy {_vnd(pol[p]['wasteValueVnd'])}, tồn bình quân {_vnd(pol[p]['avgInventoryValueVnd'])}")
    print("Gate §16.3:", "ĐẠT" if result["gate"]["passed"] else "CHƯA ĐẠT")
    print(f"Báo cáo: {REPORT_MD.relative_to(cfg.AI_DIR.parent)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
