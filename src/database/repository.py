"""Data-access functions for transactions, predictions and fraud alerts.

All database logic used by the API lives here, so routes never build queries
themselves. Write functions own their unit of work: they commit on success and
roll back on any failure, so a caller never sees a partially persisted result.
"""

from collections.abc import Iterable
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from src.database.models import (
    ALLOWED_ALERT_TRANSITIONS,
    AlertStatus,
    Decision,
    FraudAlert,
    Prediction,
    PredictionLabel,
    Transaction,
)


class InvalidAlertUpdateError(ValueError):
    """Raised when an alert update breaks the alert lifecycle rules."""


# ---------------------------------------------------------------------------
# Writes
# ---------------------------------------------------------------------------


def _add_prediction(
    db: Session,
    transaction_data: dict,
    prediction_result: dict,
    model_name: str,
    model_version: str,
) -> dict:
    """Stage one transaction, its prediction and (for fraud) an alert.

    Flushes to obtain generated ids but does not commit; the caller decides
    the transaction boundary.
    """
    transaction = Transaction(
        transaction_data=transaction_data,
        amount=float(transaction_data["Amount"]),
        transaction_time=float(transaction_data["Time"]),
    )
    db.add(transaction)
    db.flush()

    prediction = Prediction(
        transaction_id=transaction.id,
        fraud_probability=float(prediction_result["fraud_probability"]),
        prediction=int(prediction_result["prediction"]),
        decision=prediction_result["decision"],
        threshold=float(prediction_result["threshold"]),
        model_name=model_name,
        model_version=model_version,
    )
    db.add(prediction)
    db.flush()

    is_fraud = prediction.prediction == 1
    if is_fraud:
        db.add(
            FraudAlert(
                prediction_id=prediction.id,
                status=AlertStatus.OPEN.value,
                is_reviewed=False,
            )
        )
        db.flush()

    return {
        "transaction_id": transaction.id,
        "prediction_id": prediction.id,
        "fraud_alert_created": is_fraud,
    }


def save_prediction(
    db: Session,
    transaction_data: dict,
    prediction_result: dict,
    model_name: str = "fraud-detection-random-forest",
    model_version: str = "1",
) -> dict:
    """Persist a transaction, its prediction, and a fraud alert if needed."""
    return save_predictions_batch(
        db,
        [(transaction_data, prediction_result)],
        model_name=model_name,
        model_version=model_version,
    )[0]


def save_predictions_batch(
    db: Session,
    items: Iterable[tuple[dict, dict]],
    model_name: str = "fraud-detection-random-forest",
    model_version: str = "1",
) -> list[dict]:
    """Persist many ``(transaction_data, prediction_result)`` pairs atomically.

    Everything is committed in a single database transaction. If any item
    fails, the whole batch is rolled back and the exception is re-raised.
    """
    try:
        saved = [
            _add_prediction(db, transaction_data, result, model_name, model_version)
            for transaction_data, result in items
        ]
        db.commit()
        return saved
    except Exception:
        db.rollback()
        raise


def update_alert(
    db: Session,
    alert: FraudAlert,
    status: AlertStatus | None = None,
    is_reviewed: bool | None = None,
) -> FraudAlert:
    """Change an alert's status and/or review flag.

    Rules:
    - status changes must follow ``ALLOWED_ALERT_TRANSITIONS``;
    - resolving an alert marks it reviewed;
    - a resolved alert cannot be marked unreviewed.

    Raises:
        InvalidAlertUpdateError: if the update breaks a rule. Nothing is saved.
    """
    current = AlertStatus(alert.status)
    new_status = status if status is not None else current

    if new_status != current and new_status not in ALLOWED_ALERT_TRANSITIONS[current]:
        raise InvalidAlertUpdateError(
            f"Cannot change alert status from {current.value} to {new_status.value}."
        )

    new_reviewed = is_reviewed if is_reviewed is not None else alert.is_reviewed
    if new_status == AlertStatus.RESOLVED:
        if is_reviewed is False:
            raise InvalidAlertUpdateError("A resolved alert must remain reviewed.")
        new_reviewed = True

    try:
        alert.status = new_status.value
        alert.is_reviewed = new_reviewed
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(alert)
    return alert


# ---------------------------------------------------------------------------
# Reads
# ---------------------------------------------------------------------------


