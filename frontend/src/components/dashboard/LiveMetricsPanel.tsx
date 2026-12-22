"use client";

import { Card, CardHeader, ErrorState, Skeleton } from "@/components/ui";
import { useMetricsSnapshot } from "@/hooks/use-monitoring";
import { formatNumber, formatPercent } from "@/lib/utils";
import styles from "./Overview.module.css";

function Metric({ label, value, loading }: { label: string; value: string; loading: boolean }) {
  return (
    <div className={styles.metric}>
      <span className={styles.metricLabel}>{label}</span>
      <span className={styles.metricValue}>{loading ? <Skeleton width={56} height={20} /> : value}</span>
    </div>
  );
}

/** In-process counters from GET /monitoring/metrics. They reset when the API restarts. */
export function LiveMetricsPanel() {
  const query = useMetricsSnapshot();
  const m = query.data;
  const errorRate = m && m.http_requests_total > 0 ? formatPercent((100 * m.http_errors_total) / m.http_requests_total, 2) : "—";
  return (
    <Card>
      <CardHeader title="Live API metrics" description="Counters since the API process last started; they reset on restart. Durable history is in Prometheus." />
      {query.isError ? (
        <ErrorState compact error={query.error} title="Live metrics unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : (
        <div className={styles.metrics}>
          <Metric label="HTTP requests" value={formatNumber(m?.http_requests_total)} loading={query.isPending} />
          <Metric label="HTTP errors" value={formatNumber(m?.http_errors_total)} loading={query.isPending} />
          <Metric label="Error rate" value={errorRate} loading={query.isPending} />
          <Metric label="Predictions served" value={formatNumber(m?.predictions_total)} loading={query.isPending} />
          <Metric label="Alerts created" value={formatNumber(m?.alerts_created)} loading={query.isPending} />
          <Metric label="Database failures" value={formatNumber(m?.database_failures)} loading={query.isPending} />
        </div>
      )}
    </Card>
  );
}
