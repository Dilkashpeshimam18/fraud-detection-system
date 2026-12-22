"use client";

import { computeHistoricalKpis, type HistoricalKpis } from "@/lib/analytics";
import { useAlerts, useOpenAlertCount } from "./use-alerts";
import { usePredictions } from "./use-predictions";
import { useTransactions } from "./use-transactions";

/** Overview polling: once a minute, paused while the tab is hidden (TanStack default). */
export const OVERVIEW_REFRESH_MS = 60_000;
export const RECENT_LIMIT = 5;

/**
 * Historical database totals from the `total` field of paginated endpoints.
 * Each request fetches at most RECENT_LIMIT rows; nothing is downloaded in bulk.
 * The recent-transactions and recent-alerts queries are shared with the tables
 * on the overview (same query keys), so they are not requested twice.
 */
export function useHistoricalKpis() {
  const refresh = { refetchInterval: OVERVIEW_REFRESH_MS };
  const recentTransactions = useTransactions({ skip: 0, limit: RECENT_LIMIT }, refresh);
  const fraud = usePredictions({ limit: 1, decision: "FRAUD" }, refresh);
  const legitimate = usePredictions({ limit: 1, decision: "LEGITIMATE" }, refresh);
  const openAlerts = useOpenAlertCount();

  const kpis: HistoricalKpis = computeHistoricalKpis({
    transactions: recentTransactions.data?.total ?? null,
    fraudPredictions: fraud.data?.total ?? null,
    legitimatePredictions: legitimate.data?.total ?? null,
    openAlerts: openAlerts.data ?? null,
  });

  return {
    kpis,
    loading: {
      transactions: recentTransactions.isPending,
      fraud: fraud.isPending,
      legitimate: legitimate.isPending,
      openAlerts: openAlerts.isPending,
    },
    failed: {
      transactions: recentTransactions.isError,
      fraud: fraud.isError,
      legitimate: legitimate.isError,
      openAlerts: openAlerts.isError,
    },
    errors: [recentTransactions.error, fraud.error, legitimate.error, openAlerts.error].filter(Boolean),
    refetch: () => {
      void recentTransactions.refetch();
      void fraud.refetch();
      void legitimate.refetch();
      void openAlerts.refetch();
    },
  };
}

export function useRecentTransactions() {
  return useTransactions({ skip: 0, limit: RECENT_LIMIT }, { refetchInterval: OVERVIEW_REFRESH_MS });
}

export function useRecentAlerts() {
  return useAlerts({ skip: 0, limit: RECENT_LIMIT }, { refetchInterval: OVERVIEW_REFRESH_MS });
}
