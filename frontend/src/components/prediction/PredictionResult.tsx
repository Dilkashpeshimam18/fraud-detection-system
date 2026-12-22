"use client";

import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { DecisionBadge } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { ProbabilityMeter } from "@/components/shared/ProbabilityMeter";
import { usePrediction } from "@/hooks/use-predictions";
import { classifyRisk } from "@/lib/prediction";
import type { PredictionResponse } from "@/types/prediction";
import styles from "./Prediction.module.css";

/** Result of POST /predict. Model name/version come from the stored prediction record. */
export function PredictionResult({ result }: { result: PredictionResponse }) {
  const stored = usePrediction(result.prediction_id);
  const risk = classifyRisk(result.fraud_probability, result.threshold);
  return (
    <div className={styles.result}>
      <div className={styles.verdict} data-level={risk.level}>
        <span className={styles.verdictTitle}>
          {risk.level === "flagged" ? <AlertTriangle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
          {risk.label}
        </span>
        <span className={styles.verdictText}>{risk.description}</span>
      </div>
      <ProbabilityMeter probability={result.fraud_probability} threshold={result.threshold} size="lg" />
      <dl className={layout.dl}>
        <dt>Predicted decision</dt>
        <dd>
          <DecisionBadge decision={result.decision} />
        </dd>
        <dt>Decision threshold</dt>
        <dd>{result.threshold}</dd>
        <dt>Prediction ID</dt>
        <dd className="mono">#{result.prediction_id}</dd>
        <dt>Transaction ID</dt>
        <dd>
          <Link className={styles.link} href={`/transactions?id=${result.transaction_id}`}>
            <span className="mono">#{result.transaction_id}</span> <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </dd>
        <dt>Model version</dt>
        <dd>
          {stored.data ? (
            <>
              <span className="mono">{stored.data.model_name}</span> · {stored.data.model_version}
            </>
          ) : stored.isError ? (
            "Unavailable"
          ) : (
            "Loading…"
          )}
        </dd>
        <dt>Fraud alert</dt>
        <dd>
          {result.fraud_alert_created ? (
            stored.data?.alert ? (
              <Link className={styles.link} href={`/alerts?id=${stored.data.alert.id}`}>
                Alert #{stored.data.alert.id} raised <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            ) : (
              "Raised"
            )
          ) : (
            "None"
          )}
        </dd>
      </dl>
      <p className={styles.small}>This is a model prediction, not a confirmed outcome. Confirmed outcomes come only from ground-truth labels.</p>
    </div>
  );
}
