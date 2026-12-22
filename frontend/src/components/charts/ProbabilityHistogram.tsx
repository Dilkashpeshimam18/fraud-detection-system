"use client";

import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { ProbabilityBar } from "@/lib/analytics";
import { formatNumber, formatPercent } from "@/lib/utils";
import { CHART, SERIES_COLORS, axisTick } from "./chart-theme";
import styles from "./Chart.module.css";

function HistogramTooltip({ active, payload }: TooltipContentProps) {
  const bar = payload?.[0]?.payload as ProbabilityBar | undefined;
  if (!active || !bar) return null;
  return (
    <div className={styles.tooltip}>
      <div className={styles.tooltipTitle}>Fraud probability {bar.label}</div>
      <div className={styles.tooltipRow}>
        <span>Predictions</span>
        <span className={styles.tooltipValue}>{formatNumber(bar.count)}</span>
      </div>
      <div className={styles.tooltipRow}>
        <span>Share of window</span>
        <span className={styles.tooltipValue}>{bar.share === null ? "—" : formatPercent(bar.share * 100)}</span>
      </div>
    </div>
  );
}

/** Model score distribution in 10 fixed bins, with the decision threshold marked. */
export function ProbabilityHistogram({ data, threshold }: { data: ProbabilityBar[]; threshold: number | null }) {
  return (
    <figure style={{ margin: 0 }}>
      {threshold !== null && (
        <ul className={styles.legend} aria-label="Legend">
          <li className={styles.legendItem}>
            <span className={styles.legendLine} aria-hidden="true" />
            Decision threshold ({threshold})
          </li>
        </ul>
      )}
      <div className={`${styles.frame} ${styles.frameSm}`} role="img" aria-label="Distribution of fraud probabilities">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, bottom: 24, left: 8 }}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis
              dataKey="mid"
              type="number"
              domain={[0, 1]}
              ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]}
              tickFormatter={(value: number) => value.toFixed(1)}
              tick={axisTick}
              tickLine={false}
              axisLine={{ stroke: CHART.axis }}
              label={{ value: "Fraud probability", position: "insideBottom", offset: -16, fill: CHART.label, fontSize: CHART.fontSize }}
            />
            <YAxis
              allowDecimals={false}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={48}
              label={{ value: "Predictions", angle: -90, position: "insideLeft", offset: 4, fill: CHART.label, fontSize: CHART.fontSize, style: { textAnchor: "middle" } }}
            />
            <Tooltip cursor={{ fill: "rgb(148 163 184 / 0.08)" }} content={(props) => <HistogramTooltip {...props} />} />
            <Bar dataKey="count" name="Predictions" fill={SERIES_COLORS.probability} radius={[4, 4, 0, 0]} stroke={CHART.surface} strokeWidth={1} isAnimationActive={false} />
            {threshold !== null && <ReferenceLine x={threshold} stroke={CHART.reference} strokeDasharray="4 4" strokeWidth={1.5} ifOverflow="extendDomain" />}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className={styles.dataTable}>
        <summary>Show data table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Probability</th>
              <th scope="col">Predictions</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {data.map((bar) => (
              <tr key={bar.label}>
                <td>{bar.label}</td>
                <td>{formatNumber(bar.count)}</td>
                <td>{bar.share === null ? "—" : formatPercent(bar.share * 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
