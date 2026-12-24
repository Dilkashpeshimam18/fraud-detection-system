// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGIN, PASSWORD, setupAuth, validToken } from "@/test/auth";

vi.mock("server-only", () => ({}));

const { getAuthConfig } = await import("./config");
const { hashPassword, parsePasswordHash, verifyPassword } = await import("./password");
const { clientAddress, clearAttempts, MAX_FAILURES_PER_CLIENT, MAX_FAILURES_TOTAL, reserveAttempt, WINDOW_MS } = await import("./rate-limit");
const { createSessionToken, readSessionToken, revokeSession } = await import("./session");
const { isSameOrigin } = await import("./guard");

beforeEach(setupAuth);
afterEach(() => vi.unstubAllEnvs());

describe("password hashes", () => {
  it("verifies only the right password, with a fresh salt each time", async () => {
    const [a, b] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
    expect(a).not.toBe(b);
    expect(a).not.toContain("$"); // .env files would expand it
    expect(await verifyPassword(PASSWORD, a)).toBe(true);
    expect(await verifyPassword(`${PASSWORD} `, a)).toBe(false);
  });

  it.each(["", "plaintext", "scrypt:2:8:1:AAAAAAAAAAAAAAAAAAAAAA:AAAA", "scrypt:32768:8:3::"])("rejects malformed or weak hash %j", async (hash) => {
    expect(parsePasswordHash(hash)).toBeNull();
    expect(await verifyPassword("", hash)).toBe(false);
  });
});

describe("configuration", () => {
  it.each([
    ["DASHBOARD_USERNAME", ""],
    ["DASHBOARD_PASSWORD_HASH", "my-plain-password"],
    ["DASHBOARD_SESSION_SECRET", "too-short"],
    ["DASHBOARD_SESSION_MINUTES", "0"],
    ["DASHBOARD_SESSION_MINUTES", "forever"],
  ])("is rejected when %s is %j", (name, value) => {
    expect(getAuthConfig()).not.toBeNull();
    vi.stubEnv(name, value);
    expect(getAuthConfig()).toBeNull();
  });
});

describe("session tokens", () => {
  const start = Date.UTC(2026, 0, 1);

  it("are valid until exactly their expiry", () => {
    const token = validToken(start);
    const hour = 60 * 60_000;
    expect(readSessionToken(token, getAuthConfig(), start + hour - 1)?.username).toBe("analyst");
    expect(readSessionToken(token, getAuthConfig(), start + hour)).toBeNull();
  });

  it("are rejected when altered, unsigned or malformed", () => {
    const token = validToken();
    const [payload, signature] = token.split(".") as [string, string];
    const session = JSON.parse(Buffer.from(payload, "base64url").toString());
    const forged = Buffer.from(JSON.stringify({ ...session, expiresAt: session.expiresAt + 1e9 })).toString("base64url");
    for (const bad of [`${forged}.${signature}`, payload, `${payload}.`, `${token}.x`, "", "a.b", undefined]) {
      expect(readSessionToken(bad)).toBeNull();
    }
    expect(readSessionToken(token)).not.toBeNull();
  });

  it("stop working when the secret or the password changes", async () => {
    const token = validToken();
    vi.stubEnv("DASHBOARD_SESSION_SECRET", "t".repeat(43));
    expect(readSessionToken(token)).toBeNull();
    setupAuth();
    vi.stubEnv("DASHBOARD_PASSWORD_HASH", await hashPassword("another password"));
    expect(readSessionToken(token)).toBeNull();
  });

  it("carry no credentials and can be revoked individually", () => {
    const config = getAuthConfig()!;
    const [first, second] = [createSessionToken(config), createSessionToken(config)];
    const payload = Buffer.from(first.split(".")[0]!, "base64url").toString();
    expect(Object.keys(JSON.parse(payload)).sort()).toEqual(["expiresAt", "id", "username"]);
    revokeSession(readSessionToken(first)!);
    expect(readSessionToken(first)).toBeNull();
    expect(readSessionToken(second)).not.toBeNull();
  });
});

describe("rate limit", () => {
  it("blocks a client after repeated attempts, until the window ends", () => {
    for (let i = 0; i < MAX_FAILURES_PER_CLIENT; i++) expect(reserveAttempt("a", 0)).toBe(0);
    expect(reserveAttempt("a", 1000)).toBe(WINDOW_MS / 1000 - 1);
    expect(reserveAttempt("b", 1000)).toBe(0);
    expect(reserveAttempt("a", WINDOW_MS)).toBe(0);
  });

  it("limits the total even when every attempt has a new address", () => {
    for (let i = 0; i < MAX_FAILURES_TOTAL; i++) expect(reserveAttempt(`ip-${i}`, 0)).toBe(0);
    expect(reserveAttempt("new", 0)).toBeGreaterThan(0);
  });

  it("does not count successful sign-ins", () => {
    for (let i = 0; i < MAX_FAILURES_TOTAL + 1; i++) {
      expect(reserveAttempt("a", 0)).toBe(0);
      clearAttempts("a");
    }
  });

  it("uses the address added by our proxy, not ones a client can forge", () => {
    expect(clientAddress(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }), {})).toBe("203.0.113.9");
    const env = { DASHBOARD_CLIENT_IP_HEADER: "cf-connecting-ip" };
    expect(clientAddress(new Headers({ "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "10.0.0.1" }), env)).toBe("198.51.100.1");
    expect(clientAddress(new Headers(), {})).toBe("unknown");
  });
});

describe("isSameOrigin", () => {
  const check = (headers: Record<string, string>) => isSameOrigin(new Request(`${ORIGIN}/x`, { method: "POST", headers }));

  it("accepts the dashboard's own origin, directly or behind a proxy", () => {
    expect(check({ origin: ORIGIN, host: "dash.example.com" })).toBe(true);
    expect(check({ origin: ORIGIN, host: "frontend:3000", "x-forwarded-host": "dash.example.com" })).toBe(true);
  });

  it("rejects foreign, opaque and missing origins", () => {
    for (const origin of ["https://evil.example", "https://dash.example.com.evil.example", "https://dash.example.com:8443", "null"]) {
      expect(check({ origin, host: "dash.example.com" })).toBe(false);
    }
    expect(check({ host: "dash.example.com" })).toBe(false);
  });
});
