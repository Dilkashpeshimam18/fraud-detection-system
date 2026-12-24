"""render.yaml and the start script must keep the public API safe and startable."""

import re
from pathlib import Path

import pytest
import yaml

from src.models.bundled_model import load_bundled_model

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def blueprint() -> dict:
    return yaml.safe_load((ROOT / "render.yaml").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def env(blueprint) -> dict:
    return {item["key"]: item for item in blueprint["services"][0]["envVars"]}


def test_api_uses_the_native_python_runtime(blueprint):
    service = blueprint["services"][0]

    assert service["runtime"] == "python"
    assert service["buildCommand"] == "pip install -r requirements/prod.txt"
    assert service["startCommand"] == "bash scripts/start_api.sh"
    assert service["healthCheckPath"] == "/api/v1/health"


def test_authentication_is_required_and_no_secret_is_committed(env):
    assert env["API_AUTH_REQUIRED"]["value"] == "true"
    assert env["API_KEY"] == {"key": "API_KEY", "generateValue": True}
    assert "value" not in env["DATABASE_URL"]


def test_database_is_private_and_in_the_same_region(blueprint, env):
    service, database = blueprint["services"][0], blueprint["databases"][0]

    assert env["DATABASE_URL"]["fromDatabase"]["name"] == database["name"]
    assert database["region"] == service["region"]
    assert database["ipAllowList"] == []


def test_bundled_model_and_threshold_are_served(env):
    assert env["MODEL_SOURCE"]["value"] == "bundled"
    model = load_bundled_model()  # raises on a checksum mismatch
    assert (model.version, model.threshold) == ("1", 0.345)


def test_python_version_matches_ci(env):
    ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")

    assert re.search(r'PYTHON_VERSION: "([^"]+)"', ci)[1] == env["PYTHON_VERSION"]["value"]


def test_start_script_is_safe_by_default():
    script = (ROOT / "scripts/start_api.sh").read_bytes()

    assert b"\r" not in script  # bash on Linux rejects CRLF
    assert b'API_AUTH_REQUIRED="${API_AUTH_REQUIRED:-true}"' in script
    assert script.index(b"alembic upgrade head") < script.index(b"exec python -m uvicorn")
    assert b'"${PORT:-8000}" --workers 1' in script
