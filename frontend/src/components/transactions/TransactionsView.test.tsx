import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { getPrediction, listPredictions } from "@/services/predictions";
import { getTransaction, listTransactions } from "@/services/transactions";
import { page, predictionRecord, transaction } from "@/test/fixtures";
import { renderWithClient } from "@/test/render";
import { TransactionsView } from "./TransactionsView";

vi.mock("@/hooks/use-detail-param", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/use-detail-param")>();
  const { useDetailParamMock } = await import("@/test/detail-param-mock");
  return { ...actual, useDetailParam: useDetailParamMock };
});
vi.mock("@/services/transactions", () => ({ listTransactions: vi.fn(), getTransaction: vi.fn() }));
vi.mock("@/services/predictions", () => ({ listPredictions: vi.fn(), getPrediction: vi.fn(), predict: vi.fn(), predictBatch: vi.fn() }));

const listTx = vi.mocked(listTransactions);
const getTx = vi.mocked(getTransaction);
const listPred = vi.mocked(listPredictions);
const getPred = vi.mocked(getPrediction);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("TransactionsView", () => {
  it("renders the transaction table with amount, decision, probability and time", async () => {
    listTx.mockResolvedValue(page([transaction()], 1));
    renderWithClient(<TransactionsView />);
    const table = await screen.findByRole("table", { name: "Scored transactions" });
    const row = within(table).getAllByRole("row")[1]!;
    expect(within(row).getByText("#42")).toBeInTheDocument();
    expect(within(row).getByText("1,234.50")).toBeInTheDocument();
    expect(within(row).getByText("Fraud")).toBeInTheDocument();
    expect(within(row).getByText("81.23%")).toBeInTheDocument();
    expect(within(row).getByText("11 Dec 2026, 10:06:22 UTC")).toBeInTheDocument();
    expect(listTx).toHaveBeenCalledWith({ skip: 0, limit: 20 }, expect.anything());
  });

  it("paginates on the server", async () => {
    listTx.mockImplementation(async (params) => page([transaction({ id: 100 - (params?.skip ?? 0) })], 45, params?.skip ?? 0, 20));
    renderWithClient(<TransactionsView />);
    expect(await screen.findByText("1–20 of 45")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    await waitFor(() => expect(listTx).toHaveBeenLastCalledWith({ skip: 20, limit: 20 }, expect.anything()));
    expect(await screen.findByText("21–40 of 45")).toBeInTheDocument();
  });

  it("filters by decision server-side through the predictions endpoint", async () => {
    listTx.mockResolvedValue(page([transaction()], 1));
    listPred.mockResolvedValue(page([predictionRecord({ id: 7, transaction_id: 77 })], 1));
    renderWithClient(<TransactionsView />);
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("radio", { name: "Predicted fraud" }));
    await waitFor(() => expect(listPred).toHaveBeenCalledWith({ skip: 0, limit: 20, decision: "FRAUD" }, expect.anything()));
    expect(await screen.findByText("#77")).toBeInTheDocument();
    expect(listTx).toHaveBeenCalledTimes(1);
  });

  it("shows loading, then empty states", async () => {
    let resolve: (value: ReturnType<typeof page>) => void = () => {};
    listTx.mockReturnValue(new Promise((r) => (resolve = r as typeof resolve)) as never);
    renderWithClient(<TransactionsView />);
    expect(screen.getByRole("status", { name: "Loading transactions" })).toBeInTheDocument();
    resolve(page([], 0));
    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();
  });

  it("shows an error with retry", async () => {
    listTx.mockRejectedValueOnce(new ApiError("network", "Cannot reach the fraud API. Check that it is running.")).mockResolvedValue(page([transaction()], 1));
    renderWithClient(<TransactionsView />);
    expect(await screen.findByText("Could not load transactions")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("opens the detail drawer with prediction, model and related alert", async () => {
    listTx.mockResolvedValue(page([transaction()], 1));
    getTx.mockResolvedValue(transaction());
    getPred.mockResolvedValue(predictionRecord());
    renderWithClient(<TransactionsView />);
    await userEvent.click(await screen.findByRole("button", { name: "View transaction 42" }));
    const drawer = await screen.findByRole("dialog", { name: "Transaction #42" });
    expect(await within(drawer).findByText("Alert ID")).toBeInTheDocument();
    expect(within(drawer).getByText("#40")).toBeInTheDocument();
    expect(within(drawer).getByText("0.345")).toBeInTheDocument();
    expect(within(drawer).getByText("test-model")).toBeInTheDocument();
    expect(within(drawer).getByRole("link", { name: /Open in alert center/ })).toHaveAttribute("href", "/alerts?id=9");
    expect(within(drawer).getByText(/not a confirmed outcome/)).toBeInTheDocument();
    expect(getPred).toHaveBeenCalledWith(40, expect.anything());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("searches by transaction ID and reports unknown IDs", async () => {
    listTx.mockResolvedValue(page([transaction()], 1));
    getTx.mockRejectedValue(new ApiError("http", "Transaction 999 not found.", { status: 404 }));
    renderWithClient(<TransactionsView />);
    await screen.findByRole("table");
    await userEvent.type(screen.getByLabelText("Transaction ID"), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(screen.getByText("Enter a whole-number transaction ID.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Transaction ID"));
    await userEvent.type(screen.getByLabelText("Transaction ID"), "#999");
    await userEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByText("Transaction #999 not found")).toBeInTheDocument();
    expect(getTx).toHaveBeenCalledWith(999, expect.anything());
  });

  it("states when a transaction has no alert", async () => {
    const legit = transaction({ prediction: { ...transaction().prediction!, decision: "LEGITIMATE", prediction: 0, fraud_probability: 0.01 } });
    listTx.mockResolvedValue(page([legit], 1));
    getTx.mockResolvedValue(legit);
    getPred.mockResolvedValue({ ...predictionRecord(), decision: "LEGITIMATE", alert: null });
    renderWithClient(<TransactionsView />);
    await userEvent.click(await screen.findByRole("button", { name: "View transaction 42" }));
    expect(await screen.findByText(/No alert: alerts are raised only/)).toBeInTheDocument();
  });
});
