/** Sign-in helpers shared by server and browser code. Nothing here is secret. */

/** Marks a 401 as "sign in again", as opposed to the fraud API rejecting its key. */
export const SESSION_REQUIRED_HEADER = "x-session-required";
export const SESSION_ENDED_EVENT = "fraudguard:session-ended";

const HOME = "/dashboard";

/** A same-site path to return to after sign-in; anything else becomes the overview. */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return HOME;
  const base = "http://internal.invalid";
  try {
    const url = new URL(value, base);
    const path = url.pathname + url.search;
    // Parsing normalises tricks such as "/\\evil.com" and "/\t/evil.com".
    if (url.origin !== base || path.startsWith("//")) return HOME;
    return /^\/(login|api)?(\/|\?|$)/.test(path) ? HOME : path;
  } catch {
    return HOME;
  }
}

export function loginPath(returnTo: string): string {
  const path = safeReturnPath(returnTo);
  return path === HOME ? "/login" : `/login?next=${encodeURIComponent(path)}`;
}

/** Full page load: discards all in-memory data and cached pages of the old session. */
export function hardNavigate(path: string): void {
  window.location.assign(path);
}
