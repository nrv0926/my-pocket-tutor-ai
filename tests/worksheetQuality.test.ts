import { describe, expect, it } from "vitest";

import { SAMPLES, SAMPLE_ORDER } from "@/app/try/samples";
import { SHOWCASE_CLASS_PLAN, SHOWCASE_PLAN } from "@/app/demo/showcase/plan";
import { auditAnalysis } from "@/lib/worksheetQuality";
import type { AnalysisResult, Difficulty, LessonExtra } from "@/types/session";

/**
 * The checks that now stand between the model and the printer. Two promises:
 * a plan that was already right comes out exactly as it went in, and a plan
 * that was wrong in a way we can prove comes out fixed.
 */

type Q = [prompt: string, answer: string];

const sheet = (items: Q[], idFor = (i: number) => `q${i + 1}`) => ({
  worksheet: {
    title: "Practice",
    difficulty: "easy" as Difficulty,
    questions: items.map(([prompt, answer], i) => ({ id: idFor(i), prompt, answer, difficulty: "easy" as Difficulty })),
  },
  answerKey: items.map(([, answer], i) => ({ questionId: idFor(i), answer })),
});

const plan = (items: Q[], over: Partial<AnalysisResult> = {}): AnalysisResult => {
  const s = sheet(items);
  return {
    whatINotice: "n",
    keySkillGaps: ["a", "b"],
    whatToTeachNext: ["a", "b", "c"],
    howToTeachIt: ["a", "b", "c"],
    practiceWorksheet: s.worksheet,
    answerKey: s.answerKey,
    parentTips: ["a", "b"],
    nextStepPlan: "n",
    feedbackQuestion: "Was this too easy, just right, or too hard?",
    ...over,
  };
};

const maths = (grade: string) => ({ subject: "mathematics" as const, grade });
const language = { subject: "language" as const, grade: "1" };

const SUMS: Q[] = [
  ["12 + 7 = ?", "19"],
  ["25 - 9 = ?", "16"],
  ["8 + __ = 13", "5"],
  ["Sam has 14 marbles and gives away 6. How many are left?", "8"],
  ["Estimate 48 + 31", "80"],
];

