import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./errors";

/** Retry transient failures (network/timeout/502-504) at most twice; never 4xx. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return error instanceof ApiError ? error.isRetryable : false;
}

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: shouldRetry,
        retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 8_000),
        refetchOnWindowFocus: true,
      },
      mutations: {
        // Writes are never retried automatically (they persist records).
        retry: false,
      },
    },
  });
}
