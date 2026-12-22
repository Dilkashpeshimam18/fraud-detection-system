/**
 * Monitoring types, mirroring src/api/monitoring_schemas.py and src/monitoring/reports.py.
 */
import type { IsoDateTime } from "./api";

// ---------------------------------------------------------------- health

export interface ComponentStatus {
  status: "up" | "down" | "available" | "unavailable";
  detail: string | null;
}

export interface LatestDriftRun {
  run_id: string;
  status: string;
  completed_at: IsoDateTime;
}

/** GET /monitoring/health — returned with HTTP 503 when status is "degraded". */
export interface MonitoringHealth {
  status: "healthy" | "degraded";
  model: ComponentStatus;
  database: ComponentStatus;
  reference_data: ComponentStatus;
  drift_run_in_progress: boolean;
  latest_drift_run: LatestDriftRun | null;
}

// ---------------------------------------------------------------- metrics snapshot

export type DriftGaugeState = "drift" | "no_drift" | "not_evaluable" | "never_run";

/** GET /monitoring/metrics — in-process counters that reset when the API restarts. */
export interface MetricsSnapshot {
  scope: string;
  http_requests_total: number;
  http_errors_total: number;
  predictions_total: number;
  fraud_predictions: number;
  legitimate_predictions: number;
  fraud_detection_rate: number | null;
  batch_requests: number;
  transactions_processed: number;
  alerts_created: number;
  database_failures: number;
  database_up: boolean | null;
  data_drift_status: DriftGaugeState;
  prediction_drift_status: DriftGaugeState;
  drift_last_run: IsoDateTime | null;
}

// ---------------------------------------------------------------- prediction summary

export interface TimeWindow {
  label: string;
  start: IsoDateTime;
  end: IsoDateTime;
}

export interface ProbabilityBin {
  lower: number;
  upper: number;
  count: number;
  share: number | null;
}

export interface ModelBreakdown {
  model_name: string;
  model_version: string;
  threshold: number;
  total: number;
  fraud: number;
  fraud_pct: number;
}

export interface TimelinePoint {
  bucket_start: IsoDateTime;
  total: number;
  fraud: number;
  fraud_pct: number;
}

export interface LatencySummary {
  source: string;
  /** Transactions scored in the window; batch rows count individually. */
  sample_size: number;
  /** Scoring requests those transactions arrived in (absent on older API builds). */
  request_count?: number | null;
  mean_ms: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
}

/** GET /monitoring/predictions/summary?window=24h. Percentages are 0-100. */
export interface PredictionSummaryReport {
  window: TimeWindow;
  total_predictions: number;
  fraud_count: number;
  legitimate_count: number;
  fraud_pct: number | null;
  legitimate_pct: number | null;
  average_fraud_probability: number | null;
  min_fraud_probability: number | null;
  max_fraud_probability: number | null;
  probability_distribution: ProbabilityBin[];
  models: ModelBreakdown[];
  timeline_unit: "hour" | "day";
  timeline: TimelinePoint[];
  latency: LatencySummary;
}

// ---------------------------------------------------------------- drift

export interface FeatureDrift {
  feature: string;
  status: "drift" | "no_drift" | "insufficient_data";
  drift_detected: boolean | null;
  psi: number | null;
  psi_severity: "none" | "moderate" | "significant" | null;
  ks_statistic: number | null;
  ks_pvalue: number | null;
  reference_mean: number | null;
  current_mean: number | null;
  reference_std: number | null;
  current_std: number | null;
  current_samples: number;
  current_missing_share: number;
  constant_in_reference: boolean;
  constant_in_current: boolean;
}

export interface DataDriftReport {
  status: "drift_detected" | "no_drift" | "insufficient_data";
  dataset_drift: boolean | null;
  window: TimeWindow | null;
  reference_rows: number | null;
  current_rows: number;
  evaluated_features: number;
  drifted_features_count: number;
  drift_share: number | null;
  drifted_features: string[];
  method: string;
  thresholds: Record<string, number>;
  features: FeatureDrift[];
  notes: string[];
}

