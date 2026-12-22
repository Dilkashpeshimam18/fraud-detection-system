"use client";

import { useMemo, useState } from "react";
import { ActivityChart } from "@/components/charts/ActivityChart";
import { ProbabilityHistogram } from "@/components/charts/ProbabilityHistogram";
import { Card, CardBody, CardHeader, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { Segmented } from "@/components/ui/Segmented";
import { WINDOW_OPTIONS, type OverviewWindow } from "@/components/dashboard/WindowAnalytics";
import { usePredictionSummary } from "@/hooks/use-monitoring";
import { buildActivitySeries, buildProbabilityBars } from "@/lib/analytics";
import { formatNumber } from "@/lib/utils";
import styles from "./Monitoring.module.css";

function ChartPlaceholder({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <Skeleton height={240} />
    </div>
  );
}

/** Prediction counts over time and the score distribution for a selected window. */
export function PredictionMonitoring() {
  const [window, setWindow] = useState<OverviewWindow>("7d");
  const query = usePredictionSummary(window);
  const summary = query.data;
  const activity = useMemo(() => (summary ? buildActivitySeries(summary) : []), [summary]);
  const bars = useMemo(() => (summary ? buildProbabilityBars(summary.probability_distribution) : []), [summary]);
  const thresholds = summary ? Array.from(new Set(summary.models.map((m) => m.threshold))) : [];
  const empty = summary?.total_predictions === 0;
  const windowPicker = <Segmented label="Prediction window" options={WINDOW_OPTIONS} value={window} onChange={setWindow} />;

  if (query.isError && !summary) {
    return (
      <Card>
        <CardHeader title="Predictions over time" actions={windowPicker} />
        <ErrorState error={query.error} title="Prediction statistics unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Card>
    );
  }
  return (
    <div className={styles.chartRow}>
      <Card>
        <CardHeader
          title="Predictions over time"
          description={summary ? `${formatNumber(summary.total_predictions)} predictions · per ${summary.timeline_unit} (UTC)` : "Loading…"}
          actions={windowPicker}
        />
        <CardBody>
          {!summary ? (
            <ChartPlaceholder label="Loading prediction timeline" />
          ) : empty ? (
            <EmptyState compact title="No predictions in this window" description="Nothing was scored in the selected period." />
          ) : (
            <ActivityChart data={activity} unit={summary.timeline_unit} />
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Fraud probability distribution" description="Model scores in ten equal bins." />
        <CardBody>
          {!summary ? (
            <ChartPlaceholder label="Loading probability distribution" />
          ) : empty ? (
            <EmptyState compact title="No scores to show" />
          ) : (
            <ProbabilityHistogram data={bars} threshold={thresholds.length === 1 ? thresholds[0]! : null} />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
