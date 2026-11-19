"""Huấn luyện AI-01 v5 = bộ mô phỏng v2 (RSMart) + bộ neo hóa đơn thật KiotViet (Phase 6 · S7, chủ dự án chốt 19/11/2026).

Giống v4 (cùng bộ đặc trưng v4, cùng tham số Optuna của v4, dừng sớm, khoảng dự báo conformal), khác ở dữ liệu:
- Ma trận huấn luyện = v2 (gốc mỗi 3 ngày, mục tiêu ≤ 30/06/2026 — y hệt v4) + KiotViet (gốc mỗi 6 ngày từ 29/10/2025,
  mục tiêu ≤ 30/06/2026). Mỗi bộ dựng đặc trưng RIÊNG (hai cửa hàng, hai khoảng thời gian) rồi mới ghép ma trận.
- Bảng mã nhóm cấp 1 / đơn vị dựng từ hợp của hai bộ.
- Dừng sớm + hiệu chỉnh khoảng dự báo trên tháng 7 của CẢ HAI bộ.

Chấm điểm (báo cáo AI_FINAL_05, mọi số sinh từ code — INV-13), so v5 với v4 và các phương pháp nền:
  (a) Holdout tháng 8 mô phỏng v2 — y hệt v4 (so được trực tiếp).
  (b) 17–30/09/2026 THẬT của KiotViet (gốc 16/09 và 23/09, 7 ngày). Mô hình và phần kéo dài chưa từng thấy các ngày này.
      Theo ngày (chuẩn §16.3) và theo tổng 7 ngày của từng mặt hàng (bớt nhiễu do file chỉ có ~10% hóa đơn).
  (c) Bộ hóa đơn mẫu RSMart 35 ngày: tỷ lệ dự báo / mức bán thực (trung vị) — v5 không được kém v4.
Cổng dùng v5 làm mô hình mặc định (chủ dự án chốt 19/11): (b) WAPE nhanh + vừa theo ngày của v5 < v4 VÀ (c) |1 − tỷ lệ|
của v5 ≤ của v4 + 0,05. Script KHÔNG tự đổi mô hình mặc định — chỉ lưu models/lgb_retailsmart_sku_21d_v5.joblib + báo cáo.

CLI: python ai/src/retailsmart_train_v5.py
"""

from __future__ import annotations

import gc
import hashlib
import json
import platform
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

SRC = Path(__file__).resolve().parent
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import lightgbm  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

from forecast_methods import METHOD_LABELS, METHODS, IntervalTable  # noqa: E402
from kiotviet_extend import BASE_END, DATA_CSV as KV_CSV, DATASET_VERSION as KV_DATASET, META_JSON as KV_META  # noqa: E402
from retailsmart_feature_engineering import (  # noqa: E402
    FEATURE_SET,
    HORIZON_MAX,
    RetailsmartFeaturePipeline,
    build_sku_encoder,
    verify_leakage_immunity,
)
from retailsmart_forecast_config import (  # noqa: E402
    CALIB_ORIGINS,
    DATA_CSV_PATH,
    DATASET_VERSION as V2_DATASET,
    EARLY_STOPPING_ROUNDS,
    EXPECTED_CSV_SHA256,
    HOLDOUT_WINDOWS,
    MODEL_V4_PATH as V4_PATH,
    MODELS_DIR,
    REPORTS_DIR,
    SKU_CODE_SYSTEM,
    TRAIN_ORIGIN_END,
    TRAIN_ORIGIN_FREQ,
    TRAIN_ORIGIN_START,
    TUNE_ORIGINS,
)
from retailsmart_metrics import calculate_metrics_dict, calculate_safe_wape  # noqa: E402
from retailsmart_models import RetailsmartLGBMForecaster  # noqa: E402
from retailsmart_train import _evaluate, _matrix, _methods_at, _transfer_check, run_pre_training_verification  # noqa: E402
from rsmart_data import load_snapshot  # noqa: E402
from rsmart_training_data import load_training_frame, products_without_history  # noqa: E402

MODEL_VERSION_V5 = "lgb_retailsmart_sku_21d_v5"
V5_PATH = MODELS_DIR / f"{MODEL_VERSION_V5}.joblib"
REPORT_V5 = REPORTS_DIR / "AI_FINAL_05_lightgbm_v5_kiotviet_report.md"
PROVENANCE_V5 = "TRAINED_ON_SYNTHETIC_RETAILSMART_DATA+KIOTVIET_ANCHORED"
DATASET_V5 = f"{V2_DATASET}+{KV_DATASET}"

