import { scryptSync } from "node:crypto";
import { NextRequest } from "next/server";
import { vi } from "vitest";
import { getAuthConfig } from "@/lib/server/auth/config";
import { createSessionToken, SESSION_COOKIE } from "@/lib/server/auth/session";
import { authState } from "@/lib/server/auth/state";

export const ORIGIN = "https://dash.example.com";
export const USERNAME = "analyst";
export const PASSWORD = "correct horse battery";
// Lowest accepted cost, so that tests signing in many times stay fast.
const salt = Buffer.alloc(16, 1);
const key = scryptSync(PASSWORD, salt, 32, { N: 16_384, r: 8, p: 1 });
const PASSWORD_HASH = `scrypt:16384:8:1:${salt.toString("base64url")}:${key.toString("base64url")}`;

/** Configure sign-in and start with empty rate-limit and sign-out state. */
export function setupAuth(): void {
  authState.attempts.clear();
  authState.revoked.clear();
  vi.stubEnv("DASHBOARD_USERNAME", USERNAME);
  vi.stubEnv("DASHBOARD_PASSWORD_HASH", PASSWORD_HASH);
  vi.stubEnv("DASHBOARD_SESSION_SECRET", "s".repeat(43));
  vi.stubEnv("DASHBOARD_SESSION_MINUTES", "60");
  vi.stubEnv("DASHBOARD_CLIENT_IP_HEADER", "");
}

interface Options {
  method?: string;
  token?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

/** A request as a browser on the dashboard itself would send it. */
export function browserRequest(path: string, { method = "GET", token, headers = {}, body }: Options = {}): NextRequest {
  return new NextRequest(new URL(path, ORIGIN), {
    method,
    headers: {
      host: new URL(ORIGIN).host,
      ...(method === "GET" ? {} : { origin: ORIGIN, "content-type": "application/json" }),
      ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function validToken(now?: number): string {
  return createSessionToken(getAuthConfig()!, now);
}
