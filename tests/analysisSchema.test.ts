import { describe, expect, it } from "vitest";

import { SAMPLES, SAMPLE_ORDER } from "@/app/try/samples";
import { SHOWCASE_CLASS_PLAN, SHOWCASE_PLAN } from "@/app/demo/showcase/plan";
import { FEEDBACK_QUESTION, parseAnalysisResult } from "@/lib/analysisSchema";
import { OutputShapeError } from "@/lib/outputParse";
import { parseExplanation, parseWeeklyPlan } from "@/lib/planSchema";

/**
 * The model's reply used to be cast to its type and stored. These are the
 * cases that cast let through, each one a way a real plan reaches a real
 * adult broken — and the cases that must NOT be refused, because a parent
 * who has already waited deserves a repaired plan over an error.
 */

const q = (over: Record<string, unknown> = {}) => ({
  id: "q1",
  prompt: "Read: frog",
  answer: "frog",
  difficulty: "easy",
  ...over,
});

const plan = (over: Record<string, unknown> = {}) => ({
  whatINotice: "Reads CVC words; stalls on blends.",
  keySkillGaps: ["Initial blends", "Short vowels"],
  whatToTeachNext: ["Blend drill", "Re-read sentences", "One dictation"],
  howToTeachIt: ["Lay out six cards.", "Read five sentences.", "Dictate one sentence."],
  practiceWorksheet: { title: "Blends", difficulty: "easy", questions: [q(), q({ id: "q2", prompt: "Read: stop", answer: "stop" })] },
  answerKey: [
    { questionId: "q1", answer: "frog" },
    { questionId: "q2", answer: "stop" },
  ],
  parentTips: ["Keep it short.", "Praise effort."],
  nextStepPlan: "Tomorrow, swap in sl, sn, sm.",
  feedbackQuestion: FEEDBACK_QUESTION,
  ...over,
});

const shapeError = (fn: () => unknown): OutputShapeError => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(OutputShapeError);
    return err as OutputShapeError;
  }
  throw new Error("expected an OutputShapeError and nothing was thrown");
};

describe("a sound plan passes through unchanged", () => {
  it.each(SAMPLE_ORDER)("the %s sample is returned exactly as written", (role) => {
    expect(parseAnalysisResult(SAMPLES[role].analysis)).toEqual(SAMPLES[role].analysis);
  });

  it("so are both showcase plans, class variants and all", () => {
    expect(parseAnalysisResult(SHOWCASE_PLAN)).toEqual(SHOWCASE_PLAN);
    expect(parseAnalysisResult(SHOWCASE_CLASS_PLAN)).toEqual(SHOWCASE_CLASS_PLAN);
  });

  it("parsing twice changes nothing the first parse did not", () => {
    const messy = plan({ parentTips: ["a", "b", "c", "d"], extra: 1, whatToTeachNext: ["a", "b", "c", "d"] });
    const once = parseAnalysisResult(messy);
    expect(parseAnalysisResult(once)).toEqual(once);
  });
});

describe("what it repairs rather than refuses", () => {
  it("reads a numeric answer as text — maths answers arrive as 12, not \"12\"", () => {
    const out = parseAnalysisResult(
      plan({
        practiceWorksheet: { title: "Sums", difficulty: "easy", questions: [q({ prompt: "7 + 5 = ?", answer: 12 })] },
        answerKey: [{ questionId: "q1", answer: 12 }],
      }),
    );
    expect(out.practiceWorksheet.questions[0].answer).toBe("12");
    expect(out.answerKey[0].answer).toBe("12");
  });

  it("keeps nine sections at nine by dropping anything else", () => {
    const out = parseAnalysisResult(plan({ bonusSection: "surprise", debug: { tokens: 1 } }));
    expect(Object.keys(out).sort()).toEqual(
      [
        "answerKey",
        "feedbackQuestion",
        "howToTeachIt",
        "keySkillGaps",
        "nextStepPlan",
        "parentTips",
        "practiceWorksheet",
        "whatINotice",
        "whatToTeachNext",
      ].sort(),
    );
  });

  it("pins the feedback question whatever the model wrote", () => {
    expect(parseAnalysisResult(plan({ feedbackQuestion: "How was that?" })).feedbackQuestion).toBe(
      FEEDBACK_QUESTION,
    );
    expect(parseAnalysisResult(plan({ feedbackQuestion: undefined })).feedbackQuestion).toBe(
      FEEDBACK_QUESTION,
    );
  });

  it("holds the top three to three and the tips to three", () => {
    const out = parseAnalysisResult(
      plan({ whatToTeachNext: ["a", "b", "c", "d", "e"], parentTips: ["1", "2", "3", "4"] }),
    );
    expect(out.whatToTeachNext).toEqual(["a", "b", "c"]);
    expect(out.parentTips).toEqual(["1", "2", "3"]);
  });

  it("drops a question with nothing to ask and keeps the rest", () => {
    const out = parseAnalysisResult(
      plan({
        practiceWorksheet: {
          title: "W",
          difficulty: "easy",
          questions: [q(), q({ id: "q2", prompt: "   " }), "not a question", q({ id: "q3", prompt: "Read: trip" })],
        },
      }),
    );
    expect(out.practiceWorksheet.questions.map((x) => x.prompt)).toEqual(["Read: frog", "Read: trip"]);
  });

  it("gives a worksheet a title and a difficulty when the model forgot them", () => {
    const out = parseAnalysisResult(
      plan({ practiceWorksheet: { questions: [q({ difficulty: "spicy" })] } }),
    );
    expect(out.practiceWorksheet.title).toBe("Practice");
    expect(out.practiceWorksheet.difficulty).toBe("medium");
    expect(out.practiceWorksheet.questions[0].difficulty).toBe("medium");
  });

  it("never stores a URL the model chose", () => {
    const out = parseAnalysisResult(
      plan({
        practiceWorksheet: {
          title: "W",
          difficulty: "easy",
          questions: [q({ imageUrl: "https://tracker.example/pixel.png" })],
        },
      }),
    );
    expect(JSON.stringify(out)).not.toContain("tracker.example");
  });

  it("trims whitespace and drops empty list entries", () => {
    const out = parseAnalysisResult(plan({ keySkillGaps: ["  blends  ", "", null, 7], whatINotice: "  ok  " }));
    expect(out.keySkillGaps).toEqual(["blends", "7"]);
    expect(out.whatINotice).toBe("ok");
  });

  it("accepts a single string where a list was asked for", () => {
    expect(parseAnalysisResult(plan({ howToTeachIt: "Read it together." })).howToTeachIt).toEqual([
      "Read it together.",
    ]);
  });
});

