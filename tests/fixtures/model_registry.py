"""Deterministic MLflow registry used by the tests instead of the developer's.

A small Random Forest is trained on seeded synthetic data and registered as
``fraud-detection-random-forest@champion`` through the project's own
``initialize_mlflow`` / ``log_experiment`` / ``register_model`` helpers, so the
API loads it through exactly the same MLflow code path as in production.

Decision rule the model learns (used by tests that need a known outcome):
``V14 <= FIXTURE_FRAUD_V14`` -> fraud, otherwise legitimate.
"""

from pathlib import Path

import numpy as np
import pandas as pd

FEATURES = [f"V{i}" for i in range(1, 29)] + ["Time_Hours", "Log_Amount"]
FIXTURE_FRAUD_V14 = -3.0  # payloads with V14 at or below this are scored as fraud


def fixture_training_data(n: int = 2000, seed: int = 42) -> tuple[pd.DataFrame, np.ndarray]:
    rng = np.random.default_rng(seed)
    X = pd.DataFrame(rng.normal(0.0, 1.0, size=(n, len(FEATURES))), columns=FEATURES)
    fraud = rng.random(n) < 0.1
    X.loc[fraud, "V14"] = rng.uniform(-8.0, -4.0, size=fraud.sum())
    X.loc[~fraud, "V14"] = rng.uniform(-2.0, 3.0, size=(~fraud).sum())
    return X, fraud.astype(int)


def build_fixture_registry(directory: Path) -> None:
    """Create the registry under ``directory``; MLFLOW_TRACKING_URI must point there.

    The experiment is created with an explicit artifact location so nothing is
    written to the project's ./mlruns.
    """
    from mlflow.tracking import MlflowClient
    from sklearn.ensemble import RandomForestClassifier

    from src.config.mlflow_config import EXPERIMENT_NAME, MLFLOW_TRACKING_URI
    from src.models.experiment_tracking import initialize_mlflow, log_experiment, register_model

    assert (
        MLFLOW_TRACKING_URI.startswith("sqlite:///")
        and Path(directory).as_posix() in MLFLOW_TRACKING_URI
    ), "refusing to build the fixture registry outside its temporary directory"
    client = MlflowClient(tracking_uri=MLFLOW_TRACKING_URI)
    client.create_experiment(
        EXPERIMENT_NAME, artifact_location=(Path(directory) / "artifacts").as_uri()
    )
    initialize_mlflow()

    X, y = fixture_training_data()
    model = RandomForestClassifier(n_estimators=20, max_depth=4, random_state=0).fit(X, y)
    _, model_uri = log_experiment(model, threshold=0.345, metrics={"fixture": 1.0})
    register_model(model_uri)
