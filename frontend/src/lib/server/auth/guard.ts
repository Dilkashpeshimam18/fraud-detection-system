import "server-only";
import type { NextRequest } from "next/server";
import { SESSION_REQUIRED_HEADER } from "@/lib/session";
import { readSessionToken, SESSION_COOKIE, type Session } from "./session";

export function jsonError(status: number, detail: string, headers: Record<string, string> = {}): Response {
  return Response.json({ detail }, { status, headers: { "cache-control": "no-store", ...headers } });
}

export function requestSession(request: NextRequest): Session | null {
  return readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
}

/**
 * CSRF check. Browsers attach Origin to every POST/PATCH and pages cannot forge
 * it, so it must be present and name the host the request was sent to.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

export function crossOriginError(): Response {
  return jsonError(403, "Cross-origin request rejected.");
}

export function sessionRequiredError(): Response {
  return jsonError(401, "Your session has ended. Sign in to continue.", { [SESSION_REQUIRED_HEADER]: "1" });
}

/** The response refusing an API request, or null when it may proceed. */
export function denyApiRequest(request: NextRequest): Response | null {
  if (!requestSession(request)) return sessionRequiredError();
  const safe = request.method === "GET" || request.method === "HEAD";
  return safe || isSameOrigin(request) ? null : crossOriginError();
}
