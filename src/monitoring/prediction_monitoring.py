"""Prediction monitoring: aggregate statistics over stored predictions in a time window."""

import logging
from datetime import datetime, timedelta

import numpy as np
from sqlalchemy.orm import Session

from src.database import repository
from src.monitoring import metrics
from src.monitoring.reports import (
    LatencySummary,
    ModelBreakdown,
    PredictionSummary,
    ProbabilityBin,
    TimelinePoint,
    TimeWindow,
)

logger = logging.getLogger(__name__)

DISTRIBUTION_BINS = 10
HOURLY_TIMELINE_LIMIT = timedelta(hours=48)


def _pct(part: int, total: int) -> float | None:
    return round(100 * part / total, 4) if total else None


def _latency_summary(since: datetime) -> LatencySummary:
    seconds = np.array(metrics.recent_latencies(since))
    if seconds.size == 0:
        return LatencySummary(sample_size=0)
    ms = seconds * 1000
    p50, p95, p99 = np.percentile(ms, [50, 95, 99])
    return LatencySummary(
        sample_size=int(ms.size),
        mean_ms=round(float(ms.mean()), 3),
        p50_ms=round(float(p50), 3),
        p95_ms=round(float(p95), 3),
        p99_ms=round(float(p99), 3),
    )


def summarize_predictions(
    db: Session, start: datetime, end: datetime, label: str | None = None
) -> PredictionSummary:
    """Volume, decision mix, probability distribution, models and latency for [start, end)."""
    stats = repository.prediction_window_stats(db, start, end)
    total, fraud = stats["total"], stats["fraud"]

    histogram = repository.prediction_probability_histogram(db, start, end, DISTRIBUTION_BINS)
    distribution = [
        ProbabilityBin(
            lower=round(i / DISTRIBUTION_BINS, 2),
            upper=round((i + 1) / DISTRIBUTION_BINS, 2),
            count=histogram.get(i, 0),
            share=round(histogram.get(i, 0) / total, 6) if total else None,
        )
        for i in range(DISTRIBUTION_BINS)
    ]

    models = [
        ModelBreakdown(**row, fraud_pct=_pct(row["fraud"], row["total"]) or 0.0)
        for row in repository.prediction_model_breakdown(db, start, end)
    ]

    unit = "hour" if end - start <= HOURLY_TIMELINE_LIMIT else "day"
    timeline = [
        TimelinePoint(**row, fraud_pct=_pct(row["fraud"], row["total"]) or 0.0)
        for row in repository.prediction_timeline(db, start, end, unit)
    ]

    summary = PredictionSummary(
        window=TimeWindow(label=label or f"{start.isoformat()}/{end.isoformat()}", start=start, end=end),
        total_predictions=total,
        fraud_count=fraud,
        legitimate_count=total - fraud,
        fraud_pct=_pct(fraud, total),
        legitimate_pct=_pct(total - fraud, total),
        average_fraud_probability=stats["average_probability"],
        min_fraud_probability=stats["min_probability"],
        max_fraud_probability=stats["max_probability"],
        probability_distribution=distribution,
        models=models,
        timeline_unit=unit,
        timeline=timeline,
        latency=_latency_summary(start),
    )
    logger.info(
        "Prediction summary computed",
        extra={"window": summary.window.label, "predictions": total, "fraud": fraud},
    )
    return summary
