import unittest
import numpy as np
import pandas as pd
from pathlib import Path
import sys

# Pipeline Favorita (legacy) nằm cùng thư mục ai/legacy/ (F-15)
src_dir = Path(__file__).resolve().parent
sys.path.insert(0, str(src_dir))

import config
from evaluate import calculate_metrics, calculate_wape
from models import SeasonalNaiveBaseline
from feature_engineering import audit_leakage


class TestAI01Pipeline(unittest.TestCase):

    def test_config_limits(self):
        """Verify global constraints: CPU <= 4, horizon == 7, rounds <= 500."""
        self.assertLessEqual(config.CPU_THREADS, 4)
        self.assertEqual(config.HORIZON_DAYS, 7)
        self.assertLessEqual(config.MAX_BOOSTING_ROUNDS, 500)
        self.assertEqual(config.DEFAULT_STORE_NBR, 1)

    def test_wape_metric(self):
        """Verify WAPE calculation logic."""
        y_true = np.array([100.0, 200.0, 300.0])
        y_pred = np.array([110.0, 190.0, 330.0])
        # sum |diff| = 10 + 10 + 30 = 50. sum true = 600. WAPE = 50 / 600 * 100 = 8.333%
        wape = calculate_wape(y_true, y_pred)
        self.assertAlmostEqual(wape, 50.0 / 600.0 * 100.0, places=4)

    def test_calculate_metrics(self):
        """Verify MAE, RMSE, WAPE calculations."""
        y_true = np.array([10.0, 20.0, 30.0])
        y_pred = np.array([12.0, 18.0, 30.0])
        metrics = calculate_metrics(y_true, y_pred)
        self.assertAlmostEqual(metrics['mae'], 4.0 / 3.0, places=4)
        self.assertAlmostEqual(metrics['rmse'], np.sqrt(8.0 / 3.0), places=4)
        self.assertAlmostEqual(metrics['wape'], (4.0 / 60.0) * 100.0, places=4)

    def test_seasonal_naive_baseline(self):
        """Verify Seasonal Naive baseline reproduces weekly cycle (lag 7)."""
        dates = pd.date_range('2017-01-01', periods=21, freq='D')
        sales = [float(i % 7) for i in range(21)]
        df = pd.DataFrame({
            'date': dates,
            'family': ['BEVERAGES'] * 21,
            'sales': sales
        })
        model = SeasonalNaiveBaseline()
        model.fit(df.iloc[:14])
        preds = model.predict(df.iloc[14:])
        # The predictions for days 14..20 should match days 7..13
        expected = df.iloc[7:14]['sales'].values
        np.testing.assert_array_almost_equal(preds['sales_pred'].values, expected)

    def test_leakage_audit_clean(self):
        """Verify leakage auditor passes when lags >= 7."""
        dates = pd.date_range('2017-01-01', periods=30, freq='D')
        df = pd.DataFrame({
            'date': dates,
            'family': ['BEVERAGES'] * 30,
            'sales': np.random.rand(30),
            'sales_lag_7': np.nan,
            'sales_rolling_mean_7_lag7': np.nan,
        })
        df['sales_lag_7'] = df['sales'].shift(7)
        df['sales_rolling_mean_7_lag7'] = df['sales'].shift(7).rolling(7).mean()
        
        feature_cols = ['sales_lag_7', 'sales_rolling_mean_7_lag7']
        # Validates no leakage
        is_clean, issues = audit_leakage(df, feature_cols, min_lag=7)
        self.assertTrue(is_clean, msg=f"Leakage detected: {issues}")


if __name__ == '__main__':
    unittest.main()
