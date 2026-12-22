import type { Metadata } from "next";
import { ModelView } from "@/components/model/ModelView";

export const metadata: Metadata = { title: "Model Intelligence" };

export default function Page() {
  return <ModelView />;
}
