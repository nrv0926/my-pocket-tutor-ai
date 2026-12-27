import { parseNumber, sameNumber } from "@/lib/answerCheck";
import type { CaptureVerdict } from "@/types/progress";

/**
 * Reading one answer: what number an answer key states, and what to make of
 * what a child typed against it.
 *
 * The rule the whole file serves: a typed answer is marked only when the
 * mark is certain. Anything else is left for the adult, who was there.
 * Telling a child they were wrong when they were right is the one mistake
 * this must not make.
 *
 * Pure and dependency-free. lib/practice.ts applies it to a worksheet.
 */

const UNIT = /\s*([a-zA-Z%°¢][a-zA-Z%°¢²³/.\s]{0,24})$/;
const UNIT_WORDS: Record<string, string> = {
  dollar: "$",
  cent: "¢",
  percent: "%",
  degree: "°",
};

/** "Pages", "page." and "pages" are one unit; "cm" and "m" are two. */
function sameUnitName(unit: string): string {
  const u = unit.toLowerCase().replace(/[.\s]/g, "");
  const singular = u.length > 3 && u.endsWith("s") ? u.slice(0, -1) : u;
  return UNIT_WORDS[singular] ?? singular;
}

/** Ontario writes ten thousand as "10 000". Close the gaps: 10000. */
function ungroup(text: string): string {
  return text.replace(/(\d) (?=\d{3}(?!\d))/g, "$1");
}

/**
 * Take the decoration off an answer: "= $12." is the number 12 in dollars,
 * "120 pages" is the number 120 in pages.
 */
function undress(text: string): { body: string; unit: string | null } {
  let t = text
    .trim()
    .replace(/\u2212/g, "-")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/^=\s*/, "");
  const dollars = /^-?\s*\$/.test(t);
  if (dollars) t = t.replace(/\$\s*/, "");
  t = t.replace(/\.$/, "");
  const tail = t.match(UNIT);
  if (tail) t = t.slice(0, tail.index);
  const unit = dollars ? "$" : tail ? sameUnitName(tail[1]) : null;
  return { body: ungroup(t.trim()), unit: unit || null };
}

const ONE_NUMBER = /^-?\d[\d,]*(?:\.\d+)?$/;

/**
 * The single number an answer key states, with its unit — or null.
 *
 * A whole number or a decimal. Deliberately not a fraction: "write 6/8 in
 * lowest terms" and "write 1/2 as a decimal" are questions about the FORM
 * of a number, and comparing values would mark the unsimplified answer
 * right. Those go to the adult.
 */
export function readKey(text: string): { value: number; unit: string | null } | null {
  const { body, unit } = undress(text);
  if (!ONE_NUMBER.test(body)) return null;
  const value = parseNumber(body);
  return value === null ? null : { value, unit };
}

export function numericKey(text: string): number | null {
  return readKey(text)?.value ?? null;
}

const NUMERAL = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

/**
 * Does the key's own working arrive at this number?
 *
 * "231 + 145 = 376" arrives at 376, and so does "376 — no carry needed".
 * "3 × 4 = 12" does not arrive at 4, though 4 is written in it, so the
 * number after the last equals sign is the one that counts, then a number
 * the key opens with, and only then a number anywhere.
 *
 * Null when the key is words alone: nothing there to disagree with.
 */
export function arrivesAt(text: string, value: number): boolean | null {
  const flat = ungroup(text.replace(/[\u00A0\u2009\u202F]/g, " "));
  const numerals = flat.match(NUMERAL) ?? [];
  if (numerals.length === 0) return null;

  const is = (n: string | undefined) => {
    const v = n === undefined ? null : parseNumber(n);
    return v !== null && sameNumber(v, Math.abs(value));
  };
  if (flat.includes("=")) return is(flat.slice(flat.lastIndexOf("=") + 1).match(NUMERAL)?.[0]);
  if (/^\s*[-\u2212$]?\s*\d/.test(flat)) return is(numerals[0]);
  return numerals.some(is);
}

// ---------------------------------------------------- marking a typed answer

const ONE_COMMA = /^(-?\d+),(\d+)$/;
const LONGEST_KEPT = 16;

export interface TypedScore {
  verdict: CaptureVerdict;
  /**
   * What is kept of what the child typed: one well-formed number, and
   * nothing else. A child's free text is not stored — it is not needed to
   * mark a number, and a box a six-year-old can type into is a box their
   * name can end up in. Digits arranged as something other than a number
   * ("416-555-0199") are not kept either.
   */
  stored: string | null;
}

/**
 * Mark a typed answer against a numeric key.
 *
 *   nothing typed            skipped — a question nobody answered, which is
 *                            different evidence from a wrong answer
 *   a number                 correct or wrong
 *   anything we cannot read  unsure — the adult decides. "fourteen" is not
 *                            evidence that a child cannot add.
 *
 * Two readings are worth their own lines.
 *
 * A comma. "1,200" is twelve hundred. "1,2" for 12 is not a number, and the
 * handoff's acceptance row says so: malformed grouping is incorrect. But a
 * French-Canadian keypad has no full stop at all — its decimal key IS the
 * comma — so "1,5" for 1.5 is the right answer typed the only way that
 * device allows. One comma is read as a decimal point first, and is wrong
 * only if that reading is wrong too.
 *
 * A unit. "120 cm" against a key of "1.2 m" may well be right, and nothing
 * here converts units, so a unit that disagrees with the key's is never
 * called wrong. It is left for the adult.
 */
export function scoreTyped(given: string | null | undefined, expected: string): TypedScore {
  const raw = (given ?? "").trim().slice(0, 40);
  if (raw === "") return { verdict: "skipped", stored: null };

  const typed = undress(raw);
  if (typed.body === "") {
    // "$" or "." alone is nothing answered; a word alone is something said.
    return { verdict: typed.unit && typed.unit !== "$" ? "unsure" : "skipped", stored: null };
  }
  const plain = parseNumber(typed.body);
  const comma = plain === null ? typed.body.match(ONE_COMMA) : null;
  const stored =
    (plain !== null || comma !== null) && typed.body.length <= LONGEST_KEPT ? typed.body : null;

  const key = readKey(expected);
  if (!key) return { verdict: "unsure", stored };

  // A fraction typed for a decimal key is the right value in the wrong
  // form, and whether that counts is the adult's call.
  if (typed.body.includes("/")) return { verdict: "unsure", stored };

  let value = plain;
  if (value === null) {
    if (!comma) return { verdict: "unsure", stored };
    value = Number(`${comma[1]}.${comma[2]}`);
    if (!sameNumber(value, key.value)) return { verdict: "wrong", stored };
  }

  if (typed.unit && key.unit && typed.unit !== key.unit) return { verdict: "unsure", stored };
  return { verdict: sameNumber(value, key.value) ? "correct" : "wrong", stored };
}
