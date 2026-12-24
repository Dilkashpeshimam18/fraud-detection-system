"""Champion model bundled with the application, for serving without MLflow.

``model_bundle/`` holds a byte-for-byte copy of the registered champion's
``model.skops`` and a manifest recording its registry version, decision
threshold and SHA-256. Nothing here imports MLflow or needs a network.
"""

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[2]
BUNDLE_DIR = PROJECT_ROOT / "model_bundle"


class ModelBundleError(RuntimeError):
    """The bundled model is missing, incomplete or not the recorded artifact."""


@dataclass(frozen=True)
class BundledModel:
    model: Any
    name: str
    version: str
    threshold: float


def load_bundled_model(directory: Path = BUNDLE_DIR) -> BundledModel:
    """Load the bundled champion after checking it is exactly the recorded file."""
    try:
        manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
        artifact = directory / manifest["artifact"]
        with artifact.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        if digest != manifest["sha256"]:
            raise ModelBundleError("Bundled model does not match the checksum in its manifest.")
        trusted = manifest["skops_trusted_types"]
        name, version = manifest["model_name"], str(manifest["model_version"])
        threshold = float(manifest["threshold"])
    except (OSError, KeyError, ValueError) as exc:
        raise ModelBundleError(f"Bundled model is unavailable ({type(exc).__name__}).") from exc

    import skops.io

    return BundledModel(skops.io.load(artifact, trusted=trusted), name, version, threshold)