describe("a plan that was already right", () => {
  it.each(SAMPLE_ORDER)("the %s sample comes out exactly as it went in", (role) => {
    const { result, quality } = auditAnalysis(SAMPLES[role].analysis, language);
    expect(result).toEqual(SAMPLES[role].analysis);
    expect(quality).toEqual({ keysCorrected: 0, itemsDropped: 0, keysFilled: 0, trickyWordsAdded: 0, scopeStoodDown: 0 });
  });

  it("so does the Grade 3 maths showcase plan, with every worked key", () => {
    const { result, quality } = auditAnalysis(SHOWCASE_PLAN, maths("3"));
    expect(result).toEqual(SHOWCASE_PLAN);
    expect(quality.keysCorrected + quality.itemsDropped + quality.keysFilled).toBe(0);
  });

  it("and the class plan, changing nothing but the ids it makes unique", () => {
    // Its Level 3 sheet reuses the whole-group ids q1…q7. Everything a person
    // reads is untouched; the ids stop colliding.
    const words = (p: AnalysisResult) => ({
      ...p,
      worksheetVariants: (p.worksheetVariants ?? []).map((v) => ({
        level: v.level,
        title: v.worksheet.title,
        questions: v.worksheet.questions.map((q) => [q.prompt, q.answer, q.difficulty]),
        key: v.answerKey.map((k) => k.answer),
      })),
    });
    const { result, quality } = auditAnalysis(SHOWCASE_CLASS_PLAN, maths("3"));
    expect(words(result)).toEqual(words(SHOWCASE_CLASS_PLAN));
    expect(quality.keysCorrected + quality.itemsDropped + quality.keysFilled).toBe(0);

    const ids = [
      ...result.practiceWorksheet.questions.map((q) => q.id),
      ...result.worksheetVariants!.flatMap((v) => v.worksheet.questions.map((q) => q.id)),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("leaves missing-number and estimation questions alone", () => {
    const { result, quality } = auditAnalysis(plan(SUMS), maths("2"));
    expect(result.answerKey.map((k) => k.answer)).toEqual(["19", "16", "5", "8", "80"]);
    expect(quality.keysCorrected).toBe(0);
  });

  it("does not change the plan it was given", () => {
    const input = plan([["20 × 4 = ?", "4000"]]);
    const frozen = JSON.stringify(input);
    auditAnalysis(input, maths("3"));
    expect(JSON.stringify(input)).toBe(frozen);
  });
});

describe("answer keys", () => {
  it("corrects a key that disagrees with its own arithmetic, in both places it is stored", () => {
    const { result, quality } = auditAnalysis(plan([["20 × 4 = ?", "4000"], ["6 + 6 = ?", "12"]]), maths("3"));
    expect(result.answerKey).toEqual([
      { questionId: "q1", answer: "80" },
      { questionId: "q2", answer: "12" },
    ]);
    expect(result.practiceWorksheet.questions[0].answer).toBe("80");
    expect(quality.keysCorrected).toBe(1);
  });

  it("does so whatever subject the session was filed under", () => {
    // A report card upload is always saved as Language, sums and all.
    expect(auditAnalysis(plan([["20 × 4 = ?", "4000"]]), language).quality.keysCorrected).toBe(1);
  });

  it("keeps the short answer and the worked key separate — they say the same thing two ways", () => {
    const p = plan([["Read: frog", "frog"], ["20 × 4 = ?", "80"]]);
    p.answerKey = [
      { questionId: "q1", answer: "frog (a blend: fr)" },
      { questionId: "q2", answer: "80 — 2 tens × 4 is 8 tens" },
    ];
    const { result, quality } = auditAnalysis(p, maths("3"));
    expect(result.answerKey).toEqual(p.answerKey);
    expect(result.practiceWorksheet.questions.map((q) => q.answer)).toEqual(["frog", "80"]);
    expect(quality.keysCorrected).toBe(0);
  });

  it("replaces a worked key written for the wrong answer", () => {
    const p = plan([["20 × 4 = ?", "4000"]]);
    p.answerKey = [{ questionId: "q1", answer: "4000 — two tens times four is four thousand" }];
    const { result, quality } = auditAnalysis(p, maths("3"));
    expect(result.answerKey[0].answer).toBe("80");
    expect(result.practiceWorksheet.questions[0].answer).toBe("80");
    expect(quality.keysCorrected).toBe(1);
  });

  it("keeps a worked key that reaches the right number, even when the short answer did not", () => {
    const p = plan([["20 × 4 = ?", "4000"]]);
    p.answerKey = [{ questionId: "q1", answer: "2 tens × 4 = 8 tens, which is 80" }];
    const { result, quality } = auditAnalysis(p, maths("3"));
    expect(result.answerKey[0].answer).toBe("2 tens × 4 = 8 tens, which is 80");
    expect(result.practiceWorksheet.questions[0].answer).toBe("80");
    expect(quality.keysCorrected).toBe(1);
  });

  it("corrects a bare key that is wrong even when the short answer was right", () => {
    const p = plan([["20 × 4 = ?", "80"]]);
    p.answerKey = [{ questionId: "q1", answer: "4000" }];
    const { result, quality } = auditAnalysis(p, maths("3"));
    expect(result.answerKey[0].answer).toBe("80");
    expect(quality.keysCorrected).toBe(1);
  });

  it("gives every question exactly one entry, in question order", () => {
    const p = plan([["Read: frog", "frog"], ["Read: stop", "stop"], ["Read: trip", "trip"]]);
    p.answerKey = [
      { questionId: "q3", answer: "trip" },
      { questionId: "q9", answer: "left over" },
      { questionId: "q1", answer: "frog" },
    ];
    const { result, quality } = auditAnalysis(p, language);
    expect(result.answerKey).toEqual([
      { questionId: "q1", answer: "frog" },
      { questionId: "q2", answer: "stop" },
      { questionId: "q3", answer: "trip" },
    ]);
    expect(quality.keysFilled).toBe(1);
  });

  it("fills a missing key from the sum itself when the question is one", () => {
    const p = plan([["7 + 5 = ?", ""], ["Read: frog", ""]]);
    p.answerKey = [];
    const { result, quality } = auditAnalysis(p, maths("1"));
    expect(result.answerKey).toEqual([
      { questionId: "q1", answer: "12" },
      { questionId: "q2", answer: "" },
    ]);
    expect(quality.keysFilled).toBe(1);
  });

  it("never prints one answer under two questions", () => {
    const p = plan([["Read: frog", ""], ["Read: stop", ""]]);
    p.answerKey = [{ questionId: "q2", answer: "stop" }];
    const { result } = auditAnalysis(p, language);
    expect(result.answerKey).toEqual([
      { questionId: "q1", answer: "" },
      { questionId: "q2", answer: "stop" },
    ]);
  });

  it("drops a question that divides by zero, and renumbers what is left", () => {
    const { result, quality } = auditAnalysis(
      plan([["6 + 1 = ?", "7"], ["9 ÷ 0 = ?", "0"], ["8 - 3 = ?", "5"]]),
      maths("3"),
    );
    expect(result.practiceWorksheet.questions.map((q) => [q.id, q.prompt])).toEqual([
      ["q1", "6 + 1 = ?"],
      ["q2", "8 - 3 = ?"],
    ]);
    expect(result.answerKey.map((k) => k.questionId)).toEqual(["q1", "q2"]);
    expect(quality.itemsDropped).toBe(1);
  });
});

describe("the grade's number range", () => {
  const grade1: Q[] = [
    ["12 + 7 = ?", "19"],
    ["30 + 15 = ?", "45"],
    ["Count on from 38 to 42.", "38, 39, 40, 41, 42"],
    ["400 + 250 = ?", "650"],
    ["21 + 4 = ?", "25"],
    ["Count by 5s: 5, 10, 15, __", "20"],
  ];

  it("drops a maths item beyond it — Grade 1 works to 50", () => {
    const { result, quality } = auditAnalysis(plan(grade1), maths("1"));
    expect(result.practiceWorksheet.questions.map((q) => q.prompt)).not.toContain("400 + 250 = ?");
    expect(result.practiceWorksheet.questions.map((q) => q.id)).toEqual(["q1", "q2", "q3", "q4", "q5"]);
    expect(result.answerKey.map((k) => k.questionId)).toEqual(["q1", "q2", "q3", "q4", "q5"]);
    expect(quality.itemsDropped).toBe(1);
  });

  it("keeps the same item for a grade it belongs to", () => {
    const { result, quality } = auditAnalysis(plan(grade1), maths("3"));
    expect(result.practiceWorksheet.questions).toHaveLength(6);
    expect(quality.itemsDropped).toBe(0);
  });

  it("reads a list of small numbers as a list, not as one large number", () => {
    // "38, 39, 40, 41, 42" was once read as 3,839,404,142.
    const counting: Q[] = [
      ["Count on from 38 to 42.", "38, 39, 40, 41, 42"],
      ["Count by 10s: 10, 20, 30, 40, __", "50"],
      ["Write the numbers 7 8 9 in order from largest to smallest.", "9 8 7"],
      ["Estimate 28 + 21", "50"],
      ["In 2026, Maya had 35 stickers. She gave away 5. How many now?", "30"],
    ];
    const { result, quality } = auditAnalysis(plan(counting), maths("1"));
    expect(result.practiceWorksheet.questions).toHaveLength(5);
    expect(quality).toMatchObject({ itemsDropped: 0, scopeStoodDown: 0 });
  });

  it("checks the corrected answer, not the wrong one it replaced", () => {
    // 20 + 20 keyed as 4000 is a Grade 1 question with a bad key, not a
    // question about four thousand.
    const { result, quality } = auditAnalysis(
      plan([["20 + 20 = ?", "4000"], ["1 + 1 = ?", "2"], ["2 + 2 = ?", "4"], ["3 + 3 = ?", "6"]]),
      maths("1"),
    );
    expect(result.practiceWorksheet.questions).toHaveLength(4);
    expect(result.answerKey[0].answer).toBe("40");
    expect(quality).toMatchObject({ keysCorrected: 1, itemsDropped: 0, scopeStoodDown: 0 });
  });

  it("stands down rather than hand over fewer than the five questions a worksheet promises", () => {
    const mostlyOver: Q[] = [
      ["400 + 250 = ?", "650"],
      ["120 + 30 = ?", "150"],
      ["12 + 7 = ?", "19"],
      ["900 - 100 = ?", "800"],
      ["3 + 4 = ?", "7"],
    ];
    const { result, quality } = auditAnalysis(plan(mostlyOver), maths("1"));
    expect(result.practiceWorksheet.questions).toHaveLength(5);
    expect(quality).toMatchObject({ itemsDropped: 0, scopeStoodDown: 1 });
  });

  it("draws that line at exactly five", () => {
    const six: Q[] = [...grade1.slice(0, 5), ["600 + 300 = ?", "900"]];
    // Two of six are over: dropping both would leave four.
    expect(auditAnalysis(plan(six), maths("1")).quality).toMatchObject({ itemsDropped: 0, scopeStoodDown: 1 });
    // One of six is over: dropping it leaves five.
    expect(auditAnalysis(plan(grade1), maths("1")).quality).toMatchObject({ itemsDropped: 1, scopeStoodDown: 0 });
  });

  it("has no opinion outside mathematics, in Kindergarten or in Grade 8", () => {
    const big = plan([["Read the number 4,000 aloud.", "four thousand"], ["a", "b"], ["c", "d"], ["e", "f"]]);
    expect(auditAnalysis(big, language).quality.itemsDropped).toBe(0);
    expect(auditAnalysis(big, maths("K")).quality.itemsDropped).toBe(0);
    expect(auditAnalysis(big, maths("8")).quality.itemsDropped).toBe(0);
  });
});

describe("a worksheet per level", () => {
  const variant = (level: "1" | "2" | "3" | "4", items: Q[], ids?: (i: number) => string) => ({
    level,
    ...sheet(items, ids ?? ((i) => `L${level}q${i + 1}`)),
  });

  it("holds each level to the same checks as the main worksheet", () => {
    const p = plan(SUMS, {
      worksheetVariants: [
        variant("1", [["2 + 2 = ?", "5"], ["3 + 1 = ?", "4"], ["4 + 4 = ?", "8"]]),
        variant("3", [
          ["30 + 30 = ?", "60"],
          ["45 + 45 = ?", "90"],
          ["60 + 60 = ?", "120"],
          ["900 + 900 = ?", "1800"],
          ["75 + 25 = ?", "100"],
          ["80 + 90 = ?", "170"],
        ]),
      ],
    });
    const { result, quality } = auditAnalysis(p, maths("2"));
    const [one, three] = result.worksheetVariants!;
    expect(one.answerKey[0]).toEqual({ questionId: "L1q1", answer: "4" });
    expect(three.worksheet.questions.map((q) => q.prompt)).toEqual([
      "30 + 30 = ?",
      "45 + 45 = ?",
      "60 + 60 = ?",
      "75 + 25 = ?",
      "80 + 90 = ?",
    ]);
    expect(three.answerKey.map((k) => k.questionId)).toEqual(["L3q1", "L3q2", "L3q3", "L3q4", "L3q5"]);
    expect(quality).toMatchObject({ keysCorrected: 1, itemsDropped: 1 });
  });

  it("gives every variant question an id of its own, whatever the model sent", () => {
    const p = plan(SUMS, {
      worksheetVariants: [
        variant("2", [["Read: cat", "cat"], ["Read: sat", "sat"]], () => "q1"),
        variant("4", [["Read: frog", "frog"], ["Read: stop", "stop"]], () => "q1"),
      ],
    });
    const { result } = auditAnalysis(p, language);
    const ids = [
      ...result.practiceWorksheet.questions.map((q) => q.id),
      ...result.worksheetVariants!.flatMap((v) => v.worksheet.questions.map((q) => q.id)),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.worksheetVariants![0].answerKey).toEqual([
      { questionId: "L2q1", answer: "cat" },
      { questionId: "L2q2", answer: "sat" },
    ]);
  });

  it("removes a level left with nothing to ask, and the field with it", () => {
    const p = plan(SUMS, { worksheetVariants: [variant("1", [["5 ÷ 0 = ?", "0"]])] });
    const { result } = auditAnalysis(p, maths("3"));
    expect(result.worksheetVariants).toBeUndefined();
  });
});

describe("a decodable passage", () => {
  const passage = (over: Partial<LessonExtra> = {}): LessonExtra => ({
    kind: "decodable",
    title: "Sam and the cat",
    items: ["Sam had a cat.", "The cat sat on a mat.", "Sam and the cat ran."],
    trickyWords: ["the"],
    stage: 1,
    ...over,
  });

  it("names every word above the stage it claims, so the adult meets it first", () => {
    const { result, quality } = auditAnalysis(plan([["Read: cat", "cat"]], { extras: [passage()] }), language);
    // "and" is a blend (nd): illegal at stage 1, and the classic slip.
    expect(result.extras![0].trickyWords).toEqual(["the", "and"]);
    expect(quality.trickyWordsAdded).toBe(1);
  });

  it("leaves a passage that keeps its promise exactly as written", () => {
    const clean = passage({ items: ["Sam had a cat.", "The cat sat on a mat."] });
    const { result, quality } = auditAnalysis(plan([["Read: cat", "cat"]], { extras: [clean] }), language);
    expect(result.extras![0]).toEqual(clean);
    expect(quality.trickyWordsAdded).toBe(0);
  });

  it("allows at stage 3 what it flags at stage 1", () => {
    const { quality } = auditAnalysis(plan([["Read: cat", "cat"]], { extras: [passage({ stage: 3 })] }), language);
    expect(quality.trickyWordsAdded).toBe(0);
  });

  it("cannot check a passage that never said its stage, and does not pretend to", () => {
    const old = passage({ stage: undefined });
    const { result } = auditAnalysis(plan([["Read: cat", "cat"]], { extras: [old] }), language);
    expect(result.extras![0]).toEqual(old);
  });

  it("leaves the other extras untouched", () => {
    const ticket: LessonExtra = { kind: "exitTicket", title: "Out the door", items: ["Read: and", "Read: stop"] };
    const { result } = auditAnalysis(plan([["Read: cat", "cat"]], { extras: [ticket] }), language);
    expect(result.extras).toEqual([ticket]);
  });
});

describe("when the checks themselves would be the problem", () => {
  it("keeps the main worksheet even if every question failed", () => {
    const p = plan([["5 ÷ 0 = ?", "0"], ["8 ÷ 0 = ?", "0"]]);
    const { result, quality } = auditAnalysis(p, maths("3"));
    expect(result.practiceWorksheet).toEqual(p.practiceWorksheet);
    expect(quality.itemsDropped).toBe(0);
  });
});
