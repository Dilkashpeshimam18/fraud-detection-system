"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getTransaction, listTransactions } from "@/services/transactions";
import type { PageParams } from "@/types/api";

/** Optional per-use settings (e.g. slower polling on the overview). */
export interface QueryRefreshOptions {
  refetchInterval?: number | false;
  /** Set false to keep a query idle (e.g. while another data source is active). */
  enabled?: boolean;
}

export function useTransactions(params: PageParams, options: QueryRefreshOptions = {}) {
  return useQuery({
    queryKey: queryKeys.transactions.list(params),
    queryFn: ({ signal }) => listTransactions(params, signal),
    placeholderData: keepPreviousData,
    refetchInterval: options.refetchInterval,
    enabled: options.enabled,
  });
}

export function useTransaction(id: number | null) {
  return useQuery({
    queryKey: queryKeys.transactions.detail(id ?? 0),
    queryFn: ({ signal }) => getTransaction(id as number, signal),
    enabled: id !== null,
  });
}
