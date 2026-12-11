"""Monitoring endpoints and end-to-end drift runs (rolled-back DB, temp report dirs)."""

from contextlib import nullcontext
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import numpy as np
import pandas as pd
import pytest
from sqlalchemy.exc import OperationalError

from src.api.main import app
from src.api.monitoring_routes import get_drift_monitor, get_session_factory
from src.config.monitoring_config import get_monitoring_settings
from src.monitoring.drift_service import DriftMonitor, DriftRunInProgressError
from src.monitoring.metrics import sample_value
from src.monitoring.reference_data import MONITORED_FEATURES, ReferenceDataError
from tests.conftest import FRAUD_AMOUNT, make_transaction, seed_prediction

NOW = datetime(2001, 3, 11, tzinfo=UTC)


def reference_frame(seed: int = 1, n: int = 3000) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    df = pd.DataFrame(rng.normal(0, 1, (n, 28)), columns=[f"V{i}" for i in range(1, 29)])
    df["Time_Hours"] = rng.uniform(0, 48, n)
    df["Log_Amount"] = np.log1p(rng.uniform(1, 200, n))
    return df[MONITORED_FEATURES]


def payloads(n: int, seed: int, shift: float = 0.0) -> list[dict]:
    """Raw transactions whose derived features follow ``reference_frame`` (+ shift on V's)."""
    rng = np.random.default_rng(seed)
    v = rng.normal(shift, 1, (n, 28))
    times = rng.uniform(0, 48, n) * 3600
    amounts = rng.uniform(1, 200, n)
    return [
        {"Time": float(times[i]), "Amount": float(amounts[i]), **{f"V{j + 1}": float(v[i, j]) for j in range(28)}}
        for i in range(n)
    ]


@pytest.fixture
def monitor(tmp_path) -> DriftMonitor:
    settings = replace(get_monitoring_settings(), report_dir=tmp_path, drift_min_samples=100)
    return DriftMonitor(settings, reference_loader=reference_frame)


@pytest.fixture
def monitoring_client(stub_client, db_session, monitor):
    """Client whose drift runs use the temp monitor and the rolled-back session."""
    app.dependency_overrides[get_drift_monitor] = lambda: monitor
    app.dependency_overrides[get_session_factory] = lambda: (lambda: nullcontext(db_session))
    return stub_client


def seed_window(db, start: datetime, n: int, seed: int, shift: float = 0.0, fraud_rate: float = 0.02):
    rng = np.random.default_rng(seed + 100)
    for i, payload in enumerate(payloads(n, seed, shift)):
        is_fraud = rng.random() < fraud_rate
        probability = float(rng.uniform(0.6, 1)) if is_fraud else float(rng.uniform(0, 0.05))
        seed_prediction(db, start + timedelta(minutes=i), probability, payload=payload)


# ----------------------------- drift service ---------------------------------


def test_drift_run_without_drift(db_session, monitor):
    seed_window(db_session, NOW - timedelta(days=3), 200, seed=2)  # baseline
    seed_window(db_session, NOW - timedelta(hours=12), 200, seed=3)  # current

    report = monitor.run(lambda: nullcontext(db_session), now=NOW)

    assert report.status == "completed"
    assert report.data_drift.status == "no_drift"
    assert report.data_drift.current_rows == 400
    assert report.prediction_drift.status == "stable"
    assert report.prediction_drift.current_count == 200
    assert report.prediction_drift.baseline_count == 200
    assert monitor.store.latest().run_id == report.run_id
    assert sample_value("data_drift_status") == 0
    assert sample_value("prediction_drift_status") == 0


def test_drift_run_with_feature_and_prediction_drift(db_session, monitor):
    seed_window(db_session, NOW - timedelta(days=3), 200, seed=2, fraud_rate=0.02)
    seed_window(db_session, NOW - timedelta(hours=12), 300, seed=3, shift=2.0, fraud_rate=0.3)

    report = monitor.run(lambda: nullcontext(db_session), now=NOW, data_window="1d")

    assert report.data_drift.status == "drift_detected"
    assert {f"V{i}" for i in range(1, 29)} <= set(report.data_drift.drifted_features)
    assert report.prediction_drift.status == "drift_detected"
    assert sample_value("data_drift_status") == 1
    assert sample_value("data_drifted_features") >= 28
    assert sample_value("prediction_drift_status") == 1


def test_drift_run_with_insufficient_data(db_session, monitor):
    seed_window(db_session, NOW - timedelta(hours=1), 10, seed=4)

    report = monitor.run(lambda: nullcontext(db_session), now=NOW)

    assert report.status == "completed"
    assert report.data_drift.status == "insufficient_data"
    assert report.prediction_drift.status == "insufficient_data"
    assert sample_value("data_drift_status") == -1


