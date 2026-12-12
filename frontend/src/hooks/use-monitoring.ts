"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
  getDriftReport,
  getMetricsSnapshot,
  getMonitoringHealth,
  getPerformance,
  getPredictionSummary,
  listDriftRuns,
  recordLabel,
  runDrift,
} from "@/services/monitoring";
import type { PageParams } from "@/types/api";
import type { LabelInput } from "@/types/monitoring";

export function useMonitoringHealth() {
  return useQuery({
    queryKey: queryKeys.monitoring.health,
    queryFn: ({ signal }) => getMonitoringHealth(signal),
    refetchInterval: 60_000,
  });
}

export function useMetricsSnapshot() {
  return useQuery({
    queryKey: queryKeys.monitoring.metrics,
    queryFn: ({ signal }) => getMetricsSnapshot(signal),
    refetchInterval: 60_000,
  });
}

export function usePredictionSummary(window = "24h") {
  return useQuery({
    queryKey: queryKeys.monitoring.summary(window),
    queryFn: ({ signal }) => getPredictionSummary(window, signal),
  });
}

export function useDriftReport(runId?: string) {
  return useQuery({
    queryKey: queryKeys.monitoring.drift(runId),
    queryFn: ({ signal }) => getDriftReport(runId, signal),
  });
}

export function useDriftHistory(params: PageParams) {
  return useQuery({
    queryKey: queryKeys.monitoring.driftHistory(params),
    queryFn: ({ signal }) => listDriftRuns(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function usePerformance(window = "30d") {
  return useQuery({
    queryKey: queryKeys.monitoring.performance(window),
    queryFn: ({ signal }) => getPerformance(window, signal),
  });
}

export function useRunDrift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: runDrift,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.all }),
  });
}

export function useRecordLabel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ predictionId, label }: { predictionId: number; label: LabelInput }) =>
      recordLabel(predictionId, label),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.all }),
  });
}
