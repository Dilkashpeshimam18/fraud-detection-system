import { apiGet, apiPost } from "@/lib/api-client";
import type { Page } from "@/types/api";
import type {
  BatchPredictionRequest,
  BatchPredictionResponse,
  PredictionListParams,
  PredictionRecord,
  PredictionResponse,
} from "@/types/prediction";
import type { TransactionInput } from "@/types/transaction";

/** POST /predict — scores AND persists the transaction (and an alert if fraud). */
export function predict(transaction: TransactionInput): Promise<PredictionResponse> {
  return apiPost<PredictionResponse, TransactionInput>("/predict", transaction);
}

/**
 * Browser-side budget for one batch request. Longer than the proxy's upstream
 * budget for predict/batch (90 s), so a slow batch ends with the proxy's
 * explicit 504 rather than an unexplained client-side abort.
 */
export const BATCH_REQUEST_TIMEOUT_MS = 100_000;

/** POST /predict/batch — 1..1000 transactions, persisted atomically. */
export function predictBatch(request: BatchPredictionRequest): Promise<BatchPredictionResponse> {
  return apiPost<BatchPredictionResponse, BatchPredictionRequest>("/predict/batch", request, {
    timeout: BATCH_REQUEST_TIMEOUT_MS,
  });
}

/** GET /predictions — newest first, optional decision filter. */
export function listPredictions(params: PredictionListParams = {}, signal?: AbortSignal): Promise<Page<PredictionRecord>> {
  return apiGet<Page<PredictionRecord>>("/predictions", { params, signal });
}

/** GET /predictions/{id} */
export function getPrediction(id: number, signal?: AbortSignal): Promise<PredictionRecord> {
  return apiGet<PredictionRecord>(`/predictions/${id}`, { signal });
}
