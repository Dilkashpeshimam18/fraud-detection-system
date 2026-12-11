"""SQLAlchemy ORM models for transactions, predictions and fraud alerts."""

from datetime import datetime, timezone
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database.connection import Base


class Decision(StrEnum):
    """Classification outcome stored in ``predictions.decision``."""

    FRAUD = "FRAUD"
    LEGITIMATE = "LEGITIMATE"


class AlertStatus(StrEnum):
    """Lifecycle states stored in ``fraud_alerts.status``."""

    OPEN = "OPEN"
    UNDER_REVIEW = "UNDER_REVIEW"
    RESOLVED = "RESOLVED"


# Permitted status changes. RESOLVED is terminal; setting the current status
# again is always allowed (idempotent PATCH).
ALLOWED_ALERT_TRANSITIONS: dict[AlertStatus, frozenset[AlertStatus]] = {
    AlertStatus.OPEN: frozenset({AlertStatus.UNDER_REVIEW, AlertStatus.RESOLVED}),
    AlertStatus.UNDER_REVIEW: frozenset({AlertStatus.OPEN, AlertStatus.RESOLVED}),
    AlertStatus.RESOLVED: frozenset(),
}


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    transaction_data: Mapped[dict] = mapped_column(JSON, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    transaction_time: Mapped[float] = mapped_column(Float, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    prediction: Mapped["Prediction | None"] = relationship(
        back_populates="transaction",
        uselist=False,
        cascade="all, delete-orphan",
    )


class Prediction(Base):
    __tablename__ = "predictions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)

    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )

    fraud_probability: Mapped[float] = mapped_column(Float, nullable=False)
    prediction: Mapped[int] = mapped_column(Integer, nullable=False)
    decision: Mapped[str] = mapped_column(String(20), nullable=False)
    threshold: Mapped[float] = mapped_column(Float, nullable=False)

    model_name: Mapped[str] = mapped_column(String(100), nullable=False)
    model_version: Mapped[str] = mapped_column(String(50), nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    transaction: Mapped["Transaction"] = relationship(back_populates="prediction")

    alert: Mapped["FraudAlert | None"] = relationship(
        back_populates="prediction",
        uselist=False,
        cascade="all, delete-orphan",
    )

    label: Mapped["PredictionLabel | None"] = relationship(
        back_populates="prediction",
        uselist=False,
        cascade="all, delete-orphan",
    )


class FraudAlert(Base):
    __tablename__ = "fraud_alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)

    prediction_id: Mapped[int] = mapped_column(
        ForeignKey("predictions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        default=AlertStatus.OPEN.value,
        nullable=False,
    )

    is_reviewed: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    prediction: Mapped["Prediction"] = relationship(back_populates="alert")


class PredictionLabel(Base):
    """Ground truth that arrives after scoring (e.g. chargeback, analyst confirmation).

    Kept in its own table so prediction rows remain an unchanged record of what
    the model said, and a label can be corrected without touching them.
    """

    __tablename__ = "prediction_labels"
    __table_args__ = (
        CheckConstraint("actual_label IN (0, 1)", name="ck_prediction_labels_actual_label"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    prediction_id: Mapped[int] = mapped_column(
        ForeignKey("predictions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )

    actual_label: Mapped[int] = mapped_column(Integer, nullable=False)
    label_source: Mapped[str] = mapped_column(String(50), nullable=False)

    labeled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    prediction: Mapped["Prediction"] = relationship(back_populates="label")


Index("ix_transactions_created_at", Transaction.created_at)
Index("ix_predictions_created_at", Prediction.created_at)
Index("ix_predictions_decision", Prediction.decision)
Index("ix_fraud_alerts_status", FraudAlert.status)
