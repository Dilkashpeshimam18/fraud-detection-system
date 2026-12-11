"""Regression tests for health and scoring endpoints using the real champion model.

Writes are rolled back by the ``client`` fixture (see conftest.py).
"""

from tests.conftest import make_transaction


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
