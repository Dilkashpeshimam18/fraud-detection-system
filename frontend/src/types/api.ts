/**
 * Shared API types, mirroring the FastAPI backend (src/api/schemas.py).
 *
 * Conventions:
 * - Record ids are PostgreSQL INTEGER primary keys -> `number`.
 * - Datetimes are ISO-8601 strings in UTC (e.g. "2026-12-11T10:06:22.940139Z");
 *   they stay strings in API types and are parsed only for display.
 * - Probabilities are floats in [0, 1]; amounts are plain floats.
 */

/** ISO-8601 datetime string as returned by the API. */
export type IsoDateTime = string;

/** `Page[T]` from src/api/schemas.py. `limit` is at most 100 on the backend. */
export interface Page<T> {
  items: T[];
  total: number;
  skip: number;
  limit: number;
}

export interface PageParams {
  skip?: number;
  limit?: number;
}

/** Maximum page size accepted by the backend (MAX_PAGE_SIZE in src/api/routes.py). */
export const MAX_PAGE_SIZE = 100;

/** GET /api/v1/health (src/api/routes.py::health_check). */
export interface HealthResponse {
  status: "healthy";
  model_loaded: boolean;
}

/** FastAPI validation error item (422 responses). */
export interface ValidationErrorItem {
  type: string;
  loc: (string | number)[];
  msg: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}

/** Error body shapes produced by FastAPI / the backend's exception handlers. */
export interface ApiErrorBody {
  detail: string | ValidationErrorItem[];
}
