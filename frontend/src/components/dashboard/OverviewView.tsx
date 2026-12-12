"use client";

import { Activity, BarChart3, Percent, ShieldAlert } from "lucide-react";
import { Card, CardBody, CardHeader, EmptyState, ErrorState, StatCard } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { useOpenAlertCount } from "@/hooks/use-alerts";
import { usePredictionSummary } from "@/hooks/use-monitoring";
import { cn, formatNumber, formatPercent, formatProbability } from "@/lib/utils";
import { SystemStatus } from "./SystemStatus";

const WINDOW = "24h";

export function OverviewView() {
  const summary = usePredictionSummary(WINDOW);
  const openAlerts = useOpenAlertCount();
  const data = summary.data;

  return (
    <div className={layout.stack}>
      <SystemStatus />

      <section aria-labelledby="activity-heading" className={layout.stack} style={{ gap: "var(--space-3)" }}>
        <h2 id="activity-heading" style={{ fontSize: "var(--text-md)" }}>
          Last 24 hours
        </h2>
        {summary.isError ? (
          <Card>
            <ErrorState error={summary.error} title="Activity summary unavailable" onRetry={() => void summary.refetch()} retrying={summary.isFetching} />
          </Card>
        ) : (
          <div className={cn(layout.grid, layout.cols4)}>
            <StatCard label="Transactions scored" icon={<Activity size={14} />} loading={summary.isPending} value={formatNumber(data?.total_predictions)} />
            <StatCard label="Flagged as fraud" icon={<ShieldAlert size={14} />} loading={summary.isPending} value={formatNumber(data?.fraud_count)} />
            <StatCard
              label="Fraud rate"
              icon={<Percent size={14} />}
              loading={summary.isPending}
              value={formatPercent(data?.fraud_pct)}
              hint={data && data.total_predictions === 0 ? "No predictions in this window" : undefined}
            />
            <StatCard
              label="Open alerts"
              icon={<ShieldAlert size={14} />}
              loading={openAlerts.isPending}
              value={openAlerts.isError ? "—" : formatNumber(openAlerts.data)}
              hint={data?.average_fraud_probability != null ? `Mean fraud probability ${formatProbability(data.average_fraud_probability)}` : undefined}
            />
          </div>
        )}
      </section>

      <Card>
        <CardHeader title="Fraud analytics" description="Trends, score distributions and model comparisons." />
        <CardBody>
          <EmptyState
            icon={<BarChart3 size={20} />}
            title="Analytics dashboards are coming next"
            description="Charts for prediction volume, fraud rate over time and probability distribution will be added in the next milestone, built on the monitoring endpoints already connected here."
          />
        </CardBody>
      </Card>
    </div>
  );
}
