import pandas as pd
from pathlib import Path


def load_dataset(file_path: str) -> pd.DataFrame:
    """
    Load fraud detection dataset.
    """

    df = pd.read_csv(file_path)

    return df


def remove_duplicates(df: pd.DataFrame) -> pd.DataFrame:
    """
    Remove exact duplicate transactions.
    """

    df = df.drop_duplicates(keep="first").copy()

    return df


def chronological_split(df: pd.DataFrame):
    """
    Split dataset chronologically.
    """

    df = df.sort_values("Time").reset_index(drop=True)

    train_cutoff = df["Time"].quantile(0.70)
    val_cutoff = df["Time"].quantile(0.85)

    train_df = df[df["Time"] <= train_cutoff].copy()

    val_df = df[(df["Time"] > train_cutoff) & (df["Time"] <= val_cutoff)].copy()

    test_df = df[df["Time"] > val_cutoff].copy()

    return train_df, val_df, test_df
