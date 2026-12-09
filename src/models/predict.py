"""Model inference.

Planned: load the registered model and score single or batch transactions,
returning a fraud probability and a thresholded decision.
"""

import joblib
import json
import numpy as np
import pandas as pd

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]

ARTIFACTS_DIR = PROJECT_ROOT / "artifacts"


def load_model(model_filename="best_fraud_model.pkl"):

    model_path = ARTIFACTS_DIR / model_filename

    if not model_path.exists():
        raise FileNotFoundError(f"Model not found: {model_path}")

    return joblib.load(model_path)


def load_model_config(config_filename="model_config.json"):

    config_path = ARTIFACTS_DIR / config_filename

    if not config_path.exists():
        raise FileNotFoundError(f"Configuration not found: {config_path}")

    with open(config_path, "r") as file:
        return json.load(file)


def predict_fraud(model, X, threshold):

    if X.empty:
        raise ValueError("Input data cannot be empty.")

    if not 0 <= threshold <= 1:
        raise ValueError("Threshold must be between 0 and 1.")

    probabilities = model.predict_proba(X)[:, 1]

    predictions = (probabilities >= threshold).astype(int)

    results = pd.DataFrame(
        {
            "fraud_probability": probabilities,
            "prediction": predictions,
            "decision": np.where(predictions == 1, "FRAUD", "LEGITIMATE"),
        },
        index=X.index,
    )

    return results


def predict_with_saved_model(X):

    model = load_model()
    config = load_model_config()

    expected_features = config["features"]

    if list(X.columns) != expected_features:
        raise ValueError(
            "Input features or their order do not match model configuration."
        )

    threshold = config["threshold"]

    return predict_fraud(model, X, threshold)
