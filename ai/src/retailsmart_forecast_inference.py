"""AI-01 — dự báo nhu cầu 21 ngày theo mặt hàng (v4, Phase 6 · S3).

- Lịch sử bán = HÓA ĐƠN THẬT khi DB có (rsmart_sales_history: mỗi mặt hàng ≥ 28 ngày, ngày hết hàng ≥ 2 giờ bỏ khỏi thống
  kê), ngược lại bộ mô phỏng. Không bao giờ ghép hai nguồn.
- Hóa đơn thật: dự báo chính = phương pháp quản lý đã bật trong Thiết lập (`Cau_hinh.ai.phuongPhapDuBao`, mặc định trung
  bình 14 ngày — chủ dự án chốt 17/11/2026); mọi phương pháp được chấm điểm mỗi lần chạy trên các tuần đã qua
  (forecast_scoreboard), mô hình LightGBM luôn ghi kèm (`modelExpectedUnits`). Mô phỏng: dự báo chính = mô hình LightGBM (v5 từ S7).
- Mỗi bản ghi có P50/P90/P95 (conformal; hiệu chỉnh lại trên hóa đơn khi đủ dữ liệu) và nhóm cầu Syntetos–Boylan.
- Đặc trưng ngày tương lai chỉ từ thông tin biết trước: lịch, lễ, âm lịch, tuần lương, KM ĐÃ LÊN LỊCH (tạo ≤ gốc T).
"""

from __future__ import annotations

import argparse
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from ai_output_contract import build_envelope, write_envelope
from ai01_forecast_reader import MAX_FORECAST_GAP_DAYS
from forecast_methods import (
    DEFAULT_METHOD,
    METHOD_LABELS,
    METHODS,
    SHRINK_K_LONG,
    SHRINK_LONG_DAYS,
    IntervalTable,
    complete_tables,
    demand_classes,
    method_forecasts,
)
from forecast_scoreboard import score_methods
from retailsmart_feature_engineering import FEATURE_SET, PromoWindow, RetailsmartFeaturePipeline
from retailsmart_forecast_config import (
    DATA_CSV_PATH,
    DATASET_VERSION,
    HORIZON_DAYS,
    MODEL_OUTPUT_PATH,
    PROVENANCE_TAG,
)
from retailsmart_models import RetailsmartLGBMForecaster
from rsmart_adapter import legacy_promotions
from rsmart_data import RsmartSnapshot, load_snapshot, parse_local_date
from rsmart_sales_history import MIN_HISTORY_DAYS, REAL_PROVENANCE, WARM_START_PROVENANCE
from rsmart_training_data import load_sales_frame, products_without_history

MODEL_METHODS = frozenset({"LGBM_V4", "LGBM_TSB"})
RECORD_COLUMNS = [
    "sku", "categoryId", "unitId", "forecastOrigin", "forecastDate", "horizon", "expectedUnits", "p50", "p90", "p95",
    "operationalUnits", "demandClass", "forecastMethod", "modelExpectedUnits", "baseExpectedUnits", "seasonalFactor",
]


def _today_vn() -> date:
    from datetime import datetime

    from rsmart_data import VN_TZ

    return datetime.now(VN_TZ).date()


def promotion_schedule(snap: RsmartSnapshot) -> List[PromoWindow]:
    """Lịch KM của DB (trừ nháp): (từ ngày, đến ngày, ngày tạo, mã hàng áp dụng) — ngày nghiệp vụ giờ VN."""
    by_cat: Dict[str, set] = {}
    for p in snap.coll("San_pham"):
        by_cat.setdefault(p["maDanhMuc"], set()).add(p["maSKU"])
    created = {k["maKhuyenMai"]: parse_local_date(k.get("ngayTao")) for k in snap.coll("Khuyen_mai")}
    out: List[PromoWindow] = []
    for k in legacy_promotions(snap):
        start, end = parse_local_date(k.get("ngayBatDau")), parse_local_date(k.get("ngayKetThuc"))
        if k.get("trangThai") == "NHAP" or start is None or end is None:
            continue
        skus = set(k.get("maSKUApDung") or [])
        for c in k.get("maDanhMucApDung") or []:
            skus |= by_cat.get(c, set())
        out.append((start, end, created.get(k["maKhuyenMai"]) or start, frozenset(skus)))
    return out


