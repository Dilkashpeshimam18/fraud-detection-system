import { SERIES_COLORS } from "@/components/charts/chart-theme";
import { formatNumber, formatPercent, formatProbability } from "@/lib/utils";
import type { PredictionSummaryReport } from "@/types/monitoring";
import styles from "./Overview.module.css";

/** Fraud vs legitimate split and detection statistics for one summary window. */
export function DecisionSplit({ summary }: { summary: PredictionSummaryReport }) {
  const { legitimate_count: legitimate, fraud_count: fraud, total_predictions: total } = summary;
  const thresholds = Array.from(new Set(summary.models.map((model) => model.threshold)));
  return (
    <div className={styles.split}>
      <div>
        <div
          className={styles.splitBar}
          role="img"
          aria-label={`${formatNumber(legitimate)} legitimate and ${formatNumber(fraud)} predicted fraud out of ${formatNumber(total)} predictions`}
        >
          {legitimate > 0 && <span className={styles.splitSegment} style={{ flexGrow: legitimate, background: SERIES_COLORS.legitimate }} />}
          {fraud > 0 && <span className={styles.splitSegment} style={{ flexGrow: fraud, background: SERIES_COLORS.fraud }} />}
        </div>
      </div>
      <ul className={styles.splitLegend}>
        <li className={styles.splitItem}>
          <span className={styles.splitKey}>
            <span className={styles.swatch} style={{ background: SERIES_COLORS.legitimate }} aria-hidden="true" />
            Legitimate
          </span>
          <span className={styles.splitValue}>{formatNumber(legitimate)}</span>
          <span className={styles.splitPct}>{formatPercent(summary.legitimate_pct, 2)}</span>
        </li>
        <li className={styles.splitItem}>
          <span className={styles.splitKey}>
            <span className={styles.swatch} style={{ background: SERIES_COLORS.fraud }} aria-hidden="true" />
            Predicted fraud
          </span>
          <span className={styles.splitValue}>{formatNumber(fraud)}</span>
          <span className={styles.splitPct}>{formatPercent(summary.fraud_pct, 2)}</span>
        </li>
      </ul>
      <hr className={styles.divider} />
      <div>
        <h3 className={styles.subheading}>Detection statistics</h3>
        <dl className={styles.statList}>
          <dt>Predictions</dt>
          <dd>{formatNumber(total)}</dd>
          <dt>Mean fraud probability</dt>
          <dd>{formatProbability(summary.average_fraud_probability)}</dd>
          <dt>Lowest / highest probability</dt>
          <dd>
            {formatProbability(summary.min_fraud_probability)} / {formatProbability(summary.max_fraud_probability)}
          </dd>
          <dt>Decision threshold</dt>
          <dd>{thresholds.length === 0 ? "—" : thresholds.join(", ")}</dd>
          <dt>Models</dt>
          <dd>{summary.models.length === 0 ? "—" : summary.models.map((m) => `${m.model_name} (${m.model_version})`).join(", ")}</dd>
        </dl>
      </div>
    </div>
  );
}