def _paginate(db: Session, stmt, order_by, skip: int, limit: int) -> tuple[list, int]:
    """Return one page of ``stmt`` results plus the total number of matches."""
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.scalars(stmt.order_by(order_by).offset(skip).limit(limit)).all()
    return list(rows), int(total or 0)


_PREDICTION_LOAD = (
    selectinload(Prediction.transaction),
    selectinload(Prediction.alert),
)


def get_prediction(db: Session, prediction_id: int) -> Prediction | None:
    """Return one prediction with its transaction and alert, or ``None``."""
    stmt = select(Prediction).where(Prediction.id == prediction_id).options(*_PREDICTION_LOAD)
    return db.scalars(stmt).first()


def list_predictions(
    db: Session,
    skip: int = 0,
    limit: int = 50,
    decision: Decision | None = None,
) -> tuple[list[Prediction], int]:
    """Return predictions (newest first) and the total matching count."""
    stmt = select(Prediction).options(*_PREDICTION_LOAD)
    if decision is not None:
        stmt = stmt.where(Prediction.decision == decision.value)
    return _paginate(db, stmt, Prediction.id.desc(), skip, limit)


def get_transaction(db: Session, transaction_id: int) -> Transaction | None:
    """Return one transaction with its prediction, or ``None``."""
    stmt = (
        select(Transaction)
        .where(Transaction.id == transaction_id)
        .options(selectinload(Transaction.prediction))
    )
    return db.scalars(stmt).first()


def list_transactions(
    db: Session,
    skip: int = 0,
    limit: int = 50,
) -> tuple[list[Transaction], int]:
    """Return transactions (newest first) and the total count."""
    stmt = select(Transaction).options(selectinload(Transaction.prediction))
    return _paginate(db, stmt, Transaction.id.desc(), skip, limit)


_ALERT_LOAD = (selectinload(FraudAlert.prediction).selectinload(Prediction.transaction),)


def get_alert(db: Session, alert_id: int) -> FraudAlert | None:
    """Return one alert with its prediction and transaction, or ``None``."""
    stmt = select(FraudAlert).where(FraudAlert.id == alert_id).options(*_ALERT_LOAD)
    return db.scalars(stmt).first()


def list_alerts(
    db: Session,
    skip: int = 0,
    limit: int = 50,
    status: AlertStatus | None = None,
    is_reviewed: bool | None = None,
) -> tuple[list[FraudAlert], int]:
    """Return alerts (newest first), optionally filtered, and the total count."""
    stmt = select(FraudAlert).options(*_ALERT_LOAD)
    if status is not None:
        stmt = stmt.where(FraudAlert.status == status.value)
    if is_reviewed is not None:
        stmt = stmt.where(FraudAlert.is_reviewed == is_reviewed)
    return _paginate(db, stmt, FraudAlert.id.desc(), skip, limit)


# ---------------------------------------------------------------------------
# Monitoring queries. Windows are half-open: start <= created_at < end.
# ---------------------------------------------------------------------------


def _in_window(column, start: datetime, end: datetime):
    return (column >= start) & (column < end)


def prediction_window_stats(db: Session, start: datetime, end: datetime) -> dict:
    """Volume, fraud count and probability statistics for predictions in a window."""
    window = _in_window(Prediction.created_at, start, end)
    row = db.execute(
        select(
            func.count(Prediction.id),
            func.coalesce(func.sum(Prediction.prediction), 0),
            func.avg(Prediction.fraud_probability),
            func.min(Prediction.fraud_probability),
            func.max(Prediction.fraud_probability),
        ).where(window)
    ).one()
    return {
        "total": int(row[0]),
        "fraud": int(row[1]),
        "average_probability": float(row[2]) if row[2] is not None else None,
        "min_probability": float(row[3]) if row[3] is not None else None,
        "max_probability": float(row[4]) if row[4] is not None else None,
    }


def prediction_probability_histogram(
    db: Session, start: datetime, end: datetime, bins: int = 10
) -> dict[int, int]:
    """Counts per equal-width probability bin (bin index -> count); 1.0 goes in the last bin."""
    bin_index = func.least(func.floor(Prediction.fraud_probability * bins), bins - 1)
    rows = db.execute(
        select(bin_index, func.count())
        .where(_in_window(Prediction.created_at, start, end))
        .group_by(bin_index)
    ).all()
    return {int(index): int(count) for index, count in rows}


