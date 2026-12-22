/**
 * Browser-visible configuration. Only NEXT_PUBLIC_* values are available here and
 * they are inlined at build time, so nothing secret may ever be read in this file.
 * The API key for the production proxy is server-side only (see app/api/backend).
 */

/** Same-origin proxy route that forwards to BACKEND_API_URL/api/v1 (server-side). */
export const DEFAULT_API_BASE_URL = "/api/backend";

function normaliseBaseUrl(value: string | undefined): string {
  const url = (value ?? "").trim() || DEFAULT_API_BASE_URL;
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

export const apiConfig = {
  /** Equivalent of `<api>/api/v1`. */
  baseUrl: normaliseBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL),
  /** Per-request timeout for API calls. */
  timeoutMs: 15_000,
} as const;

/** Health polling cadence: slower when connected, faster while reconnecting. */
export const healthPolling = {
  connectedMs: 30_000,
  disconnectedMs: 10_000,
} as const;

export { normaliseBaseUrl };
