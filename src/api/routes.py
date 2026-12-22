"""API routes: fraud scoring, history and fraud alert management.

Routes only validate input, call the prediction service / repository and shape
responses. Database errors are turned into generic responses by the handler
registered in ``src.api.main``.
"""

import logging
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, status
from sqlalchemy.orm import Session

from src.api.schemas import (
    AlertRecord,
    AlertUpdate,
    BatchPredictionResponse,
    BatchTransactionInput,
    ModelInfo,
    Page,
    PredictionRecord,
    PredictionResponse,
    TransactionInput,
    TransactionRecord,
)
from src.api.service import MODEL_ALIAS, FraudPredictionService
from src.database import repository
from src.database.connection import get_db
from src.database.models import AlertStatus, Decision
from src.monitoring import metrics

logger = logging.getLogger(__name__)

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]

MAX_PAGE_SIZE = 100

# Primary keys are PostgreSQL INTEGER columns; larger ids cannot exist.
RecordId = Annotated[int, Path(ge=1, le=2_147_483_647)]


class Pagination:
    """Shared ``skip``/``limit`` query parameters."""

    def __init__(
        self,
        skip: Annotated[int, Query(ge=0, description="Records to skip.")] = 0,
        limit: Annotated[
            int, Query(ge=1, le=MAX_PAGE_SIZE, description="Max records to return.")
        ] = 50,
    ) -> None:
        self.skip = skip
        self.limit = limit


PageParams = Annotated[Pagination, Depends()]


def get_prediction_service(request: Request) -> FraudPredictionService:
    """Return the model service loaded at startup, or 503 if it is missing."""
    service = getattr(request.app.state, "prediction_service", None)
    if service is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Prediction model is unavailable.",
        )
    return service


PredictionService = Annotated[FraudPredictionService, Depends(get_prediction_service)]


def _not_found(resource: str, resource_id: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"{resource} {resource_id} not found.",
    )


def _score(
    service: FraudPredictionService, transactions: list[TransactionInput], mode: str
) -> list[dict]:
    """Run inference for every transaction; any failure becomes a 500.

    Records prediction metrics and logs aggregate results only (counts and
    duration), never transaction values.
    """
    start = time.perf_counter()
    try:
        results = [service.predict(transaction) for transaction in transactions]
    except Exception as exc:
        logger.exception("Model inference failed", extra={"mode": mode})
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Prediction failed.",
        ) from exc

    duration = time.perf_counter() - start
    metrics.record_predictions(results, duration, mode)
    logger.info(
        "Prediction completed",
        extra={
            "mode": mode,
            "transactions": len(results),
            "fraud_count": sum(r["prediction"] for r in results),
            "duration_ms": round(duration * 1000, 2),
            "model_version": service.model_version,
        },
    )
    return results


def _score_and_persist(
    service: FraudPredictionService,
    db: Session,
    transactions: list[TransactionInput],
    mode: str,
) -> list[dict]:
    """Score all transactions, then persist them in one atomic database transaction."""
    results = _score(service, transactions, mode)
    with metrics.track_db_operation("persist_predictions"):
        saved = repository.save_predictions_batch(
            db,
            [(t.model_dump(), r) for t, r in zip(transactions, results, strict=True)],
            model_name=service.model_name,
            model_version=service.model_version,
        )
    metrics.record_persisted(saved)
    return [{**r, **s} for r, s in zip(results, saved, strict=True)]


# ---------------------------------------------------------------------------
# Health and scoring
# ---------------------------------------------------------------------------


@router.get("/health", tags=["health"])
def health_check(request: Request) -> dict:
    """Report whether the API is up and the model is loaded."""
    service = getattr(request.app.state, "prediction_service", None)

    return {
        "status": "healthy",
        "model_loaded": service is not None,
    }


@router.get("/model", response_model=ModelInfo, tags=["model"])
def model_info(request: Request) -> ModelInfo:
    """Name, registry version, alias and decision threshold of the loaded model.

    Read-only: reports what was loaded at startup and exposes no registry
    administration (promotion stays in scripts/promote_model.py).
    """
    service = getattr(request.app.state, "prediction_service", None)
    if service is None:
        return ModelInfo(
            model_loaded=False,
            model_name=None,
            model_version=None,
            model_alias=None,
            version_resolved=None,
            threshold=None,
        )
    version = str(service.model_version)
    return ModelInfo(
        model_loaded=True,
        model_name=service.model_name,
        model_version=version,
        model_alias=MODEL_ALIAS,
        version_resolved=version != MODEL_ALIAS,
        threshold=float(service.threshold),
    )


