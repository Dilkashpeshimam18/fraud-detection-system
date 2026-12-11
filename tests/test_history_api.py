"""Prediction and transaction history endpoints (stubbed model, rolled-back DB)."""

import pytest

from tests.conftest import FRAUD_AMOUNT, make_transaction

MISSING_ID = 2_147_483_647  # largest INTEGER id; never reached in tests


@pytest.fixture
def seeded(stub_client) -> list[dict]:
    """Persist legit, fraud, legit (in that order) and return the API results."""
    payload = {
        "transactions": [
            make_transaction(amount=10),
            make_transaction(amount=FRAUD_AMOUNT),
            make_transaction(amount=20),
        ]
    }
    response = stub_client.post("/api/v1/predict/batch", json=payload)
    assert response.status_code == 200
    return response.json()["predictions"]


# ----------------------------- predictions --------------------------------


def test_list_predictions_newest_first(stub_client, seeded):
    response = stub_client.get("/api/v1/predictions", params={"limit": 100})

    assert response.status_code == 200
    body = response.json()
    ids = [p["id"] for p in body["items"]]
    assert ids[:3] == [p["prediction_id"] for p in reversed(seeded)]
    assert body["total"] >= 3
    assert body["skip"] == 0
    assert body["limit"] == 100


def test_get_prediction_includes_transaction_and_alert(stub_client, seeded):
    fraud = seeded[1]

    response = stub_client.get(f"/api/v1/predictions/{fraud['prediction_id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == fraud["prediction_id"]
    assert body["decision"] == "FRAUD"
    assert body["prediction"] == 1
    assert body["fraud_probability"] == 0.9
    assert body["threshold"] == 0.345
    assert body["model_name"] == "stub-model"
    assert body["model_version"] == "test"
    assert body["transaction"]["id"] == fraud["transaction_id"]
    assert body["transaction"]["amount"] == FRAUD_AMOUNT
    assert body["transaction"]["transaction_data"]["V1"] == 0.1
    assert body["alert"]["status"] == "OPEN"
    assert body["alert"]["is_reviewed"] is False


def test_get_legitimate_prediction_has_no_alert(stub_client, seeded):
    body = stub_client.get(f"/api/v1/predictions/{seeded[0]['prediction_id']}").json()

    assert body["decision"] == "LEGITIMATE"
    assert body["alert"] is None


def test_missing_prediction_returns_404(stub_client):
    response = stub_client.get(f"/api/v1/predictions/{MISSING_ID}")

    assert response.status_code == 404
    assert response.json()["detail"] == f"Prediction {MISSING_ID} not found."


def test_prediction_pagination(stub_client, seeded):
    first = stub_client.get("/api/v1/predictions", params={"skip": 0, "limit": 2}).json()
    second = stub_client.get("/api/v1/predictions", params={"skip": 2, "limit": 2}).json()

    assert len(first["items"]) == 2
    assert first["total"] == second["total"]
    assert [p["id"] for p in first["items"]] == [
        seeded[2]["prediction_id"],
        seeded[1]["prediction_id"],
    ]
    assert second["items"][0]["id"] == seeded[0]["prediction_id"]


@pytest.mark.parametrize(
    "params",
    [{"limit": 0}, {"limit": 101}, {"skip": -1}, {"limit": "abc"}],
)
def test_invalid_pagination_returns_422(stub_client, params):
    for path in ("/api/v1/predictions", "/api/v1/transactions", "/api/v1/alerts"):
        assert stub_client.get(path, params=params).status_code == 422


def test_filter_predictions_by_decision(stub_client, seeded):
    fraud = stub_client.get(
        "/api/v1/predictions", params={"decision": "FRAUD", "limit": 100}
    ).json()
    legit = stub_client.get(
        "/api/v1/predictions", params={"decision": "LEGITIMATE", "limit": 100}
    ).json()
    everything = stub_client.get("/api/v1/predictions").json()

    assert {p["decision"] for p in fraud["items"]} == {"FRAUD"}
    assert {p["decision"] for p in legit["items"]} == {"LEGITIMATE"}
    assert seeded[1]["prediction_id"] in {p["id"] for p in fraud["items"]}
    assert {seeded[0]["prediction_id"], seeded[2]["prediction_id"]} <= {
        p["id"] for p in legit["items"]
    }
    assert fraud["total"] + legit["total"] == everything["total"]


def test_invalid_decision_filter_returns_422(stub_client):
    response = stub_client.get("/api/v1/predictions", params={"decision": "MAYBE"})

    assert response.status_code == 422


@pytest.mark.parametrize("bad_id", [0, -5, 2_147_483_648])
def test_out_of_range_ids_return_422(stub_client, bad_id):
    for path in ("predictions", "transactions", "alerts"):
        assert stub_client.get(f"/api/v1/{path}/{bad_id}").status_code == 422


# ----------------------------- transactions -------------------------------


def test_list_transactions_includes_predictions(stub_client, seeded):
    response = stub_client.get("/api/v1/transactions", params={"limit": 3})

    assert response.status_code == 200
    body = response.json()
    assert [t["id"] for t in body["items"]] == [p["transaction_id"] for p in reversed(seeded)]
    for item in body["items"]:
        assert item["prediction"]["transaction_id"] == item["id"]
    assert body["total"] >= 3


def test_get_transaction(stub_client, seeded):
    fraud = seeded[1]

    response = stub_client.get(f"/api/v1/transactions/{fraud['transaction_id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == fraud["transaction_id"]
    assert body["amount"] == FRAUD_AMOUNT
    assert body["transaction_time"] == 1000.0
    assert body["transaction_data"] == make_transaction(amount=FRAUD_AMOUNT)
    assert body["prediction"]["id"] == fraud["prediction_id"]
    assert body["prediction"]["decision"] == "FRAUD"


def test_transaction_pagination(stub_client, seeded):
    page = stub_client.get("/api/v1/transactions", params={"skip": 1, "limit": 1}).json()

    assert [t["id"] for t in page["items"]] == [seeded[1]["transaction_id"]]


def test_missing_transaction_returns_404(stub_client):
    response = stub_client.get(f"/api/v1/transactions/{MISSING_ID}")

    assert response.status_code == 404
