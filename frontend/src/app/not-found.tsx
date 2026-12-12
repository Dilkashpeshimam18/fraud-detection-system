import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";

export default function NotFound() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <EmptyState
        title="Page not found"
        description="This page does not exist in FraudGuard."
        action={<Link href="/dashboard">Go to the overview</Link>}
      />
    </main>
  );
}
