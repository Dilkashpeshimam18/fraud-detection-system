import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { getPrediction, listPredictions, predict, predictBatch } from "@/services/predictions";
import { csv, csvRow, page, predictionRecord, predictionResponse } from "@/test/fixtures";
import { renderWithClient } from "@/test/render";
import type { BatchPredictionRequest } from "@/types/prediction";
import { BatchPrediction } from "./BatchPrediction";
import { PredictionHistory } from "./PredictionHistory";
import { SinglePrediction } from "./SinglePrediction";
import { CHUNK_SIZE } from "@/lib/batch";

vi.mock("@/services/predictions", () => ({ listPredictions: vi.fn(), getPrediction: vi.fn(), predict: vi.fn(), predictBatch: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockedPredict = vi.mocked(predict);
const mockedBatch = vi.mocked(predictBatch);
const mockedGet = vi.mocked(getPrediction);
const mockedList = vi.mocked(listPredictions);

beforeEach(() => {
  vi.resetAllMocks();
});

function pasteRow(text: string) {
  fireEvent.change(screen.getByLabelText(/Paste a row/), { target: { value: text } });
}

const ROW = Array.from({ length: 30 }, (_, i) => (i === 29 ? 149.62 : i === 0 ? 0 : (i - 15) / 10));

describe("Single prediction", () => {
  it("validates every required field before anything is sent", async () => {
    renderWithClient(<SinglePrediction />);
    await userEvent.click(screen.getByRole("button", { name: "Score transaction" }));
    expect(await screen.findByText("Time must be a number.")).toBeInTheDocument();
    expect(screen.getByText("V28 must be a number.")).toBeInTheDocument();
    expect(screen.getByLabelText("Amount")).toHaveAttribute("aria-invalid", "true");
    expect(mockedPredict).not.toHaveBeenCalled();
  });

  it("rejects negative amounts like the API schema", async () => {
    renderWithClient(<SinglePrediction />);
    pasteRow(ROW.map((v, i) => (i === 29 ? -1 : v)).join(","));
    await userEvent.click(screen.getByRole("button", { name: "Fill fields from row" }));
    expect(await screen.findByText("Amount cannot be negative.")).toBeInTheDocument();
  });

  it("confirms, scores and renders the result with the stored model version", async () => {
    mockedPredict.mockResolvedValue(predictionResponse({ fraud_probability: 0.8, prediction: 1, decision: "FRAUD", fraud_alert_created: true, prediction_id: 200, transaction_id: 100 }));
    mockedGet.mockResolvedValue(predictionRecord({ id: 200, transaction_id: 100, model_name: "fraud-detection-random-forest", model_version: "3", alert: { id: 55, prediction_id: 200, status: "OPEN", is_reviewed: false, created_at: "2026-12-12T00:00:00Z" } }));
    renderWithClient(<SinglePrediction />);
    pasteRow(ROW.join(","));
    await userEvent.click(screen.getByRole("button", { name: "Fill fields from row" }));
    expect(screen.getByLabelText("Amount")).toHaveValue(149.62);
    await userEvent.click(screen.getByRole("button", { name: "Score transaction" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Score and store this transaction?" });
    expect(mockedPredict).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Score transaction" }));
    await waitFor(() => expect(mockedPredict).toHaveBeenCalledTimes(1));
    expect(mockedPredict.mock.calls[0]![0]).toMatchObject({ Time: 0, Amount: 149.62, V1: -1.4 });
    expect(Object.keys(mockedPredict.mock.calls[0]![0])).toHaveLength(30);

    expect(await screen.findByText("Flagged as likely fraud")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Fraud probability" })).toHaveAttribute("aria-valuenow", "80");
    expect(screen.getByText("#200")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#100/ })).toHaveAttribute("href", "/transactions?id=100");
    expect(await screen.findByText("fraud-detection-random-forest")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Alert #55 raised/ })).toHaveAttribute("href", "/alerts?id=55");
    expect(screen.getByText(/not a confirmed outcome/)).toBeInTheDocument();
  });

  it("shows API errors and maps field errors onto the form", async () => {
    mockedPredict.mockRejectedValue(new ApiError("http", "Input should be greater than or equal to 0", { status: 422, fieldErrors: [{ field: "Time", message: "Input should be greater than or equal to 0" }] }));
    renderWithClient(<SinglePrediction />);
    pasteRow(ROW.join(","));
    await userEvent.click(screen.getByRole("button", { name: "Fill fields from row" }));
    await userEvent.click(screen.getByRole("button", { name: "Score transaction" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Score transaction" }));
    expect(await screen.findByText("The transaction was not scored")).toBeInTheDocument();
    expect(screen.getAllByText("Input should be greater than or equal to 0").length).toBeGreaterThan(0);
    expect(toast.error).toHaveBeenCalled();
  });
});

function upload(content: string, name = "batch.csv", type = "text/csv") {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([content], name, { type })] } });
}

describe("Batch prediction", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    createObjectURL = vi.fn(() => "blob:results");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects files that are not CSV", async () => {
    renderWithClient(<BatchPrediction />);
    upload("a,b", "data.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(await screen.findByText("Choose a .csv file.")).toBeInTheDocument();
  });

  it("reports missing columns", async () => {
    renderWithClient(<BatchPrediction />);
    upload("Time,Amount\n1,2");
    expect(await screen.findByText(/Missing required columns: V1, V2/)).toBeInTheDocument();
  });

  it("previews rows and requires explicit consent before skipping invalid rows", async () => {
    renderWithClient(<BatchPrediction />);
    upload(csv([csvRow(10), csvRow("x"), csvRow(30)]));
    expect(await screen.findByRole("table", { name: "Batch preview" })).toBeInTheDocument();
    const invalid = screen.getByRole("list", { name: "Invalid rows" });
    expect(within(invalid).getByText(/Row 2: Amount: "x" is not a number./)).toBeInTheDocument();
    const start = screen.getByRole("button", { name: "Score 2 rows" });
    expect(start).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    expect(start).toBeEnabled();
  });

  it("submits in chunks within the API limit and offers a results download", async () => {
    mockedBatch.mockImplementation(async (request: BatchPredictionRequest) => ({
      predictions: request.transactions.map((t, i) => predictionResponse({ transaction_id: 1000 + i, prediction_id: 2000 + i, fraud_probability: t.Amount > 100 ? 0.9 : 0.01, decision: t.Amount > 100 ? "FRAUD" : "LEGITIMATE", prediction: t.Amount > 100 ? 1 : 0 })),
      total_transactions: request.transactions.length,
      fraud_count: 0,
    }));
    renderWithClient(<BatchPrediction />);
    const rows = CHUNK_SIZE * 2 + 10;
    upload(csv(Array.from({ length: rows }, (_, i) => csvRow(i === 0 ? 500 : 10))));
    await userEvent.click(await screen.findByRole("button", { name: `Score ${rows} rows` }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Start scoring" }));
    expect(await screen.findByText("All requests answered.")).toBeInTheDocument();
    expect(mockedBatch.mock.calls.map((c) => c[0].transactions.length)).toEqual([CHUNK_SIZE, CHUNK_SIZE, 10]);
    const summary = screen.getByLabelText("Batch results summary");
    expect(within(summary).getByText("Scored").nextSibling).toHaveTextContent(String(rows));
    expect(within(summary).getByText("Predicted fraud").nextSibling).toHaveTextContent("1");

    await userEvent.click(screen.getByRole("button", { name: "Download results CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0] as Blob;
    const text = await blob.text();
    expect(text.split("\r\n")[0]).toContain("row_number,status,decision,fraud_probability");
    expect(text.trim().split("\r\n")).toHaveLength(rows + 1);
  });

  it("keeps going after a rejected chunk and reports the failed rows", async () => {
    mockedBatch
      .mockRejectedValueOnce(new ApiError("http", "Some values are not valid.", { status: 422 }))
      .mockImplementationOnce(async (request) => ({ predictions: request.transactions.map(() => predictionResponse()), total_transactions: request.transactions.length, fraud_count: 0 }));
    renderWithClient(<BatchPrediction />);
    upload(csv(Array.from({ length: CHUNK_SIZE + 20 }, () => csvRow(10))));
    await userEvent.click(await screen.findByRole("button", { name: `Score ${CHUNK_SIZE + 20} rows` }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Start scoring" }));
    expect(await screen.findByText("All requests answered.")).toBeInTheDocument();
    const summary = screen.getByLabelText("Batch results summary");
    expect(within(summary).getByText("Rejected by API").nextSibling).toHaveTextContent(String(CHUNK_SIZE));
    expect(within(summary).getByText("Scored").nextSibling).toHaveTextContent("20");
  });

  it("stops on an ambiguous failure and never resubmits that chunk automatically", async () => {
    mockedBatch
      .mockImplementationOnce(async (request) => ({ predictions: request.transactions.map(() => predictionResponse()), total_transactions: request.transactions.length, fraud_count: 0 }))
      .mockRejectedValueOnce(new ApiError("timeout", "The fraud API did not respond in time.", { status: 504 }))
      .mockImplementation(async (request) => ({ predictions: request.transactions.map(() => predictionResponse()), total_transactions: request.transactions.length, fraud_count: 0 }));
    renderWithClient(<BatchPrediction />);
    const rows = CHUNK_SIZE * 2 + 10;
    upload(csv(Array.from({ length: rows }, () => csvRow(10))));
    await userEvent.click(await screen.findByRole("button", { name: `Score ${rows} rows` }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Start scoring" }));
    expect(await screen.findByText(/may or may not have stored those rows/)).toBeInTheDocument();
    expect(mockedBatch).toHaveBeenCalledTimes(2);
    const summary = screen.getByLabelText("Batch results summary");
    expect(within(summary).getByText("Outcome unknown").nextSibling).toHaveTextContent(String(CHUNK_SIZE));
    expect(within(summary).getByText("Not submitted").nextSibling).toHaveTextContent("10");

    // Only the 10 never-sent rows can be submitted, and only by explicit action.
    await userEvent.click(screen.getByRole("button", { name: "Submit 10 unsent rows" }));
    await waitFor(() => expect(mockedBatch).toHaveBeenCalledTimes(3));
    expect(mockedBatch.mock.calls[2]![0].transactions).toHaveLength(10);
    expect(await screen.findByText("All requests answered.")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Batch results summary")).getByText("Outcome unknown").nextSibling).toHaveTextContent(String(CHUNK_SIZE));
  });
});

describe("Prediction history", () => {
  it("lists stored predictions with decision filter and transaction links", async () => {
    mockedList.mockResolvedValue(page([predictionRecord()], 1));
    renderWithClient(<PredictionHistory />);
    expect(await screen.findByRole("link", { name: "Open transaction 42" })).toHaveAttribute("href", "/transactions?id=42");
    await userEvent.click(screen.getByRole("radio", { name: "Predicted legitimate" }));
    await waitFor(() => expect(mockedList).toHaveBeenLastCalledWith({ skip: 0, limit: 20, decision: "LEGITIMATE" }, expect.anything()));
  });
});