describe("what it refuses, and says why", () => {
  it("refuses a reply that is not an object", () => {
    for (const bad of [null, "plan", 7, [plan()]]) {
      expect(shapeError(() => parseAnalysisResult(bad)).issues[0]).toMatch(/not a JSON object/);
    }
  });

  it("refuses a plan with no worksheet, naming the section", () => {
    const err = shapeError(() => parseAnalysisResult(plan({ practiceWorksheet: { questions: [] } })));
    expect(err.issues.join(" ")).toMatch(/practiceWorksheet/);
  });

  it("refuses a plan that says nothing and teaches nothing", () => {
    const err = shapeError(() =>
      parseAnalysisResult(plan({ whatINotice: "", whatToTeachNext: [], howToTeachIt: [] })),
    );
    expect(err.issues).toEqual([
      "whatINotice is empty",
      "whatToTeachNext is empty",
      "howToTeachIt is empty",
    ]);
  });

  it("is an Error with a name the call log can record", () => {
    const err = shapeError(() => parseAnalysisResult({}));
    expect(err.name).toBe("OutputShapeError");
    expect(err.message).toMatch(/could not be used/);
  });
});

describe("the three things that live inside sections", () => {
  it("drops a material's step when the plan has no such step", () => {
    const out = parseAnalysisResult(
      plan({
        teachingMaterials: [
          { label: "Cards", kind: "cards", step: 2, items: ["frog"] },
          { label: "Ghost", kind: "cards", step: 9, items: ["stop"] },
          { label: "Zero", kind: "cards", step: 0, items: ["trip"] },
        ],
      }),
    );
    expect(out.teachingMaterials!.map((m) => m.step)).toEqual([2, undefined, undefined]);
  });

  it("drops a material with nothing in it — that is a prep list, not a material", () => {
    const out = parseAnalysisResult(
      plan({ teachingMaterials: [{ label: "Empty", kind: "cards", items: [] }, "junk"] }),
    );
    expect(out.teachingMaterials).toBeUndefined();
  });

  it("files an unknown material kind as a word list rather than losing it", () => {
    const out = parseAnalysisResult(
      plan({ teachingMaterials: [{ label: "Poster", kind: "poster", items: ["a", "b"] }] }),
    );
    expect(out.teachingMaterials![0].kind).toBe("wordList");
  });

  it("keeps differentiation only when all three tracks are there", () => {
    const three = { wholeGroup: "All read.", needsSupport: "Same words, fewer.", readyForMore: "Write two." };
    expect(parseAnalysisResult(plan({ differentiation: three })).differentiation).toEqual(three);
    expect(
      parseAnalysisResult(plan({ differentiation: { ...three, readyForMore: "" } })).differentiation,
    ).toBeUndefined();
  });

  const variant = (level: unknown, id = "L1q1") => ({
    level,
    worksheet: { title: "V", difficulty: "easy", questions: [q({ id })] },
    answerKey: [{ questionId: id, answer: "frog" }],
  });

  it("keeps one variant per level, in the order they came", () => {
    const out = parseAnalysisResult(
      plan({ worksheetVariants: [variant("2"), variant(3), variant("2"), variant("9"), variant("R")] }),
    );
    expect(out.worksheetVariants!.map((v) => v.level)).toEqual(["2", "3"]);
  });

  it("drops a variant that has no questions", () => {
    const out = parseAnalysisResult(
      plan({ worksheetVariants: [{ level: "1", worksheet: { questions: [] }, answerKey: [] }] }),
    );
    expect(out.worksheetVariants).toBeUndefined();
  });

  it("keeps only the extras it knows, once each", () => {
    const out = parseAnalysisResult(
      plan({
        extras: [
          { kind: "exitTicket", title: "Out the door", items: ["One", "Two"] },
          { kind: "exitTicket", title: "Again", items: ["Three"] },
          { kind: "quiz", title: "Nope", items: ["x"] },
          { kind: "homework", items: ["Read to someone."] },
          { kind: "challenge", title: "Empty", items: [] },
        ],
      }),
    );
    expect(out.extras!.map((e) => [e.kind, e.title])).toEqual([
      ["exitTicket", "Out the door"],
      ["homework", "Homework"],
    ]);
  });

  it("carries a decodable passage's stage and tricky words, and only a real stage", () => {
    const passage = (stage: unknown) => ({
      kind: "decodable",
      title: "Sam and the cat",
      items: ["Sam had a cat.", "The cat sat.", "Sam sat.", "The cat ran."],
      trickyWords: ["the", " "],
      stage,
    });
    expect(parseAnalysisResult(plan({ extras: [passage(1)] })).extras![0]).toMatchObject({
      stage: 1,
      trickyWords: ["the"],
    });
    expect(parseAnalysisResult(plan({ extras: [passage("3")] })).extras![0].stage).toBe(3);
    for (const bad of [0, 8, 2.5, "CVC", null]) {
      expect(parseAnalysisResult(plan({ extras: [passage(bad)] })).extras![0].stage).toBeUndefined();
    }
  });
});