KV_TRAIN_ORIGIN_START = "2025-10-29"   # đủ 28 ngày lịch sử từ 01/10/2025
KV_TRAIN_ORIGIN_FREQ = "6D"            # máy 8 GB RAM: thưa hơn v2
KV_EVAL_ORIGINS = ["2026-09-16", "2026-09-23"]  # mục tiêu 17–30/09 thật
KV_EVAL_HORIZON = 7
TRAIN_MAX_TARGET = pd.Timestamp("2026-06-30")
JULY_END = pd.Timestamp("2026-07-31")
GATE_TRANSFER_SLACK = 0.05
MODEL_COL = "LGBM_V4"  # khóa phương pháp "mô hình LightGBM" trong forecast_methods (giữ khóa, đổi mô hình)


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _v4_params() -> Dict[str, Any]:
    v4 = RetailsmartLGBMForecaster.load(str(V4_PATH))
    p = dict(v4.metadata_.get("hyperparameters") or v4.model.get_params())
    p["n_estimators"] = 1500
    return p


def _kv_week_sum(frame: pd.DataFrame, col: str) -> Dict[str, Any]:
    """WAPE theo TỔNG 7 ngày của từng mặt hàng (nhóm nhanh + vừa) — bớt nhiễu lấy mẫu của file KiotViet."""
    fm = frame[frame["fast_medium"]]
    g = fm.groupby(["origin", "sku"])[["actual", col]].sum()
    return {"wape": calculate_safe_wape(g["actual"].to_numpy(), g[col].to_numpy()),
            "bias_pct": float((g[col].sum() - g["actual"].sum()) / g["actual"].sum() * 100) if g["actual"].sum() else None,
            "count": int(len(g))}


def _eval_kv(frame: pd.DataFrame, cols: List[str]) -> Dict[str, Dict[str, Any]]:
    out = {}
    fm = frame[frame["fast_medium"]]
    for c in cols:
        ok = fm[c].notna()
        out[c] = {"day": calculate_metrics_dict(fm.loc[ok, "actual"].to_numpy(), fm.loc[ok, c].to_numpy()),
                  "week": _kv_week_sum(frame[frame[c].notna()], c)}
    return out


