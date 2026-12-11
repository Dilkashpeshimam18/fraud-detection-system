"""Prometheus metrics endpoint and instrumentation."""

from src.monitoring.metrics import sample_value
from tests.conftest import FAIL_AMOUNT, FRAUD_AMOUNT, make_transaction


def _requests(endpoint: str, method: str = "GET", status: str = "200") -> float:
    return sample_value(
        "http_requests_total", {"method": method, "endpoint": endpoint, "status_code": status}
    )


def _errors(endpoint: str, method: str, error_class: str) -> float:
    return sample_value(
        "http_request_errors_total",
        {"method": method, "endpoint": endpoint, "error_class": error_class},
    )


def test_metrics_endpoint_exposes_prometheus_text(stub_client):
    response = stub_client.get("/metrics")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    body = response.text
    for name in (
        "http_requests_total",
        "http_request_duration_seconds",
        "fraud_predictions_total",
        "fraud_prediction_probability",
        "fraud_prediction_duration_seconds",
        "database_up",
        "database_operation_failures_total",
        "database_operation_duration_seconds",
        "fraud_transactions_processed_total",
        "fraud_alerts_created_total",
        "fraud_detection_rate",
        "fraud_model_info",
        "data_drift_status",
        "prediction_drift_status",
    ):
        assert name in body
    assert sample_value("database_up") == 1


def test_requests_increment_counters_by_route_template(stub_client):
    before = _requests("/api/v1/health")
    duration_before = sample_value(
        "http_request_duration_seconds_count", {"method": "GET", "endpoint": "/api/v1/health"}
    )

    stub_client.get("/api/v1/health")
    stub_client.get("/api/v1/health")

    assert _requests("/api/v1/health") == before + 2
    assert (
        sample_value(
            "http_request_duration_seconds_count",
            {"method": "GET", "endpoint": "/api/v1/health"},
        )
        == duration_before + 2
    )


def test_ids_and_paths_never_become_labels(stub_client):
    endpoint = "/api/v1/predictions/{prediction_id}"
    before_404 = _requests(endpoint, status="404")
    before_unmatched = _requests("unmatched", status="404")

    response = stub_client.get("/api/v1/predictions/2147483647")
    stub_client.get("/no/such/path/xyz-secret-path")

    assert _requests(endpoint, status="404") == before_404 + 1
    assert _requests("unmatched", status="404") == before_unmatched + 1
    body = stub_client.get("/metrics").text
    assert "2147483647" not in body
    assert "xyz-secret-path" not in body
    assert response.headers["X-Request-ID"] not in body


def test_invalid_requests_increment_error_metrics(stub_client):
    before = _errors("/api/v1/predict", "POST", "4xx")
    before_422 = _requests("/api/v1/predict", "POST", "422")

    stub_client.post("/api/v1/predict", json={"Time": 1})

    assert _errors("/api/v1/predict", "POST", "4xx") == before + 1
    assert _requests("/api/v1/predict", "POST", "422") == before_422 + 1


def test_server_errors_counted_as_5xx(stub_client):
    before = _errors("/api/v1/predict", "POST", "5xx")

    stub_client.post("/api/v1/predict", json=make_transaction(amount=FAIL_AMOUNT))

    assert _errors("/api/v1/predict", "POST", "5xx") == before + 1


def test_prediction_and_business_metrics_update(stub_client):
    names = {
        "fraud": ("fraud_predictions_total", {"decision": "FRAUD"}),
        "legit": ("fraud_predictions_total", {"decision": "LEGITIMATE"}),
        "probabilities": ("fraud_prediction_probability_count", None),
        "high_prob": ("fraud_prediction_probability_bucket", {"le": "0.5"}),
        "batches": ("fraud_batch_predictions_total", None),
        "batch_duration": ("fraud_prediction_duration_seconds_count", {"mode": "batch"}),
        "single_duration": ("fraud_prediction_duration_seconds_count", {"mode": "single"}),
        "processed": ("fraud_transactions_processed_total", None),
        "alerts": ("fraud_alerts_created_total", None),
        "persist": ("database_operation_duration_seconds_count", {"operation": "persist_predictions"}),
    }
    before = {k: sample_value(*v) for k, v in names.items()}

    stub_client.post(
        "/api/v1/predict/batch",
        json={"transactions": [make_transaction(amount=10), make_transaction(amount=FRAUD_AMOUNT)]},
    )
    stub_client.post("/api/v1/predict", json=make_transaction(amount=20))

    delta = {k: sample_value(*v) - before[k] for k, v in names.items()}
    assert delta == {
        "fraud": 1,
        "legit": 2,
        "probabilities": 3,
        "high_prob": 2,  # 0.01 and 0.01 are <= 0.5; 0.9 is not
        "batches": 1,
        "batch_duration": 1,
        "single_duration": 1,
        "processed": 3,
        "alerts": 1,
        "persist": 2,
    }
    rate = sample_value("fraud_detection_rate")
    assert 0 < rate < 1


def test_failed_persistence_counts_db_failure_not_business_metrics(stub_client):
    failures = sample_value("database_operation_failures_total", {"operation": "INSERT"})
    processed = sample_value("fraud_transactions_processed_total")

    stub_client.post(
        "/api/v1/predict/batch",
        json={"transactions": [make_transaction(amount=10), make_transaction(amount=FAIL_AMOUNT)]},
    )

    assert sample_value("database_operation_failures_total", {"operation": "INSERT"}) == failures + 1
    assert sample_value("fraud_transactions_processed_total") == processed


def test_model_info_published(client):
    body = client.get("/metrics").text

    assert 'fraud_model_info{model_name="fraud-detection-random-forest"' in body
    assert sample_value("fraud_model_threshold") == 0.345



def test_drift_status_is_not_evaluable_before_any_run():
    """A fresh process must not report "no drift" (0) before any drift run."""
    import subprocess
    import sys

    code = (
        "from src.monitoring.metrics import REGISTRY;"
        "print(REGISTRY.get_sample_value('data_drift_status'),"
        " REGISTRY.get_sample_value('prediction_drift_status'))"
    )
    result = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, check=True, timeout=120
    )

    assert result.stdout.split() == ["-1.0", "-1.0"]
