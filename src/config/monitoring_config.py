"""Monitoring and drift-detection settings, read from environment variables.

Every threshold is configurable; the defaults are conventional starting points
(e.g. PSI >= 0.2 is a common "significant shift" cut-off), not tuned values.
"""

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _env(name: str, default: str) -> str:
    return os.getenv(name, default)


def _path(name: str, default: str) -> Path:
    path = Path(_env(name, default))
    return path if path.is_absolute() else PROJECT_ROOT / path


@dataclass(frozen=True)
class MonitoringSettings:
    """Paths, windows and statistical thresholds used by the monitoring package."""

    # Storage
    report_dir: Path = field(
        default_factory=lambda: _path("MONITORING_REPORT_DIR", "artifacts/monitoring")
    )
    raw_data_path: Path = field(
        default_factory=lambda: _path("RAW_DATA_PATH", "data/raw/creditcard.csv")
    )
    holdout_results_path: Path = field(
        default_factory=lambda: _path("HOLDOUT_RESULTS_PATH", "artifacts/final_test_results.json")
    )
    reference_sample_size: int = field(
        default_factory=lambda: int(_env("REFERENCE_SAMPLE_SIZE", "50000"))
    )

    # Feature (data) drift
    drift_psi_threshold: float = field(
        default_factory=lambda: float(_env("DRIFT_PSI_THRESHOLD", "0.2"))
    )
    drift_psi_bins: int = field(default_factory=lambda: int(_env("DRIFT_PSI_BINS", "10")))
    drift_ks_alpha: float = field(default_factory=lambda: float(_env("DRIFT_KS_ALPHA", "0.05")))
    drift_share_threshold: float = field(
        default_factory=lambda: float(_env("DRIFT_SHARE_THRESHOLD", "0.5"))
    )
    drift_min_samples: int = field(
        default_factory=lambda: int(_env("DRIFT_MIN_SAMPLES", "100"))
    )
    data_drift_window: str = field(default_factory=lambda: _env("DATA_DRIFT_WINDOW", "7d"))

    # Prediction drift
    prediction_drift_psi_threshold: float = field(
        default_factory=lambda: float(_env("PREDICTION_DRIFT_PSI_THRESHOLD", "0.2"))
    )
    prediction_drift_alpha: float = field(
        default_factory=lambda: float(_env("PREDICTION_DRIFT_ALPHA", "0.05"))
    )
    prediction_drift_min_samples: int = field(
        default_factory=lambda: int(_env("PREDICTION_DRIFT_MIN_SAMPLES", "50"))
    )
    prediction_drift_window: str = field(
        default_factory=lambda: _env("PREDICTION_DRIFT_WINDOW", "24h")
    )
    prediction_baseline_window: str = field(
        default_factory=lambda: _env("PREDICTION_BASELINE_WINDOW", "7d")
    )

    # Performance monitoring
    performance_min_labels: int = field(
        default_factory=lambda: int(_env("PERFORMANCE_MIN_LABELS", "30"))
    )

    # Upper bound on rows pulled from PostgreSQL for one monitoring computation.
    max_monitoring_rows: int = field(
        default_factory=lambda: int(_env("MAX_MONITORING_ROWS", "100000"))
    )

    @property
    def drift_report_dir(self) -> Path:
        return self.report_dir / "drift_reports"

    @property
    def reference_cache_path(self) -> Path:
        return self.report_dir / "reference_features.parquet"


@lru_cache
def get_monitoring_settings() -> MonitoringSettings:
    """Return settings read once from the environment."""
    return MonitoringSettings()
