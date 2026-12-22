import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { updateAlert } from "@/services/alerts";
import { renderWithClient } from "@/test/render";
import type { AlertRecord } from "@/types/alert";
import { AlertUpdateDialog, buildAlertUpdate } from "./AlertUpdateDialog";

vi.mock("@/services/alerts", () => ({ updateAlert: vi.fn(), listAlerts: vi.fn(), getAlert: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const mockedUpdate = vi.mocked(updateAlert);

// Test fixture only (never rendered as live data in the app).
const ALERT = { id: 5, prediction_id: 11, status: "OPEN", is_reviewed: false, created_at: "2026-12-11T10:00:00Z" } as AlertRecord;

beforeEach(() => {
  mockedUpdate.mockReset();
});

describe("buildAlertUpdate", () => {
  it("sends only changed fields and forces review on resolve", () => {
    expect(buildAlertUpdate(ALERT, { status: "OPEN", is_reviewed: false })).toEqual({});
    expect(buildAlertUpdate(ALERT, { status: "UNDER_REVIEW", is_reviewed: false })).toEqual({ status: "UNDER_REVIEW" });
    expect(buildAlertUpdate(ALERT, { status: "RESOLVED", is_reviewed: false })).toEqual({ status: "RESOLVED", is_reviewed: true });
    expect(buildAlertUpdate(ALERT, { status: "OPEN", is_reviewed: true })).toEqual({ is_reviewed: true });
  });
});

describe("AlertUpdateDialog", () => {
  it("offers only allowed transitions and PATCHes the change", async () => {
    mockedUpdate.mockResolvedValue({ ...ALERT, status: "UNDER_REVIEW" });
    const onClose = vi.fn();
    renderWithClient(<AlertUpdateDialog alert={ALERT} onClose={onClose} />);
    const select = screen.getByLabelText("Status");
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.value)).toEqual(["OPEN", "UNDER_REVIEW", "RESOLVED"]);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await userEvent.selectOptions(select, "UNDER_REVIEW");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith(5, { status: "UNDER_REVIEW" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("shows a 409 conflict from the API on the form", async () => {
    mockedUpdate.mockImplementation(async () => {
      throw new ApiError("http", "Alert 5 changed in the meantime.", { status: 409 });
    });
    renderWithClient(<AlertUpdateDialog alert={ALERT} onClose={() => {}} />);
    await userEvent.selectOptions(screen.getByLabelText("Status"), "RESOLVED");
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("checkbox")).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Alert 5 changed in the meantime.")).toBeInTheDocument();
  });
});
