/**
 * Overview dashboard tests. All responses below are mocked API payloads used
 * only by these unit tests; the app never renders them as live data.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { listAlerts } from "@/services/alerts";
import { getHealth } from "@/services/health";
import { getDriftReport, getMetricsSnapshot, getMonitoringHealth, getPerformance, getPredictionSummary } from "@/services/monitoring";
import { listPredictions } from "@/services/predictions";
import { listTransactions } from "@/services/transactions";
import { renderWithClient } from "@/test/render";
import type { AlertRecord } from "@/types/alert";
import type { Page } from "@/types/api";
import type { MetricsSnapshot, MonitoringHealth, PerformanceReport, PredictionSummaryReport } from "@/types/monitoring";
import type { PredictionListParams, PredictionRecord } from "@/types/prediction";
import type { TransactionRecord } from "@/types/transaction";
import { OverviewView } from "./OverviewView";

vi.mock("@/services/transactions", () => ({ listTransactions: vi.fn(), getTransaction: vi.fn() }));
vi.mock("@/services/predictions", () => ({ listPredictions: vi.fn(), getPrediction: vi.fn(), predict: vi.fn(), predictBatch: vi.fn() }));
vi.mock("@/services/alerts", () => ({ listAlerts: vi.fn(), getAlert: vi.fn(), updateAlert: vi.fn() }));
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

const page = <T,>(items: T[], total: number): Page<T> => ({ items, total, skip: 0, limit: 5 });

const TX: TransactionRecord = {
  id: 42,
  amount: 1234.5,
  transaction_time: 10,
  transaction_data: {},
  created_at: "2026-12-11T10:06:22Z",
  prediction: {
    id: 40,
    transaction_id: 42,
    fraud_probability: 0.8123,
    prediction: 1,
    decision: "FRAUD",
    threshold: 0.345,
    model_name: "fraud-model",
    model_version: "1",
    created_at: "2026-12-11T10:06:22Z",
  },
};

const ALERT = {
  id: 9,
  prediction_id: 40,
  status: "UNDER_REVIEW",
  is_reviewed: true,
  created_at: "2026-12-11T10:06:23Z",
  prediction: { ...TX.prediction!, transaction: TX },
} as unknown as AlertRecord;

function summary(overrides: Partial<PredictionSummaryReport> = {}): PredictionSummaryReport {
  return {
    window: { label: "7d", start: "2026-12-05T12:00:00Z", end: "2026-12-12T12:00:00Z" },
    total_predictions: 8,
    fraud_count: 2,
    legitimate_count: 6,
    fraud_pct: 25,
    legitimate_pct: 75,
    average_fraud_probability: 0.21,
    min_fraud_probability: 0.01,
    max_fraud_probability: 0.9,
    probability_distribution: Array.from({ length: 10 }, (_, i) => ({ lower: i / 10, upper: (i + 1) / 10, count: i === 0 ? 6 : i === 8 ? 2 : 0, share: null })),
    models: [{ model_name: "fraud-model", model_version: "1", threshold: 0.345, total: 8, fraud: 2, fraud_pct: 25 }],
    timeline_unit: "day",
    timeline: [{ bucket_start: "2026-12-11T00:00:00Z", total: 8, fraud: 2, fraud_pct: 25 }],
    latency: { source: "in-process", sample_size: 0, mean_ms: null, p50_ms: null, p95_ms: null, p99_ms: null },
    ...overrides,
  };
}

const PERFORMANCE: PerformanceReport = {
  window: { label: "7d", start: "2026-12-05T12:00:00Z", end: "2026-12-12T12:00:00Z" },
  status: "no_ground_truth",
  total_predictions: 8,
  labeled_predictions: 0,
  label_coverage: 0,
  min_labels_required: 30,
  live_metrics: null,
  warnings: [],
  historical_holdout: { source: "artifacts/final_test_results.json", note: "Historical offline evaluation.", metrics: { precision: 0.9286, recall: 0.75 } },
};

const MONITORING: MonitoringHealth = {
  status: "healthy",
  model: { status: "up", detail: null },
  database: { status: "up", detail: null },
  reference_data: { status: "available", detail: null },
  drift_run_in_progress: false,
  latest_drift_run: null,
};

const METRICS = {
  scope: "since API process start",
  http_requests_total: 200,
  http_errors_total: 4,
  predictions_total: 3,
  alerts_created: 1,
  database_failures: 0,
} as MetricsSnapshot;

function predictionTotals(fraud: number, legitimate: number) {
  return async (params: PredictionListParams = {}) =>
    page<PredictionRecord>([], params.decision === "FRAUD" ? fraud : legitimate);
}

function mockAll() {
  vi.mocked(listTransactions).mockResolvedValue(page([TX], 120));
  vi.mocked(listPredictions).mockImplementation(predictionTotals(3, 117));
  vi.mocked(listAlerts).mockImplementation(async (params = {}) => (params.status === "OPEN" ? page<AlertRecord>([], 2) : page([ALERT], 5)));
  vi.mocked(getHealth).mockResolvedValue({ status: "healthy", model_loaded: true });
  vi.mocked(getMonitoringHealth).mockResolvedValue(MONITORING);
  vi.mocked(getMetricsSnapshot).mockResolvedValue(METRICS);
  vi.mocked(getPredictionSummary).mockResolvedValue(summary());
  vi.mocked(getDriftReport).mockResolvedValue(null);
  vi.mocked(getPerformance).mockResolvedValue(PERFORMANCE);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAll();
});

function card(label: string, sectionName: RegExp = /Records to date/) {
  const section = screen.getByRole("region", { name: sectionName });
  return within(section).getByText(label, { selector: "span" }).closest("[class*='stat']") as HTMLElement;
}
const WINDOW = /Prediction activity/;

describe("OverviewView — historical KPIs", () => {
  it("shows all-time totals and the computed detection rate from list totals", async () => {
    renderWithClient(<OverviewView />);
    const section = screen.getByRole("region", { name: /Records to date/ });
    await waitFor(() => expect(within(section).getByText("120")).toBeInTheDocument());
    expect(within(section).getByText("All time · database")).toBeInTheDocument();
    expect(within(section).getByText("3")).toBeInTheDocument();
    expect(within(section).getByText("117")).toBeInTheDocument();
    expect(within(section).getByText("2.50%")).toBeInTheDocument();
    expect(within(section).getByText("2")).toBeInTheDocument();
    // Only one row is requested per total: no bulk downloads.
    expect(listPredictions).toHaveBeenCalledWith({ limit: 1, decision: "FRAUD" }, expect.anything());
    expect(listPredictions).toHaveBeenCalledWith({ limit: 1, decision: "LEGITIMATE" }, expect.anything());
    expect(vi.mocked(listTransactions).mock.calls.every(([params]) => (params?.limit ?? 0) <= 5)).toBe(true);
  });

  it("shows an explicit unavailable state when a total cannot be loaded", async () => {
    vi.mocked(listPredictions).mockRejectedValue(new ApiError("http", "Database is unavailable.", { status: 503 }));
    renderWithClient(<OverviewView />);
    await waitFor(() => expect(within(card("Fraud detections")).getByText("Unavailable")).toBeInTheDocument());
    expect(within(card("Fraud detection rate")).getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(within(card("Total transactions")).getByText("120")).toBeInTheDocument();
  });

  it("renders loading skeletons while requests are pending", () => {
    vi.mocked(listTransactions).mockReturnValue(new Promise(() => {}));
    vi.mocked(getPredictionSummary).mockReturnValue(new Promise(() => {}));
    renderWithClient(<OverviewView />);
    expect(card("Total transactions")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status", { name: "Loading transaction activity" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading recent transactions" })).toBeInTheDocument();
  });
});

describe("OverviewView — window analytics", () => {
  it("shows window statistics and the decision split", async () => {
    renderWithClient(<OverviewView />);
    const section = screen.getByRole("region", { name: /Prediction activity/ });
    await waitFor(() => expect(within(section).getByText("Last 7 days · predictions")).toBeInTheDocument());
    await waitFor(() => expect(within(card("Average fraud probability", WINDOW)).getByText("21.00%")).toBeInTheDocument());
    expect(within(card("Fraud detection rate", WINDOW)).getByText("25.00%")).toBeInTheDocument();
    expect(within(section).getByRole("img", { name: /6 legitimate and 2 predicted fraud out of 8 predictions/ })).toBeInTheDocument();
    expect(getPredictionSummary).toHaveBeenCalledWith("7d", expect.anything());
  });

  it("refetches for a different window", async () => {
    renderWithClient(<OverviewView />);
    await userEvent.click(await screen.findByRole("radio", { name: "30 days" }));
    await waitFor(() => expect(getPredictionSummary).toHaveBeenCalledWith("30d", expect.anything()));
    expect(getPerformance).toHaveBeenCalledWith("30d", expect.anything());
  });

  it("shows empty states when the window has no predictions", async () => {
    vi.mocked(getPredictionSummary).mockResolvedValue(
      summary({ total_predictions: 0, fraud_count: 0, legitimate_count: 0, fraud_pct: null, legitimate_pct: null, average_fraud_probability: null, models: [], timeline: [] }),
    );
    renderWithClient(<OverviewView />);
    expect(await screen.findByText("No predictions in the last 7 days")).toBeInTheDocument();
    expect(screen.getByText("No decisions to compare")).toBeInTheDocument();
    expect(within(card("Average fraud probability", WINDOW)).getByText("Unavailable")).toBeInTheDocument();
  });

  it("shows an error state with retry when the summary fails", async () => {
    vi.mocked(getPredictionSummary).mockRejectedValue(new ApiError("network", "Cannot reach the fraud API. Check that it is running."));
    renderWithClient(<OverviewView />);
    expect(await screen.findByText("Prediction statistics unavailable")).toBeInTheDocument();
    vi.mocked(getPredictionSummary).mockResolvedValue(summary());
    const section = screen.getByRole("region", { name: /Prediction activity/ });
    await userEvent.click(within(section).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(card("Average fraud probability", WINDOW)).getByText("21.00%")).toBeInTheDocument());
    expect(section).toBeInTheDocument();
  });
});

describe("OverviewView — predictions versus ground truth", () => {
  it("never presents predictions as confirmed outcomes", async () => {
    renderWithClient(<OverviewView />);
    const panel = (await screen.findByRole("heading", { name: "Model performance" })).closest("section") as HTMLElement;
    await waitFor(() => expect(within(panel).getByText("0 of 8")).toBeInTheDocument());
    expect(within(panel).getByText("Predictions with a confirmed label")).toBeInTheDocument();
    expect(within(panel).getByText("No labels")).toBeInTheDocument();
    // Without labels there are no live precision/recall values.
    expect(within(panel).getByText(/Predictions are not assumed to be correct/)).toBeInTheDocument();
    const live = within(panel).getByText(/Live performance/).parentElement as HTMLElement;
    expect(within(live).queryByText("Precision")).toBeNull();
    // Offline metrics are labelled as held-out evaluation.
    expect(within(panel).getByText("Held-out test set")).toBeInTheDocument();
    expect(within(panel).getByText("0.9286")).toBeInTheDocument();
  });

  it("shows live metrics only when the backend reports them as available", async () => {
    vi.mocked(getPerformance).mockResolvedValue({
      ...PERFORMANCE,
      status: "available",
      labeled_predictions: 40,
      label_coverage: 0.5,
      live_metrics: { sample_size: 40, positive_labels: 4, precision: 0.8, recall: 0.5, f1_score: 0.6154, roc_auc: null, pr_auc: null, confusion_matrix: { true_negatives: 35, false_positives: 1, false_negatives: 2, true_positives: 2 } },
    });
    renderWithClient(<OverviewView />);
    const panel = (await screen.findByRole("heading", { name: "Model performance" })).closest("section") as HTMLElement;
    const live = (await within(panel).findByText(/Live performance/)).parentElement as HTMLElement;
    await waitFor(() => expect(within(live).getByText("0.8000")).toBeInTheDocument());
    expect(within(live).getByText("50.0%")).toBeInTheDocument();
  });
});

describe("OverviewView — recent records", () => {
  it("renders recent transactions with formatting and a view-all link", async () => {
    renderWithClient(<OverviewView />);
    const table = await screen.findByRole("table", { name: "Recent transactions" });
    const row = within(table).getAllByRole("row")[1]!;
    expect(row).toHaveTextContent("#42");
    expect(row).toHaveTextContent("1,234.50");
    expect(row).toHaveTextContent("Fraud");
    expect(row).toHaveTextContent("81.23%");
    expect(row).toHaveTextContent("11 Dec 2026");
    expect(screen.getByRole("link", { name: /View all/ })).toHaveAttribute("href", "/transactions");
  });

  it("renders recent alerts read-only with a link to the alerts page", async () => {
    renderWithClient(<OverviewView />);
    const table = await screen.findByRole("table", { name: "Recent fraud alerts" });
    const row = within(table).getAllByRole("row")[1]!;
    expect(row).toHaveTextContent("#9");
    expect(row).toHaveTextContent("Under review");
    expect(row).toHaveTextContent("#42");
    expect(row).toHaveTextContent("Reviewed");
    expect(within(table).queryByRole("button")).toBeNull();
    expect(screen.getByText("5 alerts in total")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review alerts/ })).toHaveAttribute("href", "/alerts");
  });

  it("shows empty and error states for the tables", async () => {
    vi.mocked(listTransactions).mockResolvedValue(page<TransactionRecord>([], 0));
    vi.mocked(listAlerts).mockRejectedValue(new ApiError("http", "A database error occurred.", { status: 500 }));
    renderWithClient(<OverviewView />);
    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();
    expect(await screen.findByText("Could not load alerts")).toBeInTheDocument();
  });
});

describe("OverviewView — system health", () => {
  it("shows healthy components and the absence of a drift report", async () => {
    renderWithClient(<OverviewView />);
    await waitFor(() => expect(screen.getByTestId("health-model")).toHaveAttribute("data-level", "healthy"));
    expect(screen.getByTestId("health-api")).toHaveAttribute("data-level", "healthy");
    expect(screen.getByTestId("health-database")).toHaveAttribute("data-level", "healthy");
    expect(screen.getByTestId("health-drift")).toHaveAttribute("data-level", "unknown");
    expect(screen.getByText("No drift report is available yet.")).toBeInTheDocument();
  });

  it("marks model and database unknown when monitoring health fails, even if the API responds", async () => {
    vi.mocked(getMonitoringHealth).mockRejectedValue(new ApiError("http", "A database error occurred.", { status: 500 }));
    renderWithClient(<OverviewView />);
    await waitFor(() => expect(screen.getByTestId("health-api")).toHaveAttribute("data-level", "healthy"));
    await waitFor(() => expect(screen.getByTestId("health-model")).toHaveAttribute("data-level", "unknown"));
    expect(screen.getByTestId("health-database")).toHaveAttribute("data-level", "unknown");
    expect(within(screen.getByTestId("health-model")).getByText("Unknown")).toBeInTheDocument();
  });

  it("shows live process metrics with their scope", async () => {
    renderWithClient(<OverviewView />);
    expect(await screen.findByText("Live · current process")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("2.00%")).toBeInTheDocument()); // 4 / 200 errors
    expect(screen.getByText(/reset on restart/)).toBeInTheDocument();
  });
});
