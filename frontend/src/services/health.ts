import { apiGet } from "@/lib/api-client";
import type { HealthResponse } from "@/types/api";

/** GET /health — API liveness and whether the champion model is loaded. */
export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiGet<HealthResponse>("/health", { signal, timeout: 5_000 });
}
