/**
 * Does a worksheet's answer key agree with its own arithmetic?
 *
 * A key that says 20 × 4 = 4000 teaches a child they were wrong when they
 * were right. This recomputes the one kind of question that can be
 * recomputed with certainty — two numbers and one operation — and compares.
 *
 * It is wired into generation (lib/worksheetQuality.ts), which means a wrong
 * verdict now CHANGES a key. So the rule is that it says "wrong" only when
 * it is certain, and abstains everywhere else. The earlier version read any
 * two numbers with an operator between them, and that judged all of these
 * correct keys wrong:
 *
 *   8 + __ = 13      key 5     (read as 8 + 13)
 *   3 × __ = 12      key 4     (read as 3 × 12)
 *   Estimate 48 + 31 key 80    (the question was not asking for 79)
 *   2.50 + 3.25      key $5.75 ("$5.75" was "not a number")
 *   7 ÷ 2            key 3 R1  (likewise)
 *
 * Missing-number questions are the staple of Grade 1 and 2, so that is the
 * case that mattered most. The grammar below is anchored at both ends: the
 * whole question must BE the sum, with at most a plain instruction in front
 * and a blank behind. Anything else is "unparsed", which means "no opinion".
 *
 * Arithmetic is exact (BigInt rationals), because 0.1 + 0.2 must be 0.3.
 */

export interface KeyCheck {
  verdict: "ok" | "wrong" | "unparsed";
  /** The recomputed answer, or null when there is none. */
  computed: number | null;
  /** The same answer written out exactly, ready to print in a key. */
  computedText?: string;
  why?: string;
}

interface Exact {
  n: bigint;
  d: bigint;
}

interface Operand {
  value: Exact;
  decimals: number;
  grouping: "," | " " | "";
}

const GAP = "[ \\u00A0\\u2009\\u202F]";
/** 1200, 1,200, 1 200 (Ontario's own style), each with an optional .5 */
const NUM = `(?:\\d{1,3}(?:,\\d{3})+|\\d{1,3}(?:${GAP}\\d{3})+|\\d+)(?:\\.\\d+)?`;
const OP = "[+\\-−–×x*·÷/]|plus|minus|times|multiplied\\s+by|divided\\s+by";
const BLANK = "\\?|_+|□|▢|⬜|\\.{3}|…|\\[\\s*\\]";
/**
 * Instructions that ask for exactly the value of the sum. "Estimate",
 * "round" and "explain" are absent on purpose: they change the answer.
 */
const LEAD =
  "find\\s+the\\s+(?:sum|difference|product|quotient|total|answer|value)(?:\\s+of)?|" +
  "what\\s+is|what's|work\\s+out|solve|calculate|compute|evaluate|find|" +
  "add|subtract|multiply|divide|answer";

/**
 * What may come before the instruction without changing the question: the
 * difficulty label CLAUDE.md §5 asks every question to carry ("Easy — "),
 * and a question number ("3) ", "Q2. "). The number needs a space after its
 * punctuation, so 2.5 + 3 is never read as question 2.
 */
const LABEL = "(?:(?:easy|medium|hard)\\s*[:\\-–—]\\s*)?(?:(?:q(?:uestion)?\\s*)?\\d{1,2}\\s*[.):]\\s+)?";

const QUESTION = new RegExp(
  `^\\s*${LABEL}(?:(?:${LEAD})\\s*[:\\-–—]?\\s*)?` +
    `(\\$)?\\s*(${NUM})\\s*(${OP})\\s*(\\$)?\\s*(${NUM})\\s*` +
    `(?:=\\s*(?:${BLANK})?\\s*)?[?.]?\\s*$`,
  "i",
);

const KEY = new RegExp(
  `^\\s*(?:=\\s*)?(\\$)?\\s*([+\\-−–])?\\s*` +
    `(\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|${NUM})` +
    `\\s*([A-Za-zÀ-ÿ¢°][A-Za-zÀ-ÿ¢°.\\s-]*)?\\.?\\s*$`,
);

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

function exact(n: bigint, d: bigint): Exact {
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n, d) || 1n;
  return { n: (sign * n) / g, d: (sign * d) / g };
}

function readDecimal(token: string): Operand {
  const grouping = token.includes(",") ? "," : /\d\s\d/.test(token.replace(/[\u00A0\u2009\u202F]/g, " ")) ? " " : "";
  const digits = token.replace(/[,\s\u00A0\u2009\u202F]/g, "");
  const [whole, frac = ""] = digits.split(".");
  return {
    value: exact(BigInt(whole + frac), 10n ** BigInt(frac.length)),
    decimals: frac.length,
    grouping,
  };
}

function operation(symbol: string): "+" | "-" | "*" | "/" {
  const s = symbol.toLowerCase().replace(/\s+/g, " ");
  if (s === "+" || s === "plus") return "+";
  if (s === "-" || s === "−" || s === "–" || s === "minus") return "-";
  if (s === "÷" || s === "/" || s === "divided by") return "/";
  return "*";
}

