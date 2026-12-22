import { apiGet, apiPost } from "@/lib/api-client";
import { ApiError } from "@/lib/errors";
import type { Page, PageParams } from "@/types/api";
import type {
  DriftRunAccepted,
  DriftRunReport,
  DriftRunRequest,
  DriftRunSummary,
  MetricsSnapshot,
  MonitoringHealth,
  PerformanceReport,
  PredictionSummaryReport,
} from "@/types/monitoring";

/**
 * GET /monitoring/health. The backend answers 503 *with this body* when the model
 * or database is down, so 503 is accepted as a valid (degraded) response here.
 */
export function getMonitoringHealth(signal?: AbortSignal): Promise<MonitoringHealth> {
  return apiGet<MonitoringHealth>("/monitoring/health", {
    signal,
    validateStatus: (status) => (status >= 200 && status < 300) || status === 503,
  });
}

/** GET /monitoring/metrics — in-process counters (reset when the API restarts). */
export function getMetricsSnapshot(signal?: AbortSignal): Promise<MetricsSnapshot> {
  return apiGet<MetricsSnapshot>("/monitoring/metrics", { signal });
}

/** GET /monitoring/predictions/summary?window=24h */
export function getPredictionSummary(window = "24h", signal?: AbortSignal): Promise<PredictionSummaryReport> {
  return apiGet<PredictionSummaryReport>("/monitoring/predictions/summary", { params: { window }, signal });
}

/**
 * GET /monitoring/drift (latest, or ?run_id=). Returns null when no report exists
 * yet (the backend answers 404 in that case, which is an expected state).
 */
export async function getDriftReport(runId?: string, signal?: AbortSignal): Promise<DriftRunReport | null> {
  try {
    return await apiGet<DriftRunReport>("/monitoring/drift", {
      params: runId ? { run_id: runId } : undefined,
      signal,
    });
  } catch (error) {
    if (!runId && error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/** GET /monitoring/drift/history */
export function listDriftRuns(params: PageParams = {}, signal?: AbortSignal): Promise<Page<DriftRunSummary>> {
  return apiGet<Page<DriftRunSummary>>("/monitoring/drift/history", { params, signal });
}

/** POST /monitoring/drift/run -> 202; 409 when a run is already in progress. */
export function runDrift(request: DriftRunRequest = {}): Promise<DriftRunAccepted> {
  return apiPost<DriftRunAccepted, DriftRunRequest>("/monitoring/drift/run", request);
}

/** GET /monitoring/performance?window=30d */
export function getPerformance(window = "30d", signal?: AbortSignal): Promise<PerformanceReport> {
  return apiGet<PerformanceReport>("/monitoring/performance", { params: { window }, signal });
}

// PUT /monitoring/labels/{prediction_id} (ground-truth labels) is deliberately not
// exposed: labels drive live precision/recall, so they come from trusted
// integrations calling the API domain with X-API-Key, never from the shared
// dashboard. The dashboard proxy does not forward PUT.
