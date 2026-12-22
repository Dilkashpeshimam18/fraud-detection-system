"""Containerised integration tests against a running Docker Compose stack.

They WRITE predictions, alerts and labels, so point them only at a disposable
stack (see README, "Containerised integration tests"), never at the
development database:

    INTEGRATION_BASE_URL=http://127.0.0.1:18080 \
    INTEGRATION_STATE_FILE=.integration_state.json \
    pytest tests/integration -v

Behind the production proxy (docker-compose.prod.yml) also set
INTEGRATION_API_KEY (sent as X-API-Key), INTEGRATION_TLS_VERIFY=0 for the
local Caddy certificate, and INTEGRATION_PROMETHEUS_URL: /metrics is blocked
at the proxy, so model metrics are read from Prometheus instead.

The first run records created ids in INTEGRATION_STATE_FILE. After restarting
or recreating the containers, run ``pytest tests/integration -k restart`` to
check the same records, registry and drift reports survived.

Transactions are real rows from data/raw/creditcard.csv (skipped if absent).
"""

import json
import os
import time
from pathlib import Path

import pytest

httpx = pytest.importorskip("httpx")

BASE_URL = os.getenv("INTEGRATION_BASE_URL")
API_KEY = os.getenv("INTEGRATION_API_KEY")
TLS_VERIFY = os.getenv("INTEGRATION_TLS_VERIFY", "1") != "0"
PROMETHEUS_URL = os.getenv("INTEGRATION_PROMETHEUS_URL")
BEHIND_PROXY = bool(API_KEY)
STATE_FILE = Path(os.getenv("INTEGRATION_STATE_FILE", ".integration_state.json"))
DATASET = Path(__file__).resolve().parents[2] / "data" / "raw" / "creditcard.csv"

pytestmark = [
    pytest.mark.skipif(not BASE_URL, reason="INTEGRATION_BASE_URL not set (no stack to test)"),
    pytest.mark.skipif(not DATASET.exists(), reason="data/raw/creditcard.csv not available"),
]


@pytest.fixture(scope="module")
def api():
    headers = {"X-API-Key": API_KEY} if API_KEY else {}
    with httpx.Client(base_url=BASE_URL, timeout=60, headers=headers, verify=TLS_VERIFY) as client:
        yield client


def _prometheus(query: str) -> list[dict]:
    response = httpx.get(f"{PROMETHEUS_URL}/api/v1/query", params={"query": query}, timeout=30)
    response.raise_for_status()
    return response.json()["data"]["result"]


def _metrics_text(api) -> str:
    if BEHIND_PROXY:
        pytest.skip(
            "/metrics is blocked at the proxy; covered by test_proxy_* and Prometheus tests"
        )
    return api.get("/metrics").text


@pytest.fixture(scope="module")
def rows() -> dict[str, list[dict]]:
    """Real transactions: fraud rows the champion flags, and legitimate rows."""
    import pandas as pd

    data = pd.read_csv(DATASET, nrows=60_000)
    to_payload = lambda df: [r.drop("Class").to_dict() for _, r in df.iterrows()]  # noqa: E731
    return {
        "fraud": to_payload(data[data.Class == 1].head(5)),
        "legit": to_payload(data[data.Class == 0].head(150)),
    }


@pytest.fixture(scope="module")
def state() -> dict:
    return {}


def _save(state: dict) -> None:
    STATE_FILE.write_text(json.dumps(state, indent=2))


def test_health_reports_loaded_model(api):
    body = api.get("/api/v1/health").json()

    assert body == {"status": "healthy", "model_loaded": True}
    monitoring = api.get("/api/v1/monitoring/health")
    assert monitoring.status_code == 200
    assert monitoring.json()["database"]["status"] == "up"
    assert monitoring.json()["reference_data"]["status"] == "available"


def test_docs_and_openapi(api):
    assert api.get("/docs").status_code == 200
    paths = api.get("/openapi.json").json()["paths"]
    assert "/api/v1/predict" in paths and "/api/v1/monitoring/drift/run" in paths