def configured_method(snap: Optional[RsmartSnapshot]) -> Tuple[str, Optional[Dict[str, Any]]]:
    """Phương pháp quản lý đã bật (Cau_hinh.ai); không có / không hợp lệ → trung bình 14 ngày."""
    cfg = (snap.coll("Cau_hinh") or [{}])[0] if snap is not None else {}
    ai = cfg.get("ai") or {}
    m = ai.get("phuongPhapDuBao")
    return (m if m in METHODS else DEFAULT_METHOD), (ai or None)


def forecast_next_7_days(
    origin_date: Optional[str] = None,
    model_path: Path = MODEL_OUTPUT_PATH,
    data_path: Path = DATA_CSV_PATH,
    raw_df: Optional[pd.DataFrame] = None,
    forecaster: Optional[RetailsmartLGBMForecaster] = None,
    snapshot: Optional[RsmartSnapshot] = None,
    as_of: Optional[date] = None,
    **_ignored: Any,
) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    """Dự báo HORIZON_DAYS (21) ngày từ gốc T (giữ tên cũ cho tương thích). `as_of` = ngày đánh giá.

    S6: mô hình mặc định → mô hình quản lý đã bật (Cau_hinh.ai.moHinhDuBao — retrain_real.active_model_path)."""
    if forecaster is None and model_path == MODEL_OUTPUT_PATH and snapshot is not None:
        from retrain_real import active_model_path
        model_path = active_model_path(snapshot)
    forecaster = forecaster or RetailsmartLGBMForecaster.load(str(model_path))
    meta = forecaster.metadata_
    encoder = meta.get("feature_encoder")
    if meta.get("feature_set") != FEATURE_SET or not encoder:
        raise RuntimeError(
            f"Model {meta.get('model_version', model_path)} không phải bộ đặc trưng {FEATURE_SET} (thiếu bảng mã nhóm hàng — "
            "F-03) — huấn luyện lại: python ai/src/retailsmart_train.py"
        )
    model_version = meta.get("model_version", "unknown")
    snap = snapshot
    history = None
    if raw_df is None:
        snap = snap or load_snapshot()
        raw_df, src = load_sales_frame(snap, data_path, as_of=as_of)
        history = src["history"]
    real = history is not None
    warm = bool(real and getattr(history, "warm_start", False))  # S8: lịch sử khởi động (có phần mô phỏng)
    insufficient: Dict[str, int] = history.insufficient if real else {}
    model_dataset = meta.get("dataset_version") or DATASET_VERSION
    sales_history = history.summary() if real else {"source": "SYNTHETIC", "datasetVersion": model_dataset}
    method, ai_cfg = configured_method(snap) if real else ("LGBM_V4", None)
    base_info: Dict[str, Any] = {
        "modelVersion": model_version, "modelProvenance": meta.get("data_provenance") or PROVENANCE_TAG,
        "modelDatasetVersion": model_dataset, "targetTransform": forecaster.target_transform, "horizonDays": HORIZON_DAYS,
        "insufficientHistoryDays": insufficient, "salesHistory": sales_history, "forecastMethod": method,
        "configuredMethod": ai_cfg, "censoredHistorySkus": [], "methodScoreboard": None, "intervalSource": None,
        "demandClassCounts": {},
    }
    if warm:
        from rsmart_warmstart import recent_history
        base_info["recentHistory"] = recent_history(history)
    if raw_df.empty:
        cold = set(products_without_history(snap, raw_df)) - set(insufficient) if snap is not None else set()
        return pd.DataFrame(columns=RECORD_COLUMNS), {
            **base_info, "origin": history.data_end, "dataAsOf": history.data_end, "skuCount": 0, "coldStartSkus": sorted(cold),
        }

    schedule = promotion_schedule(snap) if real and snap is not None else None
    pipeline = RetailsmartFeaturePipeline(raw_df, encoder=encoder, promo_schedule=schedule)
    last_date = pipeline.sales_pivot.index.max()
    origin = pd.Timestamp(origin_date) if origin_date else last_date
    if origin > last_date:
        raise ValueError(f"Origin {origin.date()} is after the last observed sales date {last_date.date()}.")
    feats = pipeline.extract_features_for_origin(origin, HORIZON_DAYS, include_target=False)
    model_pred = dict(zip(zip(feats["sku"], feats["horizon"].astype(int)), forecaster.predict(feats).astype(float)))
    sub = pipeline.sales_pivot.loc[:origin]
    classes = demand_classes(sub, origin)
    mf = method_forecasts(sub, origin, pipeline.skus, HORIZON_DAYS, model_pred=model_pred, classes=classes)
    tables = complete_tables({m: IntervalTable.from_dict(d) for m, d in (meta.get("intervals") or {}).items()})

    scoreboard = None
    # Khởi động: KHÔNG chấm bảng điểm trên lịch sử có phần mô phỏng (không để phương pháp "đạt" nhờ số mô phỏng)
    if real and not warm:
        scoreboard = score_methods(raw_df, history.data_end, forecaster, encoder, schedule, tables)
        tables.update(scoreboard.pop("_tables"))
    yhat = mf[method].to_numpy(dtype=float)
    keep = ~np.isnan(yhat)
    censored_all = sorted(set(mf.loc[~keep, "sku"]))
    mf, yhat = mf[keep].reset_index(drop=True), yhat[keep]
    if method in tables:
        q = tables[method].quantiles(yhat, mf["horizon"].to_numpy())
    else:
        q = {k: np.full(len(yhat), np.nan) for k in ("p50", "p90", "p95")}
    meta_sku = pipeline.sku_metadata
    # S9: hệ số mùa vụ / lễ tết / thời tiết — chỉ cho phương pháp thống kê (mô hình đã có đặc trưng lịch, âm lịch, lễ)
    base_yhat = yhat.copy()
    factors = np.ones(len(yhat))
    seasonal = _seasonal_info(snap, origin.date(), apply=bool(real and method not in MODEL_METHODS))
    if seasonal and seasonal.pop("_model", None) is not None and seasonal["apDung"]:
        sm = seasonal["_sm"]
        o = origin.date()
        cats = mf["sku"].map(meta_sku["category_id"]).tolist()
        cache: Dict[Tuple[Any, int], float] = {}
        # Hệ số tương đối với cửa sổ gốc của phương pháp: TB_CO_VE = 14 ngày và 91 ngày theo trọng số khi đủ lịch sử
        mix = ((14, 14.0), (SHRINK_LONG_DAYS, SHRINK_K_LONG)) if method == "TB_CO_VE" else None
        for i, (c, h) in enumerate(zip(cats, mf["horizon"].astype(int))):
            k = (c, int(h))
            if k not in cache:
                cache[k] = sm.relative_factor(c, o + timedelta(days=int(h)), o, base_mix=mix)
            factors[i] = cache[k]
        yhat = yhat * factors
        if method in tables:
            q = tables[method].quantiles(yhat, mf["horizon"].to_numpy())
    if seasonal:
        seasonal.pop("_sm", None)
    units = mf["sku"].map(meta_sku["unit_id"]).tolist()
    out = pd.DataFrame({
        "sku": mf["sku"],
        "categoryId": mf["sku"].map(meta_sku["category_id"]),
        "unitId": units,
        "forecastOrigin": origin.date().isoformat(),
        "forecastDate": [(origin + pd.Timedelta(days=int(h))).date().isoformat() for h in mf["horizon"]],
        "horizon": mf["horizon"].astype(int),
        "expectedUnits": np.round(yhat, 4),
        "p50": np.round(q["p50"], 4),
        "p90": np.round(q["p90"], 4),
        "p95": np.round(q["p95"], 4),
        "operationalUnits": forecaster.postprocess_for_uom(yhat.astype(np.float32), units).astype(float),
        "demandClass": mf["demandClass"],
        "forecastMethod": method,
        "modelExpectedUnits": np.round(mf["LGBM_V4"].to_numpy(dtype=float), 4) if real else None,
        "baseExpectedUnits": np.round(base_yhat, 4),
        "seasonalFactor": np.round(factors, 4),
    }).sort_values(["sku", "horizon"]).reset_index(drop=True)
    cold = set(products_without_history(snap, raw_df)) if snap is not None else set()
    cold -= set(insufficient) | set(censored_all)
    return out, {
        **base_info,
        "origin": origin.date(),
        "dataAsOf": last_date.date(),
        "modelVersion": model_version if method in MODEL_METHODS else f"{method.lower()}+shadow:{model_version}",
        "skuCount": int(out["sku"].nunique()),
        "coldStartSkus": sorted(cold),
        "censoredHistorySkus": censored_all,
        "methodScoreboard": scoreboard,
        "intervalSource": tables[method].source if method in tables else None,
        "demandClassCounts": {k: int(v) for k, v in pd.Series(list(classes.values())).value_counts().items()},
        "seasonality": seasonal,
    }


