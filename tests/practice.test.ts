import { describe, expect, it } from "vitest";
import {
  displayAnswer,
  expectedAnswer,
  markSitting,
  modeFor,
  needsMinusKey,
  settleSitting,
  toPracticeItems,
} from "@/lib/practice";
import { numericKey, scoreTyped } from "@/lib/typedAnswer";
import type { Difficulty, Worksheet } from "@/types/session";

/**
 * A worksheet answered on screen. Three promises, and nearly every case is
 * one of them:
 *
 *   · a typed answer is only marked when the mark is certain;
 *   · no answer reaches the child's screen before the child has answered;
 *   · nothing a child types is kept unless it is a number.
 */

type Q = [prompt: string, answer: string, key?: string];

const sheet = (items: Q[]): { worksheet: Worksheet; answerKey: { questionId: string; answer: string }[] } => ({
  worksheet: {
    title: "Practice",
    difficulty: "easy",
    questions: items.map(([prompt, answer], i) => ({
      id: `q${i + 1}`,
      prompt,
      answer,
      difficulty: "easy" as Difficulty,
    })),
  },
  answerKey: items.map(([, answer, key], i) => ({ questionId: `q${i + 1}`, answer: key ?? answer })),
});

const expected = (answer: string, key?: string) =>
  expectedAnswer({ answer }, key === undefined ? undefined : { questionId: "q1", answer: key });

describe("which answers are a single number", () => {
  it.each([
    ["19", 19],
    ["1,200", 1200],
    ["10 000", 10000],
    ["1 000 000", 1000000],
    ["$5.75", 5.75],
    ["$1,200.50", 1200.5],
    ["120 pages", 120],
    ["50%", 50],
    ["75¢", 75],
    ["90°", 90],
    ["15 km/h", 15],
    ["4 m²", 4],
    ["-4", -4],
    ["\u22124", -4],
    ["= 12", 12],
    ["19.", 19],
    ["0.5", 0.5],
  ])("%s is", (text, value) => {
    expect(numericKey(text)).toBe(value);
  });

  it.each([
    ["a fraction — the form is what is being asked", "3/4"],
    ["a mixed number", "1 1/2"],
    ["a list", "38, 39, 40"],
    ["a remainder", "3 R1"],
    ["a word", "frog"],
    ["a number with its working", "376 — no carry needed"],
    ["a sum", "231 + 145 = 376"],
    ["two numbers", "3 tens and 4 ones"],
    ["a choice", "5 or 6"],
    ["a time", "3:30"],
    ["commas in the wrong places", "1,2"],
    ["nothing", ""],
  ])("%s is not", (_label, text) => {
    expect(numericKey(text)).toBeNull();
  });
});

describe("when a typed answer may be marked by machine", () => {
  it("marks against the question's short answer when the key carries its working", () => {
    expect(expected("376", "376 — no carry needed")).toBe("376");
    expect(expected("376", "231 + 145 = 376")).toBe("376");
    expect(expected("12", "12 (3 groups of 4)")).toBe("12");
  });

  it("falls back to the key when the question has no number of its own", () => {
    expect(expected("", "12 cm")).toBe("12 cm");
    expect(expected("twelve", "12")).toBe("12");
  });

  it("keeps the unit when only the key names it", () => {
    expect(expected("12", "12 cm")).toBe("12 cm");
    expect(expected("12 cm", "12")).toBe("12 cm");
  });

  it("trusts the question when the key is words alone", () => {
    expect(expected("12", "Count the dots in each group.")).toBe("12");
    expect(expected("12")).toBe("12");
  });

  // Telling a child they were wrong when they were right is the one mistake
  // this must not make. If the worksheet disagrees with itself, nobody is
  // marked by machine: the adult can see both.
  it.each([
    ["two different numbers", "12", "13"],
    ["working that arrives somewhere else", "376", "231 + 145 = 377"],
    ["a number that is only an operand", "4", "3 × 4 = 12"],
    ["a key that opens with a different number", "12", "3 groups of 4"],
  ])("refuses when the question and the key disagree: %s", (_label, answer, key) => {
    expect(expected(answer, key)).toBeNull();
  });

  it("refuses anything that is not one number", () => {
    for (const answer of ["frog", "3/4", "38, 39, 40", "3 R1", ""]) {
      expect(expected(answer, answer), answer).toBeNull();
    }
  });
});

