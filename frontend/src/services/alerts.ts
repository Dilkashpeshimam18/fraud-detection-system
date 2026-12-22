import { apiGet, apiPatch } from "@/lib/api-client";
import type { AlertListParams, AlertRecord, AlertUpdate } from "@/types/alert";
import type { Page } from "@/types/api";

/** GET /alerts — newest first; filters: status, is_reviewed. */
export function listAlerts(params: AlertListParams = {}, signal?: AbortSignal): Promise<Page<AlertRecord>> {
  return apiGet<Page<AlertRecord>>("/alerts", { params, signal });
}

/** GET /alerts/{id} */
export function getAlert(id: number, signal?: AbortSignal): Promise<AlertRecord> {
  return apiGet<AlertRecord>(`/alerts/${id}`, { signal });
}

/** PATCH /alerts/{id} — 409 when the change breaks the lifecycle rules. */
export function updateAlert(id: number, update: AlertUpdate): Promise<AlertRecord> {
  return apiPatch<AlertRecord, AlertUpdate>(`/alerts/${id}`, update);
}