def _seasonal_info(snap: Optional[RsmartSnapshot], origin: date, apply: bool) -> Optional[Dict[str, Any]]:
    """Mô hình mùa vụ + lịch 60 ngày từ ngày sau gốc (màn Lịch mùa vụ). `apply` = có nhân vào dự báo chính không."""
    if snap is None:
        return None
    from seasonality import CALENDAR_DAYS, SEASONAL_PROVENANCE, build_model, load_defaults, public_table
    sm, weather = build_model(snap)
    return {
        "_model": True,
        "_sm": sm,
        "apDung": apply,
        "lyDo": None if apply else "Dự báo chính là mô hình (đã có đặc trưng lịch, âm lịch, lễ) hoặc chưa chạy trên dữ liệu cửa hàng — "
                                    "hệ số mùa vụ chỉ hiện trên lịch, không nhân vào dự báo.",
        "nguon": SEASONAL_PROVENANCE,
        "bang": public_table(sm.table),
        "macDinh": public_table(load_defaults()),  # màn Lịch mùa vụ ghép với phần chủ cửa hàng sửa SAU lượt chạy này
        "lich": sm.calendar(origin + timedelta(days=1), CALENDAR_DAYS),
        "thoiTiet": {"nguon": weather.get("nguon"), "layLuc": weather.get("layLuc"),
                     "soNgay": len(weather.get("ngay") or {}), "lyDo": weather.get("lyDo")},
    }


