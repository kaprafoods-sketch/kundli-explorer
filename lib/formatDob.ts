/**
 * Render a `dob` value from a Chart row as `YYYY-MM-DD`.
 * Rows are assumed well-formed, but a null / non-string / empty dob must
 * not crash the render (m10) — return an em dash instead.
 */
export function formatDob(dob: unknown): string {
  if (typeof dob !== "string" || dob.length === 0) return "—";
  return dob.split("T")[0] || "—";
}
