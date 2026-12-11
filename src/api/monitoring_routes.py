"""Monitoring API: health, metric snapshot, prediction summary, drift and performance.

Kept separate from the prediction routes. Expensive drift computation runs
only via ``POST /monitoring/drift/run`` (in the background); the GET endpoints
read stored reports or run cheap aggregate queries.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)

from src.api.monitoring_schemas import (
    ComponentStatus,
    DriftRunAccepted,
    DriftRunRequest,
    LabelInput,
    LabelResponse,
    LatestDriftRun,
    MetricsSnapshot,
    MonitoringHealth,
)
from src.api.routes import DbSession, PageParams, RecordId
from src.api.schemas import Page
from src.config.monitoring_config import MonitoringSettings, get_monitoring_settings
from src.database import repository
from src.database.connection import SessionLocal, check_database_connection
from src.monitoring import metrics
from src.monitoring.drift_service import RUN_ID_PATTERN, DriftMonitor, SessionFactory
from src.monitoring.performance import evaluate_performance
from src.monitoring.prediction_monitoring import summarize_predictions
from src.monitoring.reference_data import reference_available
from src.monitoring.reports import (
    DriftRunReport,
    DriftRunSummary,
    PerformanceReport,
    PredictionSummary,
)
from src.monitoring.windows import WINDOW_PATTERN, window_bounds

router = APIRouter(prefix="/monitoring", tags=["monitoring"])

Settings = Annotated[MonitoringSettings, Depends(get_monitoring_settings)]


def get_drift_monitor(request: Request) -> DriftMonitor:
    """The drift monitor created at startup, or 503 if unavailable."""
    monitor = getattr(request.app.state, "drift_monitor", None)
    if monitor is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Drift monitor is unavailable.")
    return monitor


def get_session_factory() -> SessionFactory:
    """Session factory for work that outlives the request (background drift runs)."""
    return SessionLocal


Monitor = Annotated[DriftMonitor, Depends(get_drift_monitor)]


def _window_query(description: str):
    return Query(pattern=WINDOW_PATTERN, description=description, examples=["1h", "24h", "7d"])


def _bounds(window: str) -> tuple[datetime, datetime]:
    try:
        return window_bounds(window)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


def _drift_state(metric_name: str) -> str:
    if not metrics.sample_value("drift_last_run_timestamp_seconds"):
        return "never_run"
    value = int(metrics.sample_value(metric_name))
    return {1: "drift", 0: "no_drift"}.get(value, "not_evaluable")


@router.get("/health", response_model=MonitoringHealth)
def monitoring_health(request: Request, response: Response, settings: Settings):
    """Status of the model, database, reference data and drift runs.

    Returns 503 when the model or database is down so it can serve as a probe.
    """
    model_loaded = getattr(request.app.state, "prediction_service", None) is not None
    database_up = check_database_connection()
    metrics.DATABASE_UP.set(1 if database_up else 0)

    monitor: DriftMonitor | None = getattr(request.app.state, "drift_monitor", None)
    latest = None
    if monitor is not None:
        try:
            report = monitor.store.latest()
        except (OSError, ValueError):
            report = None
        if report is not None:
            latest = LatestDriftRun(
                run_id=report.run_id, status=report.status, completed_at=report.completed_at
            )

    healthy = model_loaded and database_up
    if not healthy:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return MonitoringHealth(
        status="healthy" if healthy else "degraded",
        model=ComponentStatus(status="up" if model_loaded else "down"),
        database=ComponentStatus(status="up" if database_up else "down"),
        reference_data=ComponentStatus(
            status="available" if reference_available(settings) else "unavailable"
        ),
        drift_run_in_progress=bool(monitor and monitor.running),
        latest_drift_run=latest,
    )


@router.get("/metrics", response_model=MetricsSnapshot)
def metrics_snapshot():
    """JSON snapshot of key in-process counters. Prometheus scrapes ``/metrics``."""
    fraud = metrics.sample_value("fraud_predictions_total", {"decision": "FRAUD"})
    legit = metrics.sample_value("fraud_predictions_total", {"decision": "LEGITIMATE"})
    total = fraud + legit
    last_run = metrics.sample_value("drift_last_run_timestamp_seconds")
    db_checked = metrics.REGISTRY.get_sample_value("database_up")
    return MetricsSnapshot(
        http_requests_total=int(metrics.sum_samples("http_requests_total")),
        http_errors_total=int(metrics.sum_samples("http_request_errors_total")),
        predictions_total=int(total),
        fraud_predictions=int(fraud),
        legitimate_predictions=int(legit),
        fraud_detection_rate=round(fraud / total, 6) if total else None,
        batch_requests=int(metrics.sample_value("fraud_batch_predictions_total")),
        transactions_processed=int(metrics.sample_value("fraud_transactions_processed_total")),
        alerts_created=int(metrics.sample_value("fraud_alerts_created_total")),
        database_failures=int(metrics.sum_samples("database_operation_failures_total")),
        database_up=None if db_checked is None else db_checked == 1,
        data_drift_status=_drift_state("data_drift_status"),
        prediction_drift_status=_drift_state("prediction_drift_status"),
        drift_last_run=datetime.fromtimestamp(last_run, UTC) if last_run else None,
    )


@router.get("/predictions/summary", response_model=PredictionSummary)
def prediction_summary(
    db: DbSession,
    window: Annotated[str, _window_query("Look-back window, e.g. 1h, 24h, 7d.")] = "24h",
):
    """Prediction volume, fraud/legitimate mix, probability distribution, models and latency."""
    start, end = _bounds(window)
    return summarize_predictions(db, start, end, label=window)


@router.get(
    "/drift",
    response_model=DriftRunReport,
    responses={404: {"description": "No drift report exists yet (or unknown run_id)."}},
)
def latest_drift_report(
    monitor: Monitor,
    run_id: Annotated[str | None, Query(pattern=RUN_ID_PATTERN)] = None,
):
    """The latest stored drift report, or a specific one by ``run_id``. Never recomputes."""
    report = monitor.store.get(run_id) if run_id else monitor.store.latest()
    if report is None:
        detail = f"Drift run {run_id} not found." if run_id else "No drift report available yet."
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail)
    return report


@router.post(
    "/drift/run",
    response_model=DriftRunAccepted,
    status_code=status.HTTP_202_ACCEPTED,
    responses={409: {"description": "A drift run is already in progress."}},
)
def run_drift(
    background_tasks: BackgroundTasks,
    monitor: Monitor,
    session_factory: Annotated[SessionFactory, Depends(get_session_factory)],
    request_body: Annotated[DriftRunRequest | None, Body()] = None,
):
    """Start feature and prediction drift detection in the background.

    Poll ``GET /monitoring/drift?run_id=...`` for the result.
    """
    overrides = request_body or DriftRunRequest()
    if not monitor.try_start():
        raise HTTPException(status.HTTP_409_CONFLICT, "A drift run is already in progress.")

    run_id = uuid.uuid4().hex
    background_tasks.add_task(
        monitor.run_reserved,
        session_factory,
        run_id=run_id,
        trigger="api",
        data_window=overrides.data_window,
        prediction_window=overrides.prediction_window,
        baseline_window=overrides.baseline_window,
    )
    return DriftRunAccepted(
        run_id=run_id, report_url=f"/api/v1/monitoring/drift?run_id={run_id}"
    )


@router.get("/drift/history", response_model=Page[DriftRunSummary])
def drift_history(monitor: Monitor, page: PageParams):
    """Stored drift runs, newest first."""
    items, total = monitor.store.list(page.skip, page.limit)
    return {"items": items, "total": total, "skip": page.skip, "limit": page.limit}


@router.get("/performance", response_model=PerformanceReport)
def model_performance(
    db: DbSession,
    settings: Settings,
    window: Annotated[str, _window_query("Window of prediction times to evaluate.")] = "30d",
):
    """Live metrics from ground-truth labels (only when enough exist) and holdout results."""
    start, end = _bounds(window)
    return evaluate_performance(db, start, end, settings, label=window)


@router.put(
    "/labels/{prediction_id}",
    response_model=LabelResponse,
    responses={404: {"description": "Prediction not found."}},
)
def record_label(prediction_id: RecordId, label: LabelInput, db: DbSession):
    """Record (or correct) the ground-truth outcome for a prediction."""
    with metrics.track_db_operation("upsert_label"):
        saved = repository.upsert_prediction_label(
            db,
            prediction_id,
            actual_label=label.actual_label,
            label_source=label.label_source,
            labeled_at=label.labeled_at,
        )
    if saved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Prediction {prediction_id} not found.")
    return saved