def test_failed_run_is_recorded_without_internal_details(db_session, tmp_path):
    def broken_loader():
        raise ReferenceDataError("C:/secret/path/creditcard.csv missing")

    settings = replace(get_monitoring_settings(), report_dir=tmp_path, drift_min_samples=5)
    monitor = DriftMonitor(settings, reference_loader=broken_loader)
    seed_window(db_session, NOW - timedelta(hours=1), 10, seed=5)

    report = monitor.run(lambda: nullcontext(db_session), now=NOW)

    assert report.status == "failed"
    assert report.error == "Reference data is unavailable."
    assert monitor.store.latest().status == "failed"
    assert not monitor.running  # slot released


def test_only_one_run_at_a_time(monitor, db_session):
    assert monitor.try_start()
    try:
        with pytest.raises(DriftRunInProgressError):
            monitor.run(lambda: nullcontext(db_session), now=NOW)
    finally:
        monitor._lock.release()


# ------------------------------- endpoints -----------------------------------


def test_monitoring_health(monitoring_client):
    response = monitoring_client.get("/api/v1/monitoring/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "healthy"
    assert body["model"]["status"] == "up"
    assert body["database"]["status"] == "up"
    assert body["reference_data"]["status"] in {"available", "unavailable"}
    assert body["drift_run_in_progress"] is False


def test_monitoring_health_degraded_without_model(monitoring_client):
    service = app.state.prediction_service
    app.state.prediction_service = None
    try:
        response = monitoring_client.get("/api/v1/monitoring/health")
    finally:
        app.state.prediction_service = service

    assert response.status_code == 503
    assert response.json()["status"] == "degraded"
    assert response.json()["model"]["status"] == "down"


def test_metrics_snapshot(monitoring_client):
    before = monitoring_client.get("/api/v1/monitoring/metrics").json()
    monitoring_client.post(
        "/api/v1/predict/batch",
        json={"transactions": [make_transaction(amount=10), make_transaction(amount=FRAUD_AMOUNT)]},
    )

    after = monitoring_client.get("/api/v1/monitoring/metrics").json()

    assert after["predictions_total"] == before["predictions_total"] + 2
    assert after["fraud_predictions"] == before["fraud_predictions"] + 1
    assert after["alerts_created"] == before["alerts_created"] + 1
    assert after["http_requests_total"] > before["http_requests_total"]
    assert 0 <= after["fraud_detection_rate"] <= 1


def test_prediction_summary_endpoint(monitoring_client):
    before = monitoring_client.get("/api/v1/monitoring/predictions/summary", params={"window": "1h"})
    monitoring_client.post(
        "/api/v1/predict/batch",
        json={"transactions": [make_transaction(amount=10), make_transaction(amount=FRAUD_AMOUNT)]},
    )

    after = monitoring_client.get("/api/v1/monitoring/predictions/summary", params={"window": "1h"})

    assert before.status_code == after.status_code == 200
    a, b = after.json(), before.json()
    assert a["window"]["label"] == "1h"
    assert a["total_predictions"] == b["total_predictions"] + 2
    assert a["fraud_count"] == b["fraud_count"] + 1
    assert a["timeline_unit"] == "hour"
    assert a["latency"]["sample_size"] >= 1
    assert any(m["model_name"] == "stub-model" for m in a["models"])


@pytest.mark.parametrize("window", ["24x", "0h", "999d", "1w", ""])
def test_invalid_window_returns_422(monitoring_client, window):
    for path in ("/api/v1/monitoring/predictions/summary", "/api/v1/monitoring/performance"):
        assert monitoring_client.get(path, params={"window": window}).status_code == 422


def test_drift_report_404_before_any_run(monitoring_client):
    response = monitoring_client.get("/api/v1/monitoring/drift")

    assert response.status_code == 404
    assert response.json()["detail"] == "No drift report available yet."


def test_drift_run_endpoint_and_history(monitoring_client, db_session):
    seed_window(db_session, datetime.now(UTC) - timedelta(hours=2), 120, seed=6)

    accepted = monitoring_client.post("/api/v1/monitoring/drift/run", json={"data_window": "3h"})

    assert accepted.status_code == 202
    run_id = accepted.json()["run_id"]
    assert accepted.json()["report_url"].endswith(run_id)

    by_id = monitoring_client.get("/api/v1/monitoring/drift", params={"run_id": run_id})
    latest = monitoring_client.get("/api/v1/monitoring/drift")
    assert by_id.status_code == latest.status_code == 200
    report = by_id.json()
    assert report["status"] == "completed"
    assert report["trigger"] == "api"
    assert report["data_drift"]["window"]["label"] == "3h"
    assert report["data_drift"]["current_rows"] >= 120
    assert latest.json()["run_id"] == run_id

    monitoring_client.post("/api/v1/monitoring/drift/run")
    history = monitoring_client.get("/api/v1/monitoring/drift/history", params={"limit": 1}).json()
    assert history["total"] == 2
    assert len(history["items"]) == 1
    assert history["items"][0]["run_id"] != run_id  # newest first
    second_page = monitoring_client.get(
        "/api/v1/monitoring/drift/history", params={"skip": 1, "limit": 1}
    ).json()
    assert second_page["items"][0]["run_id"] == run_id


def test_drift_run_conflict_when_running(monitoring_client, monitor):
    assert monitor.try_start()
    try:
        response = monitoring_client.post("/api/v1/monitoring/drift/run")
    finally:
        monitor._lock.release()

    assert response.status_code == 409


@pytest.mark.parametrize(
    "body",
    [{"data_window": "2w"}, {"baseline_window": "0d"}, {"unexpected": "x"}, {"data_window": 7}],
)
def test_drift_run_invalid_body_returns_422(monitoring_client, body):
    assert monitoring_client.post("/api/v1/monitoring/drift/run", json=body).status_code == 422


@pytest.mark.parametrize("run_id", ["../../etc/passwd", "abc", "Z" * 32])
def test_drift_report_rejects_bad_run_ids(monitoring_client, run_id):
    assert monitoring_client.get("/api/v1/monitoring/drift", params={"run_id": run_id}).status_code == 422


def test_unknown_run_id_returns_404(monitoring_client):
    response = monitoring_client.get("/api/v1/monitoring/drift", params={"run_id": "0" * 32})

    assert response.status_code == 404


def test_drift_history_pagination_validated(monitoring_client):
    assert monitoring_client.get("/api/v1/monitoring/drift/history", params={"limit": 0}).status_code == 422


def test_performance_endpoint_and_labels(monitoring_client):
    predicted = monitoring_client.post("/api/v1/predict", json=make_transaction(amount=FRAUD_AMOUNT)).json()
    prediction_id = predicted["prediction_id"]

    labelled = monitoring_client.put(
        f"/api/v1/monitoring/labels/{prediction_id}",
        json={"actual_label": 1, "label_source": "chargeback"},
    )
    corrected = monitoring_client.put(
        f"/api/v1/monitoring/labels/{prediction_id}",
        json={"actual_label": 0, "label_source": "analyst_review", "labeled_at": "2026-01-01T00:00:00Z"},
    )

    assert labelled.status_code == 200
    assert labelled.json()["actual_label"] == 1
    assert corrected.status_code == 200
    assert corrected.json()["actual_label"] == 0
    assert corrected.json()["label_source"] == "analyst_review"

    performance = monitoring_client.get("/api/v1/monitoring/performance", params={"window": "1h"})
    assert performance.status_code == 200
    body = performance.json()
    assert body["labeled_predictions"] >= 1
    assert body["status"] in {"insufficient_labels", "available"}
    assert body["historical_holdout"]["metrics"]["threshold"] == 0.345


def test_label_for_missing_prediction_returns_404(monitoring_client):
    response = monitoring_client.put(
        "/api/v1/monitoring/labels/2147483647", json={"actual_label": 1, "label_source": "chargeback"}
    )

    assert response.status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"actual_label": 2, "label_source": "chargeback"},
        {"actual_label": 1, "label_source": "Charge Back!"},
        {"actual_label": 1},
        {"actual_label": 1, "label_source": "x", "labeled_at": "2999-01-01T00:00:00Z"},
        {"actual_label": 1, "label_source": "x", "labeled_at": "2020-01-01T00:00:00"},
        {"actual_label": 1, "label_source": "x", "extra": True},
    ],
)
def test_invalid_label_returns_422(monitoring_client, body):
    assert monitoring_client.put("/api/v1/monitoring/labels/1", json=body).status_code == 422


def test_database_errors_are_not_exposed(monitoring_client, monkeypatch):
    from src.database import repository

    def fail(*args, **kwargs):
        raise OperationalError(
            "SELECT secret FROM predictions", {}, Exception("password=hunter2 host=db")
        )

    monkeypatch.setattr(repository, "prediction_window_stats", fail)

    response = monitoring_client.get("/api/v1/monitoring/predictions/summary")

    assert response.status_code == 503
    assert response.json() == {"detail": "Database is unavailable."}
    assert "hunter2" not in response.text and "SELECT" not in response.text
