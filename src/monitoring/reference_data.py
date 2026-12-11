"""Reference (training-time) feature data for drift detection.

The reference is the model's training split, rebuilt with the same steps as
the training pipeline (duplicate removal, chronological 70/15/15 split,
``create_features``), then randomly sampled for speed. The sample is cached
as Parquet in the monitoring artifacts directory.
"""

import json
import logging
import threading
from datetime import UTC, datetime

import pandas as pd

from src.config.monitoring_config import MonitoringSettings
from src.features.engineering import create_features
from src.preprocessing.pipeline import chronological_split, load_dataset, remove_duplicates

logger = logging.getLogger(__name__)

MONITORED_FEATURES: list[str] = [f"V{i}" for i in range(1, 29)] + ["Time_Hours", "Log_Amount"]

REFERENCE_RANDOM_STATE = 42

_cache_lock = threading.Lock()
_memory_cache: dict[str, pd.DataFrame] = {}


class ReferenceDataError(RuntimeError):
    """Raised when reference data cannot be loaded or built."""


def build_reference_features(raw_path, sample_size: int) -> pd.DataFrame:
    """Rebuild the training-split feature table from the raw dataset."""
    if not raw_path.exists():
        raise ReferenceDataError("Raw reference dataset not found.")
    df = remove_duplicates(load_dataset(str(raw_path)))
    train_df, _, _ = chronological_split(df)
    features = create_features(train_df)[MONITORED_FEATURES]
    if sample_size and len(features) > sample_size:
        features = features.sample(n=sample_size, random_state=REFERENCE_RANDOM_STATE)
    return features.reset_index(drop=True)


def _metadata_path(settings: MonitoringSettings):
    return settings.reference_cache_path.with_suffix(".json")


def load_reference_features(settings: MonitoringSettings, refresh: bool = False) -> pd.DataFrame:
    """Return the reference feature sample, using memory and Parquet caches."""
    cache_path = settings.reference_cache_path
    key = str(cache_path)
    with _cache_lock:
        if not refresh and key in _memory_cache:
            return _memory_cache[key]

        metadata_path = _metadata_path(settings)
        if not refresh and cache_path.exists() and metadata_path.exists():
            metadata = json.loads(metadata_path.read_text())
            if metadata.get("sample_size") == settings.reference_sample_size:
                reference = pd.read_parquet(cache_path)
                _memory_cache[key] = reference
                return reference

        logger.info("Building drift reference dataset from the training split")
        reference = build_reference_features(
            settings.raw_data_path, settings.reference_sample_size
        )
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        reference.to_parquet(cache_path, index=False)
        metadata_path.write_text(
            json.dumps(
                {
                    "source": settings.raw_data_path.name,
                    "split": "training (chronological, first 70% by Time, duplicates removed)",
                    "rows": len(reference),
                    "sample_size": settings.reference_sample_size,
                    "random_state": REFERENCE_RANDOM_STATE,
                    "created_at": datetime.now(UTC).isoformat(),
                },
                indent=2,
            )
        )
        logger.info("Drift reference dataset cached", extra={"rows": len(reference)})
        _memory_cache[key] = reference
        return reference


def reference_available(settings: MonitoringSettings) -> bool:
    """True if a cached reference exists or the raw dataset is present to build one."""
    return settings.reference_cache_path.exists() or settings.raw_data_path.exists()


def transactions_to_features(payloads: list[dict]) -> pd.DataFrame:
    """Turn stored raw transaction inputs into the monitored feature table.

    Uses the training pipeline's ``create_features``. Missing input fields
    become NaN so they are reported as missing values rather than failing.
    """
    if not payloads:
        return pd.DataFrame(columns=MONITORED_FEATURES, dtype=float)
    raw = pd.DataFrame(payloads)
    if not {"Time", "Amount"} <= set(raw.columns):
        raise ValueError("Stored transactions are missing Time or Amount.")
    raw = raw.apply(pd.to_numeric, errors="coerce")
    return create_features(raw).reindex(columns=MONITORED_FEATURES).astype(float)
