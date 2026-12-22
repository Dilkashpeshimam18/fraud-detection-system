import { apiGet } from "@/lib/api-client";
import { ApiError } from "@/lib/errors";
import type { ModelInfo } from "@/types/model";

/**
 * GET /model — read-only metadata of the loaded model. Returns null when the
 * running API predates this endpoint (404), so the UI can say so explicitly.
 */
export async function getModelInfo(signal?: AbortSignal): Promise<ModelInfo | null> {
  try {
    return await apiGet<ModelInfo>("/model", { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
