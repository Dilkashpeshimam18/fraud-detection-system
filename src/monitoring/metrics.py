"""Prometheus metrics for the API, predictions, database and drift monitoring.

Label values are always drawn from small fixed sets (route templates, HTTP
methods, decisions, SQL verbs), never ids or user input, so series counts stay
bounded and no transaction data is exposed.

Values live in this process. With several uvicorn workers, run Prometheus
client in multiprocess mode or scrape each worker.
"""

import logging
import threading
import time
from collections import deque
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import datetime

from prometheus_client import REGISTRY, Counter, Gauge, Histogram
from sqlalchemy import event
from sqlalchemy.engine import Engine

logger = logging.getLogger(__name__)

# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------

HTTP_REQUESTS = Counter(
    "http_requests_total",
    "HTTP requests by method, route template and status code.",
    ["method", "endpoint", "status_code"],
)
HTTP_REQUEST_DURATION = Histogram(
    "http_request_duration_seconds",
    "HTTP request duration by method and route template.",
    ["method", "endpoint"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)
HTTP_ERRORS = Counter(
    "http_request_errors_total",
    "HTTP responses with status >= 400, by class (4xx/5xx).",
    ["method", "endpoint", "error_class"],
)
HTTP_IN_PROGRESS = Gauge("http_requests_in_progress", "HTTP requests currently being served.")

# --------------------------------------------------------------------------
# Predictions
# --------------------------------------------------------------------------

PREDICTIONS = Counter(
    "fraud_predictions_total", "Transactions scored by the model, by decision.", ["decision"]
)
PREDICTION_PROBABILITY = Histogram(
    "fraud_prediction_probability",
    "Distribution of predicted fraud probabilities.",
    buckets=(0.01, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99, 1.0),
)
PREDICTION_DURATION = Histogram(
    "fraud_prediction_duration_seconds",
    "Model inference time per request (mode=single|batch).",
    ["mode"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30),
)
BATCH_REQUESTS = Counter("fraud_batch_predictions_total", "Batch prediction requests scored.")
BATCH_SIZE = Histogram(
    "fraud_batch_size",
    "Transactions per batch request.",
    buckets=(1, 5, 10, 25, 50, 100, 250, 500, 1000),
)
MODEL_INFO = Gauge(
    "fraud_model_info", "Loaded model (value is always 1).", ["model_name", "model_version"]
)
MODEL_THRESHOLD = Gauge("fraud_model_threshold", "Decision threshold of the loaded model.")

# --------------------------------------------------------------------------
# Database
# --------------------------------------------------------------------------

DATABASE_UP = Gauge("database_up", "1 if the last database health check succeeded, else 0.")
DATABASE_FAILURES = Counter(
    "database_operation_failures_total",
    "Failed database statements by SQL verb (SELECT/INSERT/UPDATE/DELETE/CONNECT/OTHER).",
    ["operation"],
)
DATABASE_OPERATION_DURATION = Histogram(
    "database_operation_duration_seconds",
    "Duration of application persistence operations.",
    ["operation"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5),
)

# --------------------------------------------------------------------------
# Business
# --------------------------------------------------------------------------

TRANSACTIONS_PROCESSED = Counter(
    "fraud_transactions_processed_total", "Transactions scored and persisted."
)
ALERTS_CREATED = Counter("fraud_alerts_created_total", "Fraud alerts created.")
FRAUD_DETECTION_RATE = Gauge(
    "fraud_detection_rate",
    "Share of scored transactions classified FRAUD since this process started.",
)

# --------------------------------------------------------------------------
# Drift monitoring. Status encoding: 1 = drift, 0 = no drift, -1 = not
# evaluable (insufficient data or failed run).
# --------------------------------------------------------------------------

DATA_DRIFT_STATUS = Gauge("data_drift_status", "Feature drift status of the latest run.")
DATA_DRIFT_SHARE = Gauge("data_drift_share", "Share of evaluated features flagged as drifted.")
DATA_DRIFTED_FEATURES = Gauge("data_drifted_features", "Number of features flagged as drifted.")
PREDICTION_DRIFT_STATUS = Gauge(
    "prediction_drift_status", "Prediction drift status of the latest run."
)
PREDICTION_DRIFT_PSI = Gauge(
    "prediction_drift_probability_psi", "PSI of fraud probabilities, current vs baseline."
)
DRIFT_LAST_RUN = Gauge(
    "drift_last_run_timestamp_seconds", "Unix time when the latest drift run completed."
)
DRIFT_RUNS = Counter("drift_runs_total", "Drift monitoring runs by outcome.", ["outcome"])

# A gauge starts at 0, which would read as "no drift" before any run happened.
DATA_DRIFT_STATUS.set(-1)
PREDICTION_DRIFT_STATUS.set(-1)

_SQL_VERBS = {"SELECT", "INSERT", "UPDATE", "DELETE"}
_KNOWN_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}

