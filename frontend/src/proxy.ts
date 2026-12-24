import { NextResponse, type NextRequest } from "next/server";
import { loginPath } from "@/lib/session";
import { requestSession, sessionRequiredError } from "@/lib/server/auth/guard";

/**
 * First gate: every path needs a session unless listed here, so new pages are
 * private by default. The dashboard layout and the API route check again.
 */
const PUBLIC_PATHS = new Set(["/login", "/healthz", "/api/auth/login", "/api/auth/logout"]);

export function proxy(request: NextRequest): Response {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname) || requestSession(request)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return sessionRequiredError();
  return NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
}

export const config = {
  // Build assets only: the login page needs them and they contain no data or secrets.
  matcher: ["/((?!_next/static/|_next/image|favicon.ico$).*)"],
};
