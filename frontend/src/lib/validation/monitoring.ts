import { z } from "zod";

/** Same rules as src/monitoring/windows.py: ^\d{1,4}[mhd]$ and 1m..365d. */
export const WINDOW_PATTERN = /^\d{1,4}[mhd]$/;
const MINUTES = { m: 1, h: 60, d: 1440 } as const;

export function windowToMinutes(window: string): number | null {
  if (!WINDOW_PATTERN.test(window)) return null;
  const unit = window.slice(-1) as keyof typeof MINUTES;
  return Number(window.slice(0, -1)) * MINUTES[unit];
}

export const windowSchema = z
  .string()
  .regex(WINDOW_PATTERN, "Use a duration like 30m, 24h or 7d.")
  .refine((value) => {
    const minutes = windowToMinutes(value);
    return minutes !== null && minutes >= 1 && minutes <= 365 * 1440;
  }, "Window must be between 1m and 365d.");

export const driftRunSchema = z.strictObject({
  data_window: windowSchema.optional(),
  prediction_window: windowSchema.optional(),
  baseline_window: windowSchema.optional(),
});

/** Mirrors LabelInput (labeled_at must be timezone-aware and not in the future). */
export const labelInputSchema = z.strictObject({
  actual_label: z.union([z.literal(0), z.literal(1)]),
  label_source: z.string().regex(/^[a-z0-9_-]{1,50}$/, "Use 1-50 lowercase letters, digits, '_' or '-'."),
  labeled_at: z
    .string()
    .refine((value) => /(Z|[+-]\d{2}:\d{2})$/.test(value), "Include a timezone.")
    .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date.")
    .refine((value) => Date.parse(value) <= Date.now(), "Cannot be in the future.")
    .optional(),
});
