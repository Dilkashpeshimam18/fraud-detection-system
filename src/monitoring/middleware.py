"""Request context middleware: request/correlation ids, request logs and HTTP metrics."""

import logging
import re
import time
import uuid

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from src.monitoring import metrics
from src.monitoring.logging_config import correlation_id_var, request_id_var

logger = logging.getLogger("src.api.access")

REQUEST_ID_HEADER = "X-Request-ID"
CORRELATION_ID_HEADER = "X-Correlation-ID"

# Accept only short, plain correlation ids from clients (prevents log injection).
_VALID_CORRELATION_ID = re.compile(r"^[A-Za-z0-9._\-]{1,64}$")

# Scrapes are frequent and uninteresting; log them at DEBUG only.
_QUIET_PATHS = {"/metrics"}

UNMATCHED_ENDPOINT = "unmatched"


class RequestContextMiddleware:
    """Pure ASGI middleware.

    For every HTTP request it:
    - generates a unique request id (always server-side);
    - takes the caller's ``X-Correlation-ID`` if valid, else reuses the request id;
    - exposes both via context variables for logging and in response headers;
    - logs one line per request and records Prometheus HTTP metrics using the
      matched route template (e.g. ``/api/v1/alerts/{alert_id}``) as the label.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = uuid.uuid4().hex
        incoming = _header(scope, b"x-correlation-id")
        correlation_id = (
            incoming if incoming and _VALID_CORRELATION_ID.match(incoming) else request_id
        )
        request_token = request_id_var.set(request_id)
        correlation_token = correlation_id_var.set(correlation_id)

        status_code = 500
        start = time.perf_counter()

        async def send_with_headers(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                headers = MutableHeaders(scope=message)
                headers[REQUEST_ID_HEADER] = request_id
                headers[CORRELATION_ID_HEADER] = correlation_id
            await send(message)

        metrics.HTTP_IN_PROGRESS.inc()
        try:
            await self.app(scope, receive, send_with_headers)
        except Exception:
            status_code = 500
            logger.exception("Unhandled error while serving request")
            raise
        finally:
            metrics.HTTP_IN_PROGRESS.dec()
            duration = time.perf_counter() - start
            endpoint = route_template(scope)
            metrics.record_http_request(scope["method"], endpoint, status_code, duration)

            path = scope.get("path", "")
            level = logging.DEBUG if path in _QUIET_PATHS else logging.INFO
            if status_code >= 500:
                level = logging.ERROR
            logger.log(
                level,
                "Request completed",
                extra={
                    "method": metrics.normalise_method(scope["method"]),
                    "path": path,
                    "endpoint": endpoint,
                    "status_code": status_code,
                    "duration_ms": round(duration * 1000, 2),
                },
            )
            request_id_var.reset(request_token)
            correlation_id_var.reset(correlation_token)


def route_template(scope: Scope) -> str:
    """Full route template of the matched route, e.g. ``/api/v1/alerts/{alert_id}``.

    The matched route only knows its path relative to its router, so the
    router prefix is recovered as the part of the request path in front of the
    rendered route path. Unmatched requests share one ``unmatched`` label.
    """
    template = getattr(scope.get("route"), "path_format", None)
    if not template:
        return UNMATCHED_ENDPOINT
    path = scope.get("path", "")
    params = {k: str(v) for k, v in (scope.get("path_params") or {}).items()}
    try:
        rendered = template.format(**params)
    except (KeyError, IndexError, ValueError):
        return template
    if rendered and path.endswith(rendered):
        return path[: len(path) - len(rendered)] + template
    return template


def _header(scope: Scope, name: bytes) -> str | None:
    for key, value in scope.get("headers", []):
        if key == name:
            return value.decode("latin-1")
    return None
