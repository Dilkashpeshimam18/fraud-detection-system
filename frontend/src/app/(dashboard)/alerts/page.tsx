import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertsView } from "@/components/alerts/AlertsView";

export const metadata: Metadata = { title: "Fraud Alerts" };

// The view reads ?id= (open detail drawer) via useSearchParams, which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense>
      <AlertsView />
    </Suspense>
  );
}
