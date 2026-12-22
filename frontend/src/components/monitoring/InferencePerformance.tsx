"use client";

import { Card, CardHeader, ErrorState, Skeleton } from "@/components/ui";
import { usePredictionSummary } from "@/hooks/use-monitoring";
import { formatNumber } from "@/lib/utils";
import styles from "./Monitoring.module.css";

function ms(value: number | null | undefined): string | null {
  return value === null || value === undefined || !Number.isFinite(value) ? null : `${value.toFixed(1)} ms`;
}

function sampleText(transactions: number, requests: number | null | undefined): string {
  const tx = `${formatNumber(transactions)} ${transactions === 1 ? "transaction" : "transactions"}`;
  if (requests === null || requests === undefined) return `${tx} sampled.`;
  return `${tx} from ${formatNumber(requests)} scoring ${requests === 1 ? "request" : "requests"}.`;
}

/** Per-transaction inference latency recorded in the API process (resets on restart). */
export function InferencePerformance() {
  const query = usePredictionSummary("24h");
  const latency = query.data?.latency;
  const empty = latency && latency.sample_size === 0;
  const items: [string, string | null][] = [
    ["Mean", ms(latency?.mean_ms)],
    ["p50", ms(latency?.p50_ms)],
    ["p95", ms(latency?.p95_ms)],
    ["p99", ms(latency?.p99_ms)],
  ];
  return (
    <Card>
      <CardHeader title="Inference latency" description="Model scoring time per transaction, measured inside the API process." />
      {query.isError && !latency ? (
        <ErrorState compact error={query.error} title="Latency unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : (
        <>
          <div className={styles.metrics}>
            {items.map(([label, value]) => (
              <div key={label} className={styles.metric}>
                <span className={styles.metricLabel}>{label}</span>
                {!latency ? (
                  <Skeleton width={64} height={20} />
                ) : value === null ? (
                  <span className={styles.metricUnavailable}>Unavailable</span>
                ) : (
                  <span className={styles.metricValue}>{value}</span>
                )}
              </div>
            ))}
          </div>
          <p className={styles.footnote}>
            {latency
              ? empty
                ? "No transactions scored since the API process started, so there is no latency sample. Values are not shown as zero."
                : `${sampleText(latency.sample_size, latency.request_count)} Batch rows use their request's average per-row time. Source: ${latency.source}.`
              : "Loading…"}
          </p>
        </>
      )}
    </Card>
  );
}
