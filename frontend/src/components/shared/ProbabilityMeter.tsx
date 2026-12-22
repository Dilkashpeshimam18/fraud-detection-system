import { SERIES_COLORS } from "@/components/charts/chart-theme";
import { formatProbability } from "@/lib/utils";
import styles from "./ProbabilityMeter.module.css";

/**
 * Fraud probability on a 0–100% track with the decision threshold marked.
 * The position relative to the threshold is also stated in text (never colour alone).
 */
export function ProbabilityMeter({ probability, threshold, size = "md" }: { probability: number; threshold: number; size?: "md" | "lg" }) {
  const above = probability >= threshold;
  const pct = Math.min(100, Math.max(0, probability * 100));
  const thresholdPct = Math.min(100, Math.max(0, threshold * 100));
  const distance = Math.abs(probability - threshold) * 100;
  return (
    <div className={styles.meter} data-size={size}>
      <div className={styles.values}>
        <span className={styles.value}>{formatProbability(probability)}</span>
        <span className={styles.relation}>
          {distance.toFixed(1)} pp {above ? "at or above" : "below"} the {threshold} threshold
        </span>
      </div>
      <div
        className={styles.track}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Number(pct.toFixed(2))}
        aria-valuetext={`${formatProbability(probability)} fraud probability, ${above ? "at or above" : "below"} the decision threshold ${threshold}`}
        aria-label="Fraud probability"
      >
        <span className={styles.fill} style={{ width: `${pct}%`, background: above ? SERIES_COLORS.fraud : SERIES_COLORS.legitimate }} />
        <span className={styles.threshold} style={{ left: `${thresholdPct}%` }} aria-hidden="true" />
      </div>
      <div className={styles.scale} aria-hidden="true">
        <span>0%</span>
        <span style={{ left: `${thresholdPct}%` }} className={styles.scaleThreshold}>
          threshold {threshold}
        </span>
        <span>100%</span>
      </div>
    </div>
  );
}
