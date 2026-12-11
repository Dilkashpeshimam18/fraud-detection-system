"""Centralised structured logging.

Every record carries the same fields: timestamp (UTC), level, logger, module,
message, request_id and correlation_id, plus any ``extra={...}`` fields.
Request/correlation ids come from context variables set by
``RequestContextMiddleware``, so logs from routes, the prediction path and the
database layer of one request share the same ids.

Safety: values under sensitive-looking keys are masked, credentials embedded in
URLs are masked in messages and tracebacks, and callers are expected to log
aggregates (counts, durations), never transaction payloads or feature values.

Configuration (environment):
    LOG_LEVEL   INFO by default
    LOG_FORMAT  "json" (default) or "text" for the console handler
    LOGS_DIR    directory for the rotating file log (default "logs")
"""

import json
import logging
import logging.handlers
import os
import re
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[2]

LOG_FILE_NAME = "fraud_api.log"
LOG_FILE_MAX_BYTES = 10 * 1024 * 1024
LOG_FILE_BACKUPS = 5

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")
correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="-")

_SENSITIVE_KEY = re.compile(
    r"pass(word|wd)?|secret|token|authori[sz]ation|api[_-]?key|credential|cookie|"
    r"database_url|dsn|transaction_data",
    re.IGNORECASE,
)
_URL_CREDENTIALS = re.compile(r"(\b[a-z][a-z0-9+.\-]*://[^:/@\s]+):[^@\s]+@", re.IGNORECASE)
_MASK = "***"

# Attributes every LogRecord has; anything else was passed via ``extra``.
_STANDARD_ATTRS = set(vars(logging.LogRecord("", 0, "", 0, "", None, None))) | {
    "message",
    "asctime",
    "request_id",
    "correlation_id",
    "taskName",
}

_HANDLER_MARK = "_fraud_monitoring_handler"


def redact_text(text: str) -> str:
    """Mask passwords embedded in URLs such as ``postgresql://user:pw@host``."""
    return _URL_CREDENTIALS.sub(rf"\1:{_MASK}@", text)


def redact(value: Any, key: str | None = None) -> Any:
    """Recursively mask values whose key looks sensitive."""
    if key is not None and _SENSITIVE_KEY.search(key):
        return _MASK
    if isinstance(value, dict):
        return {k: redact(v, str(k)) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact(v) for v in value]
    if isinstance(value, str):
        return redact_text(value)
    return value


class RequestContextFilter(logging.Filter):
    """Attach the current request and correlation ids to every record."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get()
        record.correlation_id = correlation_id_var.get()
        return True


def _extra_fields(record: logging.LogRecord) -> dict[str, Any]:
    return {
        key: redact(value, key)
        for key, value in vars(record).items()
        if key not in _STANDARD_ATTRS and not key.startswith("_")
    }


class JsonFormatter(logging.Formatter):
    """One JSON object per line with a fixed set of base fields."""

    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, UTC).isoformat(
                timespec="milliseconds"
            ),
            "level": record.levelname,
            "logger": record.name,
            "module": record.module,
            "message": redact_text(record.getMessage()),
            "request_id": getattr(record, "request_id", "-"),
            "correlation_id": getattr(record, "correlation_id", "-"),
        }
        entry.update(_extra_fields(record))
        if record.exc_info:
            entry["exception"] = redact_text(self.formatException(record.exc_info))
        return json.dumps(entry, default=str)


class TextFormatter(logging.Formatter):
    """Human-readable console format carrying the same fields."""

    def format(self, record: logging.LogRecord) -> str:
        timestamp = datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds")
        extras = " ".join(f"{k}={v}" for k, v in _extra_fields(record).items())
        line = (
            f"{timestamp} {record.levelname:<8} {record.name} "
            f"[request_id={getattr(record, 'request_id', '-')} "
            f"correlation_id={getattr(record, 'correlation_id', '-')}] "
            f"{redact_text(record.getMessage())}"
        )
        if extras:
            line = f"{line} | {extras}"
        if record.exc_info:
            line = f"{line}\n{redact_text(self.formatException(record.exc_info))}"
        return line


def setup_logging(
    level: str | None = None,
    log_dir: str | Path | None = None,
    console_format: str | None = None,
    file_logging: bool = True,
) -> None:
    """Configure root logging with a console handler and a rotating file handler.

    Safe to call more than once: handlers installed by a previous call are
    replaced, handlers installed by others (e.g. pytest) are left alone.
    """
    level_name = (level or os.getenv("LOG_LEVEL", "INFO")).upper()
    console_format = (console_format or os.getenv("LOG_FORMAT", "json")).lower()

    root = logging.getLogger()
    for handler in list(root.handlers):
        if getattr(handler, _HANDLER_MARK, False):
            root.removeHandler(handler)
            handler.close()

    context_filter = RequestContextFilter()

    console = logging.StreamHandler()
    console.setFormatter(TextFormatter() if console_format == "text" else JsonFormatter())
    handlers: list[logging.Handler] = [console]

    if file_logging:
        directory = Path(log_dir or os.getenv("LOGS_DIR", "logs"))
        if not directory.is_absolute():
            directory = PROJECT_ROOT / directory
        directory.mkdir(parents=True, exist_ok=True)
        file_handler = logging.handlers.RotatingFileHandler(
            directory / LOG_FILE_NAME,
            maxBytes=LOG_FILE_MAX_BYTES,
            backupCount=LOG_FILE_BACKUPS,
            encoding="utf-8",
        )
        file_handler.setFormatter(JsonFormatter())
        handlers.append(file_handler)

    for handler in handlers:
        handler.addFilter(context_filter)
        setattr(handler, _HANDLER_MARK, True)
        root.addHandler(handler)

    root.setLevel(level_name)
