"""Request/response schemas specific to the monitoring API.

Monitoring results themselves (summaries, drift and performance reports) are
defined once in ``src.monitoring.reports`` and reused as response models.
"""

from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from src.monitoring.windows import WINDOW_PATTERN, parse_window


class ComponentStatus(BaseModel):
    status: Literal["up", "down", "available", "unavailable"]
    detail: str | None = None


class LatestDriftRun(BaseModel):
    run_id: str
    status: str
    completed_at: datetime


class MonitoringHealth(BaseModel):
    status: Literal["healthy", "degraded"]
    model: ComponentStatus
    database: ComponentStatus
    reference_data: ComponentStatus
    drift_run_in_progress: bool
    latest_drift_run: LatestDriftRun | None


class MetricsSnapshot(BaseModel):
    """Key counters from this API process (they reset when the process restarts)."""

    scope: str = "since API process start"
    http_requests_total: int
    http_errors_total: int
    predictions_total: int
    fraud_predictions: int
    legitimate_predictions: int
    fraud_detection_rate: float | None
    batch_requests: int
    transactions_processed: int
    alerts_created: int
    database_failures: int
    database_up: bool | None
    data_drift_status: Literal["drift", "no_drift", "not_evaluable", "never_run"]
    prediction_drift_status: Literal["drift", "no_drift", "not_evaluable", "never_run"]
    drift_last_run: datetime | None


class DriftRunRequest(BaseModel):
    """Optional overrides for one drift run; omitted fields use configured defaults."""

    model_config = ConfigDict(extra="forbid")

    data_window: str | None = Field(None, pattern=WINDOW_PATTERN, examples=["7d"])
    prediction_window: str | None = Field(None, pattern=WINDOW_PATTERN, examples=["24h"])
    baseline_window: str | None = Field(None, pattern=WINDOW_PATTERN, examples=["7d"])

    @field_validator("data_window", "prediction_window", "baseline_window")
    @classmethod
    def _valid_window(cls, value: str | None) -> str | None:
        if value is not None:
            parse_window(value)
        return value


class DriftRunAccepted(BaseModel):
    run_id: str
    status: Literal["accepted"] = "accepted"
    detail: str = "Drift run started in the background."
    report_url: str


class LabelInput(BaseModel):
    """Ground truth for one prediction, from a trusted downstream source."""

    model_config = ConfigDict(extra="forbid")

    actual_label: Literal[0, 1] = Field(description="1 = confirmed fraud, 0 = legitimate.")
    label_source: str = Field(
        pattern=r"^[a-z0-9_\-]{1,50}$",
        description="Where the label came from, e.g. 'chargeback' or 'analyst_review'.",
    )
    labeled_at: datetime | None = Field(
        None, description="When the outcome was established (defaults to now)."
    )

    @field_validator("labeled_at")
    @classmethod
    def _not_in_future(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return value
        if value.tzinfo is None:
            raise ValueError("labeled_at must include a timezone.")
        if value > datetime.now(UTC):
            raise ValueError("labeled_at cannot be in the future.")
        return value


class LabelResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    prediction_id: int
    actual_label: int
    label_source: str
    labeled_at: datetime
    created_at: datetime
    updated_at: datetime
