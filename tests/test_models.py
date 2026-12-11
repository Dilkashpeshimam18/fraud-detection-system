"""Tests for src.models (to be implemented)."""

import numpy as np
import pandas as pd

from src.models.train import initialize_random_forest, train_model

from src.models.predict import predict_fraud


def test_random_forest_training():

    X = pd.DataFrame({"feature_1": [1, 2, 3, 4, 5, 6], "feature_2": [6, 5, 4, 3, 2, 1]})

    y = pd.Series([0, 0, 0, 1, 1, 1])

    model = initialize_random_forest(n_estimators=10, random_state=42)

    trained_model = train_model(model, X, y)

    assert trained_model is not None
    assert trained_model.n_features_in_ == 2


def test_fraud_prediction():

    X = pd.DataFrame({"feature_1": [1, 2, 3, 4, 5, 6], "feature_2": [6, 5, 4, 3, 2, 1]})

    y = pd.Series([0, 0, 0, 1, 1, 1])

    model = initialize_random_forest(n_estimators=20, random_state=42)

    model.fit(X, y)

    results = predict_fraud(model, X, threshold=0.5)

    assert len(results) == len(X)
    assert "fraud_probability" in results.columns
    assert "prediction" in results.columns
    assert results["fraud_probability"].between(0, 1).all()
    assert set(results["prediction"].unique()).issubset({0, 1})