def test_registered_champion_is_served(api):
    if BEHIND_PROXY:
        if not PROMETHEUS_URL:
            pytest.fail(
                "behind the proxy, set INTEGRATION_PROMETHEUS_URL to verify the served model"
            )
        info = _prometheus('fraud_model_info{job="fraud-api"} == 1')
        assert {r["metric"]["model_version"] for r in info} == {"1"}
        assert info[0]["metric"]["model_name"] == "fraud-detection-random-forest"
        assert float(_prometheus("fraud_model_threshold")[0]["value"][1]) == 0.345
        return
    metrics = api.get("/metrics").text

    assert (
        'fraud_model_info{model_name="fraud-detection-random-forest",model_version="1"} 1.0'
        in metrics
    )
    assert "fraud_model_threshold 0.345" in metrics


@pytest.mark.skipif(not PROMETHEUS_URL, reason="INTEGRATION_PROMETHEUS_URL not set")
def test_prometheus_scrapes_api_container():
    targets = httpx.get(f"{PROMETHEUS_URL}/api/v1/targets", timeout=30).json()["data"][
        "activeTargets"
    ]
    api_targets = [t for t in targets if t["scrapeUrl"] == "http://api:8000/metrics"]

    assert api_targets and api_targets[0]["health"] == "up", api_targets
    assert _prometheus('database_up{deployment="compose"}')[0]["value"][1] == "1"


@pytest.mark.skipif(not BEHIND_PROXY, reason="not running behind the production proxy")
def test_proxy_requires_api_key_and_blocks_metrics():
    with httpx.Client(base_url=BASE_URL, timeout=30, verify=TLS_VERIFY) as anonymous:
        assert anonymous.get("/api/v1/health").status_code == 200
        assert anonymous.get("/api/v1/predictions").status_code == 401
        assert anonymous.get("/api/v1/model").status_code == 401
        assert anonymous.post("/api/v1/predict", json={}).status_code == 401
        assert anonymous.get("/docs", headers={"X-API-Key": "wrong"}).status_code == 401
        assert anonymous.get("/metrics", headers={"X-API-Key": API_KEY}).status_code == 404
        headers = anonymous.get("/api/v1/health").headers
    assert headers["strict-transport-security"].startswith("max-age=")
    assert headers["x-content-type-options"] == "nosniff"
    assert "server" not in headers


def test_single_prediction_persists(api, rows, state):
    response = api.post("/api/v1/predict", json=rows["legit"][0])

    assert response.status_code == 200
    result = response.json()
    assert result["decision"] == "LEGITIMATE"
    assert result["threshold"] == 0.345
    stored = api.get(f"/api/v1/predictions/{result['prediction_id']}").json()
    assert stored["model_version"] == "1"
    assert stored["transaction"]["amount"] == rows["legit"][0]["Amount"]
    state["legit_prediction_id"] = result["prediction_id"]
    _save(state)


def test_fraud_prediction_creates_alert(api, rows, state):
    result = api.post("/api/v1/predict", json=rows["fraud"][0]).json()

    assert result["decision"] == "FRAUD"
    assert result["fraud_probability"] >= 0.345
    assert result["fraud_alert_created"] is True
    record = api.get(f"/api/v1/predictions/{result['prediction_id']}").json()
    assert record["alert"]["status"] == "OPEN"
    state["fraud_prediction_id"] = result["prediction_id"]
    state["alert_id"] = record["alert"]["id"]
    _save(state)


def test_batch_prediction_persists_atomically(api, rows, state):
    batch = rows["legit"][1:4] + rows["fraud"][1:3]

    response = api.post("/api/v1/predict/batch", json={"transactions": batch})

    assert response.status_code == 200
    body = response.json()
    assert body["total_transactions"] == 5
    assert body["fraud_count"] == 2
    assert [p["fraud_alert_created"] for p in body["predictions"]] == [
        False,
        False,
        False,
        True,
        True,
    ]
    for p in body["predictions"]:
        assert api.get(f"/api/v1/transactions/{p['transaction_id']}").status_code == 200
    state["batch_transaction_ids"] = [p["transaction_id"] for p in body["predictions"]]
    _save(state)


