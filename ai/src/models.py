"""Models module for AI-01.

Implements:
1. SeasonalNaiveBaseline (Weekly cycle baseline: y_hat(t) = y(t - 7)).
2. LightGBMForecaster (GBDT regressor with log1p target transform).
"""

from typing import List, Optional, Tuple
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
import joblib

import config


class SeasonalNaiveBaseline:
    """Seasonal Naive baseline for 7-day retail forecasting.

    Predicts the value from 7 days prior (same day of the previous week):
        y_hat(t + h) = y(t + h - 7)
    If y(t + h - 7) is unavailable, falls back to y(t + h - 14) or recent mean.
    Strictly zero future lookahead.
    """

    def __init__(self, key_cols: Optional[List[str]] = None, target_col: str = "sales"):
        self.key_cols = key_cols or ["family"]
        self.target_col = target_col
        self.history_: Optional[pd.DataFrame] = None

    def fit(self, df_train: pd.DataFrame) -> "SeasonalNaiveBaseline":
        """Store historical sales keyed by [date, key_cols]."""
        cols = ["date"] + self.key_cols + [self.target_col]
        self.history_ = df_train[cols].copy()
        self.history_["date"] = pd.to_datetime(self.history_["date"])
        return self

    def predict(self, df_target: pd.DataFrame) -> pd.DataFrame:
        """Generate 7-day predictions using lag-7 lookup."""
        if self.history_ is None:
            raise ValueError("Model must be fitted before calling predict().")

        df_out = df_target.copy()
        df_out["date"] = pd.to_datetime(df_out["date"])
        df_out["lag7_date"] = df_out["date"] - pd.Timedelta(days=7)
        df_out["lag14_date"] = df_out["date"] - pd.Timedelta(days=14)

        # Merge with lag 7 history
        merged = df_out.merge(
            self.history_[["date"] + self.key_cols + [self.target_col]],
            left_on=["lag7_date"] + self.key_cols,
            right_on=["date"] + self.key_cols,
            how="left",
            suffixes=("", "_hist7"),
        )

        # Fallback to lag 14 if lag 7 is missing
        merged = merged.merge(
            self.history_[["date"] + self.key_cols + [self.target_col]],
            left_on=["lag14_date"] + self.key_cols,
            right_on=["date"] + self.key_cols,
            how="left",
            suffixes=("", "_hist14"),
        )

        # Predict lag 7, fallback to lag 14, fallback to 0
        pred = merged[f"{self.target_col}_hist7"].combine_first(
            merged[f"{self.target_col}_hist14"]
        ).fillna(0.0)

        df_out["sales_pred"] = np.clip(pred.values, 0.0, None)
        df_out.drop(columns=["lag7_date", "lag14_date"], inplace=True, errors="ignore")
        return df_out


class LightGBMForecaster:
    """LightGBM Regressor with log1p target transformation.

    Transforms sales -> log(1 + sales) to handle skewness and optimize relative error.
    Inverse transform applies exp(z) - 1, clipped at 0.
    """

    def __init__(
        self,
        params: Optional[dict] = None,
        feature_cols: Optional[List[str]] = None,
        target_col: str = "sales",
    ):
        self.params = params or config.LGBM_PARAMS.copy()
        self.feature_cols = feature_cols
        self.target_col = target_col
        self.model: Optional[LGBMRegressor] = None
        self.feature_importances_: Optional[pd.DataFrame] = None

    def fit(
        self,
        X_train: pd.DataFrame,
        y_train: np.ndarray,
        X_val: Optional[pd.DataFrame] = None,
        y_val: Optional[np.ndarray] = None,
    ) -> "LightGBMForecaster":
        """Fit LightGBM with log1p target transformation."""
        self.feature_cols = list(X_train.columns)
        
        # log1p transformation on positive values
        y_train_log = np.log1p(np.clip(y_train, 0.0, None))
        
        eval_set = None
        if X_val is not None and y_val is not None:
            y_val_log = np.log1p(np.clip(y_val, 0.0, None))
            eval_set = [(X_val, y_val_log)]

        self.model = LGBMRegressor(**self.params)
        self.model.fit(
            X_train,
            y_train_log,
            eval_set=eval_set,
        )

        # Extract feature importances
        self.feature_importances_ = pd.DataFrame({
            "feature": self.feature_cols,
            "importance_split": self.model.feature_importances_,
            "importance_gain": self.model.booster_.feature_importance(importance_type="gain"),
        }).sort_values("importance_gain", ascending=False).reset_index(drop=True)

        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        """Predict sales, inverting log1p transformation."""
        if self.model is None:
            raise ValueError("Model must be fitted before predict().")
        
        y_log_pred = self.model.predict(X[self.feature_cols])
        # Invert log1p and clip negative values
        y_pred = np.clip(np.expm1(y_log_pred), 0.0, None)
        return y_pred

    def save(self, filepath: str) -> None:
        """Save model and metadata to disk."""
        if self.model is None:
            raise ValueError("Cannot save an unfitted model.")
        payload = {
            "model": self.model,
            "feature_cols": self.feature_cols,
            "params": self.params,
            "feature_importances": self.feature_importances_,
        }
        joblib.dump(payload, filepath)

    @classmethod
    def load(cls, filepath: str) -> "LightGBMForecaster":
        """Load model from disk."""
        payload = joblib.load(filepath)
        forecaster = cls(params=payload["params"], feature_cols=payload["feature_cols"])
        forecaster.model = payload["model"]
        forecaster.feature_importances_ = payload["feature_importances"]
        return forecaster
