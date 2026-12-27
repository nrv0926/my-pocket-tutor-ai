import { describe, expect, it } from "vitest";
import { checkArithmeticKey } from "@/lib/keyCheck";

/**
 * This check now changes answer keys on real worksheets, so the test that
 * matters most is the middle one: a correct key must never be called wrong.
 * Calling a wrong key "unparsed" costs a missed correction. Calling a right
 * key "wrong" puts a wrong answer in front of a child with our name on it.
 */

const verdict = (prompt: string, key: string | number) => checkArithmeticKey(prompt, key).verdict;

describe("a key that agrees with its sum", () => {
  const ok: [string, string | number][] = [
    ["26 × 5 = ?", "130"],
    ["93 - 48", 45],
    ["200 ÷ 5 = ?", "40"],
    ["1,200 + 50", "1,250"],
    ["10 000 + 2 500", "12 500"],
    ["What is 347 × 28?", "9,716"],
    ["Solve: 14 + 9 = ___", "23"],
    ["Calculate 6 x 7.", "42"],
    ["6 * 7 =", "42"],
    ["What is 6 times 7?", "42"],
    ["12 divided by 4", "3"],
    ["Find the sum of 23 + 14", "37"],
    ["15 - 7 = ?", "8."],
    ["15 − 7 = □", "= 8"],
    ["0.5 + 0.25", "0.75"],
    ["0.1 + 0.2", "0.3"],
    ["0.5 + 0.25", "3/4"],
    ["1.5 + 1", "2 1/2"],
    ["4.5 ÷ 1.5 = ?", "3"],
    ["$2.50 + $3.25 = ?", "$5.75"],
    ["$2.50 + $3.25 = ?", "5.75"],
    ["$2.50 + $3.25 = ?", "5.75 dollars"],
    ["2.50 + 3.25", "$5.75"],
    ["5 − 8 = ?", "-3"],
    ["5 - 8 = ?", "−3"],
    ["20 × 4 = ?", "80 apples"],
    ["7 + 5 = ?", 12],
    // As the model actually writes them: labelled, sometimes numbered.
    ["Easy — 231 + 145 = ?", "376"],
    ["Hard: 168 + 254 = ?", "422"],
    ["Medium - 275 + 118 = ?", "393"],
    ["3) 4 + 5 = ?", "9"],
    ["Q2. What is 12 - 5?", "7"],
    ["Easy — 2. Solve: 6 + 6 = ___", "12"],
    ["2.5 + 3", "5.5"],
  ];

  it.each(ok)("%s → %s", (prompt, key) => {
    expect(checkArithmeticKey(prompt, key)).toMatchObject({ verdict: "ok" });
  });
});

describe("a correct key is never called wrong", () => {
  // Every one of these is a sound item. The first five were judged "wrong"
  // by the version of this check that was not yet wired to anything.
  const sound: [string, string][] = [
    ["8 + __ = 13", "5"],
    ["3 × __ = 12", "4"],
    ["Estimate 48 + 31", "80"],
    ["Round 48 + 31 to the nearest ten", "80"],
    ["7 ÷ 2 = ?", "3 R1"],
    ["7 ÷ 2 = ?", "3 remainder 1"],
    ["7 ÷ 2 = ?", "3 1/2"],
    ["__ + 7 = 10", "3"],
    ["12 - __ = 5", "7"],
    ["__ ÷ 4 = 3", "12"],
    ["$0.50 + $0.25 = ?", "75¢"],
    ["$0.50 + $0.25 = ?", "75 cents"],
    ["0.50 + 0.25", "75¢"],
    ["Is 6 x 7 = 42?", "Yes"],
    ["9 + 6 = ? Explain how you know.", "15, because 9 + 1 makes ten"],
    ["Use doubles to solve 6 + 7", "13 (6 + 6 + 1)"],
    ["5 + 3 + 2 = ?", "10"],
    ["1/2 + 1/4", "3/4"],
    ["10 ÷ 3 = ?", "3 R1"],
    ["10 ÷ 4", "2.5"],
    ["1.0 ÷ 3", "0.33"],
    ["Which is greater, 45 or 54?", "54"],
    ["Skip count by 5s: 5, 10, 15, __", "20"],
    ["93 × 5 = (90 × 5) + (? × 5)", "3"],
    ["Draw three groups of four.", "12"],
    ["47\n+ 28\n----", "75"],
    ["3x + 5 when x = 2", "11"],
    ["2,5 + 1", "3,5"],
    ["About how much is 48 + 31?", "about 80"],
    ["What is half of 10 + 2?", "6"],
    ["Double 4 + 3", "14"],
    ["20 + 30 = ?", "fifty"],
    ["1 ÷ 2 = ?", "50%"],
    ["Easy — 8 + __ = 13", "5"],
    ["Hard — Estimate 48 + 31", "80"],
    ["Easy — 231 + 145 = ?  (estimate to the nearest hundred)", "400"],
    ["2. 5 + __ = 9", "4"],
  ];

  it.each(sound)("%s (key %s)", (prompt, key) => {
    expect(verdict(prompt, key)).not.toBe("wrong");
  });

  it("abstains on every one it could not be certain about", () => {
    const judged = sound.filter(([p, k]) => verdict(p, k) !== "unparsed");
    expect(judged).toEqual([]);
  });
});

