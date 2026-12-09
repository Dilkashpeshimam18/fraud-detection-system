"""Feature engineering.

Planned: time-based features, amount transformations and per-card
behavioural/velocity features, shared by training and inference.
"""

import numpy as np
import pandas as pd


def create_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Create features for fraud detection.
    """

    df = df.copy()

    required_columns = ["Time", "Amount"]

    missing_columns = [col for col in required_columns if col not in df.columns]

    if missing_columns:
        raise ValueError(f"Missing required columns: {missing_columns}")

    # Convert transaction time into hours
    df["Time_Hours"] = df["Time"] / 3600

    # Apply logarithmic transformation to transaction amount
    df["Log_Amount"] = np.log1p(df["Amount"])

    return df


def split_features_target(df: pd.DataFrame):
    """
    Separate input features and target variable.
    """

    if "Class" not in df.columns:
        raise ValueError("Target column 'Class' is missing.")

    X = df.drop(columns=["Class", "Time", "Amount"])

    y = df["Class"]

    return X, y
