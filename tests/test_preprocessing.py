"""Tests for src.preprocessing (to be implemented)."""

import pandas as pd

from src.preprocessing.pipeline import remove_duplicates, chronological_split


def test_remove_duplicates():

    df = pd.DataFrame(
        {"Time": [1, 2, 2], "Amount": [100, 200, 200], "Class": [0, 0, 0]}
    )

    result = remove_duplicates(df)

    assert len(result) == 2
    assert not result.duplicated().any()


def test_chronological_split():

    df = pd.DataFrame({"Time": range(100), "Amount": range(100), "Class": [0] * 100})

    train, val, test = chronological_split(df)

    assert len(train) > 0
    assert len(val) > 0
    assert len(test) > 0

    assert train["Time"].max() < val["Time"].min()
    assert val["Time"].max() < test["Time"].min()
