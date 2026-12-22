/**
 * Chart colours. The fraud/legitimate pair was validated for the dark surface
 * (#111827) with the dataviz palette checker: lightness band, chroma, CVD
 * separation (ΔE 27 deutan) and 3:1 contrast all pass. Red/green is avoided on
 * purpose (indistinguishable for many colour-blind readers); identity is also
 * given by legends and labels, never colour alone.
 */
export const SERIES_COLORS = {
  legitimate: "#0EA5E9",
  fraud: "#EA580C",
  probability: "#338CED",
} as const;

export const CHART = {
  surface: "#111827",
  grid: "#1F2937",
  axis: "#334155",
  tick: "#94A3B8",
  label: "#64748B",
  reference: "#F8FAFC",
  fontSize: 12,
} as const;

export const axisTick = { fill: CHART.tick, fontSize: CHART.fontSize } as const;
