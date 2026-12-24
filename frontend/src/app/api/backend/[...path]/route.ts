import type { NextRequest } from "next/server";
import { denyApiRequest } from "@/lib/server/auth/guard";
import { proxyToBackend } from "@/lib/server/backend-proxy";

// Always forward at request time; responses are never cached by Next.js.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Vercel: seconds a request may take; above the 90 s batch budget in backend-proxy.ts.
export const maxDuration = 100;

async function handler(request: NextRequest, ctx: RouteContext<"/api/backend/[...path]">): Promise<Response> {
  // Checked here as well as in src/proxy.ts: this route holds the API key.
  const denied = denyApiRequest(request);
  if (denied) return denied;
  const { path } = await ctx.params;
  return proxyToBackend(request, path);
}

export { handler as GET, handler as PATCH, handler as POST };