describe("how a question is answered on screen", () => {
  const { worksheet, answerKey } = sheet([
    ["12 + 7 = ?", "19"],
    ["Read this word: frog", "frog"],
    ["231 + 145 = ?", "376", "376 — no carry needed"],
    ["Write 6/8 in lowest terms.", "3/4"],
    ["Count on from 38 to 42.", "38, 39, 40, 41, 42"],
    ["How long is the pencil?", "", "12 cm"],
    ["3 × 4 = ?", "4", "3 × 4 = 12"],
  ]);
  const items = toPracticeItems(worksheet, answerKey);

  it("types a number, and leaves everything else to the adult", () => {
    expect(items.map((i) => i.answerMode)).toEqual([
      "number",
      "adult",
      "number",
      "adult",
      "adult",
      "number",
      "adult",
    ]);
  });

  it("shows the adult the key's wording, working and all", () => {
    expect(displayAnswer(worksheet.questions[2], answerKey[2])).toBe("376 — no carry needed");
    expect(displayAnswer(worksheet.questions[5], answerKey[5])).toBe("12 cm");
    expect(displayAnswer({ answer: "19" }, undefined)).toBe("19");
  });

  it("gives the child's screen the questions and none of the answers", () => {
    const sent = JSON.stringify(items);
    // (A word to read aloud is in its own question, so "frog" is not listed.)
    for (const secret of ["19", "376", "3/4", "39, 40", "12 cm", "no carry"]) {
      expect(sent, `the answer ${secret} was sent to the browser`).not.toContain(secret);
    }
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(["answerMode", "difficulty", "id", "prompt"]);
    }
  });
});

describe("a plus/minus key", () => {
  // A tablet's number pad has no minus sign.
  it("is drawn when a typed answer on the worksheet is below zero", () => {
    const cold = sheet([["3 − 7 = ?", "-4"], ["2 + 2 = ?", "4"]]);
    expect(needsMinusKey(cold.worksheet, cold.answerKey)).toBe(true);
  });

  it("is not drawn otherwise, including for a negative the adult marks", () => {
    const warm = sheet([["2 + 2 = ?", "4"], ["Is −3 less than 2?", "yes, −3 is less"]]);
    expect(needsMinusKey(warm.worksheet, warm.answerKey)).toBe(false);
  });
});

describe("marking a typed answer", () => {
  it.each([
    ["19", "19"],
    [" 19 ", "19"],
    ["19.0", "19"],
    ["019", "19"],
    ["+19", "19"],
    ["1200", "1,200"],
    ["1,200", "1200"],
    ["10 000", "10000"],
    ["1 200", "1,200"],
    ["5.75", "$5.75"],
    ["$5.75", "$5.75"],
    ["120", "120 pages"],
    ["120 pages", "120"],
    ["120 Pages.", "120 pages"],
    ["50", "50%"],
    ["50 %", "50%"],
    ["75 cents", "75¢"],
    ["= 12", "12"],
    ["12.", "12"],
    ["-4", "-4"],
    ["\u22124", "-4"],
  ])("%s for %s is right", (given, key) => {
    expect(scoreTyped(given, key).verdict).toBe("correct");
  });

  it.each([
    ["18", "19"],
    ["91", "19"],
    ["0", "19"],
    ["5.57", "5.75"],
    ["4", "-4"],
    ["13 apples", "12"],
  ])("%s for %s is wrong", (given, key) => {
    expect(scoreTyped(given, key).verdict).toBe("wrong");
  });

  it("an empty box is a question nobody answered, not a wrong answer", () => {
    expect(scoreTyped("", "19")).toEqual({ verdict: "skipped", stored: null });
    expect(scoreTyped("   ", "19").verdict).toBe("skipped");
    expect(scoreTyped(null, "19").verdict).toBe("skipped");
    expect(scoreTyped(undefined, "19").verdict).toBe("skipped");
    // A stray key press is not an answer either.
    expect(scoreTyped(".", "19").verdict).toBe("skipped");
    expect(scoreTyped("$", "19").verdict).toBe("skipped");
  });

  it.each([
    ["a word for the number", "nineteen"],
    ["a fraction where a decimal was asked for", "1/2"],
    ["two numbers", "1 9"],
    ["a scribble", "19x!"],
    ["a sentence", "i think it is 19 maybe"],
  ])("leaves %s for the adult rather than calling it wrong", (_label, given) => {
    expect(scoreTyped(given, "19").verdict).toBe("unsure");
  });

  it("does not guess when the key itself is not a number", () => {
    expect(scoreTyped("3", "3/4").verdict).toBe("unsure");
    expect(scoreTyped("3", "").verdict).toBe("unsure");
  });

  it("is not fooled by floating point", () => {
    expect(scoreTyped("0.3", "0.3").verdict).toBe("correct");
    expect(scoreTyped("0.30", "0.3").verdict).toBe("correct");
    expect(scoreTyped("0.1", "0.3").verdict).toBe("wrong");
  });
});