describe("a key that disagrees with its sum", () => {
  const wrong: [string, string | number, string][] = [
    ["20 × 4 = ?", "4000", "80"],
    ["347 × 28", "9,726", "9716"],
    ["1,200 + 50", "1,300", "1,250"],
    ["10 000 + 2 500", "12 000", "12\u00A0500"],
    ["1 000 + 500", "1 600", "1500"],
    ["0.1 + 0.2", "0.4", "0.3"],
    ["0.5 ÷ 0.2", "2", "2.5"],
    ["4.5 ÷ 1.5 = ?", "2", "3"],
    ["1 ÷ 0.05", "2", "20"],
    ["$2.50 + $2.50", "$6", "$5.00"],
    ["$5 + $3", "$9", "$8"],
    ["$2.50 × 3", "$7", "$7.50"],
    ["5 − 8 = ?", "3", "-3"],
    ["93 - 48 = ?", 55, "45"],
    ["What is 6 times 7?", "48", "42"],
    ["0.25 + 0.25", "1/4", "0.5"],
  ];

  it.each(wrong)("%s keyed %s is corrected to %s", (prompt, key, right) => {
    const r = checkArithmeticKey(prompt, key);
    expect(r.verdict).toBe("wrong");
    expect(r.computedText).toBe(right);
    expect(r.why).toContain(right);
  });

  it("says what the key said, for whoever reads the log", () => {
    const r = checkArithmeticKey("20 × 4 = ?", "4000");
    expect(r.computed).toBe(80);
    expect(r.why).toBe("the key says 4000, the arithmetic gives 80");
  });

  it("calls dividing by zero wrong, with nothing to correct it to", () => {
    expect(checkArithmeticKey("9 ÷ 0 = ?", "0")).toMatchObject({ verdict: "wrong", computed: null });
    expect(checkArithmeticKey("9 ÷ 0 = ?", "0").computedText).toBeUndefined();
  });

  it("leaves a wrong key alone when it carries a unit it cannot convert", () => {
    // Almost certainly wrong, but "almost" is the standard this fails.
    expect(verdict("20 × 4 = ?", "4000 apples")).toBe("unparsed");
    expect(verdict("2.50 + 3.25", "$5.57")).toBe("unparsed");
  });
});

describe("exactness", () => {
  it("does not inherit floating point", () => {
    expect(checkArithmeticKey("0.1 + 0.2", "0.3").verdict).toBe("ok");
    expect(checkArithmeticKey("1.1 × 1.1", "1.21").verdict).toBe("ok");
    expect(checkArithmeticKey("0.3 - 0.1", "0.2").verdict).toBe("ok");
  });

  it("is right beyond the range a double can count in", () => {
    const r = checkArithmeticKey("999999999 × 999999999", "1");
    expect(r.computedText).toBe("999999998000000001");
  });

  it("agrees with plain integer arithmetic on a thousand sums, right and wrong", () => {
    // Deterministic: the same thousand every run.
    let seed = 20261227;
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    const symbols = { "+": ["+"], "-": ["-", "−"], "*": ["×", "x", "*"], "/": ["÷"] } as const;

    for (let i = 0; i < 1000; i += 1) {
      const op = (["+", "-", "*", "/"] as const)[next(4)];
      const b = next(999) + 1;
      const a = op === "/" ? b * next(500) : next(100_000);
      const want = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
      const symbol = symbols[op][next(symbols[op].length)];
      const prompt = `${a} ${symbol} ${b} = ?`;

      expect(checkArithmeticKey(prompt, String(want)).verdict, prompt).toBe("ok");
      const off = checkArithmeticKey(prompt, String(want + 1 + next(9)));
      expect(off.verdict, prompt).toBe("wrong");
      expect(off.computedText, prompt).toBe(String(want));
    }
  });
});
