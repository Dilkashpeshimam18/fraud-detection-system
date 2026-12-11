"""Structured logging and request-id middleware."""

import io
import json
import logging
import re

import pytest

from src.monitoring.logging_config import (
    JsonFormatter,
    RequestContextFilter,
    TextFormatter,
    redact,
    redact_text,
    setup_logging,
)
from tests.conftest import FRAUD_AMOUNT, make_transaction

HEX32 = re.compile(r"^[0-9a-f]{32}$")


@pytest.fixture
def captured_logs():
    """Capture every log record as a JSON line, with request context attached."""
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonFormatter())
    handler.addFilter(RequestContextFilter())
    root = logging.getLogger()
    root.addHandler(handler)
    try:
        yield lambda: [json.loads(line) for line in stream.getvalue().splitlines() if line]
    finally:
        root.removeHandler(handler)


def test_setup_logging_creates_console_and_rotating_file(tmp_path):
    root = logging.getLogger()
    before = list(root.handlers)
    try:
        setup_logging(level="INFO", log_dir=tmp_path)
        setup_logging(level="INFO", log_dir=tmp_path)  # idempotent

        ours = [h for h in root.handlers if getattr(h, "_fraud_monitoring_handler", False)]
        assert len(ours) == 2
        assert any(isinstance(h, logging.handlers.RotatingFileHandler) for h in ours)

        logging.getLogger("tests.logging").info("hello", extra={"answer": 42})
        for handler in ours:
            handler.flush()
        line = (tmp_path / "fraud_api.log").read_text().strip().splitlines()[-1]
        entry = json.loads(line)
        assert entry["message"] == "hello"
        assert entry["answer"] == 42
    finally:
        # Restore the session's configuration for the remaining tests.
        for handler in list(root.handlers):
            if handler not in before:
                root.removeHandler(handler)
                handler.close()
        setup_logging()


def test_json_log_has_consistent_fields():
    record = logging.LogRecord("src.x", logging.WARNING, __file__, 1, "msg %s", ("a",), None)
    RequestContextFilter().filter(record)

    entry = json.loads(JsonFormatter().format(record))

    assert set(entry) >= {
        "timestamp",
        "level",
        "logger",
        "module",
        "message",
        "request_id",
        "correlation_id",
    }
    assert entry["level"] == "WARNING"
    assert entry["message"] == "msg a"
    assert entry["request_id"] == "-"  # outside a request


def test_text_formatter_includes_ids():
    record = logging.LogRecord("src.x", logging.INFO, __file__, 1, "hi", None, None)
    RequestContextFilter().filter(record)

    assert "request_id=-" in TextFormatter().format(record)


def test_credentials_and_sensitive_fields_are_redacted():
    url = "postgresql+psycopg2://fraud_user:s3cr3t-pw@localhost:5433/fraud_detection"
    assert "s3cr3t-pw" not in redact_text(f"cannot connect to {url}")
    assert "fraud_user:***@" in redact_text(url)

    masked = redact(
        {
            "password": "x",
            "api_key": "y",
            "Authorization": "Bearer z",
            "transaction_data": {"V1": 1.0},
            "count": 3,
        }
    )
    assert masked == {
        "password": "***",
        "api_key": "***",
        "Authorization": "***",
        "transaction_data": "***",
        "count": 3,
    }


def test_formatter_redacts_message_extras_and_tracebacks():
    try:
        raise RuntimeError("failed: postgresql://u:topsecret@db:5432/x")
    except RuntimeError:
        import sys

        record = logging.LogRecord(
            "src.x",
            logging.ERROR,
            __file__,
            1,
            "dsn postgresql://u:topsecret@db/x",
            None,
            sys.exc_info(),
        )
    record.password = "hunter2"

    output = JsonFormatter().format(record)

    assert "topsecret" not in output
    assert "hunter2" not in output


def test_request_id_generated_and_returned(stub_client):
    first = stub_client.get("/api/v1/health")
    second = stub_client.get("/api/v1/health")

    assert HEX32.match(first.headers["X-Request-ID"])
    assert first.headers["X-Request-ID"] != second.headers["X-Request-ID"]
    # Without a caller-supplied correlation id, it equals the request id.
    assert first.headers["X-Correlation-ID"] == first.headers["X-Request-ID"]


def test_request_id_on_error_responses(stub_client):
    response = stub_client.get("/api/v1/predictions/2147483647")

    assert response.status_code == 404
    assert HEX32.match(response.headers["X-Request-ID"])


def test_valid_correlation_id_is_propagated(stub_client):
    response = stub_client.get("/api/v1/health", headers={"X-Correlation-ID": "order-123.retry_2"})

    assert response.headers["X-Correlation-ID"] == "order-123.retry_2"
    assert response.headers["X-Request-ID"] != "order-123.retry_2"


@pytest.mark.parametrize("bad", ["a" * 65, "has space", "inject\\nline", "semi;colon"])
def test_invalid_correlation_id_is_replaced(stub_client, bad):
    response = stub_client.get("/api/v1/health", headers={"X-Correlation-ID": bad})

    assert response.headers["X-Correlation-ID"] == response.headers["X-Request-ID"]


def test_logs_correlate_request_and_prediction(stub_client, captured_logs):
    response = stub_client.post(
        "/api/v1/predict",
        json=make_transaction(amount=FRAUD_AMOUNT),
        headers={"X-Correlation-ID": "client-abc"},
    )
    request_id = response.headers["X-Request-ID"]

    entries = [e for e in captured_logs() if e["request_id"] == request_id]
    messages = {e["message"] for e in entries}

    assert {"Prediction completed", "Request completed"} <= messages
    assert all(e["correlation_id"] == "client-abc" for e in entries)
    prediction = next(e for e in entries if e["message"] == "Prediction completed")
    assert prediction["mode"] == "single"
    assert prediction["transactions"] == 1
    assert prediction["fraud_count"] == 1
    assert prediction["duration_ms"] >= 0
    access = next(e for e in entries if e["message"] == "Request completed")
    assert access["endpoint"] == "/api/v1/predict"
    assert access["status_code"] == 200


def test_transaction_values_are_not_logged(stub_client, captured_logs):
    payload = make_transaction(amount=4242.4242, v=-7.777777)

    stub_client.post("/api/v1/predict", json=payload)
    stub_client.post("/api/v1/predict/batch", json={"transactions": [payload, payload]})

    text = json.dumps(captured_logs())
    assert "4242.4242" not in text
    assert "7.777777" not in text
    assert '"V1"' not in text


def test_database_failures_are_logged_without_sql(stub_client, captured_logs):
    from tests.conftest import FAIL_AMOUNT

    stub_client.post("/api/v1/predict", json=make_transaction(amount=FAIL_AMOUNT))

    entries = captured_logs()
    failure = next(e for e in entries if e["message"] == "Database operation failed")
    assert failure["operation"] == "INSERT"
    assert failure["error_type"]
    text = json.dumps(entries).lower()
    assert "insert into" not in text
    assert "xxxxxxxxxx" not in text  # the rejected value
