"""FastAPI application entry point.

Loads the champion model at startup and mounts the API routes.
Run with: uvicorn src.api.main:app --reload
"""

import logging
import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, REGISTRY, generate_latest
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from src.monitoring.logging_config import setup_logging

setup_logging()

from src.api.auth import ApiKeyMiddleware, check_auth_configuration  # noqa: E402
from src.api.monitoring_routes import router as monitoring_router  # noqa: E402
from src.api.routes import router  # noqa: E402
from src.api.service import FraudPredictionService  # noqa: E402
from src.config.monitoring_config import get_monitoring_settings  # noqa: E402
from src.database.connection import check_database_connection, engine  # noqa: E402
from src.monitoring import metrics  # noqa: E402
from src.monitoring.drift_service import DriftMonitor  # noqa: E402
from src.monitoring.middleware import RequestContextMiddleware  # noqa: E402

logger = logging.getLogger(__name__)

metrics.instrument_engine(engine)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    """Load the prediction model and set up drift monitoring for the app's lifetime."""
    if not check_auth_configuration():
        logger.warning("API key authentication is off: API_KEY is not set.")

    logger.info("Loading fraud detection model...")

    service = FraudPredictionService()
    app.state.prediction_service = service
    metrics.set_model_info(service.model_name, service.model_version, service.threshold)

    logger.info(
        "Fraud detection model loaded successfully.",
        extra={"model_name": service.model_name, "model_version": service.model_version},
    )

    monitor = DriftMonitor(get_monitoring_settings())
    monitor.restore_metrics()
    app.state.drift_monitor = monitor

    yield

    logger.info("Shutting down fraud detection API...")


app = FastAPI(
    title="Real-Time Fraud Detection API",
    description=(
        "ML-powered transaction fraud detection "
        "using a registered Random Forest model."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# The middleware added last runs first: rejected requests are still logged and
# counted, and CORS preflights (which cannot carry a key) are still answered.
app.add_middleware(ApiKeyMiddleware)
app.add_middleware(RequestContextMiddleware)

# CORS is off unless explicit origins are configured (comma-separated), e.g.
# CORS_ALLOWED_ORIGINS=https://dashboard.example.com
_cors_origins = [o.strip() for o in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",") if o.strip()]
if _cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins,
        allow_methods=["GET", "POST", "PATCH", "PUT"],
        allow_headers=["Content-Type", "X-Correlation-ID"],
        expose_headers=["X-Request-ID", "X-Correlation-ID"],
    )


@app.exception_handler(SQLAlchemyError)
async def database_error_handler(request: Request, exc: SQLAlchemyError) -> JSONResponse:
    """Hide database internals (SQL, parameters, connection details) from clients.

    Only the exception type is logged; driver messages may contain the host,
    user name or submitted values.
    """
    logger.error(
        "Database error on %s %s: %s",
        request.method,
        request.url.path,
        type(exc).__name__,
    )
    if isinstance(exc, OperationalError):
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Database is unavailable."},
        )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "A database error occurred."},
    )


@app.get("/metrics", tags=["monitoring"], response_class=Response)
def prometheus_metrics() -> Response:
    """Prometheus scrape endpoint. Refreshes the database health gauge on each scrape."""
    metrics.DATABASE_UP.set(1 if check_database_connection() else 0)
    return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)


app.include_router(router, prefix="/api/v1")
app.include_router(monitoring_router, prefix="/api/v1")
