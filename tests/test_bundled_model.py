"""Serving the champion bundled in the image, without MLflow."""

import hashlib
import json
import os
import shutil
import subprocess
import sys

import pytest

from src.api.schemas import TransactionInput
from src.api.service import FraudPredictionService
from src.models.bundled_model import BUNDLE_DIR, ModelBundleError, load_bundled_model
from tests.conftest import PROJECT_ROOT, make_transaction

CHAMPION_V1_SHA256 = "0888e5528eb5dc74a12ea384937e2072d5858eba7c15ab478aa385bf176db504"

# Probabilities produced by the registry's version 1 artifact.
LEGITIMATE = make_transaction()
FRAUD = {**LEGITIMATE, "V4": 5.0, "V10": -6.0, "V12": -8.0, "V14": -8.0, "V17": -8.0}


@pytest.fixture
def bundled_service(monkeypatch) -> FraudPredictionService:
    monkeypatch.setenv("MODEL_SOURCE", "bundled")
    return FraudPredictionService()


@pytest.fixture
def bundle_copy(tmp_path):
    return shutil.copytree(BUNDLE_DIR, tmp_path / "bundle")


def test_bundle_is_the_exact_champion_artifact():
    manifest = json.loads((BUNDLE_DIR / "manifest.json").read_text(encoding="utf-8"))
    artifact = (BUNDLE_DIR / manifest["artifact"]).read_bytes()

    assert hashlib.sha256(artifact).hexdigest() == manifest["sha256"] == CHAMPION_V1_SHA256
    assert manifest["model_version"] == "1"
    assert manifest["threshold"] == 0.345


def test_bundled_service_scores_like_registry_version_1(bundled_service):
    legitimate = bundled_service.predict(TransactionInput(**LEGITIMATE))
    fraud = bundled_service.predict(TransactionInput(**FRAUD))

    assert bundled_service.model_name == "fraud-detection-random-forest"
    assert bundled_service.model_version == "1"
    assert bundled_service.threshold == 0.345
    assert legitimate["fraud_probability"] == pytest.approx(0.0, abs=1e-12)
    assert legitimate["decision"] == "LEGITIMATE"
    assert fraud["fraud_probability"] == pytest.approx(0.425)
    assert fraud["decision"] == "FRAUD"


def test_app_starts_on_the_bundle_without_importing_mlflow(tmp_path):
    """A separate process, as this one has already imported MLflow for its fixtures."""
    code = (
        "import sys\n"
        "from fastapi.testclient import TestClient\n"
        "from src.api.main import app\n"
        "with TestClient(app) as client:\n"
        "    body = client.get('/api/v1/model').json()\n"
        "assert (body['model_version'], body['threshold']) == ('1', 0.345), body\n"
        "assert 'mlflow' not in sys.modules\n"
    )
    env = {
        **os.environ,
        "MODEL_SOURCE": "bundled",
        "MLFLOW_TRACKING_URI": "http://127.0.0.1:1",
        "LOGS_DIR": str(tmp_path),
    }
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=PROJECT_ROOT, env=env, capture_output=True, text=True
    )

    assert result.returncode == 0, result.stderr


def test_modified_artifact_is_rejected(bundle_copy):
    with (bundle_copy / "model.skops").open("ab") as file:
        file.write(b"x")

    with pytest.raises(ModelBundleError, match="checksum"):
        load_bundled_model(bundle_copy)


def test_missing_artifact_is_rejected(bundle_copy):
    (bundle_copy / "model.skops").unlink()

    with pytest.raises(ModelBundleError, match="unavailable"):
        load_bundled_model(bundle_copy)


def test_unknown_model_source_is_rejected(monkeypatch):
    monkeypatch.setenv("MODEL_SOURCE", "s3")

    with pytest.raises(ValueError, match="MODEL_SOURCE"):
        FraudPredictionService()


def test_registry_remains_the_default_source(model_registry, monkeypatch):
    from src.models import experiment_tracking

    loads = []
    original = experiment_tracking.load_registered_model
    monkeypatch.setattr(
        experiment_tracking, "load_registered_model", lambda: loads.append(1) or original()
    )
    monkeypatch.delenv("MODEL_SOURCE")

    service = FraudPredictionService()

    assert loads == [1]
    assert service.model_version.isdigit()
    assert service.threshold == 0.345
