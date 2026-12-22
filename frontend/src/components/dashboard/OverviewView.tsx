"use client";

import { useState } from "react";
import { HistoricalKpis } from "./HistoricalKpis";
import { LiveMetricsPanel } from "./LiveMetricsPanel";
import styles from "./Overview.module.css";
import { RecentAlerts } from "./RecentAlerts";
import { RecentTransactions } from "./RecentTransactions";
import { SectionHeading } from "./SectionHeading";
import { SystemStatus } from "./SystemStatus";
import { WindowAnalytics, type OverviewWindow } from "./WindowAnalytics";

/**
 * Overview, in three clearly separated data scopes:
 *  1. all-time database totals,  2. statistics for a time window,  3. live process metrics.
 */
export function OverviewView() {
  const [window, setWindow] = useState<OverviewWindow>("7d");
  return (
    <div className={styles.page}>
      <HistoricalKpis />
      <WindowAnalytics window={window} onWindowChange={setWindow} />
      <section className={styles.section} aria-labelledby="recent-heading">
        <SectionHeading id="recent-heading" title="Latest activity" scope="Newest records" description="The five most recent transactions and fraud alerts." />
        <div className={styles.tablesRow}>
          <RecentTransactions />
          <RecentAlerts />
        </div>
      </section>
      <section className={styles.section} aria-labelledby="system-heading">
        <SectionHeading id="system-heading" title="Platform status" scope="Live · current process" scopeTone="success" description="Current health of the API, model, database and drift monitoring." />
        <div className={styles.twoCol}>
          <SystemStatus />
          <LiveMetricsPanel />
        </div>
      </section>
    </div>
  );
}
