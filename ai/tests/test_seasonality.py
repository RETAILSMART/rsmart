"""Phase 6 · S9 — hệ số mùa vụ / lễ tết / thời tiết phủ lên dự báo chính (chủ dự án chốt 19/11/2026)."""

import os

os.environ.setdefault("RSMART_AI_SOURCE", "seed")

import dataclasses
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

SRC = Path(__file__).resolve().parent.parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import rsmart_data  # noqa: E402
import seasonality as se  # noqa: E402
from sample_invoices import SAMPLE_EVAL_DATE, sample_snapshot  # noqa: E402
from vn_lunar import tet  # noqa: E402

SEED = rsmart_data.load_snapshot("seed")
PARENTS = se.category_parents(SEED)


def model(table=None, weather=None):
    return se.SeasonalModel(table or se.effective_table(SEED), PARENTS, weather or {})


def with_overrides(rows):
    cols = dict(SEED.collections)
    cfg = dict(cols["Cau_hinh"][0])
    cfg["ai"] = {**(cfg.get("ai") or {}), "muaVu": rows}
    cols["Cau_hinh"] = [cfg]
    return dataclasses.replace(SEED, collections=cols)


class TestTable(unittest.TestCase):
    def test_every_category_code_exists(self):
        codes = {c["maDanhMuc"] for c in SEED.coll("Danh_muc")}
        self.assertEqual([c for c in se.category_codes(se.effective_table(SEED)) if c not in codes], [])

    def test_unique_codes_and_valid_phases(self):
        t = se.load_defaults()
        mas = [x["ma"] for x in t["mua"] + t["suKien"] + t["thoiTiet"]["quyTac"]]
        self.assertEqual(len(mas), len(set(mas)))
        for ev in t["suKien"]:
            for g in ev["giaiDoan"]:
                self.assertLessEqual(g["tu"], g["den"], ev["ma"])

    def test_lunar_dates(self):
        self.assertEqual(tet(2026), date(2026, 2, 17))
        self.assertEqual(tet(2027), date(2027, 2, 6))
        self.assertEqual(se.lunar_to_solar(2026, 8, 15), date(2026, 9, 25))  # Trung thu 2026
        self.assertEqual(se.lunar_to_solar(2026, 7, 15), date(2026, 8, 27))  # Rằm tháng Bảy 2026


class TestFactors(unittest.TestCase):
    def test_no_event_no_change(self):
        m = model()
        o = date(2027, 3, 20)
        self.assertEqual(m.relative_factor("DM_GIAY", o + timedelta(days=5), o), 1.0)

    def test_season_already_in_baseline_not_counted_twice(self):
        m = model()
        o = date(2027, 6, 20)  # giữa mùa nóng: 14 ngày gốc đã có mùa nóng
        self.assertAlmostEqual(m.relative_factor("DM_NUOC_SUOI", o + timedelta(days=7), o), 1.0, places=6)
        o2 = date(2027, 4, 25)  # gốc trước mùa nóng → tháng 5 tăng
        self.assertGreater(m.relative_factor("DM_NUOC_SUOI", date(2027, 5, 10), o2), 1.2)

    def test_tet_before_and_during(self):
        m = model()
        t = tet(2027)
        o = t - timedelta(days=30)
        self.assertGreater(m.relative_factor("DM_KEO_SOCOLA", t - timedelta(days=3), o), 1.5)
        self.assertGreater(m.relative_factor("DM_BIA", t - timedelta(days=3), o), 1.6)
        self.assertLess(m.relative_factor("DM_GIAY", t + timedelta(days=1), o), 0.7)  # mùng 2: vắng khách
        # bia giữ mức ngày thường cùng mùa trong mùng 1–4
        self.assertAlmostEqual(m.level("DM_BIA", t + timedelta(days=1)), m.level("DM_BIA", t + timedelta(days=20)), places=6)

    def test_leaf_overrides_parent(self):
        m = model()
        mid = se.lunar_to_solar(2027, 8, 15)
        o = mid - timedelta(days=40)
        self.assertGreater(m.relative_factor("DM_BANH_TRUYEN_THONG", mid - timedelta(days=5), o), 2.0)
        self.assertAlmostEqual(m.relative_factor("DM_SNACK", mid - timedelta(days=5), o), 1.0, places=6)

    def test_limits(self):
        t = se.effective_table(SEED)
        t["mua"][0]["heSo"]["DM_NUOC_SUOI"] = 900
        m = se.SeasonalModel(t, PARENTS, {})
        self.assertLessEqual(m.level("DM_NUOC_SUOI", date(2027, 6, 1)), 3.0)

    def test_calendar_lists_events_and_groups(self):
        cal = model().calendar(date(2027, 9, 1), 60)
        self.assertEqual(len(cal), 60)
        trung_thu = [c for c in cal if any(s["ma"] == "TRUNG_THU" for s in c["suKien"])]
        self.assertTrue(trung_thu)
        self.assertGreaterEqual(trung_thu[0]["nhom"]["DM_BANH_TRUYEN_THONG"], 100)
        self.assertIn("MUA_MUA", cal[0]["mua"])


