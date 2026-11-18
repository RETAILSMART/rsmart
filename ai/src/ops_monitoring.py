"""Vận hành lớp AI — Phase 6 · S6 (CLAUDE.md §14 S6, §16.3, §17). CHỈ ĐỌC DB (INV-01), ghi file trong ai/outputs.

Chủ dự án chốt 18/11/2026: đề xuất AI-02/03/04 chạy NGẦM tới khi quản lý bật từng module; màn AI có bảng so đề xuất ngầm
với thực tế; chấm điểm hằng tuần + theo dõi lệch dữ liệu; huấn luyện lại chỉ khi đủ 90 ngày hóa đơn (retrain_real.py);
cảnh báo qua chuông trong ứng dụng.

1. Lưu lịch sử: mỗi lượt chạy chép envelope vào ai/outputs/history/<ngày đánh giá>/ (giữ HISTORY_KEEP_DAYS ngày) — để
   so đề xuất đã tính (kể cả khi ngầm) với những gì xảy ra sau đó.
2. So đề xuất với thực tế (chỉ những ngày đã qua đủ cửa sổ, trên hóa đơn / sự kiện hết hàng thật):
   - AI-02: độ nhạy (recall) và độ chính xác (precision) của "nguy cơ hết hàng" với hết hàng thật trong cửa sổ bảo vệ —
     gate §16.3: recall ≥ 80%, precision ≥ 50%.
   - AI-03: lượng bán dự kiến (không giảm) của lô so với lượng thực bán từ lô tới hạn → sai số tuyệt đối trung bình, lệch.
   - AI-04: tỷ lệ "nhập gấp" thật sự hết hàng trước khi hàng kịp về.
   - AI-01: sai số WAPE theo tuần của dự báo đã hiển thị (bước 1–7) so với bán thật.
3. Lệch dữ liệu (PSI): 28 ngày gần nhất so với 56 ngày trước đó — phân phối lượng bán / ngày-mặt hàng, tỷ trọng nhóm
   hàng, tỷ lệ ngày có KM. PSI ≥ 0,1 vừa, ≥ 0,25 lớn (POC — ngưỡng thường dùng).
4. Trạng thái huấn luyện lại + mô hình ứng viên (retrain_real.py).
Kết quả: ai/outputs/ai_monitoring.json (ghi nguyên tử), backend đọc cho màn "Vận hành AI" và chuông thông báo.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import tempfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

import numpy as np
import pandas as pd

from ai_output_contract import get_output_dir

MONITORING_FILE = "ai_monitoring.json"
MONITORING_VERSION = "1.0"
HISTORY_DIR = "history"
HISTORY_KEEP_DAYS = 120
ARCHIVED_FILES = {
    "AI-01": "ai01_demand_forecast.json",
    "AI-02": "ai02_inventory_alerts.json",
    "AI-03": "ai03_markdown_recommendations.json",
    "AI-04": "ai04_replenishment_recommendations.json",
    "AI-05": "ai05_promotion_effectiveness.json",
}
# POC heuristic, chưa kiểm chứng (ngưỡng PSI thường dùng trong theo dõi mô hình)
PSI_MODERATE, PSI_HIGH = 0.10, 0.25
PSI_REFERENCE_DAYS, PSI_CURRENT_DAYS = 56, 28
WAPE_SPIKE_RATIO = 1.25          # tuần gần nhất > 1,25 × trung vị 4 tuần trước → cảnh báo
GATE_AI02_RECALL, GATE_AI02_PRECISION = 0.80, 0.50   # CLAUDE.md §16.3
MIN_SHADOW_DAYS = 14             # ít nhất 14 ngày đề xuất ngầm đã kiểm được mới gợi ý bật


# ---------------------------------------------------------------- 1. lịch sử đầu ra
def archive_outputs(eval_date: date, modules: Iterable[str], out_dir: Optional[Path] = None) -> List[str]:
    """Chép envelope vừa ghi vào history/<ngày>/ (ghi đè lượt chạy trước cùng ngày) và xóa ngày cũ quá hạn."""
    out = Path(out_dir or get_output_dir())
    day_dir = out / HISTORY_DIR / eval_date.isoformat()
    day_dir.mkdir(parents=True, exist_ok=True)
    copied = []
    for m in modules:
        src = out / ARCHIVED_FILES[m]
        if src.exists():
            fd, tmp = tempfile.mkstemp(prefix=".tmp_hist_", dir=str(day_dir))
            os.close(fd)
            shutil.copyfile(src, tmp)
            os.replace(tmp, day_dir / src.name)
            copied.append(m)
    cutoff = eval_date - timedelta(days=HISTORY_KEEP_DAYS)
    for d in (out / HISTORY_DIR).iterdir():
        try:
            if date.fromisoformat(d.name) < cutoff:
                shutil.rmtree(d)
        except ValueError:
            continue
    return copied


def load_archives(module: str, out_dir: Optional[Path] = None) -> List[Tuple[date, Dict[str, Any]]]:
    root = Path(out_dir or get_output_dir()) / HISTORY_DIR
    if not root.exists():
        return []
    rows = []
    for d in sorted(root.iterdir()):
        f = d / ARCHIVED_FILES[module]
        try:
            day = date.fromisoformat(d.name)
            rows.append((day, json.loads(f.read_text(encoding="utf-8"))))
        except (ValueError, OSError):
            continue
    return rows


# ---------------------------------------------------------------- 2. so đề xuất với thực tế
def _stockout_starts(snap) -> Dict[str, List[date]]:
    from rsmart_data import parse_local_date
    out: Dict[str, List[date]] = defaultdict(list)
    for e in snap.collections.get("Su_kien_het_hang") or []:
        d = parse_local_date(e.get("batDau"))
        if d is not None and e.get("maSKU"):
            out[e["maSKU"]].append(d)
    return out


def _hit(starts: Dict[str, List[date]], sku: str, d0: date, days: int) -> bool:
    return any(d0 <= d < d0 + timedelta(days=days) for d in starts.get(sku, []))


def shadow_ai02(archives, starts, data_end: Optional[date], default_window: int = 3) -> Dict[str, Any]:
    tp = fp = fn = days = 0
    for d0, env in archives:
        recs = env.get("records") or []
        windows = [int(r.get("protectionDays") or default_window) for r in recs]
        w = max(windows) if windows else default_window
        if data_end is None or d0 + timedelta(days=w - 1) > data_end:
            continue
        days += 1
        for r in recs:
            level = r.get("alertLevel")
            if level in ("OUT_OF_STOCK", "INSUFFICIENT_DATA"):
                continue
            win = int(r.get("protectionDays") or default_window)
            actual = _hit(starts, r.get("sku"), d0, win)
            pred = level == "STOCKOUT_RISK"
            tp += int(pred and actual)
            fp += int(pred and not actual)
            fn += int(actual and not pred)
    recall = tp / (tp + fn) if tp + fn else None
    precision = tp / (tp + fp) if tp + fp else None
    return {
        "daysEvaluated": days, "truePositive": tp, "falsePositive": fp, "falseNegative": fn,
        "recall": None if recall is None else round(recall, 4),
        "precision": None if precision is None else round(precision, 4),
        "gate": {"recall": GATE_AI02_RECALL, "precision": GATE_AI02_PRECISION},
        "gatePassed": None if recall is None or precision is None
        else (recall >= GATE_AI02_RECALL and precision >= GATE_AI02_PRECISION and days >= MIN_SHADOW_DAYS),
    }


def _lot_sales(snap, data_end: date) -> Dict[str, List[Tuple[date, float]]]:
    from rsmart_data import num, parse_local_date
    out: Dict[str, List[Tuple[date, float]]] = defaultdict(list)
    for h in snap.collections.get("Hoa_don") or []:
        if h.get("trangThai") != "HOAN_THANH":
            continue
        d = parse_local_date(h.get("ngayNghiepVu") or h.get("thoiDiemBan"))
        if d is None or d > data_end:
            continue
        for line in h.get("chiTiet") or []:
            for lo in line.get("lo") or []:
                out[lo.get("maLoHang")].append((d, num(lo.get("soLuongQuyDoi"))))
    return out


def shadow_ai03(archives, snap, data_end: Optional[date]) -> Dict[str, Any]:
    """Lượng bán dự kiến khi KHÔNG giảm (đề xuất ngầm, chưa áp) so với lượng thực bán từ lô tới ngày bán cuối."""
    if data_end is None:
        return {"lotsEvaluated": 0, "maeUnits": None, "biasPct": None}
    applied = {lo for k in snap.collections.get("Khuyen_mai") or [] if k.get("trangThai") != "NHAP"
               for lo in k.get("maLoHangApDung") or []}
    sales = _lot_sales(snap, data_end)
    seen: Set[str] = set()
    pairs = []
    for d0, env in sorted(archives, key=lambda x: x[0]):
        for r in env.get("records") or []:
            lot, exp = r.get("batchId"), r.get("expiryDate")
            if not lot or not exp or lot in seen or lot in applied or r.get("expectedSellThroughNoDiscount") is None:
                continue
            last = date.fromisoformat(exp) - timedelta(days=1)
            if r.get("recordType") == "GOLDEN_HOUR" or last > data_end:
                continue
            seen.add(lot)
            actual = sum(q for d, q in sales.get(lot, []) if d0 <= d <= last)
            pairs.append((float(r["expectedSellThroughNoDiscount"]), actual))
    if not pairs:
        return {"lotsEvaluated": 0, "maeUnits": None, "biasPct": None}
    exp = np.array([p[0] for p in pairs])
    act = np.array([p[1] for p in pairs])
    return {
        "lotsEvaluated": len(pairs),
        "maeUnits": round(float(np.abs(exp - act).mean()), 3),
        "biasPct": round(float((exp.sum() - act.sum()) / act.sum() * 100), 2) if act.sum() > 0 else None,
    }


def shadow_ai04(archives, starts, data_end: Optional[date]) -> Dict[str, Any]:
    hits = total = 0
    weekly_cost: Dict[str, float] = defaultdict(float)
    for d0, env in archives:
        for r in env.get("records") or []:
            if r.get("status") in ("RECOMMENDED", "REQUIRES_MANAGER_REVIEW"):
                week = (d0 - timedelta(days=d0.weekday())).isoformat()
                weekly_cost[week] += float(r.get("estimatedOrderCost") or 0)
            if r.get("priority") != "URGENT_REORDER":
                continue
            lt = int(r.get("leadTimeDays") or 1)
            if data_end is None or d0 + timedelta(days=lt - 1) > data_end:
                continue
            total += 1
            hits += int(_hit(starts, r.get("sku"), d0, lt))
    return {
        "urgentEvaluated": total,
        "urgentStockoutRate": round(hits / total, 4) if total else None,
        "weeklyOrderCostVnd": {k: round(v) for k, v in sorted(weekly_cost.items())[-8:]},
    }


def forecast_weekly_wape(archives, history) -> List[Dict[str, Any]]:
    """WAPE (bước 1–7) của dự báo AI-01 đã hiển thị, gộp theo tuần của ngày chạy — chỉ ngày mục tiêu đã có số bán thật."""
    if history is None or not history.has_real_data:
        return []
    f = history.frame
    f = f[~f["is_censored"].astype(bool)]
    actual = {(s, pd.Timestamp(d).date()): float(u) for s, d, u in zip(f["sku"], f["date"], f["sales_units"])}
    weeks: Dict[str, List[float]] = defaultdict(lambda: [0.0, 0.0, 0])
    for d0, env in archives:
        week = (d0 - timedelta(days=d0.weekday())).isoformat()
        for r in env.get("records") or []:
            if int(r.get("horizon") or 99) > 7:
                continue
            try:
                key = (r.get("sku"), date.fromisoformat(str(r.get("forecastDate"))[:10]))
            except ValueError:
                continue
            if key[1] > history.data_end or key not in actual:
                continue
            y, p = actual[key], float(r.get("expectedUnits") or 0)
            w = weeks[week]
            w[0] += abs(y - p)
            w[1] += y
            w[2] += 1
    return [
        {"week": k, "points": int(v[2]), "wape": round(v[0] / v[1] * 100, 2) if v[1] > 0 else None}
        for k, v in sorted(weeks.items())
    ]


# ---------------------------------------------------------------- 3. lệch dữ liệu
def psi(reference: np.ndarray, current: np.ndarray, smoothing: float = 0.5) -> float:
    """PSI = Σ (c − r)·ln(c / r) trên tỷ lệ từng ô; cộng 0,5 vào mỗi ô (làm trơn) để ô rỗng không làm PSI bùng nổ."""
    r = np.asarray(reference, dtype=float) + smoothing
    c = np.asarray(current, dtype=float) + smoothing
    r, c = r / r.sum(), c / c.sum()
    return float(((c - r) * np.log(c / r)).sum())


UNIT_BINS = (0, 1, 2, 4, 8, 16, math.inf)


def drift(history) -> Dict[str, Any]:
    need = PSI_REFERENCE_DAYS + PSI_CURRENT_DAYS
    if history is None or not history.has_real_data:
        return {"status": "CHUA_DU_DU_LIEU", "minDays": need, "features": {}}
    real_days = (history.data_end - history.store_start).days + 1
    if real_days < need:
        return {"status": "CHUA_DU_DU_LIEU", "minDays": need, "realDays": real_days, "features": {}}
    f = history.frame.copy()
    f["d"] = pd.to_datetime(f["date"]).dt.date
    cur_start = history.data_end - timedelta(days=PSI_CURRENT_DAYS - 1)
    ref_start = cur_start - timedelta(days=PSI_REFERENCE_DAYS)
    ref, cur = f[(f["d"] >= ref_start) & (f["d"] < cur_start)], f[f["d"] >= cur_start]
    edges = list(UNIT_BINS)

    def hist_units(x: pd.DataFrame) -> np.ndarray:
        return np.histogram(x["sales_units"].fillna(0).to_numpy(), bins=edges)[0].astype(float)

    cats = sorted(set(f["category_l1"].dropna()))
    share = lambda x: np.array([x.loc[x["category_l1"] == c, "sales_units"].sum() for c in cats], dtype=float)  # noqa: E731
    promo = lambda x: np.array([x["on_promotion"].astype(bool).sum(), (~x["on_promotion"].astype(bool)).sum()], dtype=float)  # noqa: E731
    feats = {
        "luongBanNgayMatHang": psi(hist_units(ref), hist_units(cur)),
        "tyTrongNhomHang": psi(share(ref), share(cur)) if cats else 0.0,
        "tyLeNgayCoKhuyenMai": psi(promo(ref), promo(cur)),
    }
    level = lambda v: "LON" if v >= PSI_HIGH else "VUA" if v >= PSI_MODERATE else "ON_DINH"  # noqa: E731
    return {
        "status": "DA_TINH", "referenceDays": PSI_REFERENCE_DAYS, "currentDays": PSI_CURRENT_DAYS,
        "thresholds": {"moderate": PSI_MODERATE, "high": PSI_HIGH},
        "features": {k: {"psi": round(v, 4), "level": level(v)} for k, v in feats.items()},
    }


# ---------------------------------------------------------------- tổng hợp
def build_monitoring(snap, history, eval_date: date, out_dir: Optional[Path] = None) -> Dict[str, Any]:
    from retrain_real import retrain_status
    data_end = history.data_end if history is not None and history.has_real_data else None
    starts = _stockout_starts(snap)
    a2, a3, a4, a1 = (load_archives(m, out_dir) for m in ("AI-02", "AI-03", "AI-04", "AI-01"))
    shadow = {
        "AI-02": shadow_ai02(a2, starts, data_end),
        "AI-03": shadow_ai03(a3, snap, data_end),
        "AI-04": shadow_ai04(a4, starts, data_end),
    }
    weekly = forecast_weekly_wape(a1, history)
    dr = drift(history)
    retrain = retrain_status(history, snap)
    alerts: List[Dict[str, Any]] = []
    for k, v in (dr.get("features") or {}).items():
        if v["level"] == "LON":
            alerts.append({"code": "AI_DATA_DRIFT", "level": "CAO", "feature": k,
                           "message": f"Dữ liệu bán 28 ngày gần nhất lệch lớn so với trước đó ({k}, PSI {v['psi']:.2f}) — "
                                      "dự báo có thể kém chính xác, nên xem lại."})
    scored = [w for w in weekly if w["wape"] is not None]
    if len(scored) >= 5:
        prev = float(np.median([w["wape"] for w in scored[-5:-1]]))
        last = scored[-1]["wape"]
        if prev > 0 and last > WAPE_SPIKE_RATIO * prev:
            alerts.append({"code": "AI_FORECAST_ERROR_SPIKE", "level": "CAO",
                           "message": f"Sai số dự báo tuần {scored[-1]['week']} là {last:.1f}% (4 tuần trước trung vị "
                                      f"{prev:.1f}%) — kiểm tra dữ liệu bán / sự kiện bất thường."})
    if shadow["AI-02"]["gatePassed"]:
        alerts.append({"code": "AI02_SHADOW_READY", "level": "THONG_TIN",
                       "message": "Cảnh báo tồn kho (chạy ngầm) đã đạt điều kiện §16.3 trên dữ liệu thật — có thể bật hiện."})
    if (retrain.get("candidate") or {}).get("eligible"):
        alerts.append({"code": "AI_MODEL_CANDIDATE_READY", "level": "THONG_TIN",
                       "message": "Mô hình huấn luyện lại tốt hơn mô hình đang dùng trên ≥ 8 tuần — quản lý có thể bật."})
    return {
        "monitoringVersion": MONITORING_VERSION,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
        "evaluationDate": eval_date.isoformat(),
        "dataAsOf": data_end.isoformat() if data_end else None,
        "isSynthetic": data_end is None,
        "dataSource": snap.provenance,
        "archivedDays": {m: len(a) for m, a in (("AI-01", a1), ("AI-02", a2), ("AI-03", a3), ("AI-04", a4))},
        "shadow": shadow,
        "forecastWeekly": weekly[-12:],
        "drift": dr,
        "retrain": retrain,
        "alerts": alerts,
        "notes": [
            "So sánh chỉ dùng ngày đã qua đủ cửa sổ, trên hóa đơn / sự kiện hết hàng thật; chưa có hóa đơn → chưa có số.",
            "Ngưỡng PSI 0,1 / 0,25 và tỷ lệ 1,25 là POC heuristic, chưa hiệu chỉnh trên dữ liệu cửa hàng.",
        ],
    }


def write_monitoring(result: Dict[str, Any], out_dir: Optional[Path] = None) -> Path:
    out = Path(out_dir or get_output_dir())
    out.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp_mon_", suffix=".json", dir=str(out))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2, default=str)
    target = out / MONITORING_FILE
    os.replace(tmp, target)
    return target
