import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getHealth } from "@/services/health";
import { getModelInfo } from "@/services/model";
import { getPerformance, getPredictionSummary } from "@/services/monitoring";
import { renderWithClient } from "@/test/render";
import type { PerformanceReport, PredictionSummaryReport } from "@/types/monitoring";
import { ModelView } from "./ModelView";

vi.mock("@/services/model", () => ({ getModelInfo: vi.fn() }));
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

const HOLDOUT = {
  source: "artifacts/final_test_results.json",
  note: "Historical offline evaluation on the held-out test split. Not a live production measurement.",
  metrics: { model: "Balanced Random Forest", threshold: 0.345, precision: 0.9285714285714286, recall: 0.75, f1_score: 0.8297872340425532, roc_auc: 0.9368913611973252, pr_auc: 0.7738026661634138 },
};

function performance(overrides: Partial<PerformanceReport> = {}): PerformanceReport {
  return {
    window: { label: "30d", start: "2026-11-12T00:00:00Z", end: "2026-12-12T00:00:00Z" },
    status: "no_ground_truth",
    total_predictions: 7,
    labeled_predictions: 0,
    label_coverage: 0,
    min_labels_required: 30,
    live_metrics: null,
    warnings: [],
    historical_holdout: HOLDOUT,
    ...overrides,
  };
}

const SUMMARY = {
  window: { label: "30d", start: "2026-11-12T00:00:00Z", end: "2026-12-12T00:00:00Z" },
  models: [{ model_name: "fraud-detection-random-forest", model_version: "1", threshold: 0.345, total: 7, fraud: 0, fraud_pct: 0 }],
} as unknown as PredictionSummaryReport;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getHealth).mockResolvedValue({ status: "healthy", model_loaded: true });
  vi.mocked(getPredictionSummary).mockResolvedValue(SUMMARY);
  vi.mocked(getPerformance).mockResolvedValue(performance());
});

describe("ModelView", () => {
  it("shows registry metadata from GET /model", async () => {
    vi.mocked(getModelInfo).mockResolvedValue({ model_loaded: true, model_name: "fraud-detection-random-forest", model_version: "1", model_alias: "champion", version_resolved: true, threshold: 0.345 });
    renderWithClient(<ModelView />);
    const card = (await screen.findByText("Registered model")).closest("section")!;
    expect(within(card).getByText("fraud-detection-random-forest")).toBeInTheDocument();
    expect(within(card).getByText("@champion")).toBeInTheDocument();
    expect(within(card).getByText("0.345")).toBeInTheDocument();
    expect(within(card).getByText("Loaded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /promote/i })).not.toBeInTheDocument();
  });

  it("explains missing metadata when the API has no /model endpoint", async () => {
    vi.mocked(getModelInfo).mockResolvedValue(null);
    renderWithClient(<ModelView />);
    expect(await screen.findByText(/does not provide model metadata/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Model loaded (from /health)").nextSibling).toHaveTextContent("Yes"));
  });

  it("flags an unresolved registry version instead of presenting the alias as a version", async () => {
    vi.mocked(getModelInfo).mockResolvedValue({ model_loaded: true, model_name: "m", model_version: "champion", model_alias: "champion", version_resolved: false, threshold: 0.345 });
    renderWithClient(<ModelView />);
    expect(await screen.findByText("Unresolved")).toBeInTheDocument();
    expect(screen.getByText(/version number behind @champion is unknown/)).toBeInTheDocument();
  });

  it("labels offline metrics as held-out evaluation and does not invent a confusion matrix", async () => {
    vi.mocked(getModelInfo).mockResolvedValue(null);
    renderWithClient(<ModelView />);
    const offline = (await screen.findByRole("heading", { name: "Offline evaluation — held-out test set" })).closest("section")!;
    await within(offline).findByText("0.9286");
    expect(within(offline).getByText("0.75")).toBeInTheDocument();
    expect(within(offline).getByText("0.8298")).toBeInTheDocument();
    expect(within(offline).getByText("0.9369")).toBeInTheDocument();
    expect(within(offline).getByText("0.7738")).toBeInTheDocument();
    expect(within(offline).getByText(/Not recorded in the held-out results file/)).toBeInTheDocument();
    expect(within(offline).queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows ground-truth coverage and hides precision/recall until enough labels exist", async () => {
    vi.mocked(getModelInfo).mockResolvedValue(null);
    renderWithClient(<ModelView />);
    const card = (await screen.findByText("With a confirmed label")).closest("section")!;
    expect(within(card).getByText("No labels yet")).toBeInTheDocument();
    expect(within(card).getByText("0.00%")).toBeInTheDocument();
    expect(within(card).queryByText("Precision")).not.toBeInTheDocument();
    expect(within(card).getByText(/resolving an alert does not create a label/)).toBeInTheDocument();
  });

  it("shows live metrics and the live confusion matrix when the backend reports them", async () => {
    vi.mocked(getModelInfo).mockResolvedValue(null);
    vi.mocked(getPerformance).mockImplementation(async (window) =>
      window === "90d"
        ? performance({
            status: "available",
            labeled_predictions: 40,
            label_coverage: 0.4,
            live_metrics: { sample_size: 40, positive_labels: 5, precision: 0.8, recall: 0.8, f1_score: 0.8, roc_auc: 0.9, pr_auc: 0.7, confusion_matrix: { true_negatives: 34, false_positives: 1, false_negatives: 1, true_positives: 4 } },
          })
        : performance(),
    );
    renderWithClient(<ModelView />);
    const card = (await screen.findByText("With a confirmed label")).closest("section")!;
    await userEvent.click(within(card).getByRole("radio", { name: "90 days" }));
    expect(await within(card).findByText("Measured")).toBeInTheDocument();
    expect(within(card).getByText("Precision")).toBeInTheDocument();
    expect(within(card).getByRole("table", { name: /Confusion matrix for 40 labelled predictions/ })).toBeInTheDocument();
    expect(within(card).getByText("40.00%")).toBeInTheDocument();
  });
});
