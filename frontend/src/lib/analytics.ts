/**
 * Pure transformations for the overview dashboard. No fetching here: inputs are
 * API responses (or their absence), outputs are view models. Anything the API
 * does not provide is returned as `null` (rendered as "unavailable"), never guessed.
 */
import type { ConnectionState } from "@/hooks/use-api-health";
import type { DriftRunReport, MonitoringHealth, PredictionSummaryReport, ProbabilityBin } from "@/types/monitoring";

// ------------------------------------------------------------ historical totals

/** Totals over every stored record, from the `total` of paginated list endpoints. */
export interface HistoricalTotals {
  transactions: number | null;
  fraudPredictions: number | null;
  legitimatePredictions: number | null;
  openAlerts: number | null;
}

export interface HistoricalKpis extends HistoricalTotals {
  /** Share of stored predictions classified as FRAUD (0-100). Not a confirmed fraud rate. */
  fraudDetectionRate: number | null;
  /** Predictions with a decision, i.e. fraud + legitimate. */
  scoredPredictions: number | null;
}

export function computeHistoricalKpis(totals: HistoricalTotals): HistoricalKpis {
  const { fraudPredictions: fraud, legitimatePredictions: legitimate } = totals;
  const scored = fraud !== null && legitimate !== null ? fraud + legitimate : null;
  return {
    ...totals,
    scoredPredictions: scored,
    fraudDetectionRate: scored ? (100 * (fraud as number)) / scored : null,
  };
}

// ------------------------------------------------------------ time series

export interface ActivityPoint {
  bucketStart: string;
  timestamp: number;
  total: number;
  fraud: number;
  legitimate: number;
  /** 0-100, or null for an empty bucket (no predictions, so no rate). */
  fraudPct: number | null;
}

const UNIT_MS = { hour: 3_600_000, day: 86_400_000 } as const;

function floorUtc(time: number, unit: "hour" | "day"): number {
  const date = new Date(time);
  if (unit === "hour") date.setUTCMinutes(0, 0, 0);
  else date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * The backend returns only buckets that contain predictions (GROUP BY on
 * date_trunc in UTC). Buckets inside the window with no row truly had zero
 * predictions, so they are filled with 0 to keep the time axis continuous.
 * No values are interpolated or derived from totals.
 */
export function buildActivitySeries(report: Pick<PredictionSummaryReport, "window" | "timeline" | "timeline_unit">): ActivityPoint[] {
  const unit = report.timeline_unit;
  const step = UNIT_MS[unit];
  const start = Date.parse(report.window.start);
  const end = Date.parse(report.window.end);
  const byBucket = new Map(report.timeline.map((point) => [Date.parse(point.bucket_start), point]));

  const times = new Set<number>(byBucket.keys());
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    for (let t = floorUtc(start, unit); t < end; t += step) times.add(t);
  }

  return Array.from(times)
    .sort((a, b) => a - b)
    .map((timestamp) => {
      const point = byBucket.get(timestamp);
      const total = point?.total ?? 0;
      const fraud = point?.fraud ?? 0;
      return {
        bucketStart: new Date(timestamp).toISOString(),
        timestamp,
        total,
        fraud,
        legitimate: total - fraud,
        fraudPct: total > 0 ? (100 * fraud) / total : null,
      };
    });
}

export interface ProbabilityBar extends ProbabilityBin {
  /** Bin centre on the 0-1 axis. */
  mid: number;
  label: string;
}

export function buildProbabilityBars(bins: ProbabilityBin[]): ProbabilityBar[] {
  return bins.map((bin) => ({
    ...bin,
    mid: Math.round(((bin.lower + bin.upper) / 2) * 1000) / 1000,
    label: `${bin.lower.toFixed(1)}–${bin.upper.toFixed(1)}`,
  }));
}

// ------------------------------------------------------------ system health

export type HealthLevel = "healthy" | "degraded" | "unavailable" | "unknown";

export interface HealthItem {
  key: "api" | "model" | "database" | "drift";
  label: string;
  level: HealthLevel;
  detail: string;
}

export interface HealthInputs {
  api: ConnectionState;
  /** `model_loaded` from GET /health, when it answered. */
  apiModelLoaded: boolean | null;
  /** GET /monitoring/health body (also returned with 503 when degraded); null if unavailable. */
  monitoring: MonitoringHealth | null;
  monitoringFailed: boolean;
}

export function deriveSystemHealth({ api, apiModelLoaded, monitoring, monitoringFailed }: HealthInputs): HealthItem[] {
  const apiItem: HealthItem = {
    key: "api",
    label: "API",
    level: api === "connected" ? "healthy" : api === "degraded" ? "degraded" : api === "disconnected" ? "unavailable" : "unknown",
    detail:
      api === "connected"
        ? "Responding to health checks."
        : api === "degraded"
          ? "Responding, but the model is not loaded."
          : api === "disconnected"
            ? "Not responding."
            : "Checking…",
  };

  // Model and database come only from the monitoring health check (never inferred
  // from the API merely responding).
  const unknownDetail = monitoringFailed || api === "disconnected" ? "Status could not be retrieved." : "Checking…";

  let modelItem: HealthItem;
  if (!monitoring) {
    modelItem = { key: "model", label: "Fraud model", level: apiModelLoaded === false ? "unavailable" : "unknown", detail: apiModelLoaded === false ? "Not loaded." : unknownDetail };
  } else if (monitoring.model.status === "up" && apiModelLoaded !== false) {
    modelItem = { key: "model", label: "Fraud model", level: "healthy", detail: "Loaded and serving predictions." };
  } else {
    modelItem = { key: "model", label: "Fraud model", level: "unavailable", detail: monitoring.model.detail ?? "Not loaded." };
  }

  const databaseItem: HealthItem = !monitoring
    ? { key: "database", label: "Database", level: "unknown", detail: unknownDetail }
    : monitoring.database.status === "up"
      ? { key: "database", label: "Database", level: "healthy", detail: "Reachable." }
      : { key: "database", label: "Database", level: "unavailable", detail: monitoring.database.detail ?? "Unreachable." };

  let driftItem: HealthItem;
  if (!monitoring) {
    driftItem = { key: "drift", label: "Drift monitoring", level: "unknown", detail: unknownDetail };
  } else if (monitoring.reference_data.status !== "available") {
    driftItem = { key: "drift", label: "Drift monitoring", level: "degraded", detail: "Reference data unavailable; data drift cannot be evaluated." };
  } else if (monitoring.drift_run_in_progress) {
    driftItem = { key: "drift", label: "Drift monitoring", level: "healthy", detail: "A drift run is in progress." };
  } else if (!monitoring.latest_drift_run) {
    driftItem = { key: "drift", label: "Drift monitoring", level: "unknown", detail: "No drift run has completed yet." };
  } else if (monitoring.latest_drift_run.status !== "completed") {
    driftItem = { key: "drift", label: "Drift monitoring", level: "degraded", detail: "The latest drift run failed." };
  } else {
    driftItem = { key: "drift", label: "Drift monitoring", level: "healthy", detail: "Reference data available; latest run completed." };
  }

  return [apiItem, modelItem, databaseItem, driftItem];
}

/** Outcome statuses of a drift report, for display. */
export function driftOutcome(report: DriftRunReport | null): { data: string | null; prediction: string | null } {
  return {
    data: report?.data_drift?.status ?? null,
    prediction: report?.prediction_drift?.status ?? null,
  };
}
