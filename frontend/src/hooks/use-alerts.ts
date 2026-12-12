"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getAlert, listAlerts, updateAlert } from "@/services/alerts";
import type { AlertListParams, AlertUpdate } from "@/types/alert";

export function useAlerts(params: AlertListParams) {
  return useQuery({
    queryKey: queryKeys.alerts.list(params),
    queryFn: ({ signal }) => listAlerts(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useAlert(id: number | null) {
  return useQuery({
    queryKey: queryKeys.alerts.detail(id ?? 0),
    queryFn: ({ signal }) => getAlert(id as number, signal),
    enabled: id !== null,
  });
}

/** Number of OPEN alerts (uses the list endpoint's `total`; fetches one row). */
export function useOpenAlertCount() {
  return useQuery({
    queryKey: queryKeys.alerts.openCount,
    queryFn: ({ signal }) => listAlerts({ status: "OPEN", limit: 1 }, signal),
    select: (page) => page.total,
    refetchInterval: 60_000,
  });
}

export function useUpdateAlert() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: number; update: AlertUpdate }) => updateAlert(id, update),
    onSuccess: (alert) => {
      queryClient.setQueryData(queryKeys.alerts.detail(alert.id), alert);
      void queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.predictions.all });
    },
  });
}