class TestOwnerOverrides(unittest.TestCase):
    def test_disable_and_edit(self):
        snap = with_overrides([
            {"ma": "TET_NGUYEN_DAN", "bat": False},
            {"ma": "MUA_NONG", "bat": True, "heSo": [{"maDanhMuc": "DM_NUOC_SUOI", "phanTram": 50}]},
            {"ma": "TRUNG_THU", "bat": True, "giaiDoan": [
                {"tu": -7, "den": 0, "ten": "Bánh", "heSo": [{"maDanhMuc": "DM_BANH_TRUYEN_THONG", "phanTram": 40}]}]},
        ])
        t = se.effective_table(snap)
        self.assertEqual(t["soMucDaSua"], 3)
        m = se.SeasonalModel(t, PARENTS, {})
        tt = tet(2027)
        self.assertAlmostEqual(m.level("DM_BIA", tt - timedelta(days=3)), m.level("DM_BIA", tt + timedelta(days=20)), places=6)
        self.assertAlmostEqual(m.level("DM_NUOC_SUOI", date(2027, 6, 1)), 1.5)
        self.assertAlmostEqual(m.level("DM_BIA", date(2027, 6, 1)), 1.0)  # bảng sửa thay hẳn bảng mặc định của mục
        mid = se.lunar_to_solar(2027, 8, 15)
        self.assertAlmostEqual(m.level("DM_BANH_TRUYEN_THONG", mid - timedelta(days=3)), 1.4)
        self.assertAlmostEqual(m.level("DM_BANH_TRUYEN_THONG", mid - timedelta(days=15)), 1.0)