describe("a comma", () => {
  it("groups thousands", () => {
    expect(scoreTyped("1,200", "1200").verdict).toBe("correct");
    expect(scoreTyped("1,200,000", "1200000").verdict).toBe("correct");
  });

  // The handoff's acceptance row: "Malformed grouping is incorrect."
  it("in the wrong place is a wrong answer, as the handoff says", () => {
    expect(scoreTyped("1,2", "12").verdict).toBe("wrong");
    expect(scoreTyped("12,00", "1200").verdict).toBe("wrong");
    expect(scoreTyped("1,9", "19").verdict).toBe("wrong");
  });

  // A French-Canadian decimal keypad has a comma where the full stop would
  // be, and no full stop. This is the right answer typed the only way that
  // device allows.
  it("is a decimal point when that is the right answer", () => {
    expect(scoreTyped("1,5", "1.5").verdict).toBe("correct");
    expect(scoreTyped("0,75", "0.75").verdict).toBe("correct");
    expect(scoreTyped("5,75", "$5.75").verdict).toBe("correct");
    expect(scoreTyped("1 000,5", "1000.5").verdict).toBe("correct");
    expect(scoreTyped("1,6", "1.5").verdict).toBe("wrong");
  });

  it("is not a guess when there are two that group nothing", () => {
    expect(scoreTyped("1,2,3", "123").verdict).toBe("unsure");
  });
});

describe("a unit", () => {
  it("is not needed", () => {
    expect(scoreTyped("12", "12 cm").verdict).toBe("correct");
    expect(scoreTyped("13", "12 cm").verdict).toBe("wrong");
  });

  it("that matches the key's changes nothing", () => {
    expect(scoreTyped("12 cm", "12 cm").verdict).toBe("correct");
    expect(scoreTyped("12 CM", "12 cm").verdict).toBe("correct");
    expect(scoreTyped("13 cm", "12 cm").verdict).toBe("wrong");
  });

  // Nothing here converts units, so a different unit is never "wrong".
  it("that disagrees with the key's is the adult's to judge", () => {
    expect(scoreTyped("1.2 m", "120 cm").verdict).toBe("unsure");
    expect(scoreTyped("120 m", "120 cm").verdict).toBe("unsure");
    expect(scoreTyped("575¢", "$5.75").verdict).toBe("unsure");
    expect(scoreTyped("0.5", "50%").verdict).toBe("wrong");
  });
});

describe("what is kept of what a child typed", () => {
  it("keeps the number", () => {
    expect(scoreTyped("19", "19").stored).toBe("19");
    expect(scoreTyped("12 apples", "12").stored).toBe("12");
    expect(scoreTyped("$5.75", "5.75").stored).toBe("5.75");
    expect(scoreTyped("1/2", "0.5").stored).toBe("1/2");
    expect(scoreTyped("1,5", "1.5").stored).toBe("1,5");
    expect(scoreTyped("3 1/2", "3.5").stored).toBe("3 1/2");
    expect(scoreTyped("1,000,000,000", "1000000000").stored).toBe("1,000,000,000");
  });

  it("keeps nothing that is not a number — a box a child can type in is a box a name can end up in", () => {
    for (const typed of [
      "my name is Sam",
      "Sam 7",
      "nineteen",
      "19x!",
      "call 416-555-0199 ok",
      "sam@example.com",
      // Digits, but not a number: a phone number, a date, two answers.
      "416-555-0199",
      "2019-05-04",
      "1 9",
      "1,2,3",
    ]) {
      expect(scoreTyped(typed, "19").stored, typed).toBeNull();
    }
  });

  it("keeps the number and drops the word beside it", () => {
    expect(scoreTyped("7 Sam", "19").stored).toBe("7");
    expect(scoreTyped("7 years old", "19").stored).toBe("7");
    expect(scoreTyped("12 Maple Street", "19").stored).toBe("12");
  });

  it("never keeps more than a short number, however much was typed", () => {
    expect(scoreTyped("1".repeat(500), "19").stored).toBeNull();
    expect(scoreTyped("1".repeat(17), "19").stored).toBeNull();
    expect(scoreTyped("1".repeat(16), "19").stored).toBe("1".repeat(16));
  });

  it("keeps only digits and the marks a number is written with", () => {
    const inputs = ["19", "1,200", "1/2", "-4", "3.5 kg", "= $12.", "10 000", "x", "7 Sam", "$", "1e5", "0x1F"];
    for (const typed of inputs) {
      const { stored } = scoreTyped(typed, "19");
      if (stored !== null) expect(stored, typed).toMatch(/^[-+\d.,\s/]{1,16}$/);
    }
  });
});

describe("how the sitting counts", () => {
  it("is their own work when they did it alone", () => {
    expect(modeFor("alone", [])).toBe("independent");
  });

  it("still counts as their own when questions are always read aloud to them", () => {
    expect(modeFor("alone", ["read_aloud"])).toBe("accommodated");
  });

  it("is prompted when the adult helped, whatever the profile says", () => {
    expect(modeFor("helped", [])).toBe("prompted");
    expect(modeFor("helped", ["read_aloud"])).toBe("prompted");
  });
});

