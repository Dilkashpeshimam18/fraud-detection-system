"use client";

import { ArrowLeftRight, BellRing, CheckCircle2, Percent, ShieldAlert } from "lucide-react";
import { StatCard } from "@/components/ui";
import { useHistoricalKpis } from "@/hooks/use-overview";
import { formatNumber, formatPercent } from "@/lib/utils";
import styles from "./Overview.module.css";
import { SectionHeading } from "./SectionHeading";

const FAILED = "Could not load from the API.";

/** All-time totals of stored records (database), from paginated `total` counts. */
export function HistoricalKpis() {
  const { kpis, loading, failed } = useHistoricalKpis();
  const rateUnavailable = failed.fraud || failed.legitimate ? FAILED : kpis.scoredPredictions === 0 ? "No predictions stored yet." : null;

  return (
    <section className={styles.section} aria-labelledby="historical-heading">
      <SectionHeading
        id="historical-heading"
        title="Records to date"
        scope="All time · database"
        description="Totals across every stored transaction, prediction and alert. Fraud figures are model predictions, not confirmed fraud."
      />
      <div className={styles.kpis5}>
        <StatCard
          label="Total transactions"
          icon={<ArrowLeftRight size={14} />}
          tone="primary"
          loading={loading.transactions}
          unavailable={failed.transactions && FAILED}
          value={formatNumber(kpis.transactions)}
          hint="Transactions received for scoring"
        />
        <StatCard
          label="Fraud detections"
          icon={<ShieldAlert size={14} />}
          tone="danger"
          loading={loading.fraud}
          unavailable={failed.fraud && FAILED}
          value={formatNumber(kpis.fraudPredictions)}
          hint="Predictions classified as fraud"
        />
        <StatCard
          label="Legitimate transactions"
          icon={<CheckCircle2 size={14} />}
          tone="success"
          loading={loading.legitimate}
          unavailable={failed.legitimate && FAILED}
          value={formatNumber(kpis.legitimatePredictions)}
          hint="Predictions classified as legitimate"
        />
        <StatCard
          label="Fraud detection rate"
          icon={<Percent size={14} />}
          tone="analytics"
          loading={loading.fraud || loading.legitimate}
          unavailable={rateUnavailable}
          value={formatPercent(kpis.fraudDetectionRate, 2)}
          hint={`Share of ${formatNumber(kpis.scoredPredictions)} predictions flagged as fraud`}
        />
        <StatCard
          label="Open fraud alerts"
          icon={<BellRing size={14} />}
          tone="warning"
          loading={loading.openAlerts}
          unavailable={failed.openAlerts && FAILED}
          value={formatNumber(kpis.openAlerts)}
          hint="Alerts awaiting review"
        />
      </div>
    </section>
  );
}
