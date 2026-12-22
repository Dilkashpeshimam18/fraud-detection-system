"""Pydantic models for monitoring results.

They are the single definition used to compute, store (JSON) and return
monitoring results through the API.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

PREDICTION_DRIFT_INTERPRETATION = (
    "Prediction drift means the distribution of model outputs changed. It can come from "
    "changed inputs, changed fraud prevalence or a model problem, and it does not by itself "
    "confirm that model performance has degraded. Performance can only be assessed against "
    "ground-truth labels (see /api/v1/monitoring/performance)."
)


class TimeWindow(BaseModel):
    """A half-open time window [start, end)."""

    label: str
    start: datetime
    end: datetime


# --------------------------------------------------------------------------
# Prediction monitoring summary
# --------------------------------------------------------------------------


class ProbabilityBin(BaseModel):
    lower: float
    upper: float
    count: int
    share: float | None


class ModelBreakdown(BaseModel):
    model_name: str
    model_version: str
    threshold: float
    total: int
    fraud: int
    fraud_pct: float


class TimelinePoint(BaseModel):
    bucket_start: datetime
    total: int
    fraud: int
    fraud_pct: float


class LatencySummary(BaseModel):
    """Per-transaction inference latency recorded by this API process.

    ``sample_size`` is the number of transactions scored; ``request_count`` the
    number of scoring requests they arrived in. Batch rows are weighted
    individually at their request's amortised per-row time.
    """

    source: str = "in-process (resets on restart; durable history is in Prometheus)"
    sample_size: int = Field(description="Transactions scored in the window (one sample each).")
    request_count: int | None = Field(
        default=None, description="Scoring requests (single or batch) those transactions came from."
    )
    mean_ms: float | None = None
    p50_ms: float | None = None
    p95_ms: float | None = None
    p99_ms: float | None = None


class PredictionSummary(BaseModel):
    window: TimeWindow
    total_predictions: int
    fraud_count: int
    legitimate_count: int
    fraud_pct: float | None
    legitimate_pct: float | None
    average_fraud_probability: float | None
    min_fraud_probability: float | None
    max_fraud_probability: float | None
    probability_distribution: list[ProbabilityBin]
    models: list[ModelBreakdown]
    timeline_unit: Literal["hour", "day"]
    timeline: list[TimelinePoint]
    latency: LatencySummary


# --------------------------------------------------------------------------
# Feature (data) drift
# --------------------------------------------------------------------------


class FeatureDrift(BaseModel):
    feature: str
    status: Literal["drift", "no_drift", "insufficient_data"]
    drift_detected: bool | None
    psi: float | None = None
    psi_severity: Literal["none", "moderate", "significant"] | None = None
    ks_statistic: float | None = None
    ks_pvalue: float | None = None
    reference_mean: float | None = None
    current_mean: float | None = None
    reference_std: float | None = None
    current_std: float | None = None
    current_samples: int
    current_missing_share: float
    constant_in_reference: bool = False
    constant_in_current: bool = False


class DataDriftReport(BaseModel):
    status: Literal["drift_detected", "no_drift", "insufficient_data"]
    dataset_drift: bool | None
    window: TimeWindow | None = None
    reference_rows: int | None
    current_rows: int
    evaluated_features: int
    drifted_features_count: int
    drift_share: float | None
    drifted_features: list[str]
    method: str
    thresholds: dict[str, float | int]
    features: list[FeatureDrift]
    notes: list[str]


# --------------------------------------------------------------------------
# Prediction drift
# --------------------------------------------------------------------------


class DistributionComparison(BaseModel):
    lower: float
    upper: float
    baseline_share: float | None
    current_share: float | None


class PredictionDriftReport(BaseModel):
    status: Literal["drift_detected", "stable", "insufficient_data"]
    drift_detected: bool | None
    current_window: TimeWindow | None = None
    baseline_window: TimeWindow | None = None
    current_count: int
    baseline_count: int
    current_fraud_pct: float | None
    baseline_fraud_pct: float | None
    current_legitimate_pct: float | None
    baseline_legitimate_pct: float | None
    fraud_pct_change_pp: float | None
    fraud_rate_z: float | None
    fraud_rate_pvalue: float | None
    current_mean_probability: float | None
    baseline_mean_probability: float | None
    probability_psi: float | None
    probability_ks_statistic: float | None
    probability_ks_pvalue: float | None
    distribution: list[DistributionComparison]
    reasons: list[str]
    thresholds: dict[str, float | int]
    interpretation: str = PREDICTION_DRIFT_INTERPRETATION


# --------------------------------------------------------------------------
# Drift runs
# --------------------------------------------------------------------------


class DriftRunReport(BaseModel):
    run_id: str
    status: Literal["completed", "failed"]
    trigger: Literal["api", "scheduled", "manual"]
    started_at: datetime
    completed_at: datetime
    data_drift: DataDriftReport | None = None
    prediction_drift: PredictionDriftReport | None = None
    error: str | None = None


class DriftRunSummary(BaseModel):
    run_id: str
    status: Literal["completed", "failed"]
    trigger: str
    started_at: datetime
    completed_at: datetime
    data_drift_status: str | None
    prediction_drift_status: str | None
    drifted_features_count: int | None

    @classmethod
    def from_report(cls, report: DriftRunReport) -> "DriftRunSummary":
        return cls(
            run_id=report.run_id,
            status=report.status,
            trigger=report.trigger,
            started_at=report.started_at,
            completed_at=report.completed_at,
            data_drift_status=report.data_drift.status if report.data_drift else None,
            prediction_drift_status=(
                report.prediction_drift.status if report.prediction_drift else None
            ),
            drifted_features_count=(
                report.data_drift.drifted_features_count if report.data_drift else None
            ),
        )


# --------------------------------------------------------------------------
# Model performance
# --------------------------------------------------------------------------


class ConfusionMatrix(BaseModel):
    true_negatives: int
    false_positives: int
    false_negatives: int
    true_positives: int


class ClassificationMetrics(BaseModel):
    sample_size: int
    positive_labels: int
    precision: float | None
    recall: float | None
    f1_score: float | None
    roc_auc: float | None
    pr_auc: float | None
    confusion_matrix: ConfusionMatrix


class HoldoutResults(BaseModel):
    """Offline held-out test results, reported verbatim and never recomputed."""

    source: str
    note: str = (
        "Historical offline evaluation on the held-out test split. "
        "Not a live production measurement."
    )
    metrics: dict[str, float | str]


class PerformanceReport(BaseModel):
    window: TimeWindow
    status: Literal["no_ground_truth", "insufficient_labels", "available"]
    total_predictions: int
    labeled_predictions: int
    label_coverage: float | None
    min_labels_required: int
    live_metrics: ClassificationMetrics | None
    warnings: list[str]
    historical_holdout: HoldoutResults | None
