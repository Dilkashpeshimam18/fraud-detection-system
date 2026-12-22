"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getModelInfo } from "@/services/model";

/** Loaded-model metadata. It only changes when the API restarts, so it is not polled. */
export function useModelInfo() {
  return useQuery({
    queryKey: queryKeys.model.info,
    queryFn: ({ signal }) => getModelInfo(signal),
    staleTime: 5 * 60_000,
  });
}
