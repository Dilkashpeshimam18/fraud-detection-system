import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { getHealth } from "@/services/health";
import { renderWithClient } from "@/test/render";
import { ConnectionStatus } from "./ConnectionStatus";

vi.mock("@/services/health", () => ({ getHealth: vi.fn() }));
const mockedGetHealth = vi.mocked(getHealth);

beforeEach(() => {
  mockedGetHealth.mockReset();
});

function status() {
  return screen.getByRole("button", { name: /API status/ });
}

describe("ConnectionStatus", () => {
  it("shows checking while the first health request is pending", () => {
    mockedGetHealth.mockReturnValue(new Promise(() => {}));
    renderWithClient(<ConnectionStatus />);
    expect(status()).toHaveAttribute("data-state", "checking");
    expect(status()).toHaveTextContent("Checking connection");
  });

  it("shows connected only after a successful healthy response", async () => {
    mockedGetHealth.mockResolvedValue({ status: "healthy", model_loaded: true });
    renderWithClient(<ConnectionStatus />);
    await waitFor(() => expect(status()).toHaveAttribute("data-state", "connected"));
    expect(status()).toHaveTextContent("Connected");
  });

  it("shows degraded when the API is up but the model is not loaded", async () => {
    mockedGetHealth.mockResolvedValue({ status: "healthy", model_loaded: false });
    renderWithClient(<ConnectionStatus />);
    await waitFor(() => expect(status()).toHaveAttribute("data-state", "degraded"));
    expect(status()).toHaveTextContent("model not loaded");
  });

  it("shows disconnected with the reason when the API is unreachable", async () => {
    mockedGetHealth.mockRejectedValue(new ApiError("network", "Cannot reach the fraud API. Check that it is running."));
    renderWithClient(<ConnectionStatus />);
    await waitFor(() => expect(status()).toHaveAttribute("data-state", "disconnected"));
    expect(status()).toHaveTextContent("Disconnected");
    expect(status()).toHaveAttribute("title", expect.stringContaining("Cannot reach the fraud API"));
  });

  it("re-checks on click and recovers to connected", async () => {
    mockedGetHealth.mockRejectedValueOnce(new ApiError("http", "down", { status: 502 }));
    renderWithClient(<ConnectionStatus />);
    await waitFor(() => expect(status()).toHaveAttribute("data-state", "disconnected"));
    mockedGetHealth.mockResolvedValue({ status: "healthy", model_loaded: true });
    await userEvent.click(status());
    await waitFor(() => expect(status()).toHaveAttribute("data-state", "connected"));
    expect(mockedGetHealth).toHaveBeenCalledTimes(2);
  });
});
