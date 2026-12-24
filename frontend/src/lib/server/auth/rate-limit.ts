import "server-only";
import type { AuthEnv } from "./config";
import { authState } from "./state";

export const WINDOW_MS = 15 * 60_000;
export const MAX_FAILURES_PER_CLIENT = 5;
/** Across all clients, so rotating or forging addresses does not give unlimited guesses. */
export const MAX_FAILURES_TOTAL = 100;

const TOTAL = "total";

function current(key: string, now: number) {
  const entry = authState.attempts.get(key);
  return entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + WINDOW_MS };
}

/**
 * Count an attempt before its password is checked, so parallel requests cannot
 * slip past the limit. Returns 0 if allowed, else the seconds to wait.
 */
export function reserveAttempt(client: string, now = Date.now()): number {
  for (const [key, entry] of authState.attempts) if (entry.resetAt <= now) authState.attempts.delete(key);
  const limits = [
    [`client:${client}`, MAX_FAILURES_PER_CLIENT],
    [TOTAL, MAX_FAILURES_TOTAL],
  ] as const;
  for (const [key, max] of limits) {
    const entry = current(key, now);
    if (entry.count >= max) return Math.ceil((entry.resetAt - now) / 1000);
  }
  for (const [key] of limits) {
    const entry = current(key, now);
    authState.attempts.set(key, { ...entry, count: entry.count + 1 });
  }
  return 0;
}

/** A successful sign-in is not a failure: undo its reservation and clear the client. */
export function clearAttempts(client: string): void {
  authState.attempts.delete(`client:${client}`);
  const total = authState.attempts.get(TOTAL);
  if (total) total.count = Math.max(0, total.count - 1);
}

/**
 * Address used for the per-client limit. X-Forwarded-For grows to the right, so
 * only its last entry was written by our own reverse proxy; earlier ones can be
 * forged. Hosts that set a dedicated header can name it in DASHBOARD_CLIENT_IP_HEADER.
 */
export function clientAddress(headers: Headers, env: AuthEnv = process.env as AuthEnv): string {
  const trusted = env.DASHBOARD_CLIENT_IP_HEADER?.trim();
  const direct = trusted && headers.get(trusted)?.trim();
  return (direct || headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown").slice(0, 64);
}
