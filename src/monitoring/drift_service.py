"""Drift run orchestration and report storage.

A run pulls current data from PostgreSQL, runs feature drift and prediction
drift, saves one JSON report under ``<MONITORING_REPORT_DIR>/drift_reports``,
updates Prometheus gauges and logs a summary. Runs never retrain the model.

Runs are triggered by ``POST /api/v1/monitoring/drift/run`` (background task)
or ``scripts/run_drift_monitoring.py`` (cron / Task Scheduler). One run at a
time per process; dashboards read stored reports instead of recomputing.
"""

import logging
import re
import threading
import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from src.config.monitoring_config import MonitoringSettings
from src.database import repository
from src.monitoring import metrics
from src.monitoring.drift_detector import DriftInputError, DriftThresholds, detect_data_drift
from src.monitoring.prediction_drift import PredictionDriftThresholds, detect_prediction_drift
from src.monitoring.reference_data import (
    ReferenceDataError,
    load_reference_features,
    transactions_to_features,
)
from src.monitoring.reports import (
    DataDriftReport,
    DriftRunReport,
    DriftRunSummary,
    TimeWindow,
)
from src.monitoring.windows import parse_window

logger = logging.getLogger(__name__)

RUN_ID_PATTERN = r"^[0-9a-f]{32}$"

SessionFactory = Callable[[], AbstractContextManager[Session]]


class DriftRunInProgressError(RuntimeError):
    """Raised when a drift run is requested while another is running."""


class DriftReportStore:
    """Drift reports as JSON files named ``<completed_at>_<run_id>.json`` (sortable by time)."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory

    def save(self, report: DriftRunReport) -> Path:
        self.directory.mkdir(parents=True, exist_ok=True)
        stamp = report.completed_at.strftime("%Y%m%dT%H%M%S%fZ")
        path = self.directory / f"{stamp}_{report.run_id}.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(report.model_dump_json(indent=2), encoding="utf-8")
        tmp.replace(path)
        return path

    def _files(self) -> list[Path]:
        if not self.directory.exists():
            return []
        return sorted(self.directory.glob("*_*.json"), reverse=True)

    @staticmethod
    def _read(path: Path) -> DriftRunReport:
        return DriftRunReport.model_validate_json(path.read_text(encoding="utf-8"))

    def latest(self) -> DriftRunReport | None:
        files = self._files()
        return self._read(files[0]) if files else None

    def get(self, run_id: str) -> DriftRunReport | None:
        if not re.fullmatch(RUN_ID_PATTERN, run_id):
            return None
        matches = list(self.directory.glob(f"*_{run_id}.json")) if self.directory.exists() else []
        return self._read(matches[0]) if matches else None

    def list(self, skip: int, limit: int) -> tuple[list[DriftRunSummary], int]:
        files = self._files()
        page = [DriftRunSummary.from_report(self._read(p)) for p in files[skip : skip + limit]]
        return page, len(files)


def publish_drift_metrics(report: DriftRunReport) -> None:
    """Expose a run's outcome as Prometheus gauges (1 drift, 0 none, -1 not evaluable)."""
    metrics.DRIFT_LAST_RUN.set(report.completed_at.timestamp())

    data = report.data_drift
    if data is None or data.dataset_drift is None:
        metrics.DATA_DRIFT_STATUS.set(-1)
    else:
        metrics.DATA_DRIFT_STATUS.set(1 if data.dataset_drift else 0)
    metrics.DATA_DRIFT_SHARE.set(data.drift_share if data and data.drift_share is not None else 0)
    metrics.DATA_DRIFTED_FEATURES.set(data.drifted_features_count if data else 0)

    prediction = report.prediction_drift
    if prediction is None or prediction.drift_detected is None:
        metrics.PREDICTION_DRIFT_STATUS.set(-1)
    else:
        metrics.PREDICTION_DRIFT_STATUS.set(1 if prediction.drift_detected else 0)
    metrics.PREDICTION_DRIFT_PSI.set(
        prediction.probability_psi if prediction and prediction.probability_psi is not None else 0
    )


