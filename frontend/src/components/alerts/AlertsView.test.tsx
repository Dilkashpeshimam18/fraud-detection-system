import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { getAlert, listAlerts, updateAlert } from "@/services/alerts";
import { alert, page } from "@/test/fixtures";
import { renderWithClient } from "@/test/render";
import type { AlertListParams } from "@/types/alert";
import { AlertUpdateDialog } from "./AlertUpdateDialog";
import { AlertsView } from "./AlertsView";

vi.mock("@/hooks/use-detail-param", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/use-detail-param")>();
  const { useDetailParamMock } = await import("@/test/detail-param-mock");
  return { ...actual, useDetailParam: useDetailParamMock };
});
vi.mock("@/services/alerts", () => ({ listAlerts: vi.fn(), getAlert: vi.fn(), updateAlert: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const list = vi.mocked(listAlerts);
const get = vi.mocked(getAlert);
const update = vi.mocked(updateAlert);

/** Mocked list endpoint: counts per filter for limit=1 requests, one row otherwise. */
function mockList(counts: { all: number; OPEN: number; UNDER_REVIEW: number; RESOLVED: number; unreviewed: number }) {
  list.mockImplementation(async (params: AlertListParams = {}) => {
    if (params.limit === 1) {
      const total = params.status ? counts[params.status] : params.is_reviewed === false ? counts.unreviewed : counts.all;
      return page([], total, 0, 1);
    }
    const status = params.status ?? "OPEN";
    return page([alert({ status, is_reviewed: params.is_reviewed ?? status === "RESOLVED" })], 1);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("AlertsView", () => {
  it("shows alert statistics from backend counts", async () => {
    mockList({ all: 12, OPEN: 5, UNDER_REVIEW: 4, RESOLVED: 3, unreviewed: 6 });
    renderWithClient(<AlertsView />);
    const stats = screen.getByLabelText("Alert statistics");
    await waitFor(() => expect(within(stats).getByText("5")).toBeInTheDocument());
    expect(within(stats).getByText("4")).toBeInTheDocument();
    expect(within(stats).getByText("3")).toBeInTheDocument();
    expect(within(stats).getByText("6")).toBeInTheDocument();
    expect(within(stats).getByText("Of 12 alerts in total")).toBeInTheDocument();
  });

  it("filters by status and review state on the server", async () => {
    mockList({ all: 1, OPEN: 1, UNDER_REVIEW: 0, RESOLVED: 0, unreviewed: 1 });
    renderWithClient(<AlertsView />);
    await screen.findByRole("table", { name: "Fraud alerts" });
    await userEvent.click(screen.getByRole("radio", { name: "Under review" }));
    await waitFor(() => expect(list).toHaveBeenCalledWith({ skip: 0, limit: 20, status: "UNDER_REVIEW", is_reviewed: undefined }, expect.anything()));
    await userEvent.selectOptions(screen.getByLabelText("Review state"), "unreviewed");
    await waitFor(() => expect(list).toHaveBeenCalledWith({ skip: 0, limit: 20, status: "UNDER_REVIEW", is_reviewed: false }, expect.anything()));
  });

  it("offers only valid transitions for an open alert and confirms before updating", async () => {
    mockList({ all: 1, OPEN: 1, UNDER_REVIEW: 0, RESOLVED: 0, unreviewed: 1 });
    get.mockResolvedValue(alert());
    update.mockResolvedValue(alert({ status: "UNDER_REVIEW" }));
    renderWithClient(<AlertsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Investigate alert 9" }));
    const drawer = await screen.findByRole("dialog", { name: /Alert #9/ });
    await within(drawer).findByText("Pending review");
    const actions = within(drawer).getAllByRole("button").map((b) => b.textContent);
    expect(actions).toEqual(expect.arrayContaining(["Start review", "Resolve", "Mark reviewed"]));
    expect(actions).not.toContain("Reopen");
    expect(within(drawer).getByText(/no review history/)).toBeInTheDocument();

    await userEvent.click(within(drawer).getByRole("button", { name: "Start review" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Start review of alert #9" });
    expect(update).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(9, { status: "UNDER_REVIEW" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Alert #9 updated", { description: "Status: Under review" }));
    // Lists and counts are refreshed after the update.
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(6));
  });

  it("cancelling the confirmation sends nothing", async () => {
    mockList({ all: 1, OPEN: 1, UNDER_REVIEW: 0, RESOLVED: 0, unreviewed: 1 });
    get.mockResolvedValue(alert());
    renderWithClient(<AlertsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Investigate alert 9" }));
    const drawer = await screen.findByRole("dialog", { name: /Alert #9/ });
    await userEvent.click(await within(drawer).findByRole("button", { name: "Resolve" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Resolve alert #9" });
    expect(within(confirm).getByText(/Resolving is final/)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    // Escape closed only the top layer: the drawer is still open.
    expect(screen.getByRole("dialog", { name: /Alert #9/ })).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it("shows no actions for a resolved alert", async () => {
    mockList({ all: 1, OPEN: 0, UNDER_REVIEW: 0, RESOLVED: 1, unreviewed: 0 });
    get.mockResolvedValue(alert({ status: "RESOLVED", is_reviewed: true }));
    renderWithClient(<AlertsView />);
    await userEvent.click(screen.getByRole("radio", { name: "Resolved" }));
    await userEvent.click(await screen.findByRole("button", { name: "Investigate alert 9" }));
    const drawer = await screen.findByRole("dialog", { name: /Alert #9/ });
    expect(await within(drawer).findByText(/Resolved alerts are final/)).toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: /Reopen|Resolve|Start review|Mark/ })).not.toBeInTheDocument();
  });

  it("surfaces a backend validation error and keeps the alert unchanged", async () => {
    mockList({ all: 1, OPEN: 1, UNDER_REVIEW: 0, RESOLVED: 0, unreviewed: 1 });
    get.mockResolvedValue(alert());
    update.mockRejectedValue(new ApiError("http", "Cannot change alert status from RESOLVED to UNDER_REVIEW.", { status: 409 }));
    renderWithClient(<AlertsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Investigate alert 9" }));
    const drawer = await screen.findByRole("dialog", { name: /Alert #9/ });
    await userEvent.click(await within(drawer).findByRole("button", { name: "Start review" }));
    const confirm = await screen.findByRole("alertdialog");
    await userEvent.click(within(confirm).getByRole("button", { name: "Confirm" }));
    expect(await within(confirm).findByText("Cannot change alert status from RESOLVED to UNDER_REVIEW.")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("Could not update the alert", { description: "Cannot change alert status from RESOLVED to UNDER_REVIEW." });
  });

  it("blocks an invalid transition client-side without calling the API", async () => {
    renderWithClient(<AlertUpdateDialog alert={{ id: 3, status: "RESOLVED", is_reviewed: true }} intent={{ status: "OPEN" }} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("A resolved alert cannot be changed.")).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });
});
