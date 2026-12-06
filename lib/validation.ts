/**
 * Shared validation for chart creation (B2 fix).
 *
 * Plain module (no "use server") so the zod schema can be imported by both
 * the server action (`app/actions/createChart.ts`) and its unit tests —
 * Next.js forbids non-function exports from "use server" files, so the
 * schema cannot live in the action file.
 *
 * This module is also the single source of truth for the caps/defaults
 * shared with the wizard UI (m12): MAX_INTENT_NOTE_LENGTH and
 * DEFAULT_CHART_NAME.
 */
import { z } from "zod";

/** True only for real calendar dates (handles leap years and month lengths). */
export function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * True when the given calendar date is after today (compared as local
 * calendar days, matching how the DateWheelPicker clamps in the browser).
 */
export function isFutureDate(year: number, month: number, day: number): boolean {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(year, month - 1, day) > today;
}

/**
 * Single source of truth for the intent-note cap (m12): the schema enforces
 * it and `components/onboarding/InterestStep.tsx` renders
 * `maxLength={MAX_INTENT_NOTE_LENGTH}` from the same constant.
 */
export const MAX_INTENT_NOTE_LENGTH = 140;

/**
 * Single source of truth for the fallback chart name (m12): the action
 * uses this when the submitted name is blank, and
 * `components/BirthForm.tsx` sends the same value from the UI.
 */
export const DEFAULT_CHART_NAME = "My Chart";

/**
 * Server-boundary input validation for chart creation.
 * Every external (FormData) value is checked here; downstream code
 * (computeChart, supabase) only ever sees the parsed, typed value.
 */
export const createChartInputSchema = z.object({
  name: z
    .string({ error: "Please enter a name." })
    .trim()
    .min(1, "Please enter a name.")
    .max(100, "Name must be 100 characters or fewer."),
  date: z
    .string({ error: "Please enter a valid birth date." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Please enter a valid birth date.")
    .refine(
      (s) => {
        const [y, m, d] = s.split("-").map(Number);
        // Year bound keeps dates inside the ephemeris' supported range.
        return y >= 1900 && y <= 2100 && isRealCalendarDate(y, m, d);
      },
      "Please enter a real calendar date."
    )
    .refine(
      (s) => {
        const [y, m, d] = s.split("-").map(Number);
        // Only meaningful for real dates; the refine above reports bad ones.
        return !isRealCalendarDate(y, m, d) || !isFutureDate(y, m, d);
      },
      "Birth date cannot be in the future."
    ),
  time: z
    .string({ error: "Please enter a valid birth time (HH:MM)." })
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Please enter a valid birth time (HH:MM).")
    .optional(),
  timeKnown: z.boolean(),
  lat: z
    .number({ error: "Latitude must be a number." })
    .min(-90, "Latitude must be between −90 and 90.")
    .max(90, "Latitude must be between −90 and 90."),
  lon: z
    .number({ error: "Longitude must be a number." })
    .min(-180, "Longitude must be between −180 and 180.")
    .max(180, "Longitude must be between −180 and 180."),
  interests: z
    .array(z.string().trim().min(1).max(50, "Each interest must be 50 characters or fewer."))
    .max(10, "Choose at most 10 interests."),
  depth: z.enum(["quick", "deep"]),
  intentNote: z
    .string()
    .trim()
    .max(MAX_INTENT_NOTE_LENGTH, `Your note must be ${MAX_INTENT_NOTE_LENGTH} characters or fewer.`)
    .nullable(),
}).refine((v) => !v.timeKnown || v.time !== undefined, {
  message: "Please enter your birth time, or mark it as unknown.",
  path: ["time"],
});

export type CreateChartInput = z.infer<typeof createChartInputSchema>;
