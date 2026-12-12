"""Loading the champion through the MLflow registry (fixture registry by default)."""

import pandas as pd
from mlflow.tracking import MlflowClient

from src.config.mlflow_config import MODEL_NAME
from src.models.experiment_tracking import initialize_mlflow, load_registered_model
from tests.conftest import REAL_ARTIFACTS
from tests.fixtures.model_registry import FEATURES, FIXTURE_FRAUD_V14


def test_champion_alias_resolves_to_a_ready_version(model_registry):
    client = MlflowClient(tracking_uri=model_registry, registry_uri=model_registry)

    version = client.get_model_version_by_alias(MODEL_NAME, "champion")

    assert version.status == "READY"
    assert str(version.version).isdigit()


def test_registered_model_prediction(model_registry):
    initialize_mlflow()
    model = load_registered_model()

    probabilities = model.predict_proba(pd.DataFrame([[0.1] * 30], columns=FEATURES))

    assert probabilities.shape == (1, 2)
    assert 0 <= probabilities[0][1] <= 1


def test_fixture_model_is_deterministic(model_registry):
    if REAL_ARTIFACTS:
        return  # the real champion is covered by tests/test_champion_model.py
    model = load_registered_model()
    rows = pd.DataFrame([[0.1] * 30, [0.1] * 30], columns=FEATURES)
    rows.loc[1, "V14"] = FIXTURE_FRAUD_V14 - 2

    fraud_probability = model.predict_proba(rows)[:, 1]

    assert fraud_probability[0] < 0.345 <= fraud_probability[1]
