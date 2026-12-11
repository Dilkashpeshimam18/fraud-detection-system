"""Repository-level persistence tests. All writes are rolled back (see conftest.py)."""

import pytest
from sqlalchemy.exc import DataError

from src.database.models import FraudAlert, Prediction, Transaction
from src.database.repository import save_prediction, save_predictions_batch
from tests.conftest import count_rows, make_transaction

LEGIT_RESULT = {
    "fraud_probability": 0.02,
    "prediction": 0,
    "decision": "LEGITIMATE",
    "threshold": 0.345,
}
FRAUD_RESULT = {
    "fraud_probability": 0.95,
    "prediction": 1,
    "decision": "FRAUD",
    "threshold": 0.345,
}


def test_save_legitimate_prediction(db_session):
    result = save_prediction(db_session, make_transaction(amount=25.5), LEGIT_RESULT)

    assert result["fraud_alert_created"] is False
    assert db_session.get(Transaction, result["transaction_id"]) is not None
    assert db_session.get(Prediction, result["prediction_id"]) is not None
    assert (
        db_session.query(FraudAlert).filter_by(prediction_id=result["prediction_id"]).first()
        is None
    )


def test_save_fraud_prediction_creates_alert(db_session):
    result = save_prediction(db_session, make_transaction(amount=500.0), FRAUD_RESULT)

    assert result["fraud_alert_created"] is True

    alert = db_session.query(FraudAlert).filter_by(prediction_id=result["prediction_id"]).one()
    assert alert.status == "OPEN"
    assert alert.is_reviewed is False


def test_batch_save_commits_all_items(db_session):
    before = count_rows(db_session)

    saved = save_predictions_batch(
        db_session,
        [
            (make_transaction(), LEGIT_RESULT),
            (make_transaction(), FRAUD_RESULT),
            (make_transaction(), FRAUD_RESULT),
        ],
    )

    after = count_rows(db_session)
    assert [s["fraud_alert_created"] for s in saved] == [False, True, True]
    assert after["transactions"] == before["transactions"] + 3
    assert after["predictions"] == before["predictions"] + 3
    assert after["fraud_alerts"] == before["fraud_alerts"] + 2


def test_batch_save_rolls_back_everything_on_failure(db_session):
    before = count_rows(db_session)
    bad_result = {**FRAUD_RESULT, "decision": "X" * 50}  # exceeds String(20)

    with pytest.raises(DataError):
        save_predictions_batch(
            db_session,
            [
                (make_transaction(), LEGIT_RESULT),
                (make_transaction(), FRAUD_RESULT),
                (make_transaction(), bad_result),
            ],
        )

    assert count_rows(db_session) == before
