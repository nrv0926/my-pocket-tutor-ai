import { describe, expect, it } from "vitest";
import { stubResponse } from "@/lib/aiStub";
import { parseAnalysisResult } from "@/lib/analysisSchema";
import { OutputShapeError } from "@/lib/outputParse";
import { parseExplanation, parseWeeklyPlan } from "@/lib/planSchema";
import { PLAN_DAYS } from "@/types/plan";

/**
 * The two smaller replies. Same rule as the nine-section plan: repair what
 * is safe to repair, refuse what the page could not show.
 */

const session = (day: string, over: Record<string, unknown> = {}) => ({
  day,
  minutes: 10,
  skill: "Blends",
  activity: "Read six blend cards together.",
  parentTip: "Fix one thing only.",
  ...over,
});
const week = (n: number, over: Record<string, unknown> = {}) => ({
  week: n,
  focus: `Focus ${n}`,
  sessions: PLAN_DAYS.map((d) => session(d)),
  ...over,
});
const month = () => ({ weeks: [1, 2, 3, 4].map((n) => week(n)) });

describe("a four-week plan", () => {
  it("accepts a well-formed month unchanged", () => {
    expect(parseWeeklyPlan(month())).toEqual(month());
  });

  it("puts weeks and days in order, whatever order they arrived in", () => {
    const raw = { weeks: [week(3), week(1), week(4), week(2)] };
    raw.weeks[1].sessions = ["Fri", "Mon", "Wed", "Tue", "Thu"].map((d) => session(d));
    const plan = parseWeeklyPlan(raw);
    expect(plan.weeks.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    expect(plan.weeks[0].sessions.map((s) => s.day)).toEqual(PLAN_DAYS);
  });

  it("reads a day however it was spelled", () => {
    const plan = parseWeeklyPlan({ weeks: [week(1, { sessions: [session("Monday"), session("TUE"), session("wed.")] })] });
    expect(plan.weeks[0].sessions.map((s) => s.day)).toEqual(["Mon", "Tue", "Wed"]);
  });

  it("keeps one session per day — the tick box is keyed on week and day", () => {
    const plan = parseWeeklyPlan({
      weeks: [week(1, { sessions: [session("Mon", { skill: "first" }), session("Mon", { skill: "second" })] })],
    });
    expect(plan.weeks[0].sessions).toHaveLength(1);
    expect(plan.weeks[0].sessions[0].skill).toBe("first");
  });

  it("holds every session to ten or fifteen minutes", () => {
    const plan = parseWeeklyPlan({
      weeks: [week(1, { sessions: [session("Mon", { minutes: 45 }), session("Tue", { minutes: "15" }), session("Wed", { minutes: 5 }), session("Thu", { minutes: null })] })],
    });
    expect(plan.weeks[0].sessions.map((s) => s.minutes)).toEqual([15, 15, 10, 10]);
  });

  it("drops a session with nothing to do, a weekend, and a fifth week", () => {
    const plan = parseWeeklyPlan({
      weeks: [
        week(1, { sessions: [session("Mon"), session("Tue", { activity: "  " }), session("Sat")] }),
        week(5),
        week(0),
      ],
    });
    // "week 5" and "week 0" are not weeks of this plan; by position they
    // would be weeks 2 and 3, which is how a model that numbers from zero
    // is read.
    expect(plan.weeks[0].sessions.map((s) => s.day)).toEqual(["Mon"]);
    expect(plan.weeks.map((w) => w.week)).toEqual([1, 2, 3]);
  });

  it("never leaves a heading or a session title blank", () => {
    const plan = parseWeeklyPlan({
      weeks: [
        week(1, { focus: "", sessions: [session("Mon", { skill: "" }), session("Tue", { skill: "Digraphs" })] }),
        week(2, { focus: "", sessions: [session("Mon", { skill: "" })] }),
      ],
    });
    expect(plan.weeks[0].focus).toBe("Digraphs");
    expect(plan.weeks[0].sessions[0].skill).toBe("Digraphs");
    expect(plan.weeks[1].focus).toBe("Week 2");
    expect(plan.weeks[1].sessions[0].skill).toBe("Week 2");
  });

  it.each([
    ["nothing", null],
    ["prose", "Here is your plan!"],
    ["no weeks", { note: "AI provider not configured" }],
    ["weeks with no sessions", { weeks: [{ week: 1, focus: "x", sessions: [] }] }],
    ["sessions that are not sessions", { weeks: [{ week: 1, sessions: ["Monday: read"] }] }],
  ])("refuses %s rather than save an empty month", (_label, raw) => {
    expect(() => parseWeeklyPlan(raw)).toThrow(OutputShapeError);
  });
});

describe("a plain-English explanation", () => {
  const good = { plain: "They learn to blend sounds.", example: "s-a-t makes sat.", tryAtHome: "Sound out three words on a cereal box." };

  it("accepts the three parts and nothing else", () => {
    expect(parseExplanation({ ...good, code: "B2.1", extra: 1 })).toEqual(good);
  });

  it.each(["plain", "example", "tryAtHome"])("refuses a note with no %s — every visitor to a public page would see the gap", (key) => {
    expect(() => parseExplanation({ ...good, [key]: "   " })).toThrow(OutputShapeError);
    expect(() => parseExplanation({ ...good, [key]: undefined })).toThrow(OutputShapeError);
  });

  it("refuses anything that is not an object", () => {
    expect(() => parseExplanation("They learn to blend.")).toThrow(OutputShapeError);
    expect(() => parseExplanation(null)).toThrow(OutputShapeError);
  });

  it("caps each part, so one runaway reply cannot fill the page", () => {
    const note = parseExplanation({ ...good, plain: "x".repeat(5000) });
    expect(note.plain.length).toBeLessThanOrEqual(1500);
  });
});

describe("demo mode", () => {
  // With no API key the app runs on stubs (DEPLOY.md). Each one goes through
  // the same parser as a live reply, so each one has to be a reply the
  // parser accepts — the plan stub used to be a note with no weeks in it.
  it("has a full nine-section plan for an analysis and a report card", () => {
    for (const version of ["analysis@2026-01-01.1", "report-card@2026-01-01.1"]) {
      const plan = parseAnalysisResult(stubResponse(version));
      expect(plan.whatToTeachNext).toHaveLength(3);
      expect(plan.practiceWorksheet.questions.length).toBeGreaterThanOrEqual(5);
      expect(plan.answerKey).toHaveLength(plan.practiceWorksheet.questions.length);
    }
  });

  it("has a real four-week plan: four weeks of five sessions", () => {
    const plan = parseWeeklyPlan(stubResponse("weekly-plan@2026-01-01.1"));
    expect(plan.weeks.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    for (const w of plan.weeks) expect(w.sessions.map((s) => s.day)).toEqual(PLAN_DAYS);
  });

  it("has a real explanation", () => {
    expect(() => parseExplanation(stubResponse("explain@2026-01-01.1"))).not.toThrow();
  });
});
