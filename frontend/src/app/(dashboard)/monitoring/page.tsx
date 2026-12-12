import type { Metadata } from "next";
import { MonitoringView } from "@/components/monitoring/MonitoringView";

export const metadata: Metadata = { title: "Monitoring & Drift" };

export default function Page() {
  return <MonitoringView />;
}
