"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Tabs, tabPanelProps } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { BatchPrediction } from "./BatchPrediction";
import { PredictionHistory } from "./PredictionHistory";
import { SinglePrediction } from "./SinglePrediction";

type Tab = "single" | "batch" | "history";
const TABS = [
  { value: "single", label: "Single transaction" },
  { value: "batch", label: "Batch (CSV)" },
  { value: "history", label: "Prediction history" },
] as const satisfies readonly { value: Tab; label: string }[];

export function PredictionView() {
  const [tab, setTab] = useState<Tab>("single");
  return (
    <div className={layout.stack}>
      <p className={layout.note}>
        <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          Scoring uses the champion model loaded by the API and its decision threshold. Every scored transaction is stored with its prediction, and a fraud
          alert is raised when the model predicts fraud. Predictions are not confirmed outcomes.
        </span>
      </p>
      <Tabs items={TABS} value={tab} onChange={setTab} label="Prediction Studio" idPrefix="studio" />
      {/* Panels stay mounted so an in-progress batch or form keeps its state when switching tabs. */}
      {TABS.map((t) => (
        <div key={t.value} {...tabPanelProps("studio", t.value)} hidden={tab !== t.value}>
          {t.value === "single" ? <SinglePrediction /> : t.value === "batch" ? <BatchPrediction /> : <PredictionHistory />}
        </div>
      ))}
    </div>
  );
}
