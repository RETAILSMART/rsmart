"""Data loading and preparation module for AI-01.

Loads clean Favorita files (train.csv, oil_cleaned.csv, holidays_events.csv),
filters by Store or aggregates Chain-wide, and merges calendar external data
without lookahead bias.
"""

from typing import Tuple, Optional
import pandas as pd
import numpy as np
from pathlib import Path

import config


def load_raw_data() -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Load train, oil, and holidays from processed favorita directory."""
    df_train = pd.read_csv(
        config.TRAIN_FILE,
        dtype={
            "id": "int32",
            "store_nbr": "int16",
            "family": "category",
            "sales": "float32",
            "onpromotion": "int32",
        },
        parse_dates=["date"],
    )

    df_oil = pd.read_csv(
        config.OIL_FILE,
        dtype={"dcoilwtico": "float32", "oil_price_was_missing": "int8"},
        parse_dates=["date"],
    )

    df_holidays = pd.read_csv(config.HOLIDAYS_FILE, parse_dates=["date"])

    return df_train, df_oil, df_holidays


def prepare_store_family_data(df_train: pd.DataFrame, store_nbr: int = 1) -> pd.DataFrame:
    """Filter train data for a specific store (Store x Family demand series).

    RETAILSMART is a single-store retail system, so default is Store 1.
    Ensures complete (date, family) Cartesian grid so lag shifts are continuous.
    """
    df_store = df_train[df_train["store_nbr"] == store_nbr].copy()
    
    # Complete Cartesian grid for date and family
    unique_dates = pd.date_range(df_store["date"].min(), df_store["date"].max(), freq="D")
    unique_families = df_store["family"].unique()
    grid = pd.MultiIndex.from_product(
        [unique_dates, unique_families], names=["date", "family"]
    ).to_frame().reset_index(drop=True)

    df_merged = grid.merge(df_store, on=["date", "family"], how="left")
    df_merged["store_nbr"] = store_nbr
    # On missing dates (like Christmas closures), sales = 0, onpromotion = 0
    df_merged["sales"] = df_merged["sales"].fillna(0.0).astype("float32")
    df_merged["onpromotion"] = df_merged["onpromotion"].fillna(0).astype("int32")

    return df_merged.sort_values(["family", "date"]).reset_index(drop=True)


def prepare_chainwide_family_data(df_train: pd.DataFrame) -> pd.DataFrame:
    """Aggregate all 54 stores by (date, family) for chain-wide benchmark."""
    agg_df = (
        df_train.groupby(["date", "family"], observed=True)
        .agg({"sales": "sum", "onpromotion": "sum"})
        .reset_index()
    )
    agg_df["store_nbr"] = 0  # 0 indicates chain-wide
    
    # Complete grid
    unique_dates = pd.date_range(agg_df["date"].min(), agg_df["date"].max(), freq="D")
    unique_families = agg_df["family"].unique()
    grid = pd.MultiIndex.from_product(
        [unique_dates, unique_families], names=["date", "family"]
    ).to_frame().reset_index(drop=True)

    df_merged = grid.merge(agg_df, on=["date", "family"], how="left")
    df_merged["sales"] = df_merged["sales"].fillna(0.0).astype("float32")
    df_merged["onpromotion"] = df_merged["onpromotion"].fillna(0).astype("int32")
    df_merged["store_nbr"] = 0

    return df_merged.sort_values(["family", "date"]).reset_index(drop=True)


def merge_external_features(
    df: pd.DataFrame, df_oil: pd.DataFrame, df_holidays: pd.DataFrame
) -> pd.DataFrame:
    """Merge oil prices and national holidays strictly by date without future leakage.

    Oil: forward-fills historical prices to cover weekends/holidays. Never backfills.
    Holidays: Ecuador national holidays/events where transferred is False.
    """
    df_out = df.copy()

    # Process oil: sort and forward fill past prices only
    oil_sorted = df_oil.sort_values("date").copy()
    oil_date_grid = pd.DataFrame({
        "date": pd.date_range(oil_sorted["date"].min(), df_out["date"].max(), freq="D")
    })
    oil_full = oil_date_grid.merge(oil_sorted, on="date", how="left")
    # Forward-fill only (past price stays valid until new price posted). No backfill!
    oil_full["oil_price"] = oil_full["dcoilwtico"].ffill()
    oil_full["oil_was_missing"] = oil_full["oil_price_was_missing"].fillna(1).astype("int8")
    oil_clean = oil_full[["date", "oil_price", "oil_was_missing"]]

    # Process holidays: filter non-transferred national holidays and events
    nat_hols = df_holidays[
        (df_holidays["locale"] == "National") & (~df_holidays["transferred"])
    ].copy()
    
    hol_flags = nat_hols.groupby("date").agg({
        "type": lambda s: int(any(s.isin(["Holiday", "Bridge", "Additional", "Transfer"]))),
        "description": "count",
    }).reset_index().rename(columns={"type": "is_national_holiday", "description": "holiday_event_count"})
    hol_flags["is_national_holiday"] = hol_flags["is_national_holiday"].astype("int8")

    # Merge into primary df
    df_out = df_out.merge(oil_clean, on="date", how="left")
    df_out = df_out.merge(hol_flags, on="date", how="left")
    df_out["is_national_holiday"] = df_out["is_national_holiday"].fillna(0).astype("int8")
    df_out["holiday_event_count"] = df_out["holiday_event_count"].fillna(0).astype("int8")

    return df_out
