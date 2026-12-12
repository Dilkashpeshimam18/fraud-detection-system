import { proxyToBackend } from "@/lib/server/backend-proxy";

// Always forward at request time; responses are never cached by Next.js.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handler(request: Request, ctx: RouteContext<"/api/backend/[...path]">): Promise<Response> {
  const { path } = await ctx.params;
  return proxyToBackend(request, path);
}

export { handler as GET, handler as PATCH, handler as POST, handler as PUT };
