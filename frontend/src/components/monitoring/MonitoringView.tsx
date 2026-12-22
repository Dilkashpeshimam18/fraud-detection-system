"use client";

import { Info } from "lucide-react";
import { SectionHeading } from "@/components/dashboard/SectionHeading";
import { LiveMetricsPanel } from "@/components/dashboard/LiveMetricsPanel";
import { SystemStatus } from "@/components/dashboard/SystemStatus";
import { GroundTruthPerformance } from "@/components/model/GroundTruthPerformance";
import layout from "@/components/ui/Layout.module.css";
import { DriftMonitoring } from "./DriftMonitoring";
import { InferencePerformance } from "./InferencePerformance";
import { PredictionMonitoring } from "./PredictionMonitoring";
import { WindowComparison } from "./WindowComparison";
import styles from "./Monitoring.module.css";

const DISTINCTIONS = [
  "Predicted fraud is the model's decision, not ground-truth fraud.",
  "Prediction drift means the score distribution changed; it does not by itself mean the model got worse.",
  "Resolving an alert is not a verified fraud label; only recorded ground-truth labels measure performance.",
  "In-process counters and latency reset when the API restarts; durable history is in Prometheus.",
  "Metrics the API cannot provide are shown as unavailable, never as zero.",
];

export function MonitoringView() {
  return (
    <div className={layout.stack} style={{ gap: "var(--space-8)" }}>
      <div className={layout.note}>
        <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <ul style={{ margin: 0, paddingLeft: "var(--space-4)", display: "flex", flexDirection: "column", gap: 2 }}>
          {DISTINCTIONS.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </div>

      <section className={styles.section} aria-labelledby="service-heading">
        <SectionHeading
          id="service-heading"
          title="Service health"
          scope="Live · current process"
          scopeTone="success"
          description="API, model, database and drift-monitoring status, request counters and inference latency."
        />
        <div className={styles.twoCol}>
          <SystemStatus />
          <div className={layout.stack} style={{ gap: "var(--space-4)" }}>
            <LiveMetricsPanel />
            <InferencePerformance />
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="predictions-heading">
        <SectionHeading
          id="predictions-heading"
          title="Prediction monitoring"
          scope="Time windows · stored predictions"
          scopeTone="info"
          description="Computed by the API from stored predictions. Timestamps and buckets are in UTC."
        />
        <WindowComparison />
        <PredictionMonitoring />
      </section>

      <section className={styles.section} aria-labelledby="drift-heading">
        <SectionHeading id="drift-heading" title="Drift monitoring" scope="Stored drift reports" scopeTone="analytics" description="Reports are read from storage; a run is computed only when started." />
        <DriftMonitoring />
      </section>

      <section className={styles.section} aria-labelledby="performance-heading">
        <SectionHeading
          id="performance-heading"
          title="Performance monitoring"
          scope="Ground-truth labels"
          description="Live precision and recall appear only once enough confirmed outcomes are recorded."
        />
        <GroundTruthPerformance />
      </section>
    </div>
  );
}