describe("the four-week plan", () => {
  const session = (day: string, over: Record<string, unknown> = {}) => ({
    day,
    minutes: 10,
    skill: "Blends",
    activity: "Read six blend cards.",
    parentTip: "Stop while it is going well.",
    ...over,
  });
  const week = (n: unknown, days = ["Mon", "Tue", "Wed", "Thu", "Fri"]) => ({
    week: n,
    focus: "Initial blends",
    sessions: days.map((d) => session(d)),
  });

  it("passes a well-formed month through", () => {
    const raw = { weeks: [week(1), week(2), week(3), week(4)] };
    expect(parseWeeklyPlan(raw)).toEqual(raw);
  });

  it("reads Monday as Mon, because that is the key a tick is saved under", () => {
    const out = parseWeeklyPlan({ weeks: [week(1, ["Monday", "tuesday", "WED"])] });
    expect(out.weeks[0].sessions.map((s) => s.day)).toEqual(["Mon", "Tue", "Wed"]);
  });

  it("drops a weekend day and a second Monday", () => {
    const out = parseWeeklyPlan({ weeks: [week(1, ["Mon", "Sat", "Mon", "Fri"])] });
    expect(out.weeks[0].sessions.map((s) => s.day)).toEqual(["Mon", "Fri"]);
  });

  it("holds every session to ten or fifteen minutes", () => {
    const raw = {
      weeks: [
        {
          week: 1,
          focus: "f",
          sessions: [session("Mon", { minutes: 45 }), session("Tue", { minutes: "15" }), session("Wed", { minutes: null })],
        },
      ],
    };
    expect(parseWeeklyPlan(raw).weeks[0].sessions.map((s) => s.minutes)).toEqual([15, 15, 10]);
  });

  it("numbers weeks by position when the model did not, and never twice", () => {
    const out = parseWeeklyPlan({ weeks: [week(undefined), week(1), week(3), week(7)] });
    expect(out.weeks.map((w) => w.week)).toEqual([1, 3, 4]);
  });

  it("puts the days and the weeks in order", () => {
    const out = parseWeeklyPlan({ weeks: [week(2, ["Fri", "Mon"]), week(1)] });
    expect(out.weeks.map((w) => w.week)).toEqual([1, 2]);
    expect(out.weeks[1].sessions.map((s) => s.day)).toEqual(["Mon", "Fri"]);
  });

  it("refuses a plan with nothing to do in it", () => {
    for (const bad of [null, {}, { weeks: [] }, { weeks: [{ week: 1, sessions: [] }] }, { note: "stub" }]) {
      shapeError(() => parseWeeklyPlan(bad));
    }
  });
});

describe("a plain-English explanation", () => {
  it("needs all three parts, because the page prints all three", () => {
    const whole = { plain: "Counting on.", example: "8, then 9, 10.", tryAtHome: "Count stairs." };
    expect(parseExplanation({ ...whole, extra: true })).toEqual(whole);
    expect(shapeError(() => parseExplanation({ ...whole, tryAtHome: " " })).issues).toEqual([
      "tryAtHome is empty",
    ]);
    shapeError(() => parseExplanation("Counting on."));
  });
});
