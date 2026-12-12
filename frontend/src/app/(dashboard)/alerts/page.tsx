import type { Metadata } from "next";
import { AlertsView } from "@/components/alerts/AlertsView";

export const metadata: Metadata = { title: "Fraud Alerts" };

export default function Page() {
  return <AlertsView />;
}
