/** GET /api/v1/model (src/api/schemas.py::ModelInfo) — the model loaded at API startup. */
export interface ModelInfo {
  model_loaded: boolean;
  model_name: string | null;
  /** Registry version behind the alias, or the alias name when it could not be resolved. */
  model_version: string | null;
  model_alias: string | null;
  /** false when the registry was unreachable at startup and the alias name is reported. */
  version_resolved: boolean | null;
  threshold: number | null;
}
