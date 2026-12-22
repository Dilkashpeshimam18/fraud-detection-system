"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { ActivityPoint } from "@/lib/analytics";
import { formatNumber, formatPercent } from "@/lib/utils";
import { CHART, SERIES_COLORS, axisTick } from "./chart-theme";
import styles from "./Chart.module.css";

const HOUR_TICK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
const DAY_TICK = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
const HOUR_FULL = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });

export function formatBucket(timestamp: number, unit: "hour" | "day", full = false): string {
  if (unit === "hour") return full ? `${HOUR_FULL.format(timestamp)}–${HOUR_TICK.format(timestamp + 3_600_000)} UTC` : HOUR_TICK.format(timestamp);
  return full ? `${DAY_TICK.format(timestamp)} ${new Date(timestamp).getUTCFullYear()} (UTC day)` : DAY_TICK.format(timestamp);
}

function ActivityTooltip({ active, payload, unit }: TooltipContentProps & { unit: "hour" | "day" }) {
  const point = payload?.[0]?.payload as ActivityPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className={styles.tooltip}>
      <div className={styles.tooltipTitle}>{formatBucket(point.timestamp, unit, true)}</div>
      <div className={styles.tooltipRow}>
        <span className={styles.tooltipKey}>
          <span className={styles.swatch} style={{ background: SERIES_COLORS.legitimate }} aria-hidden="true" />
          Legitimate
        </span>
        <span className={styles.tooltipValue}>{formatNumber(point.legitimate)}</span>
      </div>
      <div className={styles.tooltipRow}>
        <span className={styles.tooltipKey}>
          <span className={styles.swatch} style={{ background: SERIES_COLORS.fraud }} aria-hidden="true" />
          Predicted fraud
        </span>
        <span className={styles.tooltipValue}>{formatNumber(point.fraud)}</span>
      </div>
      <div className={styles.tooltipDivider} />
      <div className={styles.tooltipRow}>
        <span>Total predictions</span>
        <span className={styles.tooltipValue}>{formatNumber(point.total)}</span>
      </div>
      <div className={styles.tooltipRow}>
        <span>Fraud share</span>
        <span className={styles.tooltipValue}>{point.fraudPct === null ? "—" : formatPercent(point.fraudPct)}</span>
      </div>
    </div>
  );
}

/** Stacked bars: legitimate and predicted-fraud predictions per UTC bucket. */
export function ActivityChart({ data, unit }: { data: ActivityPoint[]; unit: "hour" | "day" }) {
  return (
    <figure style={{ margin: 0 }}>
      <ul className={styles.legend} aria-label="Legend">
        <li className={styles.legendItem}>
          <span className={styles.swatch} style={{ background: SERIES_COLORS.legitimate }} aria-hidden="true" />
          Legitimate
        </li>
        <li className={styles.legendItem}>
          <span className={styles.swatch} style={{ background: SERIES_COLORS.fraud }} aria-hidden="true" />
          Predicted fraud
        </li>
      </ul>
      <div className={styles.frame} role="img" aria-label={`Predictions per ${unit}, stacked by decision`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 24, left: 8 }} barCategoryGap="20%">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis
              dataKey="timestamp"
              tickFormatter={(value: number) => formatBucket(value, unit)}
              tick={axisTick}
              tickLine={false}
              axisLine={{ stroke: CHART.axis }}
              minTickGap={24}
              label={{ value: unit === "hour" ? "Hour (UTC)" : "Day (UTC)", position: "insideBottom", offset: -16, fill: CHART.label, fontSize: CHART.fontSize }}
            />
            <YAxis
              allowDecimals={false}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={48}
              label={{ value: "Predictions", angle: -90, position: "insideLeft", offset: 4, fill: CHART.label, fontSize: CHART.fontSize, style: { textAnchor: "middle" } }}
            />
            <Tooltip cursor={{ fill: "rgb(148 163 184 / 0.08)" }} content={(props) => <ActivityTooltip {...props} unit={unit} />} />
            <Bar dataKey="legitimate" name="Legitimate" stackId="decision" fill={SERIES_COLORS.legitimate} stroke={CHART.surface} strokeWidth={1} isAnimationActive={false} />
            <Bar dataKey="fraud" name="Predicted fraud" stackId="decision" fill={SERIES_COLORS.fraud} stroke={CHART.surface} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className={styles.dataTable}>
        <summary>Show data table</summary>
        <div className={styles.tableScroll}>
          <table>
            <thead>
              <tr>
                <th scope="col">{unit === "hour" ? "Hour (UTC)" : "Day (UTC)"}</th>
                <th scope="col">Legitimate</th>
                <th scope="col">Predicted fraud</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.map((point) => (
                <tr key={point.timestamp}>
                  <td>{formatBucket(point.timestamp, unit, true)}</td>
                  <td>{formatNumber(point.legitimate)}</td>
                  <td>{formatNumber(point.fraud)}</td>
                  <td>{formatNumber(point.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