describe("marking a whole sitting", () => {
  const { worksheet, answerKey } = sheet([
    ["12 + 7 = ?", "19"],
    ["Read this word: frog", "frog"],
    ["231 + 145 = ?", "376", "376 — no carry needed"],
    ["8 + 5 = ?", "13"],
  ]);

  it("marks the numbers, releases every answer, and keeps worksheet order", () => {
    const results = markSitting(worksheet, answerKey, [
      { itemId: "q3", answer: "367" },
      { itemId: "q1", answer: "19" },
    ]);
    expect(results).toEqual([
      { itemId: "q1", verdict: "correct", expected: "19" },
      { itemId: "q2", verdict: null, expected: "frog" },
      { itemId: "q3", verdict: "wrong", expected: "376 — no carry needed" },
      { itemId: "q4", verdict: "skipped", expected: "13" },
    ]);
  });

  it("never marks a spoken answer, whatever was sent for it", () => {
    const results = markSitting(worksheet, answerKey, [{ itemId: "q2", answer: "frog" }]);
    expect(results[1]).toEqual({ itemId: "q2", verdict: null, expected: "frog" });
  });

  it("ignores an answer for a question the worksheet does not have", () => {
    const results = markSitting(worksheet, answerKey, [{ itemId: "q99", answer: "19" }]);
    expect(results.map((r) => r.itemId)).toEqual(["q1", "q2", "q3", "q4"]);
    expect(results.every((r) => r.verdict !== "correct")).toBe(true);
  });

  it("does not mark a question whose key disagrees with itself", () => {
    const odd = sheet([["3 × 4 = ?", "4", "3 × 4 = 12"]]);
    expect(markSitting(odd.worksheet, odd.answerKey, [{ itemId: "q1", answer: "12" }])).toEqual([
      { itemId: "q1", verdict: null, expected: "3 × 4 = 12" },
    ]);
  });
});

describe("what a reviewed sitting saves", () => {
  const { worksheet, answerKey } = sheet([
    ["12 + 7 = ?", "19"],
    ["Read this word: frog", "frog"],
    ["8 + 5 = ?", "13"],
  ]);

  it("keeps the adult's verdict, the typed number, and what the machine first made of it", () => {
    expect(
      settleSitting(worksheet, answerKey, [
        { itemId: "q1", typed: "19", verdict: "correct" },
        { itemId: "q2", verdict: "wrong" },
        // Typed 31 for 13; the adult heard them say thirteen and marked it right.
        { itemId: "q3", typed: "31", verdict: "correct" },
      ]),
    ).toEqual([
      { itemId: "q1", verdict: "correct", answer: "19", suggested: "correct" },
      { itemId: "q2", verdict: "wrong", answer: null, suggested: null },
      { itemId: "q3", verdict: "correct", answer: "31", suggested: "wrong" },
    ]);
  });

  it("decides on the server what is stored, whatever the page sent", () => {
    const settled = settleSitting(worksheet, answerKey, [
      { itemId: "q1", typed: "my name is Sam", verdict: "unsure" },
      // Text sent for a spoken question is never kept.
      { itemId: "q2", typed: "Sam said frog", verdict: "correct" },
      { itemId: "q3", typed: "", verdict: "skipped" },
    ]);
    expect(settled?.map((s) => s.answer)).toEqual([null, null, null]);
  });

  it("saves in worksheet order, however the page ordered them", () => {
    const settled = settleSitting(worksheet, answerKey, [
      { itemId: "q3", typed: "13", verdict: "correct" },
      { itemId: "q1", typed: "19", verdict: "correct" },
      { itemId: "q2", verdict: "correct" },
    ]);
    expect(settled?.map((s) => s.itemId)).toEqual(["q1", "q2", "q3"]);
  });

  it.each([
    ["a question is missing", [{ itemId: "q1", verdict: "correct" }, { itemId: "q2", verdict: "correct" }]],
    [
      "a question is there twice",
      [
        { itemId: "q1", verdict: "correct" },
        { itemId: "q1", verdict: "wrong" },
        { itemId: "q2", verdict: "correct" },
      ],
    ],
    [
      "a question is not on this worksheet",
      [
        { itemId: "q1", verdict: "correct" },
        { itemId: "q2", verdict: "correct" },
        { itemId: "q9", verdict: "correct" },
      ],
    ],
    [
      "there is one too many",
      [
        { itemId: "q1", verdict: "correct" },
        { itemId: "q2", verdict: "correct" },
        { itemId: "q3", verdict: "correct" },
        { itemId: "q4", verdict: "correct" },
      ],
    ],
    ["there is nothing at all", []],
  ] as const)("saves nothing when %s", (_label, entries) => {
    expect(settleSitting(worksheet, answerKey, [...entries])).toBeNull();
  });
});
