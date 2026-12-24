import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MockAdapter from "axios-mock-adapter";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient, apiGet } from "@/lib/api-client";
import { LoginForm } from "./LoginForm";
import { LogoutButton } from "./LogoutButton";
import { SessionBanner } from "./SessionBanner";

const hardNavigate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", async (original) => ({ ...(await original<typeof import("@/lib/session")>()), hardNavigate }));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  hardNavigate.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function submit() {
  await userEvent.type(screen.getByLabelText("Username"), "analyst");
  await userEvent.type(screen.getByLabelText("Password"), "secret");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("LoginForm", () => {
  it("posts the credentials and opens the requested page", async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    render(<LoginForm returnTo="/alerts?id=7" />);
    await submit();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/auth/login");
    expect(JSON.parse(init!.body as string)).toEqual({ username: "analyst", password: "secret" });
    expect(hardNavigate).toHaveBeenCalledWith("/alerts?id=7");
  });

  it("shows the server's message and clears the password on failure", async () => {
    fetchMock.mockResolvedValue(Response.json({ detail: "Incorrect username or password." }, { status: 401 }));
    render(<LoginForm returnTo="/dashboard" />);
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect username or password.");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Username")).toHaveValue("analyst");
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it("never puts the password in the URL, even before scripts load", () => {
    render(<LoginForm returnTo="/dashboard" />);
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Password").closest("form")).toHaveAttribute("method", "post");
  });
});

describe("LogoutButton", () => {
  it("signs out and returns to the login page", async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    render(<LogoutButton />);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
    expect(hardNavigate).toHaveBeenCalledWith("/login");
  });

  it("says so when signing out failed", async () => {
    const error = vi.spyOn(toast, "error").mockReturnValue("id");
    fetchMock.mockRejectedValue(new TypeError("offline"));
    render(<LogoutButton />);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(error).toHaveBeenCalledWith(expect.stringContaining("still signed in"));
    expect(hardNavigate).not.toHaveBeenCalled();
  });
});

describe("SessionBanner", () => {
  it("appears when the session has ended, not when the API rejects its key", async () => {
    const mock = new MockAdapter(apiClient);
    window.history.replaceState(null, "", "/alerts?id=7");
    render(<SessionBanner />);

    mock.onGet("/alerts").replyOnce(401, { detail: "Missing or invalid API key." });
    await act(async () => void (await apiGet("/alerts").catch(() => {})));
    expect(screen.queryByRole("alert")).toBeNull();

    mock.onGet("/alerts").replyOnce(401, { detail: "Ended" }, { "x-session-required": "1" });
    await act(async () => void (await apiGet("/alerts").catch(() => {})));
    expect(screen.getByRole("alert")).toHaveTextContent("Your session has ended");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(hardNavigate).toHaveBeenCalledWith("/login?next=%2Falerts%3Fid%3D7");
    mock.restore();
  });
});
