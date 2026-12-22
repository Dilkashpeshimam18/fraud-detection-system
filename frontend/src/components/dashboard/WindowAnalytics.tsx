"use client";

import { BarChart3, Gauge, Percent, ShieldAlert } from "lucide-react";
import { useMemo } from "react";
import { ActivityChart } from "@/components/charts/ActivityChart";
import { ProbabilityHistogram } from "@/components/charts/ProbabilityHistogram";
import { Card, CardBody, CardHeader, EmptyState, ErrorState, Skeleton, StatCard } from "@/components/ui";
import { Segmented } from "@/components/ui/Segmented";
import { OVERVIEW_REFRESH_MS } from "@/hooks/use-overview";
import { usePredictionSummary } from "@/hooks/use-monitoring";
import { buildActivitySeries, buildProbabilityBars } from "@/lib/analytics";
import { formatNumber, formatPercent, formatProbability } from "@/lib/utils";
import { DecisionSplit } from "./DecisionSplit";
import { GroundTruthPanel } from "./GroundTruthPanel";
import styles from "./Overview.module.css";
import { SectionHeading } from "./SectionHeading";

export const WINDOW_OPTIONS = [
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
] as const;
export type OverviewWindow = (typeof WINDOW_OPTIONS)[number]["value"];

function ChartSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Skeleton width={180} height={14} />
      <Skeleton height={240} />
    </div>
  );
}

/** Statistics over predictions created inside the selected window (GET /monitoring/predictions/summary). */
export function WindowAnalytics({ window, onWindowChange }: { window: OverviewWindow; onWindowChange: (window: OverviewWindow) => void }) {
  const query = usePredictionSummary(window, { refetchInterval: OVERVIEW_REFRESH_MS });
  const summary = query.data;
  const label = WINDOW_OPTIONS.find((option) => option.value === window)?.label ?? window;
  const activity = useMemo(() => (summary ? buildActivitySeries(summary) : []), [summary]);
  const bars = useMemo(() => (summary ? buildProbabilityBars(summary.probability_distribution) : []), [summary]);
  const thresholds = summary ? Array.from(new Set(summary.models.map((model) => model.threshold))) : [];
  const empty = summary?.total_predictions === 0;
  const retry = () => void query.refetch();

  return (
    <section className={styles.section} aria-labelledby="window-heading">
      <SectionHeading
        id="window-heading"
        title="Prediction activity"
        scope={`Last ${label} · predictions`}
        scopeTone="info"
        description="Predictions created in the selected window. Buckets and timestamps are in UTC."
        actions={<Segmented label="Time window" options={WINDOW_OPTIONS} value={window} onChange={onWindowChange} />}
      />

      {query.isError && !summary ? (
        <Card>
          <ErrorState error={query.error} title="Prediction statistics unavailable" onRetry={retry} retrying={query.isFetching} />
        </Card>
      ) : (
        <>
          <div className={styles.kpis4}>
            <StatCard label="Predictions" icon={<BarChart3 size={14} />} tone="primary" loading={query.isPending} value={formatNumber(summary?.total_predictions)} hint={`Scored in the last ${label}`} />
            <StatCard label="Predicted fraud" icon={<ShieldAlert size={14} />} tone="danger" loading={query.isPending} value={formatNumber(summary?.fraud_count)} hint="Classified as fraud in this window" />
            <StatCard
              label="Fraud detection rate"
              icon={<Percent size={14} />}
              tone="analytics"
              loading={query.isPending}
              unavailable={empty && "No predictions in this window."}
              value={formatPercent(summary?.fraud_pct, 2)}
              hint="Share of predictions classified as fraud"
            />
            <StatCard
              label="Average fraud probability"
              icon={<Gauge size={14} />}
              tone="neutral"
              loading={query.isPending}
              unavailable={empty && "No predictions in this window."}
              value={formatProbability(summary?.average_fraud_probability)}
              hint="Mean model score across the window"
            />
          </div>

          <div className={styles.chartRow}>
            <Card>
              <CardHeader title="Transaction activity" description={`Predictions per ${summary?.timeline_unit ?? "bucket"}, split by model decision.`} />
              <CardBody>
                {query.isPending ? (
                  <ChartSkeleton label="Loading transaction activity" />
                ) : empty ? (
                  <EmptyState compact icon={<BarChart3 size={20} />} title={`No predictions in the last ${label}`} description="Choose a longer window, or score transactions to see activity here." />
                ) : (
                  <ActivityChart data={activity} unit={summary!.timeline_unit} />
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Fraud vs legitimate" description="Model decisions in this window." />
              <CardBody>
                {query.isPending ? (
                  <ChartSkeleton label="Loading decision split" />
                ) : empty ? (
                  <EmptyState compact title="No decisions to compare" description={`No predictions in the last ${label}.`} />
                ) : (
                  <DecisionSplit summary={summary!} />
                )}
              </CardBody>
            </Card>
          </div>

          <div className={styles.twoCol}>
            <Card>
              <CardHeader title="Fraud probability distribution" description="How model scores are spread, in 10 fixed bins." />
              <CardBody>
                {query.isPending ? (
                  <ChartSkeleton label="Loading probability distribution" />
                ) : empty ? (
                  <EmptyState compact title="No scores to show" description={`No predictions in the last ${label}.`} />
                ) : (
                  <ProbabilityHistogram data={bars} threshold={thresholds.length === 1 ? thresholds[0]! : null} />
                )}
              </CardBody>
            </Card>
            <GroundTruthPanel window={window} />
          </div>
        </>
      )}
    </section>
  );
}
