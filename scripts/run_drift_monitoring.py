"""Run drift monitoring once, for cron / Windows Task Scheduler.

Examples:
    python -m scripts.run_drift_monitoring
    python -m scripts.run_drift_monitoring --data-window 7d --prediction-window 24h
    python -m scripts.run_drift_monitoring --build-reference

Reads PostgreSQL (read-only) and writes one JSON report to
<MONITORING_REPORT_DIR>/drift_reports. Never retrains the model. Exit code:
0 = completed, 1 = run failed. Drift itself does not change the exit code;
check the report or the Prometheus gauges for that.

Note: Prometheus gauges set here live in this short-lived process. The API
re-publishes the latest stored report's gauges on startup and after its own
runs, so schedule runs through the API (POST /api/v1/monitoring/drift/run) if
dashboards must update immediately.
"""

import argparse
import sys

from src.config.monitoring_config import get_monitoring_settings
from src.database.connection import SessionLocal
from src.monitoring.drift_service import DriftMonitor
from src.monitoring.logging_config import setup_logging
from src.monitoring.reference_data import load_reference_features


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-window", help="Feature drift window, e.g. 7d")
    parser.add_argument("--prediction-window", help="Current prediction window, e.g. 24h")
    parser.add_argument("--baseline-window", help="Prediction baseline window, e.g. 7d")
    parser.add_argument(
        "--build-reference",
        action="store_true",
        help="(Re)build the cached reference dataset from the training split and exit.",
    )
    args = parser.parse_args()

    setup_logging(console_format="text")
    settings = get_monitoring_settings()

    if args.build_reference:
        reference = load_reference_features(settings, refresh=True)
        print(f"Reference dataset: {len(reference)} rows -> {settings.reference_cache_path}")
        return 0

    report = DriftMonitor(settings).run(
        SessionLocal,
        trigger="scheduled",
        data_window=args.data_window,
        prediction_window=args.prediction_window,
        baseline_window=args.baseline_window,
    )

    print(f"Run {report.run_id}: {report.status}")
    if report.error:
        print(f"  error: {report.error}")
    if report.data_drift:
        d = report.data_drift
        print(
            f"  data drift: {d.status} (current rows={d.current_rows}, "
            f"drifted={d.drifted_features_count}/{d.evaluated_features})"
        )
    if report.prediction_drift:
        p = report.prediction_drift
        print(
            f"  prediction drift: {p.status} (current={p.current_count}, "
            f"baseline={p.baseline_count}, psi={p.probability_psi})"
        )
    return 0 if report.status == "completed" else 1


if __name__ == "__main__":
    sys.exit(main())
