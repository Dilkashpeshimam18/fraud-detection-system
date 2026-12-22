"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getAlert, listAlerts, updateAlert } from "@/services/alerts";
import type { AlertListParams, AlertStatus, AlertUpdate } from "@/types/alert";
import type { QueryRefreshOptions } from "./use-transactions";

export function useAlerts(params: AlertListParams, options: QueryRefreshOptions = {}) {
  return useQuery({
    queryKey: queryKeys.alerts.list(params),
    queryFn: ({ signal }) => listAlerts(params, signal),
    placeholderData: keepPreviousData,
    refetchInterval: options.refetchInterval,
  });
}

export function useAlert(id: number | null) {
  return useQuery({
    queryKey: queryKeys.alerts.detail(id ?? 0),
    queryFn: ({ signal }) => getAlert(id as number, signal),
    enabled: id !== null,
  });
}

type CountFilter = Pick<AlertListParams, "status" | "is_reviewed">;

/**
 * Number of alerts matching a filter, from the list endpoint's `total`
 * (one row is fetched). Shared key per filter, so identical counts are
 * requested once however many components show them.
 */
export function useAlertCount(filter: CountFilter, options: QueryRefreshOptions = {}) {
  return useQuery({
    queryKey: queryKeys.alerts.count(filter),
    queryFn: ({ signal }) => listAlerts({ ...filter, limit: 1 }, signal),
    select: (page) => page.total,
    refetchInterval: options.refetchInterval ?? 60_000,
  });
}

/** Number of OPEN alerts (header badge, overview, alert center). */
export function useOpenAlertCount() {
  return useAlertCount({ status: "OPEN" });
}

export interface AlertStats {
  counts: Record<AlertStatus, number | undefined> & { all: number | undefined; unreviewed: number | undefined };
  loading: boolean;
  failed: boolean;
}

/** Alert totals per status plus unreviewed, each from a backend count (never derived from a page). */
export function useAlertStats(): AlertStats {
  const all = useAlertCount({});
  const open = useOpenAlertCount();
  const review = useAlertCount({ status: "UNDER_REVIEW" });
  const resolved = useAlertCount({ status: "RESOLVED" });
  const unreviewed = useAlertCount({ is_reviewed: false });
  const queries = [all, open, review, resolved, unreviewed];
  return {
    counts: {
      all: all.data,
      OPEN: open.data,
      UNDER_REVIEW: review.data,
      RESOLVED: resolved.data,
      unreviewed: unreviewed.data,
    },
    loading: queries.some((q) => q.isPending),
    failed: queries.some((q) => q.isError),
  };
}

export function useUpdateAlert() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: number; update: AlertUpdate }) => updateAlert(id, update),
    onSuccess: (alert) => {
      queryClient.setQueryData(queryKeys.alerts.detail(alert.id), alert);
      // Lists, counts (header badge, overview, alert center) and prediction
      // records that embed the alert summary.
      void queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.predictions.all });
    },
  });
}
