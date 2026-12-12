"""Regression tests for health and scoring endpoints with the registered champion.

The champion is the deterministic fixture model by default, or the developer's
real model with FRAUD_TEST_REAL_ARTIFACTS=1 (see conftest.py). Writes are
rolled back by the ``client`` fixture.
"""

import pytest

from tests.conftest import REAL_ARTIFACTS, make_transaction
from tests.fixtures.model_registry import FIXTURE_FRAUD_V14


def sample_transaction() -> dict:
    return make_transaction(amount=149.62, time=10000)


def test_health_endpoint(client):
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json()["status"] == "healthy"
    assert response.json()["model_loaded"] is True


def test_single_prediction(client):
    response = client.post("/api/v1/predict", json=sample_transaction())

    assert response.status_code == 200

    result = response.json()

    assert 0 <= result["fraud_probability"] <= 1
    assert result["prediction"] in [0, 1]
    assert result["decision"] in ["FRAUD", "LEGITIMATE"]
    assert result["threshold"] == 0.345
    assert result["fraud_alert_created"] is (result["prediction"] == 1)


@pytest.mark.skipif(REAL_ARTIFACTS, reason="known outcome only for the fixture model")
def test_fixture_champion_flags_fraud_end_to_end(client):
    """Registry -> service -> threshold -> persistence -> alert, with a known outcome."""
    legit = client.post("/api/v1/predict", json=make_transaction()).json()
    fraud_payload = {**make_transaction(), "V14": FIXTURE_FRAUD_V14 - 2}
    fraud = client.post("/api/v1/predict", json=fraud_payload).json()

    assert legit["decision"] == "LEGITIMATE"
    assert legit["fraud_alert_created"] is False
    assert fraud["decision"] == "FRAUD"
    assert fraud["fraud_probability"] >= 0.345
    assert fraud["fraud_alert_created"] is True
    alert = client.get(f"/api/v1/predictions/{fraud['prediction_id']}").json()["alert"]
    assert alert["status"] == "OPEN"


def test_single_prediction_is_persisted_with_model_metadata(client):
    result = client.post("/api/v1/predict", json=sample_transaction()).json()

    stored = client.get(f"/api/v1/predictions/{result['prediction_id']}")

    assert stored.status_code == 200
    body = stored.json()
    assert body["transaction_id"] == result["transaction_id"]
    assert body["fraud_probability"] == result["fraud_probability"]
    assert body["decision"] == result["decision"]
    assert body["model_name"] == "fraud-detection-random-forest"
    # The registry version behind the champion alias, not the alias itself.
    assert body["model_version"].isdigit()
    assert body["transaction"]["transaction_data"] == sample_transaction()


def test_batch_prediction(client):
    payload = {"transactions": [sample_transaction(), sample_transaction()]}

    response = client.post("/api/v1/predict/batch", json=payload)

    assert response.status_code == 200

    result = response.json()

    assert result["total_transactions"] == 2
    assert len(result["predictions"]) == 2
    assert result["fraud_count"] == sum(p["prediction"] for p in result["predictions"])
    assert len({p["transaction_id"] for p in result["predictions"]}) == 2


def test_invalid_transaction(client):
    transaction = sample_transaction()
    del transaction["V28"]

    response = client.post("/api/v1/predict", json=transaction)

    assert response.status_code == 422


def test_negative_amount_rejected(client):
    response = client.post("/api/v1/predict", json=make_transaction(amount=-1))

    assert response.status_code == 422


def test_empty_batch_rejected(client):
    response = client.post("/api/v1/predict/batch", json={"transactions": []})

    assert response.status_code == 422


def test_prediction_unavailable_without_model(client):
    service = client.app.state.prediction_service
    client.app.state.prediction_service = None
    try:
        response = client.post("/api/v1/predict", json=sample_transaction())
    finally:
        client.app.state.prediction_service = service

    assert response.status_code == 503


def test_openapi_lists_phase7_endpoints(client):
    paths = client.get("/openapi.json").json()["paths"]

    assert set(paths["/api/v1/alerts/{alert_id}"]) == {"get", "patch"}
    for path in (
        "/api/v1/predictions",
        "/api/v1/predictions/{prediction_id}",
        "/api/v1/transactions",
        "/api/v1/transactions/{transaction_id}",
        "/api/v1/alerts",
    ):
        assert "get" in paths[path]
