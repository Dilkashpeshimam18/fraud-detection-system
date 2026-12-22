"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getPrediction, listPredictions, predict, predictBatch } from "@/services/predictions";
import type { PredictionListParams } from "@/types/prediction";
import type { QueryRefreshOptions } from "./use-transactions";

export function usePredictions(params: PredictionListParams, options: QueryRefreshOptions = {}) {
  return useQuery({
    queryKey: queryKeys.predictions.list(params),
    queryFn: ({ signal }) => listPredictions(params, signal),
    placeholderData: keepPreviousData,
    refetchInterval: options.refetchInterval,
    enabled: options.enabled,
  });
}

export function usePrediction(id: number | null) {
  return useQuery({
    queryKey: queryKeys.predictions.detail(id ?? 0),
    queryFn: ({ signal }) => getPrediction(id as number, signal),
    enabled: id !== null,
  });
}

/** Scoring persists transactions, predictions and alerts: refresh all of them. */
function useInvalidateAfterScoring() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.predictions.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.all }),
    ]);
}

export function usePredict() {
  const invalidate = useInvalidateAfterScoring();
  return useMutation({ mutationFn: predict, onSuccess: invalidate });
}

export function usePredictBatch() {
  const invalidate = useInvalidateAfterScoring();
  return useMutation({ mutationFn: predictBatch, onSuccess: invalidate });
}
