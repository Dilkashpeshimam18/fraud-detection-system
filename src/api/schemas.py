"""Pydantic request/response schemas for the API.

Response models read from ORM objects (``from_attributes``) so routes never
return SQLAlchemy instances directly.
"""

from datetime import datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.database.models import AlertStatus, Decision


class TransactionInput(BaseModel):

    model_config = ConfigDict(extra="forbid")

    Time: float = Field(ge=0)
    Amount: float = Field(ge=0)

    V1: float
    V2: float
    V3: float
    V4: float
    V5: float
    V6: float
    V7: float
    V8: float
    V9: float
    V10: float
    V11: float
    V12: float
    V13: float
    V14: float
    V15: float
    V16: float
    V17: float
    V18: float
    V19: float
    V20: float
    V21: float
    V22: float
    V23: float
    V24: float
    V25: float
    V26: float
    V27: float
    V28: float


class PredictionResponse(BaseModel):

    fraud_probability: float
    prediction: int
    decision: str
    threshold: float
    transaction_id: int
    prediction_id: int
    fraud_alert_created: bool


class ModelInfo(BaseModel):
    """GET /model: the model this API process loaded at startup (read-only).

    Values come from the in-memory prediction service; the registry is not
    queried per request. When the model is not loaded, everything except
    ``model_loaded`` is ``None``.
    """

    model_loaded: bool
    model_name: str | None
    model_version: str | None
    model_alias: str | None
    version_resolved: bool | None = Field(
        description=(
            "True when model_version is the registry version behind the alias; "
            "False when the registry could not be queried at startup and the "
            "alias name is reported instead."
        )
    )
    threshold: float | None


class BatchTransactionInput(BaseModel):

    transactions: list[TransactionInput] = Field(min_length=1, max_length=1000)


class BatchPredictionResponse(BaseModel):

    predictions: list[PredictionResponse]
    total_transactions: int
    fraud_count: int


# ---------------------------------------------------------------------------
# History and alert management
# ---------------------------------------------------------------------------


class _ORMModel(BaseModel):
    """Base for response models built from ORM objects."""

    model_config = ConfigDict(from_attributes=True)


class TransactionSummary(_ORMModel):
    """A stored transaction, including the raw submitted features."""

    id: int
    amount: float
    transaction_time: float
    transaction_data: dict[str, float]
    created_at: datetime


class PredictionSummary(_ORMModel):
    """A stored model prediction with its classification and model metadata."""

    id: int
    transaction_id: int
    fraud_probability: float
    prediction: int
    decision: Decision
    threshold: float
    model_name: str
    model_version: str
    created_at: datetime


class AlertSummary(_ORMModel):
    """A fraud alert's review state."""

    id: int
    prediction_id: int
    status: AlertStatus
    is_reviewed: bool
    created_at: datetime


class PredictionWithTransaction(PredictionSummary):
    """A prediction together with the transaction it scored."""

    transaction: TransactionSummary


class PredictionRecord(PredictionWithTransaction):
    """Prediction history entry: prediction, transaction and alert (if any)."""

    alert: AlertSummary | None = None


class TransactionRecord(TransactionSummary):
    """Transaction history entry with its prediction, when one exists."""

    prediction: PredictionSummary | None = None


class AlertRecord(AlertSummary):
    """Fraud alert with the prediction and transaction that raised it."""

    prediction: PredictionWithTransaction


class AlertUpdate(BaseModel):
    """PATCH body for an alert. At least one field must be given."""

    model_config = ConfigDict(extra="forbid")

    status: AlertStatus | None = None
    is_reviewed: bool | None = None

    @model_validator(mode="after")
    def _require_a_field(self) -> "AlertUpdate":
        if self.status is None and self.is_reviewed is None:
            raise ValueError("Provide at least one of 'status' or 'is_reviewed'.")
        return self


T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    """One page of results plus the total number of matching records."""

    items: list[T]
    total: int
    skip: int
    limit: int