def _scoreboard_warning(sb: Dict[str, Any], method: str, cfg: Optional[Dict[str, Any]]) -> List[str]:
    out = []
    eligible = sb.get("eligibleMethods") or []
    if eligible:
        out.append(
            "Phương pháp đạt điều kiện thay trung bình 14 ngày (≥ 8 tuần hóa đơn, CLAUDE.md §16.3): "
            + ", ".join(METHOD_LABELS[m] for m in eligible) + " — quản lý có thể bật trong Thiết lập."
        )
    else:
        out.append(f"Bảng điểm phương pháp: {sb['weeks']} tuần hóa đơn đã chấm — chưa phương pháp nào đạt điều kiện thay "
                   "trung bình 14 ngày (cần ≥ 8 tuần).")
    if method != DEFAULT_METHOD:
        when = f" (bật lúc {cfg.get('ngayDoiPhuongPhap')})" if cfg and cfg.get("ngayDoiPhuongPhap") else ""
        out.append(f"Dự báo chính: {METHOD_LABELS[method]} — quản lý đã bật{when}.")
        if method not in eligible:
            out.append(f"{METHOD_LABELS[method]} hiện KHÔNG còn đạt điều kiện trên bảng điểm — cân nhắc tắt (về trung bình 14 ngày).")
    return out


