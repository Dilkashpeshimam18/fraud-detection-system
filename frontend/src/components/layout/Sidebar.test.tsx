import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";

const pathname = vi.hoisted(() => ({ value: "/alerts" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

describe("Sidebar", () => {
  it("renders every primary route", () => {
    render(<Sidebar open={false} onClose={() => {}} />);
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const hrefs = Array.from(nav.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/dashboard", "/transactions", "/alerts", "/prediction", "/model", "/monitoring"]);
  });

  it("marks the active route", () => {
    pathname.value = "/alerts";
    render(<Sidebar open={false} onClose={() => {}} />);
    expect(screen.getByRole("link", { name: "Fraud Alerts" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
  });

  it("shows Settings as unavailable and the profile as a demo placeholder", () => {
    render(<Sidebar open={false} onClose={() => {}} />);
    expect(screen.getByText("Settings").closest("[aria-disabled]")).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("link", { name: /settings/i })).toBeNull();
    expect(screen.getByText("Demo workspace")).toBeInTheDocument();
    expect(screen.getByText(/authentication not implemented/)).toBeInTheDocument();
  });

  it("closes the drawer after navigating", async () => {
    const onClose = vi.fn();
    render(<Sidebar open onClose={onClose} />);
    await userEvent.click(screen.getByRole("link", { name: "Transactions" }));
    expect(onClose).toHaveBeenCalled();
  });
});