_rate_lock = threading.Lock()
_scored = {"total": 0, "fraud": 0}

# Recent scoring requests: (unix_time, per-transaction seconds, transactions).
# One entry per request, weighted by its transaction count when summarised, so
# a 100-row batch counts as 100 transactions (each at the batch's amortised
# per-row time) rather than as one sample. Bounded so memory stays constant.
_recent_latencies: deque[tuple[float, float, int]] = deque(maxlen=10_000)


def normalise_method(method: str) -> str:
    """Map an HTTP method to a bounded label value."""
    method = method.upper()
    return method if method in _KNOWN_METHODS else "OTHER"


def record_http_request(method: str, endpoint: str, status_code: int, duration: float) -> None:
    """Record one finished HTTP request."""
    method = normalise_method(method)
    HTTP_REQUESTS.labels(method, endpoint, str(status_code)).inc()
    HTTP_REQUEST_DURATION.labels(method, endpoint).observe(duration)
    if status_code >= 400:
        HTTP_ERRORS.labels(method, endpoint, f"{status_code // 100}xx").inc()


def record_predictions(results: Sequence[dict], duration: float, mode: str) -> None:
    """Record model outputs and inference time for one request."""
    fraud = 0
    for result in results:
        is_fraud = int(result["prediction"]) == 1
        fraud += is_fraud
        PREDICTIONS.labels("FRAUD" if is_fraud else "LEGITIMATE").inc()
        PREDICTION_PROBABILITY.observe(float(result["fraud_probability"]))

    PREDICTION_DURATION.labels(mode).observe(duration)
    if mode == "batch":
        BATCH_REQUESTS.inc()
        BATCH_SIZE.observe(len(results))

    if results:
        _recent_latencies.append((time.time(), duration / len(results), len(results)))

    with _rate_lock:
        _scored["total"] += len(results)
        _scored["fraud"] += fraud
        if _scored["total"]:
            FRAUD_DETECTION_RATE.set(_scored["fraud"] / _scored["total"])


def record_persisted(saved: Sequence[dict]) -> None:
    """Record business counters once predictions are committed."""
    TRANSACTIONS_PROCESSED.inc(len(saved))
    ALERTS_CREATED.inc(sum(1 for item in saved if item["fraud_alert_created"]))


@contextmanager
def track_db_operation(operation: str) -> Iterator[None]:
    """Time an application-level persistence operation (fixed operation names only)."""
    start = time.perf_counter()
    try:
        yield
    finally:
        DATABASE_OPERATION_DURATION.labels(operation).observe(time.perf_counter() - start)


def recent_latencies(since: datetime) -> list[tuple[float, int]]:
    """Scoring requests recorded since ``since``: (per-transaction seconds, transactions)."""
    cutoff = since.timestamp()
    return [(seconds, count) for ts, seconds, count in list(_recent_latencies) if ts >= cutoff]


def set_model_info(model_name: str, model_version: str, threshold: float) -> None:
    """Publish which model is serving and its decision threshold."""
    MODEL_INFO.clear()
    MODEL_INFO.labels(model_name, model_version).set(1)
    MODEL_THRESHOLD.set(threshold)


def instrument_engine(engine: Engine) -> None:
    """Count and log failed statements on ``engine`` without logging SQL or parameters."""
    if event.contains(engine, "handle_error", _on_database_error):
        return
    event.listen(engine, "handle_error", _on_database_error)


def _on_database_error(context) -> None:
    statement = (context.statement or "").lstrip()
    verb = statement.split(None, 1)[0].upper() if statement else ""
    if not statement:
        operation = "CONNECT"
    else:
        operation = verb if verb in _SQL_VERBS else "OTHER"
    DATABASE_FAILURES.labels(operation).inc()
    logger.error(
        "Database operation failed",
        extra={
            "operation": operation,
            "error_type": type(context.original_exception).__name__,
        },
    )


def sample_value(name: str, labels: dict[str, str] | None = None) -> float:
    """Current value of a metric sample (0.0 if it has not been recorded yet)."""
    return REGISTRY.get_sample_value(name, labels or {}) or 0.0


def sum_samples(name: str, **label_filter: str) -> float:
    """Sum every sample of ``name`` whose labels match ``label_filter``."""
    total = 0.0
    for metric in REGISTRY.collect():
        for sample in metric.samples:
            if sample.name == name and all(
                sample.labels.get(k) == v for k, v in label_filter.items()
            ):
                total += sample.value
    return total
