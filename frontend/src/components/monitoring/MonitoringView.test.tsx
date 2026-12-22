import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { getHealth } from "@/services/health";
import { getDriftReport, getMetricsSnapshot, getMonitoringHealth, getPerformance, getPredictionSummary, listDriftRuns, runDrift } from "@/services/monitoring";
import { page } from "@/test/fixtures";
import { renderWithClient } from "@/test/render";
import type { DriftRunReport, MonitoringHealth, PerformanceReport, PredictionSummaryReport } from "@/types/monitoring";
import { MonitoringView } from "./MonitoringView";

vi.mock("@/services/health", () => ({ getHealth: vi.fn() }));
vi.mock("@/services/monitoring", () => ({
  getMonitoringHealth: vi.fn(),
  getMetricsSnapshot: vi.fn(),
  getPredictionSummary: vi.fn(),
  getDriftReport: vi.fn(),
  listDriftRuns: vi.fn(),
  getPerformance: vi.fn(),
  runDrift: vi.fn(),
  recordLabel: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const HEALTH: MonitoringHealth = {
  status: "healthy",
  model: { status: "up", detail: null },
  database: { status: "up", detail: null },
  reference_data: { status: "available", detail: null },
  drift_run_in_progress: false,
  latest_drift_run: { run_id: "a".repeat(32), status: "completed", completed_at: "2026-12-11T13:48:16Z" },
};

const INSUFFICIENT: DriftRunReport = {
  run_id: "a".repeat(32),
  status: "completed",
  trigger: "api",
  started_at: "2026-12-11T13:48:15Z",
  completed_at: "2026-12-11T13:48:16Z",
  data_drift: {
    status: "insufficient_data",
    dataset_drift: null,
    window: null,
    reference_rows: 50000,
    current_rows: 7,
    evaluated_features: 0,
    drifted_features_count: 0,
    drift_share: null,
    drifted_features: [],
    method: "PSI + two-sample KS",
    thresholds: { min_samples: 100, psi_threshold: 0.2, ks_alpha: 0.05 },
    features: [],
    notes: ["Only 7 stored transactions in the window; at least 100 are required."],
  },
  prediction_drift: {
    status: "insufficient_data",
    drift_detected: null,
    current_window: null,
    baseline_window: null,
    current_count: 7,
    baseline_count: 0,
    current_fraud_pct: 0,
    baseline_fraud_pct: null,
    current_legitimate_pct: 100,
    baseline_legitimate_pct: null,
    fraud_pct_change_pp: null,
    fraud_rate_z: null,
    fraud_rate_pvalue: null,
    current_mean_probability: 0.01,
    baseline_mean_probability: null,
    probability_psi: null,
    probability_ks_statistic: null,
    probability_ks_pvalue: null,
    distribution: [],
    reasons: ["Baseline has 0 predictions; 50 required."],
    thresholds: { psi_threshold: 0.2, alpha: 0.05, min_samples: 50 },
    interpretation: "Prediction drift means the distribution of model outputs changed.",
  },
  error: null,
};

const DRIFTED: DriftRunReport = {
  ...INSUFFICIENT,
  run_id: "b".repeat(32),
  data_drift: {
    ...INSUFFICIENT.data_drift!,
    status: "drift_detected",
    dataset_drift: true,
    current_rows: 500,
    evaluated_features: 2,
    drifted_features_count: 1,
    drift_share: 0.5,
    notes: [],
    features: [
      { feature: "V3", status: "no_drift", drift_detected: false, psi: 0.05, psi_severity: "none", ks_statistic: 0.04, ks_pvalue: 0.6, reference_mean: 0, current_mean: 0.01, reference_std: 1, current_std: 1, current_samples: 500, current_missing_share: 0, constant_in_reference: false, constant_in_current: false },
      { feature: "V14", status: "drift", drift_detected: true, psi: 0.31, psi_severity: "significant", ks_statistic: 0.2, ks_pvalue: 0.000001, reference_mean: 0, current_mean: -1.2, reference_std: 1, current_std: 1.4, current_samples: 500, current_missing_share: 0, constant_in_reference: false, constant_in_current: false },
    ],
  },
};

function summary(window: string, overrides: Partial<PredictionSummaryReport> = {}): PredictionSummaryReport {
  return {
    window: { label: window, start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
    total_predictions: 0,
    fraud_count: 0,
    legitimate_count: 0,
    fraud_pct: null,
    legitimate_pct: null,
    average_fraud_probability: null,
    min_fraud_probability: null,
    max_fraud_probability: null,
    probability_distribution: [],
    models: [],
    timeline_unit: "hour",
    timeline: [],
    latency: { source: "in-process (resets on restart)", sample_size: 0 },
    ...overrides,
  } as PredictionSummaryReport;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getHealth).mockResolvedValue({ status: "healthy", model_loaded: true });
  vi.mocked(getMonitoringHealth).mockResolvedValue(HEALTH);
  vi.mocked(getMetricsSnapshot).mockResolvedValue({
    scope: "since API process start",
    http_requests_total: 10,
    http_errors_total: 1,
    predictions_total: 0,
    fraud_predictions: 0,
    legitimate_predictions: 0,
    fraud_detection_rate: null,
    batch_requests: 0,
    transactions_processed: 0,
    alerts_created: 0,
    database_failures: 0,
    database_up: true,
    data_drift_status: "not_evaluable",
    prediction_drift_status: "not_evaluable",
    drift_last_run: null,
  });
  vi.mocked(getPredictionSummary).mockImplementation(async (window = "24h") =>
    window === "7d" ? summary("7d", { total_predictions: 7, legitimate_count: 7, fraud_pct: 0, legitimate_pct: 100, average_fraud_probability: 0.012 }) : summary(window),
  );
  vi.mocked(getDriftReport).mockResolvedValue(INSUFFICIENT);
  vi.mocked(listDriftRuns).mockResolvedValue(page([], 0, 0, 10));
  vi.mocked(getPerformance).mockResolvedValue({ status: "no_ground_truth", total_predictions: 7, labeled_predictions: 0, label_coverage: 0, min_labels_required: 30, live_metrics: null, warnings: [], historical_holdout: null, window: { label: "30d", start: "", end: "" } } as PerformanceReport);
});

describe("MonitoringView", () => {
  it("derives health states without trusting API liveness for the model", async () => {
    vi.mocked(getMonitoringHealth).mockResolvedValue({ ...HEALTH, status: "degraded", model: { status: "down", detail: null } });
    renderWithClient(<MonitoringView />);
    await waitFor(() => expect(screen.getByTestId("health-model")).toHaveAttribute("data-level", "unavailable"));
    expect(screen.getByTestId("health-api")).toHaveAttribute("data-level", "healthy");
    expect(screen.getByTestId("health-database")).toHaveAttribute("data-level", "healthy");
  });

  it("reports latency samples as transactions and requests", async () => {
    vi.mocked(getPredictionSummary).mockResolvedValue({
      ...summary("24h"),
      latency: { source: "in-process", sample_size: 252, request_count: 5, mean_ms: 3.2, p50_ms: 2.5, p95_ms: 9.75, p99_ms: 12 },
    });
    renderWithClient(<MonitoringView />);
    const card = (await screen.findByRole("heading", { name: "Inference latency" })).closest("section")!;
    expect(await within(card).findByText(/252 transactions from 5 scoring requests/)).toBeInTheDocument();
    expect(within(card).getByText("9.8 ms")).toBeInTheDocument();
  });

  it("shows unavailable latency instead of zero when there is no sample", async () => {
    renderWithClient(<MonitoringView />);
    const card = (await screen.findByRole("heading", { name: "Inference latency" })).closest("section")!;
    await waitFor(() => expect(within(card).getAllByText("Unavailable")).toHaveLength(4));
    expect(within(card).queryByText("0.0 ms")).not.toBeInTheDocument();
  });

  it("shows unavailable live counters when the metrics endpoint fails", async () => {
    vi.mocked(getMetricsSnapshot).mockRejectedValue(new ApiError("http", "The server encountered an error.", { status: 500 }));
    renderWithClient(<MonitoringView />);
    expect(await screen.findByText("Live metrics unavailable")).toBeInTheDocument();
  });

  it("compares windows with backend aggregates", async () => {
    renderWithClient(<MonitoringView />);
    const table = await screen.findByRole("table", { name: "Prediction statistics by window" });
    const week = within(table).getByText("Last 7 days").closest("tr")!;
    // Predictions 7, predicted fraud 0, predicted legitimate 7, rate 0.00%, average 1.20%.
    await waitFor(() => expect(within(week).getByText("1.20%")).toBeInTheDocument());
    expect(within(week).getAllByText("7")).toHaveLength(2);
    expect(within(week).getByText("0.00%")).toBeInTheDocument();
    const day = within(table).getByText("Last 24 hours").closest("tr")!;
    expect(within(day).getAllByText("No predictions")).toHaveLength(2);
  });

  it("presents an insufficient-data drift report as inconclusive", async () => {
    renderWithClient(<MonitoringView />);
    expect(await screen.findByText(/Only 7 stored transactions in the window/)).toBeInTheDocument();
    expect(screen.getAllByText("Insufficient data").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Baseline has 0 predictions; 50 required.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Feature-level drift results" })).not.toBeInTheDocument();
  });

  it("lists feature-level PSI and KS results with drifted features first", async () => {
    vi.mocked(getDriftReport).mockResolvedValue(DRIFTED);
    renderWithClient(<MonitoringView />);
    const table = await screen.findByRole("table", { name: "Feature-level drift results" });
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]!).getByText("V14")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("0.3100")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("1.00e-6")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("V3")).toBeInTheDocument();
  });

  it("starts a drift run after confirmation and shows the report when it is ready", async () => {
    const runId = "c".repeat(32);
    vi.mocked(runDrift).mockResolvedValue({ run_id: runId, status: "accepted", detail: "Drift run started in the background.", report_url: `/api/v1/monitoring/drift?run_id=${runId}` });
    vi.mocked(getDriftReport).mockImplementation(async (id) => (id === runId ? { ...DRIFTED, run_id: runId } : INSUFFICIENT));
    renderWithClient(<MonitoringView />);
    await userEvent.click(await screen.findByRole("button", { name: "Run drift check" }));
    const confirm = screen.getByRole("alertdialog", { name: "Run a drift check now?" });
    expect(runDrift).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Start drift run" }));
    await waitFor(() => expect(runDrift).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith("Drift run started", expect.anything());
    expect(await screen.findByRole("table", { name: "Feature-level drift results" })).toBeInTheDocument();
    expect(getDriftReport).toHaveBeenCalledWith(runId, expect.anything());
    // The finished run refreshes the latest report, history and health (no stale "in progress").
    const historyCalls = vi.mocked(listDriftRuns).mock.calls.length;
    const healthCalls = vi.mocked(getMonitoringHealth).mock.calls.length;
    await waitFor(() => expect(vi.mocked(listDriftRuns).mock.calls.length).toBeGreaterThanOrEqual(Math.max(historyCalls, 2)));
    await waitFor(() => expect(vi.mocked(getMonitoringHealth).mock.calls.length).toBeGreaterThanOrEqual(Math.max(healthCalls, 2)));
  });

  it("reports a run that is already in progress", async () => {
    vi.mocked(runDrift).mockRejectedValue(new ApiError("http", "A drift run is already in progress.", { status: 409 }));
    renderWithClient(<MonitoringView />);
    await userEvent.click(await screen.findByRole("button", { name: "Run drift check" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Start drift run" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A drift run is already in progress", { description: "A drift run is already in progress." }));
  });

  it("disables the run action while a run is in progress", async () => {
    vi.mocked(getMonitoringHealth).mockResolvedValue({ ...HEALTH, drift_run_in_progress: true });
    renderWithClient(<MonitoringView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Run drift check" })).toBeDisabled());
    expect(screen.getAllByText("Drift run in progress").length).toBeGreaterThan(0);
  });
});
