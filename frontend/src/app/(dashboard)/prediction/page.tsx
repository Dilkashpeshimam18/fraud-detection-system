import type { Metadata } from "next";
import { PredictionView } from "@/components/prediction/PredictionView";

export const metadata: Metadata = { title: "Prediction Studio" };

export default function Page() {
  return <PredictionView />;
}
