"use client";

import { useEffect } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
  getDriftReport,
  getMetricsSnapshot,
  getMonitoringHealth,
  getPerformance,
  getPredictionSummary,
  listDriftRuns,
  runDrift,
} from "@/services/monitoring";
import type { PageParams } from "@/types/api";
import type { QueryRefreshOptions } from "./use-transactions";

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

export function usePredictionSummary(window = "24h", options: QueryRefreshOptions = {}) {
  return useQuery({
    queryKey: queryKeys.monitoring.summary(window),
    queryFn: ({ signal }) => getPredictionSummary(window, signal),
    placeholderData: keepPreviousData,
    refetchInterval: options.refetchInterval,
  });
}

export function useDriftReport(runId?: string) {
  return useQuery({
    queryKey: queryKeys.monitoring.drift(runId),
    queryFn: ({ signal }) => getDriftReport(runId, signal),
  });
}

/** While a run is being computed GET /monitoring/drift?run_id= answers 404; poll it gently until the report exists. */
export const DRIFT_POLL_MS = 5_000;
export const DRIFT_POLL_LIMIT_MS = 10 * 60_000;

export function useDriftRunReport(runId: string | null, startedAt: number | null) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.monitoring.drift(runId ?? "none"),
    queryFn: ({ signal }) => getDriftReport(runId as string, signal),
    enabled: runId !== null,
    retry: false,
    refetchInterval: (query) =>
      query.state.data || (startedAt !== null && Date.now() - startedAt > DRIFT_POLL_LIMIT_MS) ? false : DRIFT_POLL_MS,
    refetchIntervalInBackground: false,
  });
  const finishedRun = query.data?.run_id ?? null;
  // When the run's report exists, the latest report, history, health ("run in progress")
  // and drift gauges are stale: refresh them once.
  useEffect(() => {
    if (!finishedRun) return;
    for (const queryKey of [queryKeys.monitoring.drift(), queryKeys.monitoring.health, queryKeys.monitoring.metrics, ["monitoring", "drift-history"]]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [finishedRun, queryClient]);
  return query;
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
    placeholderData: keepPreviousData,
  });
}

export function useRunDrift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: runDrift,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.all }),
  });
}
