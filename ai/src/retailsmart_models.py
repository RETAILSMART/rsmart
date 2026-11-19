"""Models and Baselines module for RETAILSMART SKU Demand Forecasting (Phase 2).

Implements:
1. ZeroForecastBaseline (All zeros).
2. SeasonalNaiveBaseline (Same day last week: y_hat(T+h) = y(T+h-7)).
3. MovingAverageBaseline (14-day historical mean up to origin T).
4. RetailsmartLGBMForecaster (Global LightGBM Regressor; v2 uses a Tweedie
   objective on raw units, legacy v1 artifacts used log1p + L2; non-negative
   guarantee, feature importance tracking, and UOM post-processing).
"""

from typing import List, Dict, Any, Optional, Tuple
import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

from retailsmart_feature_engineering import CATEGORICAL_FEATURES, FEATURE_COLUMNS
from retailsmart_forecast_config import (
    ACTIVE_DATASET_VERSION as DATASET_VERSION,
    ACTIVE_PROVENANCE_TAG as PROVENANCE_TAG,
    LGBM_PARAMS,
    MODEL_VERSION,
    TARGET_TRANSFORM,
)

VALID_TARGET_TRANSFORMS = ("none", "log1p")


class ZeroForecastBaseline:
    """Predicts strictly 0 units for all SKUs and horizons."""

    def predict(self, feature_df: pd.DataFrame) -> np.ndarray:
        return np.zeros(len(feature_df), dtype=np.float32)


class SeasonalNaiveBaseline:
    """Predicts value from 7 days prior (same day last week: y(T + h - 7)).

    Strictly zero future lookahead (T + h - 7 <= T for all h in 1..7).
    """

    def predict(self, feature_df: pd.DataFrame) -> np.ndarray:
        if "lag_same_dow_w1" not in feature_df.columns:
            raise KeyError("lag_same_dow_w1 feature required for SeasonalNaiveBaseline.")
        pred = feature_df["lag_same_dow_w1"].values.copy()
        # Fallback if NaN: use sales_mean_7d_origin
        if "sales_mean_7d_origin" in feature_df.columns:
            nan_mask = np.isnan(pred)
            pred[nan_mask] = feature_df.loc[nan_mask, "sales_mean_7d_origin"].values
        return np.maximum(0, np.nan_to_num(pred, nan=0.0)).astype(np.float32)


class MovingAverageBaseline:
    """Predicts 14-day moving average known at origin T for that SKU."""

    def predict(self, feature_df: pd.DataFrame) -> np.ndarray:
        if "sales_mean_14d_origin" not in feature_df.columns:
            raise KeyError("sales_mean_14d_origin feature required for MovingAverageBaseline.")
        pred = feature_df["sales_mean_14d_origin"].values.copy()
        return np.maximum(0, np.nan_to_num(pred, nan=0.0)).astype(np.float32)


