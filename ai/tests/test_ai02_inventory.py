"""Unit test suite for AI-02 Inventory Alert & Stockout Risk Forecasting.

Covers all 18 test cases specified in the requirements:
1. Normal stock
2. Low stock (day 6-7)
3. Stockout risk within 5 days
4. Out of stock initially
5. Near expiry deduction
6. Incoming order prevents stockout
7. Supplier long lead time
8. Insufficient forecast data
9. Spike demand
10. Zero demand (zero division protection)
11. Inventory reconciliation mismatch between Ton_kho and Lo_hang
12. No double-counting of expired items (sold vs expired)
13. Multiple batches with FEFO order verification
14. Incoming shipment arrives after projected stockout
15. Unknown lead time (UNKNOWN label)
16. Forecast missing one or more days in 7-day window
17. Stock = 0 but incoming pending
18. Negative inventory or abnormal data
"""


import os
os.environ.setdefault("RSMART_AI_SOURCE", "seed")  # test chạy trên database/seed, không cần MongoDB
import unittest
from datetime import datetime, date, timedelta
from pathlib import Path
import sys

# Add src to path
src_dir = Path(__file__).resolve().parent.parent / "src"
sys.path.insert(0, str(src_dir))

from inventory.schemas import (
    BatchInfo,
    SKUInventory,
    IncomingShipment,
    DemandForecast,
    AlertLevel,
    LeadTimeInfo,
)
from inventory.stockout_analyzer import analyze_sku_stockout