class TestWeather(unittest.TestCase):
    STORE = dataclasses.replace(SEED, source="CACHE")

    def payload(self, start, tmax, rain):
        days = [(start + timedelta(days=i)).isoformat() for i in range(len(tmax))]
        return {"daily": {"time": days, "temperature_2m_max": tmax, "precipitation_sum": rain}}

    def test_only_store_data_and_switch(self):
        w = se.load_weather_forecast(SEED, fetch=lambda: self.fail("không gọi mạng với dữ liệu demo"))
        self.assertEqual(w["ngay"], {})
        with mock.patch.dict(os.environ, {"RSMART_AI_THOI_TIET": "off"}):
            self.assertEqual(se.load_weather_forecast(self.STORE, fetch=lambda: self.fail("đã tắt"))["ngay"], {})

    def test_rules_and_cache(self):
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(se, "WEATHER_FORECAST_CACHE", Path(tmp) / "w.json"), \
                mock.patch.dict(os.environ, {"RSMART_AI_THOI_TIET": ""}):
            d0 = date(2027, 7, 1)
            normal = se.monthly_normal_tmax()[7]
            w = se.load_weather_forecast(self.STORE, fetch=lambda: self.payload(d0, [normal + 4, normal, normal], [0, 45, 0]))
            self.assertEqual(w["nguon"], "OPEN_METEO")
            m = model(weather=w["ngay"])
            self.assertEqual([r["ma"] for r in m.weather_rules(d0)], ["NANG_NONG"])
            self.assertEqual([r["ma"] for r in m.weather_rules(d0 + timedelta(days=1))], ["MUA_LON"])
            # tháng 12 ấm hơn thường lệ nhưng chưa tới 32°C → không phải nắng nóng
            dec = {"2027-12-01": (se.monthly_normal_tmax()[12] + 3.5, 0.0)}
            self.assertEqual(model(weather=dec).weather_rules(date(2027, 12, 1)), [])
            self.assertGreater(m.level("DM_NUOC_SUOI", d0), m.level("DM_NUOC_SUOI", d0, weather=False))
            self.assertLess(m.level("DM_GIAY", d0 + timedelta(days=1)), 1.0)
            # lần sau mạng lỗi → dùng bản lưu còn mới; quá 36 giờ → bỏ phần thời tiết
            def boom():
                raise OSError("mất mạng")
            now = datetime.now(timezone.utc)
            w2 = se.load_weather_forecast(self.STORE, now=now + timedelta(hours=2), fetch=boom)
            self.assertEqual(w2["nguon"], "OPEN_METEO_BAN_LUU")
            w3 = se.load_weather_forecast(self.STORE, now=now + timedelta(hours=40), fetch=boom)
            self.assertEqual((w3["nguon"], w3["ngay"]), (None, {}))
            self.assertIn("OSError", w3["lyDo"])


class TestForecastIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from retailsmart_forecast_inference import build_ai01_envelope, forecast_next_7_days
        cls.df, cls.info = forecast_next_7_days(snapshot=sample_snapshot(), as_of=SAMPLE_EVAL_DATE)
        cls.env = build_ai01_envelope(cls.df, cls.info, SAMPLE_EVAL_DATE)

    def test_envelope_summary_and_provenance(self):
        s = self.env["summary"]["seasonality"]
        self.assertTrue(s["apDung"])
        self.assertEqual(len(s["lich"]), se.CALENDAR_DAYS)
        self.assertEqual(s["lich"][0]["ngay"], "2026-12-07")
        self.assertIn(se.SEASONAL_PROVENANCE, self.env["provenance"])
        self.assertTrue(any("MÙA VỤ" in w for w in self.env["warnings"]))
        self.assertEqual(self.env["contractVersion"], "1.7")

    def test_christmas_raises_sweets_in_horizon(self):
        df = self.df.merge(
            sample_snapshot().coll("San_pham") and __import__("pandas").DataFrame(
                [{"sku": p["maSKU"], "dm": p["maDanhMuc"]} for p in SEED.coll("San_pham")]), on="sku")
        sweets = df[(df["dm"] == "DM_KEO_SOCOLA") & (df["forecastDate"] == "2026-12-23")]
        if len(sweets):
            self.assertTrue((sweets["seasonalFactor"] > 1.0).all())
        self.assertTrue((df["seasonalFactor"] > 0).all())
        self.assertTrue(((df["p50"] <= df["p90"]) & (df["p90"] <= df["p95"])).all())

    def test_model_method_not_adjusted(self):
        from retailsmart_forecast_inference import forecast_next_7_days
        df, info = forecast_next_7_days(snapshot=SEED, as_of=SAMPLE_EVAL_DATE)  # demo: phương pháp mô hình
        self.assertFalse(info["seasonality"]["apDung"])
        self.assertTrue((df["seasonalFactor"] == 1.0).all())


if __name__ == "__main__":
    unittest.main()
