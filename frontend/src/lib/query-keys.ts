import type { AlertListParams } from "@/types/alert";
import type { PageParams } from "@/types/api";
import type { PredictionListParams } from "@/types/prediction";

/** Central query-key factory so invalidation stays consistent. */
export const queryKeys = {
  health: ["health"] as const,
  transactions: {
    all: ["transactions"] as const,
    list: (params: PageParams) => ["transactions", "list", params] as const,
    detail: (id: number) => ["transactions", "detail", id] as const,
  },
  predictions: {
    all: ["predictions"] as const,
    list: (params: PredictionListParams) => ["predictions", "list", params] as const,
    detail: (id: number) => ["predictions", "detail", id] as const,
  },
  alerts: {
    all: ["alerts"] as const,
    list: (params: AlertListParams) => ["alerts", "list", params] as const,
    detail: (id: number) => ["alerts", "detail", id] as const,
    /** Counts via the list endpoint's `total` (limit=1), e.g. per status. */
    count: (params: Pick<AlertListParams, "status" | "is_reviewed">) => ["alerts", "count", params] as const,
  },
  model: {
    info: ["model", "info"] as const,
  },
  monitoring: {
    all: ["monitoring"] as const,
    health: ["monitoring", "health"] as const,
    metrics: ["monitoring", "metrics"] as const,
    summary: (window: string) => ["monitoring", "summary", window] as const,
    drift: (runId?: string) => ["monitoring", "drift", runId ?? "latest"] as const,
    driftHistory: (params: PageParams) => ["monitoring", "drift-history", params] as const,
    performance: (window: string) => ["monitoring", "performance", window] as const,
  },
} as const;
