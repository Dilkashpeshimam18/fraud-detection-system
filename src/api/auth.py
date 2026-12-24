"""API-key authentication for every route except the health checks.

Configuration (environment):
- ``API_KEY``: when set, clients must send it in the ``X-API-Key`` header.
- ``API_AUTH_REQUIRED``: when true, the API refuses to start without ``API_KEY``.
  The production start script (scripts/start_api.sh) sets it, so a public
  deployment cannot start open by accident. Local development leaves it off.
"""

import hmac
import os

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

API_KEY_HEADER = "X-API-Key"

# Exact paths. Everything else, including /metrics, /docs, /openapi.json and
# routes added later, needs the key.
PUBLIC_PATHS = frozenset({"/api/v1/health", "/api/v1/monitoring/health"})


def _configured_key() -> str:
    return os.getenv("API_KEY", "").strip()


def check_auth_configuration() -> bool:
    """Return whether authentication is on; raise if it is required but has no key."""
    if _configured_key():
        return True
    if os.getenv("API_AUTH_REQUIRED", "").strip().lower() in {"1", "true", "yes", "on"}:
        raise RuntimeError("API_KEY must be set because API_AUTH_REQUIRED is enabled.")
    return False


class ApiKeyMiddleware:
    """Pure ASGI middleware answering 401 unless the request carries the key.

    A middleware rather than per-route dependencies, so nothing is public unless
    it is listed in ``PUBLIC_PATHS``.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"] not in PUBLIC_PATHS:
            expected = _configured_key()
            if expected and not _has_key(scope, expected.encode()):
                response = JSONResponse(
                    {"detail": "Missing or invalid API key."},
                    status_code=401,
                    headers={"WWW-Authenticate": "ApiKey"},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


def _has_key(scope: Scope, expected: bytes) -> bool:
    name = API_KEY_HEADER.lower().encode()
    provided = next((value for key, value in scope["headers"] if key == name), b"")
    return hmac.compare_digest(provided, expected)
