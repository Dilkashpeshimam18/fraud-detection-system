"""Regression tests for in-process inference latency (Phase 10 M7).

Before the fix, the latency buffer received one entry per scoring *request*,
so 2 single predictions + 250 rows sent as 3 batch requests reported
``sample_size == 5`` and weighted a 100-row batch average like one single
prediction. ``sample_size`` is documented as per-transaction; it must count
transactions, with batch rows weighted individually.
"""

from datetime import UTC, datetime, timedelta

import pytest
from prometheus_client import REGISTRY

from src.monitoring import metrics
from src.monitoring.prediction_monitoring import _latency_summary
from tests.conftest import make_transaction

EPOCH = datetime(2000, 1, 1, tzinfo=UTC)


def _results(n: int, fraud: int = 0) -> list[dict]:
    return [
        {"prediction": 1 if i < fraud else 0, "fraud_probability": 0.9 if i < fraud else 0.01}
        for i in range(n)
    ]


@pytest.fixture(autouse=True)
def isolated_latency_buffer(monkeypatch):
    """Each test sees an empty buffer; the process-wide one is restored afterwards."""
    monkeypatch.setattr(metrics, "_recent_latencies", type(metrics._recent_latencies)(maxlen=10_000))


def test_batch_rows_count_as_individual_samples():
    metrics.record_predictions(_results(1), 0.010, "single")
    metrics.record_predictions(_results(1), 0.012, "single")
    for rows in (100, 100, 50):  # 250 rows in chunks of 100, as the dashboard sends them
        metrics.record_predictions(_results(rows), 0.001 * rows, "batch")

    summary = _latency_summary(EPOCH)

    assert summary.sample_size == 252
    assert summary.request_count == 5


def test_mean_and_percentiles_are_transaction_weighted():
    # 100 batch rows at 1 ms each, one slow single prediction at 500 ms.
    metrics.record_predictions(_results(100), 0.100, "batch")
    metrics.record_predictions(_results(1), 0.500, "single")

    summary = _latency_summary(EPOCH)

    assert summary.sample_size == 101
    assert summary.mean_ms == pytest.approx((100 * 1 + 500) / 101, abs=1e-3)
    # Request-weighted statistics would put the median at ~250 ms.
    assert summary.p50_ms == pytest.approx(1.0)
    assert summary.p95_ms == pytest.approx(1.0)
    assert summary.p99_ms == pytest.approx(1.0)


def test_single_requests_only_match_plain_statistics():
    for ms in (10, 20, 30, 40):
        metrics.record_predictions(_results(1), ms / 1000, "single")

    summary = _latency_summary(EPOCH)

    assert (summary.sample_size, summary.request_count) == (4, 4)
    assert summary.mean_ms == pytest.approx(25.0)
    assert summary.p50_ms == pytest.approx(20.0)
    assert summary.p99_ms == pytest.approx(40.0)


def test_empty_window_reports_no_values_not_zero():
    summary = _latency_summary(EPOCH)

    assert summary.sample_size == 0
    assert summary.request_count == 0
    assert summary.mean_ms is None and summary.p50_ms is None and summary.p99_ms is None


def test_empty_result_list_records_nothing():
    metrics.record_predictions([], 0.5, "batch")

    assert _latency_summary(EPOCH).sample_size == 0


def test_window_cutoff_excludes_older_requests(monkeypatch):
    now = 1_000_000.0
    monkeypatch.setattr(metrics.time, "time", lambda: now - 7200)
    metrics.record_predictions(_results(10), 0.01, "batch")
    monkeypatch.setattr(metrics.time, "time", lambda: now)
    metrics.record_predictions(_results(3), 0.03, "batch")

    since = datetime.fromtimestamp(now - 3600, tz=UTC)
    summary = _latency_summary(since)

    assert (summary.sample_size, summary.request_count) == (3, 1)


def test_buffer_memory_is_bounded_by_requests_not_rows():
    for _ in range(10_050):
        metrics.record_predictions(_results(2), 0.002, "batch")

    assert len(metrics._recent_latencies) == 10_000
    assert _latency_summary(EPOCH).sample_size == 20_000


def test_api_summary_counts_transactions_and_requests(stub_client):
    before = stub_client.get("/api/v1/monitoring/predictions/summary", params={"window": "1h"})
    stub_client.post(
        "/api/v1/predict/batch",
        json={"transactions": [make_transaction(amount=a) for a in (1, 2, 3)]},
    )
    stub_client.post("/api/v1/predict", json=make_transaction(amount=4))
    after = stub_client.get("/api/v1/monitoring/predictions/summary", params={"window": "1h"})

    assert before.status_code == after.status_code == 200
    lat_before, lat_after = before.json()["latency"], after.json()["latency"]
    assert lat_after["sample_size"] - lat_before["sample_size"] == 4
    assert lat_after["request_count"] - lat_before["request_count"] == 2
    assert lat_after["mean_ms"] is not None


def _label_sets(metric_name: str) -> set[tuple[tuple[str, str], ...]]:
    found = set()
    for metric in REGISTRY.collect():
        for sample in metric.samples:
            if sample.name.startswith(metric_name):
                labels = {k: v for k, v in sample.labels.items() if k != "le"}
                found.add(tuple(sorted(labels.items())))
    return found


def test_prediction_metric_labels_stay_low_cardinality(stub_client):
    stub_client.post("/api/v1/predict", json=make_transaction(amount=7))
    stub_client.post(
        "/api/v1/predict/batch", json={"transactions": [make_transaction(amount=8)] * 2}
    )

    modes = {dict(s).get("mode") for s in _label_sets("fraud_prediction_duration_seconds")}
    assert modes <= {"single", "batch"}
    decisions = {dict(s).get("decision") for s in _label_sets("fraud_predictions_total")}
    assert decisions <= {"FRAUD", "LEGITIMATE"}


def test_http_metrics_use_route_templates_not_ids(stub_client):
    for alert_id in (987_654, 987_655, 987_656):
        stub_client.get(f"/api/v1/alerts/{alert_id}")
    stub_client.get(f"/api/v1/does-not-exist/{datetime.now(UTC).timestamp()}")

    endpoints = {dict(s).get("endpoint") for s in _label_sets("http_requests_total")}
    assert "/api/v1/alerts/{alert_id}" in endpoints
    assert not any(str(i) in (e or "") for e in endpoints for i in (987_654, 987_655, 987_656))
    assert not any("does-not-exist" in (e or "") for e in endpoints)


def test_record_window_is_recent_only():
    metrics.record_predictions(_results(5), 0.005, "batch")

    future = datetime.now(UTC) + timedelta(minutes=5)
    assert _latency_summary(future).sample_size == 0
