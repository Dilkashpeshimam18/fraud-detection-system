"""Fraud alert management endpoints (stubbed model, rolled-back DB)."""

import pytest

from tests.conftest import FRAUD_AMOUNT, make_transaction

MISSING_ID = 2_147_483_647


@pytest.fixture
def alert_ids(stub_client) -> list[int]:
    """Create two fraud predictions (and so two OPEN alerts); return the alert ids."""
    payload = {
        "transactions": [
            make_transaction(amount=FRAUD_AMOUNT),
            make_transaction(amount=FRAUD_AMOUNT + 1),
        ]
    }
    predictions = stub_client.post("/api/v1/predict/batch", json=payload).json()["predictions"]
    ids = []
    for p in predictions:
        record = stub_client.get(f"/api/v1/predictions/{p['prediction_id']}").json()
        ids.append(record["alert"]["id"])
    return ids


def _alert_ids(client, **params) -> set[int]:
    response = client.get("/api/v1/alerts", params={"limit": 100, **params})
    assert response.status_code == 200
    return {a["id"] for a in response.json()["items"]}


def _patch(client, alert_id: int, body: dict):
    return client.patch(f"/api/v1/alerts/{alert_id}", json=body)


def test_list_alerts(stub_client, alert_ids):
    body = stub_client.get("/api/v1/alerts", params={"limit": 2}).json()

    assert [a["id"] for a in body["items"]] == list(reversed(alert_ids))
    assert body["total"] >= 2
    first = body["items"][0]
    assert first["status"] == "OPEN"
    assert first["prediction"]["decision"] == "FRAUD"
    assert first["prediction"]["transaction"]["amount"] == FRAUD_AMOUNT + 1


def test_get_alert(stub_client, alert_ids):
    response = stub_client.get(f"/api/v1/alerts/{alert_ids[0]}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == alert_ids[0]
    assert body["status"] == "OPEN"
    assert body["is_reviewed"] is False
    assert body["prediction"]["id"] == body["prediction_id"]
    assert body["prediction"]["transaction"]["amount"] == FRAUD_AMOUNT


def test_missing_alert_returns_404(stub_client):
    assert stub_client.get(f"/api/v1/alerts/{MISSING_ID}").status_code == 404
    assert _patch(stub_client, MISSING_ID, {"status": "RESOLVED"}).status_code == 404


def test_update_alert_status(stub_client, alert_ids):
    response = _patch(stub_client, alert_ids[0], {"status": "UNDER_REVIEW"})

    assert response.status_code == 200
    assert response.json()["status"] == "UNDER_REVIEW"
    assert response.json()["is_reviewed"] is False
    # Persisted, not just echoed.
    assert stub_client.get(f"/api/v1/alerts/{alert_ids[0]}").json()["status"] == "UNDER_REVIEW"


def test_update_review_state(stub_client, alert_ids):
    response = _patch(stub_client, alert_ids[0], {"is_reviewed": True})

    assert response.status_code == 200
    assert response.json()["is_reviewed"] is True
    assert response.json()["status"] == "OPEN"

    response = _patch(stub_client, alert_ids[0], {"is_reviewed": False})
    assert response.json()["is_reviewed"] is False


def test_resolving_marks_reviewed(stub_client, alert_ids):
    response = _patch(stub_client, alert_ids[0], {"status": "RESOLVED"})

    assert response.status_code == 200
    assert response.json()["status"] == "RESOLVED"
    assert response.json()["is_reviewed"] is True


def test_full_lifecycle(stub_client, alert_ids):
    alert_id = alert_ids[0]
    assert _patch(stub_client, alert_id, {"status": "UNDER_REVIEW"}).status_code == 200
    assert _patch(stub_client, alert_id, {"status": "OPEN"}).status_code == 200
    assert _patch(stub_client, alert_id, {"status": "UNDER_REVIEW"}).status_code == 200
    final = _patch(stub_client, alert_id, {"status": "RESOLVED", "is_reviewed": True})
    assert final.status_code == 200
    # Re-sending the current status is an idempotent no-op.
    assert _patch(stub_client, alert_id, {"status": "RESOLVED"}).status_code == 200


@pytest.mark.parametrize("new_status", ["OPEN", "UNDER_REVIEW"])
def test_resolved_alert_cannot_be_reopened(stub_client, alert_ids, new_status):
    _patch(stub_client, alert_ids[0], {"status": "RESOLVED"})

    response = _patch(stub_client, alert_ids[0], {"status": new_status})

    assert response.status_code == 409
    assert stub_client.get(f"/api/v1/alerts/{alert_ids[0]}").json()["status"] == "RESOLVED"


def test_resolved_alert_cannot_be_unreviewed(stub_client, alert_ids):
    _patch(stub_client, alert_ids[0], {"status": "RESOLVED"})

    assert _patch(stub_client, alert_ids[0], {"is_reviewed": False}).status_code == 409
    assert (
        _patch(stub_client, alert_ids[1], {"status": "RESOLVED", "is_reviewed": False}).status_code
        == 409
    )
    # The rejected request changed nothing.
    assert stub_client.get(f"/api/v1/alerts/{alert_ids[1]}").json()["status"] == "OPEN"


@pytest.mark.parametrize(
    "body",
    [
        {"status": "CLOSED"},
        {"status": "open"},
        {"status": None, "is_reviewed": None},
        {},
        {"is_reviewed": "definitely"},
        {"status": "RESOLVED", "severity": "high"},
    ],
)
def test_invalid_update_returns_422(stub_client, alert_ids, body):
    response = _patch(stub_client, alert_ids[0], body)

    assert response.status_code == 422
    assert stub_client.get(f"/api/v1/alerts/{alert_ids[0]}").json()["status"] == "OPEN"


def test_filter_alerts_by_status(stub_client, alert_ids):
    _patch(stub_client, alert_ids[0], {"status": "UNDER_REVIEW"})

    under_review = _alert_ids(stub_client, status="UNDER_REVIEW")
    open_ = _alert_ids(stub_client, status="OPEN")

    assert alert_ids[0] in under_review and alert_ids[0] not in open_
    assert alert_ids[1] in open_ and alert_ids[1] not in under_review

    statuses = {
        a["status"]
        for a in stub_client.get("/api/v1/alerts", params={"status": "OPEN"}).json()["items"]
    }
    assert statuses == {"OPEN"}


def test_filter_alerts_by_review_state(stub_client, alert_ids):
    _patch(stub_client, alert_ids[0], {"is_reviewed": True})

    reviewed = _alert_ids(stub_client, is_reviewed=True)
    unreviewed = _alert_ids(stub_client, is_reviewed=False)

    assert alert_ids[0] in reviewed and alert_ids[0] not in unreviewed
    assert alert_ids[1] in unreviewed and alert_ids[1] not in reviewed


def test_combined_alert_filters(stub_client, alert_ids):
    _patch(stub_client, alert_ids[0], {"status": "RESOLVED"})

    assert alert_ids[0] in _alert_ids(stub_client, status="RESOLVED", is_reviewed=True)
    assert alert_ids[0] not in _alert_ids(stub_client, status="RESOLVED", is_reviewed=False)


def test_invalid_alert_filter_returns_422(stub_client):
    assert stub_client.get("/api/v1/alerts", params={"status": "CLOSED"}).status_code == 422
    assert stub_client.get("/api/v1/alerts", params={"is_reviewed": "maybe"}).status_code == 422


def test_alert_pagination(stub_client, alert_ids):
    page = stub_client.get("/api/v1/alerts", params={"skip": 1, "limit": 1}).json()

    assert [a["id"] for a in page["items"]] == [alert_ids[0]]
