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

/** POST /predict/batch — 1..1000 transactions, persisted atomically. */
export function predictBatch(request: BatchPredictionRequest): Promise<BatchPredictionResponse> {
  return apiPost<BatchPredictionResponse, BatchPredictionRequest>("/predict/batch", request, {
    timeout: 60_000,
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