def run_pipeline() -> Dict[str, Any]:
    t0 = time.time()
    print("=" * 80 + "\nAI-01 v5 — v2 mô phỏng + neo hóa đơn thật KiotViet\n" + "=" * 80)
    ok, pre = run_pre_training_verification()
    if not ok:
        raise RuntimeError(f"Kiểm tra trước huấn luyện (v2) thất bại: {pre}")
    if not KV_CSV.exists():
        raise RuntimeError("Chưa có bộ KiotViet — chạy: python ai/src/kiotviet_extend.py")
    kv_meta = json.loads(KV_META.read_text(encoding="utf-8"))
    if _sha(KV_CSV) != kv_meta["sha256"]:
        raise RuntimeError("SHA-256 bộ KiotViet lệch metadata — chạy lại kiotviet_extend.py")

    snap = load_snapshot()
    v2 = load_training_frame(raw_df=pd.read_csv(DATA_CSV_PATH), snapshot=snap)
    kv = pd.read_csv(KV_CSV)
    if (kv["date"] > BASE_END).any() and not (kv.loc[kv["date"] > BASE_END, "data_provenance"] == kv_meta["provenance"]["real"]).all():
        raise RuntimeError("Sau ngày gốc chỉ được là số thật")
    leaks = [verify_leakage_immunity(v2, "2026-06-30", HORIZON_MAX), verify_leakage_immunity(kv, "2026-06-30", HORIZON_MAX)]
    if not all(ok for ok, _ in leaks):
        raise RuntimeError(f"Rò rỉ: {[m for _, m in leaks]}")
    print(f"[1] {leaks[0][1]} (v2) · {leaks[1][1]} (KiotViet)")

    meta_union = pd.concat([v2, kv]).sort_values("date").drop_duplicates("sku", keep="last")
    encoder = build_sku_encoder(meta_union)
    pipe_v2 = RetailsmartFeaturePipeline(v2, encoder=encoder)
    pipe_kv = RetailsmartFeaturePipeline(kv, encoder=encoder)

    t = time.time()
    v2_origins = list(pd.date_range(TRAIN_ORIGIN_START, TRAIN_ORIGIN_END, freq=TRAIN_ORIGIN_FREQ))
    kv_origins = list(pd.date_range(KV_TRAIN_ORIGIN_START, TRAIN_ORIGIN_END, freq=KV_TRAIN_ORIGIN_FREQ))
    train_v2 = _matrix(pipe_v2, v2_origins, HORIZON_MAX, TRAIN_MAX_TARGET)
    train_kv = _matrix(pipe_kv, kv_origins, HORIZON_MAX, TRAIN_MAX_TARGET)
    rows = {"v2": len(train_v2), "kv": len(train_kv)}
    train_df = pd.concat([train_v2, train_kv], ignore_index=True)
    del train_v2, train_kv
    gc.collect()
    tune_origins = [pd.Timestamp(o) for o in TUNE_ORIGINS]
    tune_df = pd.concat([_matrix(pipe_v2, tune_origins, HORIZON_MAX, JULY_END),
                         _matrix(pipe_kv, tune_origins, HORIZON_MAX, JULY_END)], ignore_index=True)
    print(f"[2] Ma trận huấn luyện {train_df.shape} (v2 {rows['v2']:,} + KiotViet {rows['kv']:,}), TUNE {tune_df.shape} ({time.time() - t:.0f}s)")

    params = _v4_params()
    t = time.time()
    model = RetailsmartLGBMForecaster(params=params).fit(
        train_df, train_df["target_sales"].to_numpy(),
        eval_set=(tune_df, tune_df["target_sales"].to_numpy()), early_stopping_rounds=EARLY_STOPPING_ROUNDS,
    )
    fit_sec = time.time() - t
    best_iter = int(model.model.best_iteration_ or params["n_estimators"])
    del train_df
    gc.collect()
    print(f"[3] Huấn luyện xong ({fit_sec:.0f}s, {best_iter} cây)")

    calib_parts = []
    for pipe in (pipe_v2, pipe_kv):
        c = pd.concat([_methods_at(pipe, model, pd.Timestamp(o), HORIZON_MAX) for o in CALIB_ORIGINS])
        calib_parts.append(c[(pd.to_datetime(c["target_date"]) <= JULY_END) & c["actual"].notna()])
    calib = pd.concat(calib_parts, ignore_index=True)
    tables = {m: IntervalTable.fit(calib["actual"], calib[m], calib["horizon"],
                                   source=f"SYNTHETIC_V2+KIOTVIET_CALIB:{','.join(CALIB_ORIGINS)}") for m in METHODS}
    print(f"[4] Khoảng dự báo hiệu chỉnh trên {len(calib):,} điểm")

    # (a) holdout tháng 8 v2 — v5 và v4 (v4 dùng bảng mã của chính nó)
    v4 = RetailsmartLGBMForecaster.load(str(V4_PATH))
    pipe_v2_v4 = RetailsmartFeaturePipeline(v2, encoder=v4.metadata_["feature_encoder"])
    weekly = pd.concat([_methods_at(pipe_v2, model, pd.Timestamp(w["origin"]), 7) for w in HOLDOUT_WINDOWS])
    weekly_v4 = pd.concat([_methods_at(pipe_v2_v4, v4, pd.Timestamp(w["origin"]), 7) for w in HOLDOUT_WINDOWS])
    weekly["V4"] = weekly_v4[MODEL_COL].to_numpy()
    eval_a = _evaluate(weekly, tables)
    eval_a_v4 = {"fast_medium": calculate_metrics_dict(weekly.loc[weekly["fast_medium"], "actual"].to_numpy(),
                                                       weekly.loc[weekly["fast_medium"], "V4"].to_numpy()),
                 "all": calculate_metrics_dict(weekly["actual"].to_numpy(), weekly["V4"].to_numpy())}

    # (b) 17–30/09 thật KiotViet
    pipe_kv_v4 = RetailsmartFeaturePipeline(kv, encoder=v4.metadata_["feature_encoder"])
    kv_eval = pd.concat([_methods_at(pipe_kv, model, pd.Timestamp(o), KV_EVAL_HORIZON) for o in KV_EVAL_ORIGINS])
    kv_eval_v4 = pd.concat([_methods_at(pipe_kv_v4, v4, pd.Timestamp(o), KV_EVAL_HORIZON) for o in KV_EVAL_ORIGINS])
    kv_eval["V4"] = kv_eval_v4[MODEL_COL].to_numpy()
    if not (kv_eval["target_date"] > BASE_END).all():
        raise RuntimeError("Bài chấm KiotViet phải nằm sau ngày gốc của phần kéo dài")
    eval_b = _eval_kv(kv_eval, list(METHODS) + ["V4"])
    q90 = tables[MODEL_COL].quantiles(kv_eval[MODEL_COL].to_numpy(), kv_eval["horizon"].to_numpy())["p90"]
    cov_b = float(np.mean(kv_eval["actual"].to_numpy() <= q90))

    # (c) bộ hóa đơn mẫu RSMart
    transfer_v5 = _transfer_check(model, encoder)
    transfer_v4 = _transfer_check(v4, v4.metadata_["feature_encoder"])
    print(f"[5] (b) KiotViet thật WAPE nhanh+vừa theo ngày: v5 {eval_b[MODEL_COL]['day']['wape']:.2f}% · v4 "
          f"{eval_b['V4']['day']['wape']:.2f}% · MA14 {eval_b['BASELINE_MA14']['day']['wape']:.2f}%")

    r5 = (transfer_v5 or {}).get("median_ratio")
    r4 = (transfer_v4 or {}).get("median_ratio")
    gate_b = eval_b[MODEL_COL]["day"]["wape"] < eval_b["V4"]["day"]["wape"]
    gate_c = r5 is not None and r4 is not None and abs(1 - r5) <= abs(1 - r4) + GATE_TRANSFER_SLACK
    gate = {"b_better_than_v4": bool(gate_b), "c_not_worse": bool(gate_c), "pass": bool(gate_b and gate_c)}

    cold_start = products_without_history(snap, v2)
    model.metadata_.update({
        "feature_set": FEATURE_SET,
        "horizon_max": HORIZON_MAX,
        "feature_encoder": encoder,
        "intervals": {m: tb.to_dict() for m, tb in tables.items()},
        "training_dataset_version": DATASET_V5,
        "dataset_sha256": {"v2": EXPECTED_CSV_SHA256, "kiotviet": kv_meta["sha256"]},
        "training_timestamp": datetime.now().isoformat(),
        "best_iteration": best_iter,
        "optuna_trials": [],
        "hyperparameters_from": V4_PATH.name,
        "holdout_metrics": eval_a[MODEL_COL]["all"],
        "holdout_fast_medium": eval_a[MODEL_COL]["fast_medium"],
        "kiotviet_real_eval": {"origins": KV_EVAL_ORIGINS, "v5": eval_b[MODEL_COL], "v4": eval_b["V4"],
                               "baseline_ma14": eval_b["BASELINE_MA14"], "coverage_p90": cov_b},
        "transfer_median_ratio": {"v5": r5, "v4": r4},
        "gate": gate,
        "sku_code_system": SKU_CODE_SYSTEM,
        "cold_start_skus_at_training": cold_start,
        "python_version": platform.python_version(),
        "lightgbm_version": lightgbm.__version__,
    })
    tmp = V5_PATH.with_suffix(".tmp")
    model.save(str(tmp), extra_metadata={"model_version": MODEL_VERSION_V5, "dataset_version": DATASET_V5,
                                         "data_provenance": PROVENANCE_V5})
    tmp.replace(V5_PATH)
    print(f"[6] Lưu {V5_PATH.name} · cổng dùng làm mặc định: {'ĐẠT' if gate['pass'] else 'CHƯA ĐẠT'} {gate}")

    report = build_report(
        facts={"rows": rows, "tune_rows": len(tune_df), "calib_rows": len(calib), "best_iter": best_iter,
               "fit_sec": fit_sec, "total_sec": time.time() - t0, "leaks": [m for _, m in leaks],
               "skus_v2": len(pipe_v2.skus), "skus_kv": len(pipe_kv.skus), "kv_eval_rows": len(kv_eval),
               "groups": len(encoder["cat_to_idx"]), "units": len(encoder["unit_to_idx"]),
               "kv_origins": len(kv_origins), "v2_origins": len(v2_origins), "cov_b": cov_b},
        kv_meta=kv_meta, params=params, eval_a=eval_a, eval_a_v4=eval_a_v4, eval_b=eval_b,
        transfer=(transfer_v5, transfer_v4), gate=gate, importances=model.feature_importances_,
    )
    REPORT_V5.write_text(report, encoding="utf-8")
    print(f"[7] Báo cáo {REPORT_V5.name} ({time.time() - t0:.0f}s)")
    return {"gate": gate, "eval_b": eval_b, "transfer": (r5, r4)}


