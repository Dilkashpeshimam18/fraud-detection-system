import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { readSessionToken, SESSION_COOKIE } from "@/lib/server/auth/session";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  // Second check after src/proxy.ts. Reading the cookie also keeps these pages uncached.
  const session = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) redirect("/login");
  return <AppShell username={session.username}>{children}</AppShell>;
}
