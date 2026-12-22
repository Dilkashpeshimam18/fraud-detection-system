import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { AlertStatusBadge, DecisionBadge } from "./Badge";
import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { TableSkeleton } from "./Skeleton";
import { DataTable, Pagination } from "./Table";

describe("Button", () => {
  it("is disabled and busy while loading", async () => {
    const onClick = vi.fn();
    render(<Button loading onClick={onClick}>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Badges", () => {
  it("label decisions and alert statuses", () => {
    render(
      <>
        <DecisionBadge decision="FRAUD" />
        <DecisionBadge decision="LEGITIMATE" />
        <AlertStatusBadge status="UNDER_REVIEW" />
      </>,
    );
    expect(screen.getByText("Fraud")).toHaveClass("danger");
    expect(screen.getByText("Legitimate")).toHaveClass("success");
    expect(screen.getByText("Under review")).toHaveClass("warning");
  });
});

describe("states", () => {
  it("EmptyState shows title and description", () => {
    render(<EmptyState title="No alerts" description="Nothing to review." />);
    expect(screen.getByRole("heading", { name: "No alerts" })).toBeInTheDocument();
    expect(screen.getByText("Nothing to review.")).toBeInTheDocument();
  });

  it("ErrorState shows the normalised message, status and retry", async () => {
    const onRetry = vi.fn();
    render(<ErrorState error={new ApiError("http", "Database is unavailable.", { status: 503, requestId: "r-9" })} onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Database is unavailable.");
    expect(screen.getByText("HTTP 503 · Request r-9")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("TableSkeleton is announced as loading", () => {
    render(<TableSkeleton label="Loading alerts" />);
    expect(screen.getByRole("status", { name: "Loading alerts" })).toBeInTheDocument();
  });
});

describe("DataTable and Pagination", () => {
  it("renders rows and columns", () => {
    render(
      <DataTable
        caption="People"
        rows={[{ id: 1, name: "A" }, { id: 2, name: "B" }]}
        rowKey={(r) => r.id}
        columns={[{ key: "name", header: "Name", cell: (r) => r.name }]}
      />,
    );
    expect(screen.getByRole("table", { name: "People" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("paginates with skip/limit and disables at the edges", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Pagination skip={0} limit={20} total={45} onChange={onChange} />);
    expect(screen.getByText("1–20 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Previous/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(onChange).toHaveBeenCalledWith(20);
    rerender(<Pagination skip={40} limit={20} total={45} onChange={onChange} />);
    expect(screen.getByText("41–45 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/ })).toBeDisabled();
  });
});

describe("ConfirmDialog", () => {
  it("is an accessible modal that focuses Cancel and closes on Escape", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmDialog open title="Resolve alert?" description="This is final." onCancel={onCancel} onConfirm={onConfirm} />);
    const dialog = screen.getByRole("alertdialog", { name: "Resolve alert?" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleDescription("This is final.");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("cannot be dismissed while loading and renders nothing when closed", async () => {
    const onCancel = vi.fn();
    const { rerender } = render(<ConfirmDialog open loading title="Saving" onCancel={onCancel} onConfirm={() => {}} />);
    await userEvent.keyboard("{Escape}");
    expect(onCancel).not.toHaveBeenCalled();
    rerender(<ConfirmDialog open={false} title="Saving" onCancel={onCancel} onConfirm={() => {}} />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