class TestAI02Inventory(unittest.TestCase):

    def setUp(self):
        self.base_date = date(2026, 11, 1)

    def _make_forecast(self, sku="SP_01", daily_values=None, provenance="MO_PHONG_KIEM_THU_AI02"):
        if daily_values is None:
            daily_values = [10.0] * 7
        daily_dict = {
            self.base_date + timedelta(days=i): float(val)
            for i, val in enumerate(daily_values)
        }
        return DemandForecast(
            sku=sku,
            daily_demands=daily_dict,
            provenance=provenance,
        )

    # 1. Normal stock
    def test_case_01_normal_stock(self):
        """Tồn kho lớn (150 SP), nhu cầu 10 SP/ngày (70 SP/7 ngày) -> NORMAL."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_01",
            quantity=150.0,
            expiry_date=self.base_date + timedelta(days=60),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_01",
            sku_name="Bánh quy bơ",
            category="DM_BANH_KEO",
            physical_stock=150.0,
            reserved_stock=0.0,
            batches=[batch],
            lead_time=LeadTimeInfo(days=3, status="ESTIMATED"),
        )
        forecast = self._make_forecast(daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.NORMAL)
        self.assertIsNone(res.stockout_day)
        self.assertGreater(res.runway_days, 7.0)

    # 2. Low stock (day 6-7)
    def test_case_02_low_stock_day_6_7(self):
        """Tồn kho 65 SP, nhu cầu 10 SP/ngày -> Hết hàng ở ngày thứ 7 -> LOW_STOCK."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_02",
            quantity=65.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_02",
            sku_name="Sữa chua",
            category="DM_SUA",
            physical_stock=65.0,
            reserved_stock=0.0,
            batches=[batch],
            lead_time=LeadTimeInfo(days=2, status="ESTIMATED"),
        )
        forecast = self._make_forecast(sku="SP_02", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.LOW_STOCK)
        self.assertEqual(res.stockout_day, 7)

    # 3. Stockout risk within 5 days
    def test_case_03_stockout_risk_within_5_days(self):
        """Tồn kho 25 SP, nhu cầu 10 SP/ngày -> Hết hàng ở ngày thứ 3 -> STOCKOUT_RISK."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_03",
            quantity=25.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_03",
            sku_name="Nước cam ép",
            category="DM_DO_UONG",
            physical_stock=25.0,
            reserved_stock=0.0,
            batches=[batch],
            lead_time=LeadTimeInfo(days=3, status="ESTIMATED"),
        )
        forecast = self._make_forecast(sku="SP_03", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.STOCKOUT_RISK)
        self.assertEqual(res.stockout_day, 3)
        self.assertLessEqual(res.runway_days, 5.0)

    # 4. Out of stock initially
    def test_case_04_out_of_stock_initially(self):
        """Tồn kho ban đầu = 0 -> OUT_OF_STOCK."""
        sku_inv = SKUInventory(
            sku="SP_04",
            sku_name="Trà xanh đóng chai",
            category="DM_DO_UONG",
            physical_stock=0.0,
            reserved_stock=0.0,
            batches=[],
            lead_time=LeadTimeInfo(days=3, status="ESTIMATED"),
        )
        forecast = self._make_forecast(sku="SP_04", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.OUT_OF_STOCK)
        self.assertEqual(res.current_available_stock, 0.0)
        self.assertEqual(res.runway_days, 0.0)

    # 5. Near expiry deduction
    def test_case_05_near_expiry_deduction(self):
        """Tổng tồn 40 SP nhưng 30 SP hết hạn vào ngày 2 -> Stockout sớm ở ngày 3."""
        batch_good = BatchInfo(
            batch_id="LH_GOOD",
            sku="SP_05",
            quantity=10.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        batch_expiring = BatchInfo(
            batch_id="LH_EXP",
            sku="SP_05",
            quantity=30.0,
            expiry_date=self.base_date + timedelta(days=1),  # Expires at start of day 2 (Nov 2)
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_05",
            sku_name="Bánh mì tươi",
            category="DM_BANH_MI",
            physical_stock=40.0,
            reserved_stock=0.0,
            batches=[batch_good, batch_expiring],
            lead_time=LeadTimeInfo(days=2, status="ESTIMATED"),
        )
        # Demand: 10/day. Day 1: sells 10 from batch_expiring (20 left).
        # Day 2: remaining 20 of batch_expiring expires!
        # Remaining good: 10 SP. Day 2 sells 10 -> 0 left.
        # Day 3: stockout day 3!
        forecast = self._make_forecast(sku="SP_05", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.STOCKOUT_RISK)
        self.assertEqual(res.stockout_day, 3)
        self.assertGreater(res.expired_qty_7d, 0.0)

    # 6. Incoming order prevents stockout
    def test_case_06_incoming_order_prevents_stockout(self):
        """Tồn 25 SP, nhu cầu 10/ngày. Hàng chờ nhập 50 SP về ngày 3 -> Tránh stockout."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_06",
            quantity=25.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        incoming = IncomingShipment(
            quantity=50.0,
            expected_date=self.base_date + timedelta(days=2),  # Arrives on Day 3 (Nov 3)
            is_verified=True,
            source_tag="PO_VERIFIED",
        )
        sku_inv = SKUInventory(
            sku="SP_06",
            sku_name="Dầu ăn 1L",
            category="DM_DAU_AN",
            physical_stock=25.0,
            reserved_stock=0.0,
            batches=[batch],
            incoming_shipments=[incoming],
            lead_time=LeadTimeInfo(days=2, status="ESTIMATED"),
        )
        forecast = self._make_forecast(sku="SP_06", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.NORMAL)
        self.assertIsNone(res.stockout_day)

    # 7. Supplier long lead time
    def test_case_07_supplier_long_lead_time(self):
        """Runway là 4 ngày, nhưng Lead Time là 5 ngày -> Cảnh báo đặt hàng gấp vì không kịp giao."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_07",
            quantity=40.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_07",
            sku_name="Gia vị nhập khẩu",
            category="DM_GIA_VI",
            physical_stock=40.0,
            reserved_stock=0.0,
            batches=[batch],
            lead_time=LeadTimeInfo(days=5, status="ESTIMATED"),
        )
        forecast = self._make_forecast(sku="SP_07", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        # Stockout occurs on day 4 or 5, lead time is 5 days -> Alert level STOCKOUT_RISK
        self.assertIn(res.alert_level, [AlertLevel.STOCKOUT_RISK, AlertLevel.LOW_STOCK])
        self.assertIn("Hàng về mất 5 ngày", res.risk_reason)

    # 8. Insufficient forecast data
    def test_case_08_insufficient_forecast_data(self):
        """Dự báo bị thiếu hoặc None -> INSUFFICIENT_DATA."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_08",
            quantity=50.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_08",
            sku_name="Mì tôm",
            category="DM_THUC_PHAM",
            physical_stock=50.0,
            reserved_stock=0.0,
            batches=[batch],
        )
        # Empty forecast
        forecast = DemandForecast(sku="SP_08", daily_demands={}, provenance="EMPTY")
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.INSUFFICIENT_DATA)
        self.assertIn("Thiếu dữ liệu dự báo", res.risk_reason)

    # 9. Spike demand
    def test_case_09_spike_demand(self):
        """Nhu cầu tăng đột biến ngày 2 (50 SP) làm cạn kho ngay ngày 2 -> STOCKOUT_RISK."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_09",
            quantity=40.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_09",
            sku_name="Nước ngọt có ga",
            category="DM_DO_UONG",
            physical_stock=40.0,
            reserved_stock=0.0,
            batches=[batch],
        )
        forecast = self._make_forecast(sku="SP_09", daily_values=[5.0, 50.0, 5.0, 5.0, 5.0, 5.0, 5.0])
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.STOCKOUT_RISK)
        self.assertEqual(res.stockout_day, 2)

    # 10. Zero demand
    def test_case_10_zero_demand(self):
        """Nhu cầu bằng 0 trong suốt 7 ngày -> Không chia cho 0, Runway > 7 -> NORMAL."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_10",
            quantity=50.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_10",
            sku_name="Hàng chậm luân chuyển",
            category="DM_KHAC",
            physical_stock=50.0,
            reserved_stock=0.0,
            batches=[batch],
        )
        forecast = self._make_forecast(sku="SP_10", daily_values=[0.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.NORMAL)
        self.assertIsNone(res.stockout_day)

    # 11. Inventory reconciliation mismatch
    def test_case_11_inventory_reconciliation_mismatch(self):
        """Ton_kho = 100 nhưng tổng Lo_hang = 80 -> Không tự sửa, báo INSUFFICIENT_DATA."""
        batch = BatchInfo(
            batch_id="LH_01",
            sku="SP_11",
            quantity=80.0,
            expiry_date=self.base_date + timedelta(days=30),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_11",
            sku_name="Cà phê hòa tan",
            category="DM_DO_UONG",
            physical_stock=100.0,  # Mismatch with batch quantity (80.0)
            reserved_stock=0.0,
            batches=[batch],
        )
        forecast = self._make_forecast(sku="SP_11")
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.INSUFFICIENT_DATA)
        self.assertIn("Không khớp dữ liệu tồn kho", res.risk_reason)

    # 12. No double deduction of expired items
    def test_case_12_no_double_deduction_expired(self):
        """Lô hàng bán hết ở ngày 1 thì không bị trừ tiếp khi đến hạn dùng ở ngày 3."""
        batch_exp = BatchInfo(
            batch_id="LH_EXP",
            sku="SP_12",
            quantity=10.0,
            expiry_date=self.base_date + timedelta(days=3),
            status="HOAT_DONG",
        )
        sku_inv = SKUInventory(
            sku="SP_12",
            sku_name="Sữa tươi thanh trùng",
            category="DM_SUA",
            physical_stock=10.0,
            reserved_stock=0.0,
            batches=[batch_exp],
        )
        # Day 1: sells all 10. Day 3: batch is already 0, so expired qty on day 3 is 0.
        forecast = self._make_forecast(sku="SP_12", daily_values=[10.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0])
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.expired_qty_7d, 0.0)  # Sold out before expiration!

    # 13. Multiple batches with FEFO order
    def test_case_13_multiple_batches_fefo_order(self):
        """Nhiều lô hàng khác HSD: Lô hết hạn sớm nhất phải được xuất bán trước theo FEFO."""
        b1 = BatchInfo("B1", "SP_13", 10.0, self.base_date + timedelta(days=20), "HOAT_DONG")
        b2 = BatchInfo("B2", "SP_13", 10.0, self.base_date + timedelta(days=5), "HOAT_DONG")  # Earliest
        b3 = BatchInfo("B3", "SP_13", 10.0, self.base_date + timedelta(days=10), "HOAT_DONG")
        sku_inv = SKUInventory(
            sku="SP_13",
            sku_name="Sữa chua dẻo",
            category="DM_SUA",
            physical_stock=30.0,
            reserved_stock=0.0,
            batches=[b1, b2, b3],
        )
        # Sells 10 on day 1 -> should deplete B2 first (HSD day 5)
        forecast = self._make_forecast(sku="SP_13", daily_values=[10.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0])
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        # B2 should be fully consumed, leaving B1 and B3 with zero expired goods at day 5
        self.assertEqual(res.expired_qty_7d, 0.0)

    # 14. Incoming arrives after projected stockout
    def test_case_14_incoming_arrives_after_stockout(self):
        """Hàng chờ nhập về ngày 5 nhưng kho đã đứt hàng từ ngày 2 -> Vẫn cảnh báo STOCKOUT_RISK."""
        batch = BatchInfo("B1", "SP_14", 15.0, self.base_date + timedelta(days=30), "HOAT_DONG")
        incoming = IncomingShipment(
            quantity=100.0,
            expected_date=self.base_date + timedelta(days=5),  # Arrives too late
            is_verified=True,
            source_tag="PO_LATE",
        )
        sku_inv = SKUInventory(
            sku="SP_14",
            sku_name="Bột giặt",
            category="DM_GIA_DUNG",
            physical_stock=15.0,
            reserved_stock=0.0,
            batches=[batch],
            incoming_shipments=[incoming],
        )
        forecast = self._make_forecast(sku="SP_14", daily_values=[10.0] * 7)
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.STOCKOUT_RISK)
        self.assertEqual(res.stockout_day, 2)
        self.assertIn("về muộn", res.risk_reason)

    # 15. Unknown lead time
    def test_case_15_unknown_lead_time(self):
        """Lead time không xác định -> Nhãn UNKNOWN, không tự bịa thời gian giao hàng."""
        batch = BatchInfo("B1", "SP_15", 100.0, self.base_date + timedelta(days=30), "HOAT_DONG")
        sku_inv = SKUInventory(
            sku="SP_15",
            sku_name="Nước khoáng",
            category="DM_DO_UONG",
            physical_stock=100.0,
            reserved_stock=0.0,
            batches=[batch],
            lead_time=LeadTimeInfo(days=None, status="UNKNOWN"),
        )
        forecast = self._make_forecast(sku="SP_15")
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.lead_time_status, "UNKNOWN")
        self.assertIsNone(res.lead_time_days)

    # 16. Forecast missing one or more days in 7-day window
    def test_case_16_missing_days_in_7d_forecast(self):
        """Dự báo chỉ có 5 ngày thay vì đủ 7 ngày -> INSUFFICIENT_DATA."""
        batch = BatchInfo("B1", "SP_16", 100.0, self.base_date + timedelta(days=30), "HOAT_DONG")
        sku_inv = SKUInventory(
            sku="SP_16",
            sku_name="Bánh quy",
            category="DM_BANH_KEO",
            physical_stock=100.0,
            reserved_stock=0.0,
            batches=[batch],
        )
        # Forecast has only 5 days
        daily_dict = {
            self.base_date + timedelta(days=i): 10.0
            for i in range(5)
        }
        forecast = DemandForecast("SP_16", daily_dict, provenance="INCOMPLETE_5D")
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.INSUFFICIENT_DATA)
        self.assertIn("Không đủ 7 ngày dự báo", res.risk_reason)

    # 17. Stock = 0 but incoming pending
    def test_case_17_zero_stock_with_incoming_pending(self):
        """Tồn kho ban đầu = 0 nhưng có hàng chờ nhập về ngày 2 -> Vẫn báo OUT_OF_STOCK."""
        incoming = IncomingShipment(
            quantity=50.0,
            expected_date=self.base_date + timedelta(days=2),
            is_verified=True,
            source_tag="PO_VERIFIED",
        )
        sku_inv = SKUInventory(
            sku="SP_17",
            sku_name="Nước tương",
            category="DM_GIA_VI",
            physical_stock=0.0,
            reserved_stock=0.0,
            batches=[],
            incoming_shipments=[incoming],
        )
        forecast = self._make_forecast(sku="SP_17")
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.OUT_OF_STOCK)
        self.assertIn("Đang chờ nhập", res.risk_reason)

    # 18. Negative inventory or abnormal data
    def test_case_18_negative_or_abnormal_stock(self):
        """Tồn kho có số lượng âm (< 0) -> INSUFFICIENT_DATA."""
        batch = BatchInfo("B1", "SP_18", -5.0, self.base_date + timedelta(days=30), "HOAT_DONG")
        sku_inv = SKUInventory(
            sku="SP_18",
            sku_name="Gạo thơm",
            category="DM_GAO",
            physical_stock=-5.0,
            reserved_stock=0.0,
            batches=[batch],
        )
        forecast = self._make_forecast(sku="SP_18")
        res = analyze_sku_stockout(sku_inv, forecast, current_date=self.base_date)

        self.assertEqual(res.alert_level, AlertLevel.INSUFFICIENT_DATA)
        self.assertIn("Tồn kho âm bất thường", res.risk_reason)


if __name__ == "__main__":
    unittest.main()