class RetailsmartLGBMForecaster:
    """Global LightGBM Multi-Horizon Forecaster for 691 SKUs."""

    def __init__(self, params: Optional[Dict[str, Any]] = None, target_transform: Optional[str] = None):
        self.params = params or LGBM_PARAMS.copy()
        self.target_transform = target_transform or TARGET_TRANSFORM
        if self.target_transform not in VALID_TARGET_TRANSFORMS:
            raise ValueError(f"Unsupported target_transform: {self.target_transform}")
        self.model: Optional[LGBMRegressor] = None
        self.feature_names_: List[str] = FEATURE_COLUMNS
        self.metadata_: Dict[str, Any] = {}

    def _encode_target(self, y: np.ndarray) -> np.ndarray:
        y = np.maximum(0, y).astype(np.float32)
        return np.log1p(y) if self.target_transform == "log1p" else y

    def _decode_prediction(self, raw: np.ndarray) -> np.ndarray:
        return np.expm1(raw) if self.target_transform == "log1p" else raw

    def fit(
        self,
        X_train: pd.DataFrame,
        y_train: np.ndarray,
        eval_set: Optional[Tuple[pd.DataFrame, np.ndarray]] = None,
        early_stopping_rounds: Optional[int] = None,
    ) -> "RetailsmartLGBMForecaster":
        """Fit LightGBM; `eval_set` + `early_stopping_rounds` → dừng sớm theo tập thẩm định (F-12)."""
        import lightgbm as lgb

        X = X_train[self.feature_names_].copy()
        y_log = self._encode_target(y_train)
        cat_cols = [c for c in CATEGORICAL_FEATURES if c in self.feature_names_]
        self.model = LGBMRegressor(**self.params)
        kwargs: Dict[str, Any] = {"categorical_feature": cat_cols}
        if eval_set is not None:
            kwargs["eval_X"] = (eval_set[0][self.feature_names_],)
            kwargs["eval_y"] = (self._encode_target(eval_set[1]),)
            if early_stopping_rounds:
                kwargs["callbacks"] = [lgb.early_stopping(early_stopping_rounds, verbose=False)]
        self.model.fit(X, y_log, **kwargs)
        return self

    def predict(self, X_test: pd.DataFrame) -> np.ndarray:
        """Predict expected non-negative continuous sales units."""
        if self.model is None:
            raise ValueError("Model must be fitted before predict().")
        X = X_test[self.feature_names_].copy()
        raw_pred = self.model.predict(X)
        # Inverse transform (if any) with non-negative guarantee
        pred_units = np.maximum(0.0, self._decode_prediction(raw_pred))
        return pred_units.astype(np.float32)

    def postprocess_for_uom(
        self,
        continuous_pred: np.ndarray,
        unit_ids: List[str],
        discrete_uoms: Optional[set] = None
    ) -> np.ndarray:
        """Postprocess predictions to comply with UOM constraints.

        - Discrete UOMs (choPhepSoLe=False, e.g. LOC, HOP, CAI): rounded to nearest whole integer.
        - Continuous UOMs (KG): rounded to 2 decimal places.
        - Guaranteed non-negative.
        """
        out = continuous_pred.copy()
        if discrete_uoms is None:
            # Default discrete UOMs in RETAILSMART (all except KG)
            discrete_uoms = {
                "LOC", "HOP", "CAI", "GOI", "CHAI", "LON", "TUI", "VI",
                "HU", "BINH", "CUON", "TUYP", "BICH", "THOAI", "CAY"
            }

        for idx, (val, uom) in enumerate(zip(continuous_pred, unit_ids)):
            if uom in discrete_uoms or uom != "KG":
                out[idx] = float(np.round(max(0.0, val)))
            else:
                out[idx] = float(np.round(max(0.0, val), 2))

        return out

    @property
    def feature_importances_(self) -> pd.DataFrame:
        """Return sorted feature importances by split and gain."""
        if self.model is None:
            raise ValueError("Model must be fitted first.")
        booster = self.model.booster_
        gain = booster.feature_importance(importance_type="gain")
        split = booster.feature_importance(importance_type="split")
        return pd.DataFrame({
            "feature": self.feature_names_,
            "importance_gain": gain,
            "importance_split": split,
        }).sort_values("importance_gain", ascending=False).reset_index(drop=True)

    def save(self, filepath: str, extra_metadata: Optional[Dict[str, Any]] = None):
        """Save model artifact and comprehensive metadata using joblib."""
        self.metadata_.update({
            "model_version": MODEL_VERSION,
            "dataset_version": DATASET_VERSION,
            "data_provenance": PROVENANCE_TAG,
            "feature_names": self.feature_names_,
            "hyperparameters": self.params,
            "target_transform": self.target_transform,
        })
        if extra_metadata:
            self.metadata_.update(extra_metadata)

        artifact = {
            "model": self.model,
            "feature_names": self.feature_names_,
            "metadata": self.metadata_,
        }
        joblib.dump(artifact, filepath)

    @classmethod
    def load(cls, filepath: str) -> "RetailsmartLGBMForecaster":
        """Load serialized model artifact."""
        artifact = joblib.load(filepath)
        metadata = artifact["metadata"]
        hyper = metadata.get("hyperparameters", {}) or {}
        # Legacy v1 artifacts predate the target_transform key and were trained on log1p(y).
        transform = metadata.get("target_transform")
        if transform is None:
            transform = "log1p" if hyper.get("objective", "regression") == "regression" else "none"
        forecaster = cls(params=hyper, target_transform=transform)
        forecaster.model = artifact["model"]
        forecaster.feature_names_ = artifact["feature_names"]
        forecaster.metadata_ = artifact["metadata"]
        return forecaster