@router.post("/predict", response_model=PredictionResponse, tags=["predictions"])
def predict_transaction(
    transaction: TransactionInput,
    service: PredictionService,
    db: DbSession,
) -> dict:
    """Score one transaction and store it, its prediction and any fraud alert."""
    return _score_and_persist(service, db, [transaction], mode="single")[0]


@router.post("/predict/batch", response_model=BatchPredictionResponse, tags=["predictions"])
def predict_batch(
    payload: BatchTransactionInput,
    service: PredictionService,
    db: DbSession,
) -> dict:
    """Score a batch and persist it atomically: either every item is stored or none is."""
    predictions = _score_and_persist(service, db, payload.transactions, mode="batch")

    return {
        "predictions": predictions,
        "total_transactions": len(predictions),
        "fraud_count": sum(p["prediction"] for p in predictions),
    }


# ---------------------------------------------------------------------------
# Prediction history
# ---------------------------------------------------------------------------


@router.get("/predictions", response_model=Page[PredictionRecord], tags=["predictions"])
def list_predictions(
    db: DbSession,
    page: PageParams,
    decision: Annotated[Decision | None, Query(description="Filter by decision.")] = None,
) -> dict:
    """List stored predictions, newest first."""
    items, total = repository.list_predictions(
        db, skip=page.skip, limit=page.limit, decision=decision
    )
    return {"items": items, "total": total, "skip": page.skip, "limit": page.limit}


@router.get(
    "/predictions/{prediction_id}",
    response_model=PredictionRecord,
    tags=["predictions"],
)
def get_prediction(prediction_id: RecordId, db: DbSession):
    """Return one prediction with its transaction and alert."""
    prediction = repository.get_prediction(db, prediction_id)
    if prediction is None:
        raise _not_found("Prediction", prediction_id)
    return prediction


# ---------------------------------------------------------------------------
# Transaction history
# ---------------------------------------------------------------------------


@router.get("/transactions", response_model=Page[TransactionRecord], tags=["transactions"])
def list_transactions(db: DbSession, page: PageParams) -> dict:
    """List stored transactions, newest first."""
    items, total = repository.list_transactions(db, skip=page.skip, limit=page.limit)
    return {"items": items, "total": total, "skip": page.skip, "limit": page.limit}


@router.get(
    "/transactions/{transaction_id}",
    response_model=TransactionRecord,
    tags=["transactions"],
)
def get_transaction(transaction_id: RecordId, db: DbSession):
    """Return one transaction with its prediction."""
    transaction = repository.get_transaction(db, transaction_id)
    if transaction is None:
        raise _not_found("Transaction", transaction_id)
    return transaction


# ---------------------------------------------------------------------------
# Fraud alerts
# ---------------------------------------------------------------------------


@router.get("/alerts", response_model=Page[AlertRecord], tags=["alerts"])
def list_alerts(
    db: DbSession,
    page: PageParams,
    alert_status: Annotated[
        AlertStatus | None, Query(alias="status", description="Filter by alert status.")
    ] = None,
    is_reviewed: Annotated[bool | None, Query(description="Filter by review state.")] = None,
) -> dict:
    """List fraud alerts, newest first."""
    items, total = repository.list_alerts(
        db,
        skip=page.skip,
        limit=page.limit,
        status=alert_status,
        is_reviewed=is_reviewed,
    )
    return {"items": items, "total": total, "skip": page.skip, "limit": page.limit}


@router.get("/alerts/{alert_id}", response_model=AlertRecord, tags=["alerts"])
def get_alert(alert_id: RecordId, db: DbSession):
    """Return one alert with its prediction and transaction."""
    alert = repository.get_alert(db, alert_id)
    if alert is None:
        raise _not_found("Alert", alert_id)
    return alert


@router.patch(
    "/alerts/{alert_id}",
    response_model=AlertRecord,
    tags=["alerts"],
    responses={409: {"description": "Update breaks the alert lifecycle rules."}},
)
def update_alert(alert_id: RecordId, update: AlertUpdate, db: DbSession):
    """Update an alert's status and/or review state.

    Allowed status changes: OPEN -> UNDER_REVIEW | RESOLVED,
    UNDER_REVIEW -> OPEN | RESOLVED. RESOLVED is final and implies reviewed.
    """
    alert = repository.get_alert(db, alert_id)
    if alert is None:
        raise _not_found("Alert", alert_id)

    try:
        with metrics.track_db_operation("update_alert"):
            return repository.update_alert(
                db, alert, status=update.status, is_reviewed=update.is_reviewed
            )
    except repository.InvalidAlertUpdateError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