def prediction_model_breakdown(db: Session, start: datetime, end: datetime) -> list[dict]:
    """Prediction counts per (model name, model version, threshold)."""
    rows = db.execute(
        select(
            Prediction.model_name,
            Prediction.model_version,
            Prediction.threshold,
            func.count(Prediction.id),
            func.coalesce(func.sum(Prediction.prediction), 0),
        )
        .where(_in_window(Prediction.created_at, start, end))
        .group_by(Prediction.model_name, Prediction.model_version, Prediction.threshold)
        .order_by(func.count(Prediction.id).desc())
    ).all()
    return [
        {
            "model_name": name,
            "model_version": version,
            "threshold": float(threshold),
            "total": int(total),
            "fraud": int(fraud),
        }
        for name, version, threshold, total, fraud in rows
    ]


def prediction_timeline(db: Session, start: datetime, end: datetime, unit: str) -> list[dict]:
    """Prediction and fraud counts per ``unit`` ("hour" or "day") bucket."""
    if unit not in {"hour", "day"}:
        raise ValueError("unit must be 'hour' or 'day'")
    bucket = func.date_trunc(unit, Prediction.created_at)
    rows = db.execute(
        select(bucket, func.count(Prediction.id), func.coalesce(func.sum(Prediction.prediction), 0))
        .where(_in_window(Prediction.created_at, start, end))
        .group_by(bucket)
        .order_by(bucket)
    ).all()
    return [
        {"bucket_start": bucket_start, "total": int(total), "fraud": int(fraud)}
        for bucket_start, total, fraud in rows
    ]


def prediction_scores(
    db: Session, start: datetime, end: datetime, limit: int
) -> list[tuple[float, int]]:
    """``(fraud_probability, prediction)`` pairs in a window, newest first, at most ``limit``."""
    rows = db.execute(
        select(Prediction.fraud_probability, Prediction.prediction)
        .where(_in_window(Prediction.created_at, start, end))
        .order_by(Prediction.id.desc())
        .limit(limit)
    ).all()
    return [(float(p), int(c)) for p, c in rows]


def transaction_payloads(db: Session, start: datetime, end: datetime, limit: int) -> list[dict]:
    """Stored raw transaction inputs in a window, newest first, at most ``limit``."""
    return list(
        db.scalars(
            select(Transaction.transaction_data)
            .where(_in_window(Transaction.created_at, start, end))
            .order_by(Transaction.id.desc())
            .limit(limit)
        ).all()
    )


def count_predictions(db: Session, start: datetime, end: datetime) -> int:
    """Number of predictions in a window."""
    return int(
        db.scalar(
            select(func.count(Prediction.id)).where(_in_window(Prediction.created_at, start, end))
        )
    )


def labeled_predictions(
    db: Session, start: datetime, end: datetime, limit: int
) -> list[tuple[float, int, int]]:
    """``(fraud_probability, prediction, actual_label)`` for labelled predictions in a window."""
    rows = db.execute(
        select(Prediction.fraud_probability, Prediction.prediction, PredictionLabel.actual_label)
        .join(PredictionLabel, PredictionLabel.prediction_id == Prediction.id)
        .where(_in_window(Prediction.created_at, start, end))
        .order_by(Prediction.id.desc())
        .limit(limit)
    ).all()
    return [(float(p), int(c), int(y)) for p, c, y in rows]


def upsert_prediction_label(
    db: Session,
    prediction_id: int,
    actual_label: int,
    label_source: str,
    labeled_at: datetime | None = None,
) -> PredictionLabel | None:
    """Create or replace the ground-truth label of a prediction.

    Returns ``None`` if the prediction does not exist.
    """
    if db.get(Prediction, prediction_id) is None:
        return None

    label = db.scalars(
        select(PredictionLabel).where(PredictionLabel.prediction_id == prediction_id)
    ).first()
    try:
        if label is None:
            label = PredictionLabel(prediction_id=prediction_id)
            db.add(label)
        label.actual_label = actual_label
        label.label_source = label_source
        label.labeled_at = labeled_at or datetime.now(timezone.utc)
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(label)
    return label
