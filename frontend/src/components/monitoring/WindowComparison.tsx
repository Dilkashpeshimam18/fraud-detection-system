"use client";

import { Card, CardHeader, DataTable, ErrorState, Skeleton, type Column } from "@/components/ui";
import { usePredictionSummary } from "@/hooks/use-monitoring";
import { formatNumber, formatPercent, formatProbability } from "@/lib/utils";
import type { PredictionSummaryReport } from "@/types/monitoring";

type ComparedWindow = "24h" | "7d" | "30d";
const LABEL: Record<ComparedWindow, string> = { "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days" };

interface Row {
  window: ComparedWindow;
  query: ReturnType<typeof usePredictionSummary>;
}

function cell(row: Row, render: (r: PredictionSummaryReport) => string) {
  if (row.query.data) return render(row.query.data);
  return row.query.isError ? "Unavailable" : <Skeleton width={48} height={12} />;
}

/** The same backend aggregate for three look-back windows, side by side (each window includes the shorter ones). */
export function WindowComparison() {
  const day = usePredictionSummary("24h");
  const week = usePredictionSummary("7d");
  const month = usePredictionSummary("30d");
  const rows: Row[] = [
    { window: "24h", query: day },
    { window: "7d", query: week },
    { window: "30d", query: month },
  ];
  const failed = rows.filter((r) => r.query.isError && !r.query.data);
  const columns: Column<Row>[] = [
    { key: "window", header: "Window", cell: (r) => LABEL[r.window] },
    { key: "total", header: "Predictions", cell: (r) => cell(r, (d) => formatNumber(d.total_predictions)), align: "right", numeric: true },
    { key: "fraud", header: "Predicted fraud", cell: (r) => cell(r, (d) => formatNumber(d.fraud_count)), align: "right", numeric: true },
    { key: "legit", header: "Predicted legitimate", cell: (r) => cell(r, (d) => formatNumber(d.legitimate_count)), align: "right", numeric: true },
    { key: "pct", header: "Predicted fraud rate", cell: (r) => cell(r, (d) => (d.fraud_pct === null ? "No predictions" : formatPercent(d.fraud_pct, 2))), align: "right", numeric: true },
    {
      key: "avg",
      header: "Avg. fraud probability",
      cell: (r) => cell(r, (d) => (d.average_fraud_probability === null ? "No predictions" : formatProbability(d.average_fraud_probability))),
      align: "right",
      numeric: true,
    },
  ];
  return (
    <Card>
      <CardHeader title="Window comparison" description="Prediction volume and mix over rolling windows ending now. Counts are model decisions, not confirmed outcomes." />
      {failed.length === rows.length ? (
        <ErrorState compact error={failed[0]!.query.error} title="Prediction summaries unavailable" onRetry={() => rows.forEach((r) => void r.query.refetch())} />
      ) : (
        <DataTable caption="Prediction statistics by window" columns={columns} rows={rows} rowKey={(r) => r.window} stackOnMobile />
      )}
    </Card>
  );
}
