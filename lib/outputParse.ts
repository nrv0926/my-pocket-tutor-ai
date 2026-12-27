/**
 * Small, strict readers for model output.
 *
 * Shared by the parsers in lib/analysisSchema.ts and lib/planSchema.ts so a
 * rule like "a finite number counts as text" is written once.
 */

/** Thrown when a response cannot be repaired into something usable. */
export class OutputShapeError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`The response could not be used: ${issues.join("; ")}`);
    this.name = "OutputShapeError";
    this.issues = issues;
  }
}

export const MAX_TEXT = 6_000;
export const MAX_LIST = 40;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * A trimmed string. A finite number counts — a maths answer arrives as 12 as
 * often as "12" — and everything else is nothing.
 */
export function text(v: unknown, max = MAX_TEXT): string {
  if (typeof v === "string") return v.trim().slice(0, max);
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

/** The non-empty strings in a list. A bare string is a list of one. */
export function textList(v: unknown, maxItems = MAX_LIST, maxLen = MAX_TEXT): string[] {
  const items = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  return items
    .map((item) => text(item, maxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  const s = text(v);
  return (allowed as readonly string[]).includes(s) ? (s as T) : null;
}

export function wholeNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isInteger(n) ? n : null;
}