/** A bare number, a fraction or a mixed number — optionally with $ or a unit. */
function readKey(answer: string): { value: Exact; money: boolean; unit: string } | null {
  const m = answer.match(KEY);
  if (!m) return null;
  const body = m[3];
  let value: Exact;
  const mixed = body.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  const fraction = body.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const d = BigInt(mixed[3]);
    if (d === 0n) return null;
    value = exact(BigInt(mixed[1]) * d + BigInt(mixed[2]), d);
  } else if (fraction) {
    const d = BigInt(fraction[2]);
    if (d === 0n) return null;
    value = exact(BigInt(fraction[1]), d);
  } else {
    value = readDecimal(body).value;
  }
  if (m[2] && m[2] !== "+") value = { n: -value.n, d: value.d };
  return { value, money: Boolean(m[1]), unit: (m[4] ?? "").trim().replace(/\.$/, "") };
}

/** True when n/d can be written as a decimal that ends. */
function terminates(v: Exact): boolean {
  let d = v.d;
  for (const p of [2n, 5n]) while (d % p === 0n) d /= p;
  return d === 1n;
}

function group(whole: string, sep: "," | " " | ""): string {
  if (!sep) return whole;
  // Ontario groups five digits and up with a space; four stay solid.
  if (sep === " " && whole.length < 5) return whole;
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, sep === " " ? "\u00A0" : ",");
}

/** Exact decimal text for a number that terminates (see terminates()). */
function write(v: Exact, opts: { money: boolean; minDecimals: number; grouping: "," | " " | "" }): string {
  const negative = v.n < 0n;
  let twos = 0;
  let fives = 0;
  for (let d = v.d; d % 2n === 0n; d /= 2n) twos += 1;
  for (let d = v.d; d % 5n === 0n; d /= 5n) fives += 1;
  const places = Math.max(twos, fives);
  const scaled = ((negative ? -v.n : v.n) * 10n ** BigInt(places)) / v.d;
  const digits = scaled.toString().padStart(places + 1, "0");
  const whole = digits.slice(0, digits.length - places);
  const frac = digits.slice(digits.length - places).padEnd(opts.minDecimals, "0");
  return `${negative ? "-" : ""}${opts.money ? "$" : ""}${group(whole, opts.grouping)}${frac ? `.${frac}` : ""}`;
}

const ABSTAIN = (why: string): KeyCheck => ({ verdict: "unparsed", computed: null, why });

/**
 * Recompute a simple two-number question and compare it with its key.
 *
 * "unparsed" is not a failure: it means this check has no opinion and the
 * item is left exactly as it was.
 */
export function checkArithmeticKey(prompt: string, answer: string | number): KeyCheck {
  const m = prompt.match(QUESTION);
  if (!m) return ABSTAIN("not a simple two-number question");

  const a = readDecimal(m[2]);
  const b = readDecimal(m[5]);
  const op = operation(m[3]);
  const money = Boolean(m[1] || m[4]);

  if (op === "/" && b.value.n === 0n) {
    return { verdict: "wrong", computed: null, why: "divides by zero" };
  }

  const x = a.value;
  const y = b.value;
  const result =
    op === "+" ? exact(x.n * y.d + y.n * x.d, x.d * y.d)
    : op === "-" ? exact(x.n * y.d - y.n * x.d, x.d * y.d)
    : op === "*" ? exact(x.n * y.n, x.d * y.d)
    : exact(x.n * y.d, x.d * y.n);

  if (result.d !== 1n) {
    const wholeNumbers = a.decimals === 0 && b.decimals === 0 && !money;
    // 7 ÷ 2 is "3 R1" in Grade 3, 3 1/2 in Grade 5 and 3.5 in Grade 6. Which
    // one the key should hold is not ours to decide from the sum alone.
    if (op === "/" && wholeNumbers) return ABSTAIN("does not divide evenly; the right form depends on the grade");
    if (!terminates(result)) return ABSTAIN("the answer does not end as a decimal");
  }

  // $2.50 + $2.50 is $5.00, not $5 — but $5 + $3 is $8.
  const minDecimals = money && (result.d !== 1n || a.decimals > 0 || b.decimals > 0) ? 2 : 0;
  const computedText = write(result, {
    money,
    minDecimals,
    grouping: a.grouping || b.grouping,
  });
  const computed = Number(result.n) / Number(result.d);

  const key = readKey(typeof answer === "number" ? String(answer) : answer);
  if (!key) return { ...ABSTAIN("the key is not a plain number"), computed, computedText };

  if (key.value.n === result.n && key.value.d === result.d) {
    return { verdict: "ok", computed, computedText };
  }

  // A unit changes what a number means — 75¢ is $0.75 — and nothing here
  // converts units. Only a key in the question's own terms is judged.
  const dollars = /^dollars?$/i.test(key.unit);
  const comparable = money ? !key.unit || dollars : !key.unit && !key.money;
  if (!comparable) return { ...ABSTAIN("the key carries a unit this check does not convert"), computed, computedText };

  const said = terminates(key.value)
    ? write(key.value, { money: false, minDecimals: 0, grouping: "" })
    : String(answer).trim();
  return {
    verdict: "wrong",
    computed,
    computedText,
    why: `the key says ${said}, the arithmetic gives ${computedText}`,
  };
}