def _p(v: Optional[float]) -> str:
    return "—" if v is None else f"{v:.2f}%"


def _r(v: Optional[float]) -> str:
    return "—" if v is None else f"{v:.2f}"


def build_report(facts, kv_meta, params, eval_a, eval_a_v4, eval_b, transfer, gate, importances) -> str:
    t5, t4 = transfer
    L = [
        "# AI-01 v5 — LightGBM học thêm từ hóa đơn thật của một cửa hàng Việt Nam (KiotViet)",
        "",
        f"_Sinh tự động bởi `ai/src/retailsmart_train_v5.py` lúc {datetime.now().strftime('%d/%m/%Y %H:%M')} — mọi số trong "
        "báo cáo do code tính (INV-13)._",
        "",
        "> **Phạm vi dữ liệu:** hóa đơn tháng 9/2026 của **một cửa hàng tiện lợi khác (không phải RSMart)**, file chỉ có "
        "100 hóa đơn cuối mỗi ngày. Phần 10/2025–08/2026 là **mô phỏng neo theo mức bán thật**. Kết quả dưới đây **không "
        "phải độ chính xác tại RSMart**; khi RSMart có hóa đơn, dự báo chính vẫn là trung bình 14 ngày (chủ dự án chốt "
        "17/11) và mô hình chỉ thay khi thắng ≥ 8 tuần trên hóa đơn RSMart.",
        "",
        "## 1. Dữ liệu",
        "",
        "| Mục | Giá trị |",
        "|---|---|",
        f"| Bộ v2 (RSMart mô phỏng) | {facts['skus_v2']} mặt hàng, gốc mỗi 3 ngày ({facts['v2_origins']} gốc), {facts['rows']['v2']:,} dòng huấn luyện |",
        f"| Bộ KiotViet `{kv_meta['dataset_version']}` | {kv_meta['skus']:,} mặt hàng × {kv_meta['date_range'][0]} → {kv_meta['date_range'][1]} "
        f"({kv_meta['rows']:,} dòng), gốc mỗi 6 ngày ({facts['kv_origins']} gốc), {facts['rows']['kv']:,} dòng huấn luyện |",
        f"| File gốc | {kv_meta['raw_rows']:,} dòng → {kv_meta['clean_lines']:,} dòng sạch; bỏ: "
        + ", ".join(f"{k} {v:,}" for k, v in kv_meta["dropped"].items()) + " |",
        f"| Hệ số nhân (hóa đơn thật / hóa đơn trong file) | TB {kv_meta['scale']['mean']} (từ {kv_meta['scale']['min']} đến "
        f"{kv_meta['scale']['max']}); ≈ {kv_meta['scale']['est_invoices_per_day']:,.0f} hóa đơn/ngày |",
        f"| Mức bán gốc cho phần kéo dài | chỉ {kv_meta['base_range'][0]} → {kv_meta['base_range'][1]} |",
        f"| Nhóm cấp 1 / đơn vị trong bảng mã | {facts['groups']} / {facts['units']} |",
        f"| Kiểm rò rỉ | {facts['leaks'][0]} (v2) · {facts['leaks'][1]} (KiotViet) |",
        "",
        "Giới hạn: " + " ".join(kv_meta["limitations"]),
        "",
        "## 2. Huấn luyện",
        "",
        f"- Tham số LightGBM lấy từ Optuna của v4 (`{V4_PATH.name}`): num_leaves {params['num_leaves']}, learning_rate "
        f"{params['learning_rate']:.4f}, tweedie {params['tweedie_variance_power']:.3f}.",
        f"- Dừng sớm trên tháng 7 của cả hai bộ ({facts['tune_rows']:,} điểm): {facts['best_iter']} cây, {facts['fit_sec']:.0f} giây.",
        f"- Khoảng P50/P90/P95 hiệu chỉnh (conformal) trên {facts['calib_rows']:,} điểm tháng 7.",
        "",
        "## 3. (b) 17–30/09/2026 — hóa đơn THẬT KiotViet, mô hình chưa từng thấy",
        "",
        f"Gốc {', '.join(KV_EVAL_ORIGINS)}, dự báo 7 ngày, nhóm nhanh + vừa (≥ 0,6 đơn vị/ngày). {facts['kv_eval_rows']:,} điểm.",
        "",
        "| Phương pháp | WAPE theo ngày | Lệch theo ngày | WAPE tổng 7 ngày / mặt hàng | Lệch 7 ngày |",
        "|---|---:|---:|---:|---:|",
    ]
    labels = {**METHOD_LABELS, MODEL_COL: "**Mô hình LightGBM v5**", "V4": "Mô hình LightGBM v4"}
    for m in list(METHODS) + ["V4"]:
        e = eval_b[m]
        L.append(f"| {labels[m]} | {_p(e['day']['wape'])} | {e['day']['bias_pct']:+.2f}% | {_p(e['week']['wape'])} | "
                 f"{(e['week']['bias_pct'] or 0):+.2f}% |")
    best_base = min(eval_b["BASELINE_MA14"]["day"]["wape"], eval_b["MA14_THEO_THU"]["day"]["wape"])
    L += [
        "",
        f"Tỷ lệ WAPE v5 / phương pháp nền mạnh nhất (trung bình 14 ngày hoặc × hệ số thứ): "
        f"{eval_b[MODEL_COL]['day']['wape'] / best_base:.3f} (gate §16.3 cần ≤ 0,95 — chỉ là tín hiệu vì số thật đã nhân hệ số).",
        f"Độ phủ P90 trên bài này: {facts['cov_b']:.3f}.",
        "",
        "## 4. (a) Holdout tháng 8 mô phỏng v2 (so trực tiếp với v4)",
        "",
        "| Mô hình | WAPE nhanh + vừa | Lệch | WAPE mọi mặt hàng |",
        "|---|---:|---:|---:|",
        f"| v5 | {_p(eval_a[MODEL_COL]['fast_medium']['wape'])} | {eval_a[MODEL_COL]['fast_medium']['bias_pct']:+.2f}% | "
        f"{_p(eval_a[MODEL_COL]['all']['wape'])} |",
        f"| v4 | {_p(eval_a_v4['fast_medium']['wape'])} | {eval_a_v4['fast_medium']['bias_pct']:+.2f}% | {_p(eval_a_v4['all']['wape'])} |",
        f"| Trung bình 14 ngày | {_p(eval_a['BASELINE_MA14']['fast_medium']['wape'])} | "
        f"{eval_a['BASELINE_MA14']['fast_medium']['bias_pct']:+.2f}% | {_p(eval_a['BASELINE_MA14']['all']['wape'])} |",
        "",
        "## 5. (c) Bộ hóa đơn mẫu RSMart (35 ngày)",
        "",
        "Tỷ lệ dự báo 7 ngày / mức bán 28 ngày thực, trung vị (1,00 = đúng mức):",
        "",
        f"- v5: {_r((t5 or {}).get('median_ratio'))} (từ {_r((t5 or {}).get('min_ratio'))} đến {_r((t5 or {}).get('max_ratio'))})",
        f"- v4: {_r((t4 or {}).get('median_ratio'))} (từ {_r((t4 or {}).get('min_ratio'))} đến {_r((t4 or {}).get('max_ratio'))})",
        "",
        "## 6. Cổng dùng v5 làm mô hình mặc định (chủ dự án chốt 19/11/2026)",
        "",
        f"- (b) WAPE nhanh + vừa theo ngày của v5 thấp hơn v4: **{'đạt' if gate['b_better_than_v4'] else 'chưa đạt'}**",
        f"- (c) |1 − tỷ lệ| của v5 không quá v4 + {GATE_TRANSFER_SLACK}: **{'đạt' if gate['c_not_worse'] else 'chưa đạt'}**",
        f"- Kết luận: **{'ĐẠT — đủ điều kiện thay v4' if gate['pass'] else 'CHƯA ĐẠT — giữ v4, v5 chỉ lưu để so sánh'}**",
        "",
        "## 7. Đặc trưng quan trọng nhất (gain)",
        "",
        "| Đặc trưng | Gain |",
        "|---|---:|",
    ]
    for _, r in importances.head(10).iterrows():
        L.append(f"| {r['feature']} | {r['importance_gain']:,.0f} |")
    L += ["", f"_Thời gian chạy: {facts['total_sec']:.0f} giây._", ""]
    return "\n".join(L)


if __name__ == "__main__":
    run_pipeline()
