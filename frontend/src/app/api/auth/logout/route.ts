import { NextResponse, type NextRequest } from "next/server";
import { crossOriginError, isSameOrigin, requestSession } from "@/lib/server/auth/guard";
import { revokeSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/server/auth/session";

export const dynamic = "force-dynamic";

/** POST only, so a link or image cannot sign anyone out. Succeeds without a session too. */
export function POST(request: NextRequest): Response {
  if (!isSameOrigin(request)) return crossOriginError();
  const session = requestSession(request);
  if (session) revokeSession(session);
  const response = NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
  return response;
}
