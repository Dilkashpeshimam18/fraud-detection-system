"""Checks against the developer's REAL champion model and held-out results.

Opt-in: FRAUD_TEST_REAL_ARTIFACTS=1 (needs mlflow.db + mlruns/, or an MLflow
server via MLFLOW_TRACKING_URI, plus data/raw/creditcard.csv and
artifacts/final_test_results.json). CI uses the fixture registry instead and
reports these as skipped with the reason below.
"""

import json

import numpy as np
import pandas as pd
import pytest
from mlflow.tracking import MlflowClient

from src.config.mlflow_config import MODEL_NAME
from src.models.experiment_tracking import initialize_mlflow, load_registered_model
from tests.conftest import PROJECT_ROOT, REAL_ARTIFACTS
from tests.fixtures.model_registry import FEATURES

pytestmark = pytest.mark.skipif(
    not REAL_ARTIFACTS,
    reason="real champion checks need FRAUD_TEST_REAL_ARTIFACTS=1 and the developer's registry",
)

DATASET = PROJECT_ROOT / "data/raw/creditcard.csv"
HOLDOUT = PROJECT_ROOT / "artifacts/final_test_results.json"


def test_champion_is_version_1_and_ready(model_registry):
    client = MlflowClient(tracking_uri=model_registry, registry_uri=model_registry)
    version = client.get_model_version_by_alias(MODEL_NAME, "champion")

    assert str(version.version) == "1"
    assert version.status == "READY"


def test_champion_separates_real_fraud_from_legitimate(model_registry):
    if not DATASET.exists():
        pytest.fail(f"FRAUD_TEST_REAL_ARTIFACTS=1 but {DATASET} is missing")
    initialize_mlflow()
    model = load_registered_model()
    raw = pd.read_csv(DATASET, nrows=60_000)
    sample = pd.concat([raw[raw.Class == 1].head(50), raw[raw.Class == 0].head(200)])
    X = sample.assign(Time_Hours=sample.Time / 3600, Log_Amount=np.log1p(sample.Amount))[FEATURES]

    proba = model.predict_proba(X)[:, 1]

    assert (proba[:50] >= 0.345).mean() >= 0.7  # held-out recall was 0.75
    assert (proba[50:] >= 0.345).mean() <= 0.01


def test_real_holdout_results_are_present_and_unchanged_threshold():
    if not HOLDOUT.exists():
        pytest.fail(f"FRAUD_TEST_REAL_ARTIFACTS=1 but {HOLDOUT} is missing")
    results = json.loads(HOLDOUT.read_text())

    assert results["threshold"] == 0.345
    assert results["recall"] == 0.75
