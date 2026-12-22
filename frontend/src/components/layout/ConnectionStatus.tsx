"use client";

import { useApiHealth, type ConnectionState } from "@/hooks/use-api-health";
import { cn, formatRelativeTime } from "@/lib/utils";
import styles from "./ConnectionStatus.module.css";

const LABELS: Record<ConnectionState, string> = {
  checking: "Checking connection",
  connected: "Connected",
  degraded: "Connected · model not loaded",
  disconnected: "Disconnected",
};

/** Live API status from GET /health. Click to re-check immediately. */
export function ConnectionStatus() {
  const health = useApiHealth();
  const lastChecked = health.lastCheckedAt ? formatRelativeTime(new Date(health.lastCheckedAt).toISOString()) : null;
  const detail =
    health.state === "disconnected"
      ? `${health.error ?? "The API did not respond."}${lastChecked ? ` Last check ${lastChecked}.` : ""} Click to retry.`
      : health.state === "degraded"
        ? "The API is up but the fraud model is not loaded; predictions will fail."
        : health.state === "connected"
          ? `API healthy, model loaded.${lastChecked ? ` Checked ${lastChecked}.` : ""}`
          : "Contacting the fraud API…";

  return (
    <button
      type="button"
      className={cn(styles.status, styles[health.state])}
      onClick={health.refresh}
      title={detail}
      aria-label={`API status: ${LABELS[health.state]}. ${detail}`}
      data-state={health.state}
    >
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.label} aria-live="polite">
        {LABELS[health.state]}
      </span>
    </button>
  );
}
