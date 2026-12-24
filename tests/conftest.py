"""Shared fixtures.

Database isolation: every test runs inside an outer transaction on a single
connection that is always rolled back. The session joins it with
``join_transaction_mode="create_savepoint"``, so repository ``commit()`` and
``rollback()`` calls act on savepoints and nothing a test writes is kept.

Test database: ``TEST_DATABASE_URL`` (e.g. a throwaway PostgreSQL in CI)
replaces ``DATABASE_URL`` and is migrated to ``alembic head`` before the run.
Without it the tests use ``DATABASE_URL``, still fully rolled back.

Model and artifacts (``FRAUD_TEST_REAL_ARTIFACTS``):
- unset/0 (default, CI): a deterministic fixture registry is built in a temp
  directory (tests/fixtures/model_registry.py) and the held-out results come
  from tests/fixtures/holdout_results.json. No developer files are needed.
- 1: the developer's real MLflow registry and artifacts/final_test_results.json
  are used, and tests/test_champion_model.py also runs.
"""

import os
import tempfile
from collections.abc import Iterator
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REAL_ARTIFACTS = os.getenv("FRAUD_TEST_REAL_ARTIFACTS", "0") == "1"

# Keep test logs and monitoring artifacts out of the project directories.
# Must run before the app (and its logging/monitoring settings) is imported.
_TEST_OUTPUT = Path(tempfile.mkdtemp(prefix="fraud-tests-"))
os.environ.setdefault("LOGS_DIR", str(_TEST_OUTPUT / "logs"))
os.environ.setdefault("MONITORING_REPORT_DIR", str(_TEST_OUTPUT / "monitoring"))
os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

# Fixed here so a developer's .env cannot change what the suite tests.
os.environ["MODEL_SOURCE"] = "mlflow"
os.environ["API_KEY"] = ""
os.environ["API_AUTH_REQUIRED"] = "false"

if os.getenv("TEST_DATABASE_URL"):
    os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]

FIXTURE_REGISTRY_DIR = _TEST_OUTPUT / "mlflow"
if not REAL_ARTIFACTS:
    FIXTURE_REGISTRY_DIR.mkdir()
    _registry_db = (FIXTURE_REGISTRY_DIR / "mlflow.db").as_posix()
    os.environ["MLFLOW_TRACKING_URI"] = f"sqlite:///{_registry_db}"
    os.environ["HOLDOUT_RESULTS_PATH"] = str(PROJECT_ROOT / "tests/fixtures/holdout_results.json")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from src.api.main import app  # noqa: E402
from src.api.routes import get_prediction_service  # noqa: E402
from src.database.connection import engine, get_db  # noqa: E402
from src.database.models import FraudAlert, Prediction, Transaction  # noqa: E402

FRAUD_AMOUNT = 1000.0  # StubPredictionService flags amounts at/above this
FAIL_AMOUNT = 666.0  # StubPredictionService returns an unpersistable result


def make_transaction(amount: float = 50.0, time: float = 1000.0, v: float = 0.1) -> dict:
    """Return a valid transaction payload."""
    return {"Time": time, "Amount": amount, **{f"V{i}": v for i in range(1, 29)}}


class StubPredictionService:
    """Deterministic stand-in for the model, so API tests control the outcome.

    - Amount >= FRAUD_AMOUNT -> FRAUD
    - Amount == FAIL_AMOUNT  -> a decision too long for the column, which makes
      the database insert fail (used to test batch rollback)
    - otherwise              -> LEGITIMATE
    """

    model_name = "stub-model"
    model_version = "test"
    threshold = 0.345

    def predict(self, transaction) -> dict:
        if transaction.Amount == FAIL_AMOUNT:
            return {
                "fraud_probability": 0.5,
                "prediction": 1,
                "decision": "X" * 50,
                "threshold": self.threshold,
            }
        is_fraud = transaction.Amount >= FRAUD_AMOUNT
        return {
            "fraud_probability": 0.9 if is_fraud else 0.01,
            "prediction": int(is_fraud),
            "decision": "FRAUD" if is_fraud else "LEGITIMATE",
            "threshold": self.threshold,
        }


def count_rows(db: Session) -> dict[str, int]:
    """Row counts of the three persistence tables."""
    return {
        model.__tablename__: db.scalar(select(func.count()).select_from(model))
        for model in (Transaction, Prediction, FraudAlert)
    }


@pytest.fixture
def db_session() -> Iterator[Session]:
    """A session whose work is rolled back when the test ends."""
    connection = engine.connect()
    outer = connection.begin()
    session = Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
        autoflush=False,
    )
    try:
        yield session
    finally:
        session.close()
        outer.rollback()
        connection.close()


@pytest.fixture(scope="session", autouse=True)
def test_database_schema() -> None:
    """Migrate an isolated TEST_DATABASE_URL database to head (never DATABASE_URL)."""
    if not os.getenv("TEST_DATABASE_URL"):
        return
    import subprocess
    import sys

    # In a subprocess: alembic's fileConfig() would otherwise disable the
    # application's loggers in this process.
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=PROJECT_ROOT,
        env={**os.environ, "DATABASE_URL": os.environ["TEST_DATABASE_URL"]},
        check=True,
        capture_output=True,
    )


@pytest.fixture(scope="session")
def model_registry() -> str:
    """The registry the app loads the champion from (fixture or the developer's)."""
    from src.config.mlflow_config import MLFLOW_TRACKING_URI

    if not REAL_ARTIFACTS and not (FIXTURE_REGISTRY_DIR / "mlflow.db").exists():
        from tests.fixtures.model_registry import build_fixture_registry

        build_fixture_registry(FIXTURE_REGISTRY_DIR)
    return MLFLOW_TRACKING_URI


@pytest.fixture(scope="session")
def app_client(model_registry: str) -> Iterator[TestClient]:
    """TestClient whose lifespan loads the champion from ``model_registry`` once."""
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def client(app_client: TestClient, db_session: Session) -> Iterator[TestClient]:
    """Client using the real model and the rolled-back test session."""
    app.dependency_overrides[get_db] = lambda: db_session
    try:
        yield app_client
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def stub_client(client: TestClient) -> TestClient:
    """Client using StubPredictionService and the rolled-back test session."""
    stub = StubPredictionService()
    app.dependency_overrides[get_prediction_service] = lambda: stub
    return client


def seed_prediction(
    db: Session,
    created_at,
    probability: float,
    prediction: int | None = None,
    payload: dict | None = None,
    model_version: str = "test",
    threshold: float = 0.345,
) -> Prediction:
    """Insert a transaction + prediction with an explicit timestamp (test session only)."""
    if prediction is None:
        prediction = int(probability >= threshold)
    payload = payload or make_transaction()
    transaction = Transaction(
        transaction_data=payload,
        amount=float(payload["Amount"]),
        transaction_time=float(payload["Time"]),
        created_at=created_at,
    )
    db.add(transaction)
    db.flush()
    record = Prediction(
        transaction_id=transaction.id,
        fraud_probability=probability,
        prediction=prediction,
        decision="FRAUD" if prediction else "LEGITIMATE",
        threshold=threshold,
        model_name="stub-model",
        model_version=model_version,
        created_at=created_at,
    )
    db.add(record)
    db.flush()
    return record
