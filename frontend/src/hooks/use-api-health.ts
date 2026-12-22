"use client";

import { useQuery } from "@tanstack/react-query";
import { healthPolling } from "@/lib/config";
import { toApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { getHealth } from "@/services/health";

export type ConnectionState = "checking" | "connected" | "degraded" | "disconnected";

export interface ApiHealth {
  state: ConnectionState;
  modelLoaded: boolean | null;
  /** Why the API is considered disconnected (never contains secrets). */
  error: string | null;
  lastCheckedAt: number | null;
  isRefreshing: boolean;
  refresh: () => void;
}

/**
 * Polls GET /health. "connected" is only reported when the real API answers 2xx
 * with status "healthy"; "degraded" means it answered but the model is not loaded.
 */
export function useApiHealth(): ApiHealth {
  const query = useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => getHealth(signal),
    retry: false,
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.status === "error" ? healthPolling.disconnectedMs : healthPolling.connectedMs,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  let state: ConnectionState;
  if (query.isPending) state = "checking";
  else if (query.isError) state = "disconnected";
  else if (query.data.status === "healthy" && query.data.model_loaded) state = "connected";
  else if (query.data.status === "healthy") state = "degraded";
  else state = "disconnected";

  return {
    state,
    modelLoaded: query.isSuccess ? query.data.model_loaded : null,
    error: query.isError ? toApiError(query.error).message : null,
    lastCheckedAt: query.isError ? query.errorUpdatedAt || null : query.dataUpdatedAt || null,
    isRefreshing: query.isFetching,
    refresh: () => void query.refetch(),
  };
}
