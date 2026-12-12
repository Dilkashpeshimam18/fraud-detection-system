"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getTransaction, listTransactions } from "@/services/transactions";
import type { PageParams } from "@/types/api";

export function useTransactions(params: PageParams) {
  return useQuery({
    queryKey: queryKeys.transactions.list(params),
    queryFn: ({ signal }) => listTransactions(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useTransaction(id: number | null) {
  return useQuery({
    queryKey: queryKeys.transactions.detail(id ?? 0),
    queryFn: ({ signal }) => getTransaction(id as number, signal),
    enabled: id !== null,
  });
}
