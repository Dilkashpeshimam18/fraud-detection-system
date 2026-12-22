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


def _weighted_percentile(sorted_values: np.ndarray, cum_weights: np.ndarray, q: float) -> float:
    """Smallest value whose cumulative weight reaches q% of the total (nearest-rank)."""
    rank = q / 100 * cum_weights[-1]
    return float(sorted_values[np.searchsorted(cum_weights, rank, side="left")])


def _latency_summary(since: datetime) -> LatencySummary:
    """Transaction-weighted latency: every scored transaction is one sample.

    Batch rows carry their request's amortised per-row time, so the mean and
    percentiles describe transactions, not requests.
    """
    entries = metrics.recent_latencies(since)
    if not entries:
        return LatencySummary(sample_size=0, request_count=0)
    ms = np.array([seconds for seconds, _ in entries]) * 1000
    weights = np.array([count for _, count in entries], dtype=np.int64)
    order = np.argsort(ms, kind="stable")
    sorted_ms, cum = ms[order], np.cumsum(weights[order])
    return LatencySummary(
        sample_size=int(weights.sum()),
        request_count=len(entries),
        mean_ms=round(float(np.average(ms, weights=weights)), 3),
        p50_ms=round(_weighted_percentile(sorted_ms, cum, 50), 3),
        p95_ms=round(_weighted_percentile(sorted_ms, cum, 95), 3),
        p99_ms=round(_weighted_percentile(sorted_ms, cum, 99), 3),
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
