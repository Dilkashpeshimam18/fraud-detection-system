"""Batch scoring persistence and atomicity (stubbed model, rolled-back DB)."""

from src.database.models import FraudAlert
from tests.conftest import FAIL_AMOUNT, FRAUD_AMOUNT, count_rows, make_transaction


def _post_batch(client, amounts: list[float]):
    payload = {"transactions": [make_transaction(amount=a) for a in amounts]}
    return client.post("/api/v1/predict/batch", json=payload)


def _alert_count_for(db, prediction_ids: list[int]) -> int:
    return db.query(FraudAlert).filter(FraudAlert.prediction_id.in_(prediction_ids)).count()


def test_batch_of_legitimate_transactions(stub_client, db_session):
    before = count_rows(db_session)

    body = _post_batch(stub_client, [10, 20, 30]).json()

    assert body["total_transactions"] == 3
    assert body["fraud_count"] == 0
    assert all(p["decision"] == "LEGITIMATE" for p in body["predictions"])
    assert not any(p["fraud_alert_created"] for p in body["predictions"])
    after = count_rows(db_session)
    assert after["transactions"] == before["transactions"] + 3
    assert after["predictions"] == before["predictions"] + 3
    assert after["fraud_alerts"] == before["fraud_alerts"]


def test_batch_of_fraud_transactions(stub_client, db_session):
    body = _post_batch(stub_client, [FRAUD_AMOUNT, FRAUD_AMOUNT * 2, FRAUD_AMOUNT * 3]).json()

    assert body["fraud_count"] == 3
    assert all(p["fraud_alert_created"] for p in body["predictions"])
    ids = [p["prediction_id"] for p in body["predictions"]]
    assert _alert_count_for(db_session, ids) == 3


def test_mixed_batch_creates_alerts_only_for_fraud(stub_client, db_session):
    body = _post_batch(stub_client, [10, FRAUD_AMOUNT, 20, FRAUD_AMOUNT]).json()

    flags = [p["fraud_alert_created"] for p in body["predictions"]]
    assert flags == [False, True, False, True]
    assert body["fraud_count"] == 2
    fraud_ids = [p["prediction_id"] for p in body["predictions"] if p["prediction"] == 1]
    legit_ids = [p["prediction_id"] for p in body["predictions"] if p["prediction"] == 0]
    assert _alert_count_for(db_session, fraud_ids) == 2
    assert _alert_count_for(db_session, legit_ids) == 0


def test_batch_preserves_input_order(stub_client):
    amounts = [10, FRAUD_AMOUNT, 20]
    body = _post_batch(stub_client, amounts).json()

    for amount, prediction in zip(amounts, body["predictions"], strict=True):
        stored = stub_client.get(f"/api/v1/transactions/{prediction['transaction_id']}").json()
        assert stored["amount"] == amount


def test_batch_rolls_back_entirely_when_persistence_fails(stub_client, db_session):
    before = count_rows(db_session)

    # Items 1-2 (one of them fraud) persist fine; item 3 fails at the database.
    response = _post_batch(stub_client, [10, FRAUD_AMOUNT, FAIL_AMOUNT, 20])

    assert response.status_code == 500
    assert count_rows(db_session) == before


def test_database_error_does_not_leak_internals(stub_client):
    response = _post_batch(stub_client, [FAIL_AMOUNT])

    assert response.status_code == 500
    assert response.json() == {"detail": "A database error occurred."}
    text = response.text.lower()
    for leaked in ("insert", "select", "psycopg", "fraud_user", "5433", "password"):
        assert leaked not in text


def test_single_prediction_failure_persists_nothing(stub_client, db_session):
    before = count_rows(db_session)

    response = stub_client.post("/api/v1/predict", json=make_transaction(amount=FAIL_AMOUNT))

    assert response.status_code == 500
    assert count_rows(db_session) == before
