"""API-key authentication: everything but the health checks needs the key."""

import pytest
from fastapi.testclient import TestClient

from src.api.auth import check_auth_configuration
from src.api.main import app
from tests.conftest import count_rows, make_transaction

KEY = "test-key-0123456789"
PUBLIC = {"/api/v1/health", "/api/v1/monitoring/health"}


@pytest.fixture
def secured(stub_client, monkeypatch):
    monkeypatch.setenv("API_KEY", KEY)
    return stub_client


@pytest.mark.parametrize("headers", [{}, {"X-API-Key": "wrong"}, {"X-API-Key": ""}])
def test_every_documented_route_except_health_needs_the_key(secured, headers):
    """Driven by the schema, so routes added later are covered automatically."""
    checked = 0
    for path, operations in app.openapi()["paths"].items():
        if path in PUBLIC:
            continue
        for method in operations:
            url = path.replace("{", "").replace("}", "")
            response = secured.request(method, url, headers=headers)
            assert response.status_code == 401, (method, path)
            assert response.json() == {"detail": "Missing or invalid API key."}
            checked += 1
    assert checked >= 15


@pytest.mark.parametrize("path", ["/metrics", "/docs", "/redoc", "/openapi.json", "/unknown"])
def test_operational_and_unknown_paths_need_the_key(secured, path):
    assert secured.get(path).status_code == 401


def test_health_checks_stay_public(secured):
    assert secured.get("/api/v1/health").json() == {"status": "healthy", "model_loaded": True}
    assert secured.get("/api/v1/monitoring/health").status_code == 200


@pytest.mark.parametrize(
    "path",
    ["/api/v1/health/", "//api/v1/health", "/api/v1/health/../predictions", "/api/v1/HEALTH"],
)
def test_public_paths_match_exactly(secured, path):
    assert secured.get(path).status_code == 401


def test_rejected_write_stores_nothing(secured, db_session):
    before = count_rows(db_session)

    response = secured.post("/api/v1/predict", json=make_transaction())

    assert response.status_code == 401
    assert count_rows(db_session) == before


def test_correct_key_allows_scoring_and_reads(secured):
    headers = {"X-API-Key": KEY}

    assert secured.post(
        "/api/v1/predict", json=make_transaction(), headers=headers
    ).status_code == 200
    assert secured.get("/api/v1/alerts", headers=headers).status_code == 200
    assert secured.get("/metrics", headers=headers).status_code == 200


def test_key_is_not_accepted_in_the_url(secured):
    assert secured.get("/api/v1/alerts", params={"api_key": KEY}).status_code == 401


def test_rejections_carry_request_ids_and_never_the_key(secured):
    response = secured.get("/api/v1/alerts", headers={"X-API-Key": "wrong"})

    assert response.headers["X-Request-ID"]
    assert KEY not in response.text + str(response.headers)


def test_without_a_key_the_api_stays_open_for_local_development(stub_client):
    assert stub_client.get("/api/v1/alerts").status_code == 200


@pytest.mark.parametrize("key", ["", "   "])
def test_startup_fails_when_a_required_key_is_missing(monkeypatch, key):
    monkeypatch.setenv("API_AUTH_REQUIRED", "true")
    monkeypatch.setenv("API_KEY", key)

    with pytest.raises(RuntimeError, match="API_KEY must be set"), TestClient(app):
        pass


def test_startup_check_reports_whether_auth_is_on(monkeypatch):
    assert check_auth_configuration() is False
    monkeypatch.setenv("API_KEY", KEY)
    assert check_auth_configuration() is True
