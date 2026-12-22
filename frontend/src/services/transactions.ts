import { apiGet } from "@/lib/api-client";
import type { Page, PageParams } from "@/types/api";
import type { TransactionRecord } from "@/types/transaction";

/** GET /transactions — newest first. The backend supports pagination only (no filters). */
export function listTransactions(params: PageParams = {}, signal?: AbortSignal): Promise<Page<TransactionRecord>> {
  return apiGet<Page<TransactionRecord>>("/transactions", { params, signal });
}

/** GET /transactions/{id} */
export function getTransaction(id: number, signal?: AbortSignal): Promise<TransactionRecord> {
  return apiGet<TransactionRecord>(`/transactions/${id}`, { signal });
}