class DriftMonitor:
    """Runs drift detection and keeps its reports."""

    def __init__(
        self,
        settings: MonitoringSettings,
        reference_loader: Callable[[], pd.DataFrame] | None = None,
    ) -> None:
        self.settings = settings
        self._reference_loader = reference_loader or (lambda: load_reference_features(settings))
        self.store = DriftReportStore(settings.drift_report_dir)
        self._lock = threading.Lock()

    @property
    def running(self) -> bool:
        return self._lock.locked()

    def try_start(self) -> bool:
        """Reserve the single run slot; False if a run is already in progress."""
        return self._lock.acquire(blocking=False)

    def restore_metrics(self) -> None:
        """Re-publish gauges from the latest stored report (e.g. after a restart)."""
        try:
            latest = self.store.latest()
        except (OSError, ValueError):
            logger.warning("Could not read latest drift report")
            return
        if latest is not None:
            publish_drift_metrics(latest)

    def run(self, session_factory: SessionFactory, **kwargs) -> DriftRunReport:
        """Acquire the run slot and run; raises DriftRunInProgressError if busy."""
        if not self.try_start():
            raise DriftRunInProgressError("A drift run is already in progress.")
        return self.run_reserved(session_factory, **kwargs)

    def run_reserved(
        self,
        session_factory: SessionFactory,
        run_id: str | None = None,
        trigger: str = "manual",
        data_window: str | None = None,
        prediction_window: str | None = None,
        baseline_window: str | None = None,
        now: datetime | None = None,
    ) -> DriftRunReport:
        """Run drift detection; the caller must hold the slot from ``try_start``.

        Never raises for data problems: failures are stored as a ``failed``
        report with a generic error message (details go to the log only).
        """
        s = self.settings
        run_id = run_id or uuid.uuid4().hex
        started = datetime.now(UTC)
        now = now or started
        try:
            data_span = parse_window(data_window or s.data_drift_window)
            current_span = parse_window(prediction_window or s.prediction_drift_window)
            baseline_span = parse_window(baseline_window or s.prediction_baseline_window)

            data_tw = TimeWindow(
                label=data_window or s.data_drift_window, start=now - data_span, end=now
            )
            current_tw = TimeWindow(
                label=prediction_window or s.prediction_drift_window,
                start=now - current_span,
                end=now,
            )
            baseline_tw = TimeWindow(
                label=baseline_window or s.prediction_baseline_window,
                start=current_tw.start - baseline_span,
                end=current_tw.start,
            )

            with session_factory() as db:
                payloads = repository.transaction_payloads(
                    db, data_tw.start, data_tw.end, s.max_monitoring_rows
                )
                current_scores = repository.prediction_scores(
                    db, current_tw.start, current_tw.end, s.max_monitoring_rows
                )
                baseline_scores = repository.prediction_scores(
                    db, baseline_tw.start, baseline_tw.end, s.max_monitoring_rows
                )

            data_report = self._data_drift(payloads, data_tw)
            prediction_report = detect_prediction_drift(
                baseline_scores,
                current_scores,
                PredictionDriftThresholds.from_settings(s),
                baseline_window=baseline_tw,
                current_window=current_tw,
            )
            report = DriftRunReport(
                run_id=run_id,
                status="completed",
                trigger=trigger,
                started_at=started,
                completed_at=datetime.now(UTC),
                data_drift=data_report,
                prediction_drift=prediction_report,
            )
        except Exception as exc:
            report = DriftRunReport(
                run_id=run_id,
                status="failed",
                trigger=trigger,
                started_at=started,
                completed_at=datetime.now(UTC),
                error=_public_error(exc),
            )
            logger.error(
                "Drift run failed",
                extra={"run_id": run_id, "error_type": type(exc).__name__},
            )
        finally:
            self._lock.release()

        try:
            self.store.save(report)
        except OSError:
            logger.exception("Could not save drift report", extra={"run_id": run_id})
        publish_drift_metrics(report)
        metrics.DRIFT_RUNS.labels(report.status).inc()
        _log_summary(report)
        return report

    def _data_drift(self, payloads: list[dict], window: TimeWindow) -> DataDriftReport:
        current = transactions_to_features(payloads)
        thresholds = DriftThresholds.from_settings(self.settings)
        if len(current) < thresholds.min_samples:
            # Avoid loading the reference when the result cannot be evaluated anyway.
            return DataDriftReport(
                status="insufficient_data",
                dataset_drift=None,
                window=window,
                reference_rows=None,
                current_rows=len(current),
                evaluated_features=0,
                drifted_features_count=0,
                drift_share=None,
                drifted_features=[],
                method="Not evaluated: insufficient current data.",
                thresholds={
                    "min_samples": thresholds.min_samples,
                    "psi_threshold": thresholds.psi_threshold,
                    "ks_alpha": thresholds.ks_alpha,
                },
                features=[],
                notes=[
                    f"Only {len(current)} stored transactions in the window; "
                    f"at least {thresholds.min_samples} are required."
                ],
            )
        return detect_data_drift(self._reference_loader(), current, thresholds, window=window)


def _public_error(exc: Exception) -> str:
    """A client-safe description of a failed run (no SQL, paths or credentials)."""
    if isinstance(exc, ReferenceDataError):
        return "Reference data is unavailable."
    if isinstance(exc, SQLAlchemyError):
        return "Database error while reading monitoring data."
    if isinstance(exc, (DriftInputError, ValueError)):
        return f"Invalid monitoring input: {exc}"
    return "Unexpected error during drift run."


def _log_summary(report: DriftRunReport) -> None:
    data, prediction = report.data_drift, report.prediction_drift
    logger.info(
        "Drift run finished",
        extra={
            "run_id": report.run_id,
            "status": report.status,
            "trigger": report.trigger,
            "data_drift_status": data.status if data else None,
            "drift_share": data.drift_share if data else None,
            "drifted_features": data.drifted_features if data else None,
            "prediction_drift_status": prediction.status if prediction else None,
            "prediction_psi": prediction.probability_psi if prediction else None,
            "duration_s": round((report.completed_at - report.started_at).total_seconds(), 3),
        },
    )