def test_history_and_alert_management(api, state):
    alerts = api.get("/api/v1/alerts", params={"status": "OPEN", "limit": 100}).json()
    assert state["alert_id"] in {a["id"] for a in alerts["items"]}

    updated = api.patch(f"/api/v1/alerts/{state['alert_id']}", json={"status": "UNDER_REVIEW"})
    assert updated.status_code == 200
    assert updated.json()["status"] == "UNDER_REVIEW"

    fraud_history = api.get("/api/v1/predictions", params={"decision": "FRAUD"}).json()
    assert fraud_history["total"] >= 3


def test_monitoring_summary_and_metrics(api):
    summary = api.get("/api/v1/monitoring/predictions/summary", params={"window": "1h"}).json()
    assert summary["total_predictions"] >= 7
    assert summary["fraud_count"] >= 3
    assert summary["models"][0]["model_version"] == "1"

    snapshot = api.get("/api/v1/monitoring/metrics").json()
    assert snapshot["predictions_total"] >= 7
    assert snapshot["database_up"] in (True, None)


def test_labels_and_performance(api, state):
    response = api.put(
        f"/api/v1/monitoring/labels/{state['fraud_prediction_id']}",
        json={"actual_label": 1, "label_source": "integration_test"},
    )
    assert response.status_code == 200

    performance = api.get("/api/v1/monitoring/performance", params={"window": "1h"}).json()
    assert performance["labeled_predictions"] >= 1
    assert performance["historical_holdout"]["metrics"]["threshold"] == 0.345


def test_drift_report_generation(api, rows, state):
    # Enough real transactions in the window for feature drift to be evaluated.
    api.post("/api/v1/predict/batch", json={"transactions": rows["legit"][4:124]})

    accepted = api.post("/api/v1/monitoring/drift/run", json={"data_window": "1h"})
    assert accepted.status_code == 202
    run_id = accepted.json()["run_id"]

    report = None
    for _ in range(60):
        response = api.get("/api/v1/monitoring/drift", params={"run_id": run_id})
        if response.status_code == 200:
            report = response.json()
            break
        time.sleep(2)
    assert report is not None, "drift report was not produced"
    assert report["status"] == "completed"
    assert report["data_drift"]["status"] in {"drift_detected", "no_drift"}
    assert report["data_drift"]["reference_rows"] == 50_000
    assert report["data_drift"]["current_rows"] >= 100
    state["drift_run_id"] = run_id
    _save(state)


def test_metrics_use_route_templates_not_ids(api, state):
    """Endpoint labels must be templates; concrete ids would explode cardinality."""
    import re

    # Read-only requests for ids that do not exist (404), so the templates are present
    # even when this test runs alone against a freshly started API.
    assert api.get("/api/v1/transactions/2147483647").status_code == 404
    assert api.get("/api/v1/alerts/2147483646").status_code == 404
    metrics = _metrics_text(api)
    endpoints = set(re.findall(r'endpoint="([^"]*)"', metrics))

    assert "/api/v1/transactions/{transaction_id}" in endpoints
    assert "/api/v1/alerts/{alert_id}" in endpoints
    assert not [e for e in endpoints if re.search(r"/\d+(/|$)", e)], endpoints


# --------------------------------------------------------------------------
# Run after `docker compose restart` / `up --force-recreate` (see module docs).
# --------------------------------------------------------------------------


@pytest.mark.skipif(not STATE_FILE.exists(), reason="no state from a previous run")
def test_restart_preserves_data_registry_and_reports(api):
    saved = json.loads(STATE_FILE.read_text())

    assert api.get("/api/v1/health").json()["model_loaded"] is True
    legit = api.get(f"/api/v1/predictions/{saved['legit_prediction_id']}")
    fraud = api.get(f"/api/v1/predictions/{saved['fraud_prediction_id']}")
    assert legit.status_code == fraud.status_code == 200
    assert fraud.json()["alert"]["id"] == saved["alert_id"]
    for transaction_id in saved["batch_transaction_ids"]:
        assert api.get(f"/api/v1/transactions/{transaction_id}").status_code == 200
    assert api.get(f"/api/v1/alerts/{saved['alert_id']}").json()["status"] == "UNDER_REVIEW"
    if "drift_run_id" in saved:
        drift = api.get("/api/v1/monitoring/drift", params={"run_id": saved["drift_run_id"]})
        assert drift.status_code == 200