export interface DistributionComparison {
  lower: number;
  upper: number;
  baseline_share: number | null;
  current_share: number | null;
}

export interface PredictionDriftReport {
  status: "drift_detected" | "stable" | "insufficient_data";
  drift_detected: boolean | null;
  current_window: TimeWindow | null;
  baseline_window: TimeWindow | null;
  current_count: number;
  baseline_count: number;
  current_fraud_pct: number | null;
  baseline_fraud_pct: number | null;
  current_legitimate_pct: number | null;
  baseline_legitimate_pct: number | null;
  fraud_pct_change_pp: number | null;
  fraud_rate_z: number | null;
  fraud_rate_pvalue: number | null;
  current_mean_probability: number | null;
  baseline_mean_probability: number | null;
  probability_psi: number | null;
  probability_ks_statistic: number | null;
  probability_ks_pvalue: number | null;
  distribution: DistributionComparison[];
  reasons: string[];
  thresholds: Record<string, number>;
  interpretation: string;
}

/** GET /monitoring/drift (latest, or ?run_id=). 404 when no report exists yet. */
export interface DriftRunReport {
  run_id: string;
  status: "completed" | "failed";
  trigger: "api" | "scheduled" | "manual";
  started_at: IsoDateTime;
  completed_at: IsoDateTime;
  data_drift: DataDriftReport | null;
  prediction_drift: PredictionDriftReport | null;
  error: string | null;
}

/** Item of GET /monitoring/drift/history. */
export interface DriftRunSummary {
  run_id: string;
  status: "completed" | "failed";
  trigger: string;
  started_at: IsoDateTime;
  completed_at: IsoDateTime;
  data_drift_status: string | null;
  prediction_drift_status: string | null;
  drifted_features_count: number | null;
}

/** POST /monitoring/drift/run body; omitted windows use server defaults. */
export interface DriftRunRequest {
  data_window?: string;
  prediction_window?: string;
  baseline_window?: string;
}

/** POST /monitoring/drift/run -> 202 (409 if a run is in progress). */
export interface DriftRunAccepted {
  run_id: string;
  status: "accepted";
  detail: string;
  report_url: string;
}

// ---------------------------------------------------------------- performance & labels

export interface ConfusionMatrix {
  true_negatives: number;
  false_positives: number;
  false_negatives: number;
  true_positives: number;
}

export interface ClassificationMetrics {
  sample_size: number;
  positive_labels: number;
  precision: number | null;
  recall: number | null;
  f1_score: number | null;
  roc_auc: number | null;
  pr_auc: number | null;
  confusion_matrix: ConfusionMatrix;
}

/** Offline held-out results, reported verbatim (never a live measurement). */
export interface HoldoutResults {
  source: string;
  note: string;
  metrics: Record<string, number | string>;
}

/** GET /monitoring/performance?window=30d. */
export interface PerformanceReport {
  window: TimeWindow;
  status: "no_ground_truth" | "insufficient_labels" | "available";
  total_predictions: number;
  labeled_predictions: number;
  label_coverage: number | null;
  min_labels_required: number;
  live_metrics: ClassificationMetrics | null;
  warnings: string[];
  historical_holdout: HoldoutResults | null;
}

/** PUT /monitoring/labels/{prediction_id} body. */
export interface LabelInput {
  actual_label: 0 | 1;
  /** ^[a-z0-9_-]{1,50}$, e.g. "chargeback" or "analyst_review". */
  label_source: string;
  /** Timezone-aware, not in the future; defaults to now on the server. */
  labeled_at?: IsoDateTime;
}

export interface LabelResponse {
  prediction_id: number;
  actual_label: 0 | 1;
  label_source: string;
  labeled_at: IsoDateTime;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}
