"""GET /api/v1/model: read-only metadata about the model loaded at startup."""

import pytest

from src.api.main import app

EXPECTED_KEYS = {
    "model_loaded",
    "model_name",
    "model_version",
    "model_alias",
    "version_resolved",
    "threshold",
}


def test_model_info_reports_loaded_champion(client):
    response = client.get("/api/v1/model")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == EXPECTED_KEYS
    assert body["model_loaded"] is True
    assert body["model_name"] == "fraud-detection-random-forest"
    assert body["model_alias"] == "champion"
    # The decision threshold is never changed by this endpoint.
    assert body["threshold"] == 0.345
    # The fixture/real registry resolves the alias to a numeric version.
    assert body["model_version"].isdigit()
    assert body["version_resolved"] is True


def test_model_info_matches_stored_predictions(stub_client, client):
    """The values agree with what the loaded service writes on predictions."""
    service = app.state.prediction_service
    body = client.get("/api/v1/model").json()

    assert body["model_name"] == service.model_name
    assert body["model_version"] == str(service.model_version)
    assert body["threshold"] == service.threshold


@pytest.fixture
def unloaded_model(app_client):
    """Temporarily remove the loaded model from app state."""
    service = app.state.prediction_service
    app.state.prediction_service = None
    try:
        yield app_client
    finally:
        app.state.prediction_service = service


def test_model_info_when_model_not_loaded(unloaded_model):
    response = unloaded_model.get("/api/v1/model")

    assert response.status_code == 200
    assert response.json() == {
        "model_loaded": False,
        "model_name": None,
        "model_version": None,
        "model_alias": None,
        "version_resolved": None,
        "threshold": None,
    }


def test_model_info_reports_unresolved_version(app_client, monkeypatch):
    """If the registry was unreachable at startup the alias is reported, flagged as unresolved."""
    monkeypatch.setattr(app.state.prediction_service, "model_version", "champion")

    body = app_client.get("/api/v1/model").json()

    assert body["model_version"] == "champion"
    assert body["version_resolved"] is False


@pytest.mark.parametrize("method", ["post", "put", "patch", "delete"])
def test_model_info_is_read_only(app_client, method):
    response = getattr(app_client, method)("/api/v1/model")

    assert response.status_code == 405


def test_model_info_has_no_promotion_route(app_client):
    """No registry administration is exposed over HTTP."""
    paths = set(app_client.get("/openapi.json").json()["paths"])

    assert "/api/v1/model" in paths
    assert not any("promote" in path or "alias" in path for path in paths)
    assert app_client.post("/api/v1/model/promote", json={"version": "1"}).status_code == 404


def test_model_info_in_openapi_schema(app_client):
    schema = app_client.get("/openapi.json").json()
    operation = schema["paths"]["/api/v1/model"]

    assert set(operation) == {"get"}
    ref = operation["get"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
    assert ref.endswith("/ModelInfo")
    assert set(schema["components"]["schemas"]["ModelInfo"]["properties"]) == EXPECTED_KEYS
