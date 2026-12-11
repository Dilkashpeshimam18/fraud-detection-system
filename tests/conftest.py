"""Shared fixtures.

Database isolation: every test runs inside an outer transaction on a single
connection that is always rolled back. The session joins it with
``join_transaction_mode="create_savepoint"``, so repository ``commit()`` and
``rollback()`` calls act on savepoints and nothing a test writes ever reaches
the development database.
"""

import os
import tempfile
from collections.abc import Iterator

# Keep test logs and monitoring artifacts out of the project directories.
# Must run before the app (and its logging/monitoring settings) is imported.
_TEST_OUTPUT = tempfile.mkdtemp(prefix="fraud-tests-")
os.environ.setdefault("LOGS_DIR", os.path.join(_TEST_OUTPUT, "logs"))
os.environ.setdefault("MONITORING_REPORT_DIR", os.path.join(_TEST_OUTPUT, "monitoring"))
os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from src.api.main import app
from src.api.routes import get_prediction_service
from src.database.connection import engine, get_db
from src.database.models import FraudAlert, Prediction, Transaction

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


@pytest.fixture(scope="session")
def app_client() -> Iterator[TestClient]:
    """TestClient with the real model loaded once for the whole run."""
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