def build_ai01_envelope(forecast_df: pd.DataFrame, info: Dict, evaluation_date: Optional[date] = None):
    evaluation_date = evaluation_date or _today_vn()
    hist = info.get("salesHistory") or {"source": "SYNTHETIC"}
    real = hist.get("source") == REAL_PROVENANCE
    warm = str(hist.get("source") or "").startswith(WARM_START_PROVENANCE)
    method = info.get("forecastMethod", "LGBM_V4")
    uses_model = method in MODEL_METHODS
    if warm:
        ws = hist.get("warmStart") or {}
        warnings: List[str] = [
            f"KHỞI ĐỘNG (chủ dự án chốt 19/11/2026): lịch sử {ws.get('windowDays')} ngày gồm {ws.get('syntheticDays')} ngày "
            f"MÔ PHỎNG ({WARM_START_PROVENANCE} — mức bán theo bộ mô phỏng RSMart, tổng doanh thu và nhịp theo thứ theo "
            f"hóa đơn thật của một cửa hàng tiện lợi khác) + {ws.get('realDays', 0)} ngày hóa đơn thật. Không phải số bán của "
            f"RSMart — mỗi ngày bán thật thay một ngày mô phỏng; đủ {ws.get('tatKhiDuNgayThat', MIN_HISTORY_DAYS)} ngày "
            "hóa đơn thật thì chỉ dùng hóa đơn.",
            f"Dự báo chính: {METHOD_LABELS[method]}. Mô hình {info['modelVersion']} ghi kèm ở modelExpectedUnits. Chưa chấm "
            "bảng điểm phương pháp (lịch sử có phần mô phỏng).",
            "Đề xuất AI-02/03/04 dựa trên dự báo này mặc định CHẠY NGẦM — bật hiện từng module ở AI › Vận hành AI.",
        ]
    elif real:
        warnings: List[str] = [
            f"Lịch sử bán: hóa đơn thật {hist['storeStart']} → {hist['dataEnd']} ({hist['realDays']} ngày, "
            f"{hist.get('invoiceCount', 0)} hóa đơn).",
            f"Dự báo chính: {METHOD_LABELS[method]}"
            + (" (mặc định — chủ dự án chốt 17/11/2026)" if method == DEFAULT_METHOD else "")
            + f". Mô hình {info['modelVersion']} (học trên dữ liệu mô phỏng + neo hóa đơn một cửa hàng khác) luôn ghi kèm ở "
            "modelExpectedUnits để so.",
        ]
        if info.get("methodScoreboard"):
            warnings += _scoreboard_warning(info["methodScoreboard"], method, info.get("configuredMethod"))
        if hist.get("censoredSkuDays"):
            warnings.append(
                f"{hist['censoredSkuDays']} ngày-mặt hàng hết hàng ≥ {hist['censorMinHours']:g} giờ được loại khỏi thống kê "
                "(bán 0 do hết hàng, không phải do không có cầu)."
            )
    else:
        warnings = [f"Mô hình {info['modelVersion']} học trên dữ liệu mô phỏng ({info.get('modelDatasetVersion') or DATASET_VERSION}: "
                    "bộ RSMart mô phỏng + bộ neo hóa đơn thật của một cửa hàng khác); chưa kiểm chứng trên hóa đơn RSMart."]
    warnings += [
        "P50/P90/P95: khoảng dự báo conformal (" + str(info.get("intervalSource") or "—") + ").",
        "Dùng expectedUnits cho lập kế hoạch; operationalUnits đã làm tròn theo đơn vị tính.",
    ]
    if uses_model:
        warnings.append("KM tương lai: chỉ KM đã lên lịch (tạo trước ngày dự báo) được tính; thời tiết chỉ dùng quá khứ.")
    insufficient = info.get("insufficientHistoryDays") or {}
    if insufficient:
        warnings.append(f"{len(insufficient)} mặt hàng mới có dưới {MIN_HISTORY_DAYS} ngày lịch sử bán — chưa dự báo (chủ dự án chốt 17/11/2026).")
    gap_days = (evaluation_date - info["dataAsOf"]).days if info.get("dataAsOf") else None
    if gap_days is not None and gap_days > MAX_FORECAST_GAP_DAYS:
        warnings.append(
            f"Dữ liệu bán hàng dừng ở {info['dataAsOf'].isoformat()}, cũ hơn ngày đánh giá {gap_days} ngày "
            f"(tối đa {MAX_FORECAST_GAP_DAYS}): AI-02/03/04 trả 'Thiếu dữ liệu' thay vì dùng dự báo cũ (F-04)."
        )
    censored_all = info.get("censoredHistorySkus") or []
    if censored_all:
        warnings.append(f"{len(censored_all)} mặt hàng gần như hết hàng suốt 28 ngày qua — không đo được nhu cầu, chưa dự báo.")
    cold = info.get("coldStartSkus") or []
    if cold:
        warnings.append(f"{len(cold)} mặt hàng chưa có lịch sử bán (cold-start) — chưa dự báo, không đoán.")
    store_daily = (
        forecast_df.groupby("forecastDate")["expectedUnits"].sum().round(2) if len(forecast_df) else pd.Series(dtype=float)
    )
    summary = {
        "forecastOrigin": info["origin"].isoformat() if info.get("origin") else None,
        "horizonDays": HORIZON_DAYS,
        "skuCount": info["skuCount"],
        "targetTransform": info["targetTransform"],
        "storeDailyExpectedUnits": store_daily.to_dict(),
        "dataGapDays": gap_days,
        "maxForecastGapDays": MAX_FORECAST_GAP_DAYS,
        "skuCodeSystem": "rsmart",
        "coldStartCount": len(cold),
        "coldStartSkus": cold,
        "insufficientHistoryCount": len(insufficient),
        "insufficientHistoryDays": insufficient,
        "censoredHistorySkus": censored_all,
        "salesHistory": hist,
        "forecastMethod": method,
        "methodLabels": METHOD_LABELS,
        "configuredMethod": info.get("configuredMethod"),
        "methodScoreboard": info.get("methodScoreboard"),
        "intervalSource": info.get("intervalSource"),
        "demandClassCounts": info.get("demandClassCounts") or {},
    }
    if warm and info.get("recentHistory"):
        summary["recentHistory"] = info["recentHistory"]
    seasonal = info.get("seasonality")
    summary["seasonality"] = seasonal
    if seasonal and seasonal.get("apDung"):
        tt = seasonal.get("thoiTiet") or {}
        warnings.append(
            "Dự báo đã nhân hệ số MÙA VỤ / LỄ TẾT"
            + (f" / THỜI TIẾT ({tt['soNgay']} ngày dự báo Open-Meteo)" if tt.get("soNgay") else "")
            + " theo nhóm hàng (bảng ước lượng, chưa kiểm chứng trên hóa đơn RSMart"
            + (f"; chủ cửa hàng đã sửa {seasonal['bang']['soMucDaSua']} mục" if seasonal["bang"].get("soMucDaSua") else "")
            + "). Số trước hệ số ở baseExpectedUnits."
        )
        if not tt.get("soNgay") and tt.get("lyDo"):
            warnings.append(f"Thời tiết: {tt['lyDo']}")
    model_tag = info.get("modelProvenance") or PROVENANCE_TAG
    if warm:
        provenance = f"{method}:{hist['source']}" + ("" if uses_model else f"+SHADOW:{model_tag}")
        if uses_model:
            provenance += f"+MODEL:{model_tag}"
    elif real:
        provenance = f"{method}:{REAL_PROVENANCE}" + ("" if uses_model else f"+SHADOW:{model_tag}")
        if uses_model:
            provenance += f"+MODEL:{model_tag}"
    else:
        provenance = model_tag
    if seasonal and seasonal.get("apDung"):
        provenance += f"+{seasonal['nguon']}"
    return build_envelope(
        "AI-01",
        forecast_df.to_dict(orient="records"),
        evaluation_date=evaluation_date,
        data_as_of=info.get("dataAsOf"),
        model_version=info["modelVersion"],
        dataset_version=WARM_START_PROVENANCE.lower() if warm else REAL_PROVENANCE.lower() if real
        else (info.get("modelDatasetVersion") or DATASET_VERSION),
        provenance=provenance,
        # Mô hình học trên dữ liệu mô phỏng (INV-11): dự báo chính dựa vào mô hình vẫn gắn nhãn mô phỏng
        is_synthetic=(not real) or uses_model or warm,
        warnings=warnings,
        summary=summary,
    )


def main():
    parser = argparse.ArgumentParser(description="RETAILSMART AI-01 — dự báo 21 ngày")
    parser.add_argument("--origin", type=str, default=None, help="Gốc dự báo YYYY-MM-DD (mặc định: ngày bán cuối)")
    parser.add_argument("--date", type=str, default=None, help="Ngày đánh giá YYYY-MM-DD (mặc định: hôm nay giờ VN)")
    args = parser.parse_args()
    eval_date = date.fromisoformat(args.date) if args.date else _today_vn()
    df, info = forecast_next_7_days(origin_date=args.origin, as_of=eval_date)
    path = write_envelope(build_ai01_envelope(df, info, eval_date))
    print(f"AI-01: {path} ({len(df)} dòng, gốc {info['origin']}, phương pháp {info['forecastMethod']})")


if __name__ == "__main__":
    main()
