import { describe, expect, it } from "vitest";
import type { PracticeItem, PracticeResult } from "@/lib/practice";
import {
  MAX_TYPED,
  answersToMark,
  countAnswered,
  countRight,
  entriesToSave,
  newSitting,
  step,
  type FlowContext,
  type Phase,
  type Sitting,
  type SittingEvent,
} from "@/lib/practiceFlow";
import { SAVED_FOR_MS, readSaved, saveable } from "@/lib/practiceResume";

/**
 * One sitting, as the taps arrive. The screens are thin; these are the
 * rules. What they protect is evidence about a real child: a question must
 * not be skipped by a double tap, an answer must not appear before the
 * adult asks for it, and what is saved must be what the adult settled on.
 */

const item = (id: string, answerMode: PracticeItem["answerMode"]): PracticeItem => ({
  id,
  prompt: `Question ${id}`,
  difficulty: "easy",
  answerMode,
});

const ctx: FlowContext = {
  items: [item("q1", "number"), item("q2", "adult"), item("q3", "number")],
  accommodations: [],
};

const RESULTS: PracticeResult[] = [
  { itemId: "q1", verdict: "correct", expected: "19" },
  { itemId: "q2", verdict: null, expected: "frog" },
  { itemId: "q3", verdict: "wrong", expected: "376 — no carry needed" },
];

const run = (events: SittingEvent[], from: Sitting = newSitting(), c: FlowContext = ctx): Sitting =>
  events.reduce((s, e) => step(s, e, c), from);

const TO_HANDBACK: SittingEvent[] = [
  { type: "start", working: "alone" },
  { type: "typed", itemId: "q1", value: "19" },
  { type: "next", itemId: "q1" },
  { type: "heard", itemId: "q2", verdict: "correct" },
  { type: "typed", itemId: "q3", value: "367" },
  { type: "next", itemId: "q3" },
];
const TO_REVIEW: SittingEvent[] = [...TO_HANDBACK, { type: "mark" }, { type: "marked", results: RESULTS }];

describe("a sitting from start to saved", () => {
  it("goes question by question, hands back, is marked, reviewed and saved", () => {
    let s = run([{ type: "start", working: "alone" }]);
    expect([s.phase, s.index]).toEqual(["questions", 0]);

    s = run(TO_HANDBACK);
    expect(s.phase).toBe("handback");
    expect(s.typed).toEqual({ q1: "19", q3: "367" });
    expect(s.heard).toEqual({ q2: "correct" });

    s = run([{ type: "mark" }], s);
    expect(s.phase).toBe("marking");

    s = run([{ type: "marked", results: RESULTS }], s);
    expect(s.phase).toBe("review");
    expect(s.verdicts).toEqual({ q1: "correct", q2: "correct", q3: "wrong" });
    expect(s.expected.q3).toBe("376 — no carry needed");
    expect(s.mode).toBe("independent");

    s = run([{ type: "save" }, { type: "saved" }], s);
    expect(s.phase).toBe("saved");
  });

  it("does not start a worksheet with no questions", () => {
    const empty = { items: [], accommodations: [] };
    expect(run([{ type: "start", working: "alone" }], newSitting(), empty).phase).toBe("start");
  });
});

describe("the child's taps", () => {
  // The press carries the question it was made on. A second press that
  // lands after the screen has moved belongs to a question that is gone.
  it("a double press on Next does not skip the next question", () => {
    // Three typed questions in a row: nothing but the press's own question
    // id stands between a double press and a skipped question.
    const sums = { items: [item("a", "number"), item("b", "number"), item("c", "number")], accommodations: [] };
    const s = run(
      [
        { type: "start", working: "alone" },
        { type: "next", itemId: "a" },
        { type: "next", itemId: "a" },
      ],
      newSitting(),
      sums,
    );
    expect(s.index).toBe(1);
  });

  it("a double tap by the adult marks one question, not two", () => {
    const three = { items: [item("a", "adult"), item("b", "adult"), item("c", "adult")], accommodations: [] };
    const s = run(
      [
        { type: "start", working: "alone" },
        { type: "heard", itemId: "a", verdict: "correct" },
        { type: "heard", itemId: "a", verdict: "correct" },
      ],
      newSitting(),
      three,
    );
    expect(s.index).toBe(1);
    expect(s.heard).toEqual({ a: "correct" });
  });

  it("a spoken question waits for the adult", () => {
    const s = run([{ type: "start", working: "alone" }, { type: "next", itemId: "q1" }, { type: "next", itemId: "q2" }]);
    expect(s.index).toBe(1);
  });

  it("moves on from a spoken question the adult has already marked", () => {
    const s = run([
      { type: "start", working: "alone" },
      { type: "next", itemId: "q1" },
      { type: "heard", itemId: "q2", verdict: "wrong" },
      { type: "back" },
      { type: "next", itemId: "q2" },
    ]);
    expect(s.index).toBe(2);
    expect(s.heard.q2).toBe("wrong");
  });

  it("only the question on screen can be typed into, and only if it takes a number", () => {
    let s = run([{ type: "start", working: "alone" }, { type: "typed", itemId: "q3", value: "5" }]);
    expect(s.typed).toEqual({});
    s = run([{ type: "next", itemId: "q1" }, { type: "typed", itemId: "q2", value: "frog" }], s);
    expect(s.typed).toEqual({});
    s = run([{ type: "heard", itemId: "q1", verdict: "correct" }], s);
    expect(s.heard).toEqual({});
  });

  it("never holds more than a short answer", () => {
    const s = run([{ type: "start", working: "alone" }, { type: "typed", itemId: "q1", value: "9".repeat(500) }]);
    expect(s.typed.q1).toHaveLength(MAX_TYPED);
  });

  it("goes back one, stops at the first, and comes back from the hand-back screen", () => {
    let s = run([{ type: "start", working: "alone" }, { type: "back" }]);
    expect(s.index).toBe(0);
    s = run([{ type: "next", itemId: "q1" }, { type: "back" }], s);
    expect(s.index).toBe(0);
    s = run([{ type: "back" }], run(TO_HANDBACK));
    expect([s.phase, s.index]).toEqual(["questions", 2]);
  });

  it("an empty box is allowed: not knowing yet is an answer", () => {
    const s = run([{ type: "start", working: "alone" }, { type: "next", itemId: "q1" }]);
    expect(s.index).toBe(1);
    expect(s.typed.q1).toBeUndefined();
  });
});

describe("marking", () => {
  it("is asked for only from the hand-back screen", () => {
    expect(run([{ type: "start", working: "alone" }, { type: "mark" }]).phase).toBe("questions");
    expect(run([{ type: "mark" }]).phase).toBe("start");
  });

  it("uses the machine's mark for typing and the adult's tap for speech", () => {
    const s = run(TO_REVIEW);
    expect(s.verdicts).toEqual({ q1: "correct", q2: "correct", q3: "wrong" });
  });

  it("says 'not sure' rather than guess when it has neither", () => {
    // A resumed sitting with no tap recorded for the spoken question.
    const resumed = run([
      { type: "resume", saved: { working: "alone", index: 2, typed: {}, heard: {}, handedBack: true } },
      { type: "mark" },
      { type: "marked", results: RESULTS },
    ]);
    expect(resumed.verdicts.q2).toBe("unsure");
  });

  it("a failure goes back to the hand-back screen with the reason, answers intact", () => {
    const s = run([...TO_HANDBACK, { type: "mark" }, { type: "markFailed", error: "No connection." }]);
    expect(s.phase).toBe("handback");
    expect(s.error).toBe("No connection.");
    expect(s.typed).toEqual({ q1: "19", q3: "367" });
    expect(run([{ type: "mark" }], s).error).toBeNull();
  });

  it("ignores a reply that arrives after the adult has moved on", () => {
    const left = run([...TO_HANDBACK, { type: "back" }]);
    expect(run([{ type: "marked", results: RESULTS }], left)).toBe(left);
    expect(run([{ type: "markFailed", error: "late" }], left)).toBe(left);
  });

  it("counts the sitting as prompted when the adult helped", () => {
    const helped = run([{ type: "start", working: "helped" }, ...TO_REVIEW.slice(1)]);
    expect(helped.mode).toBe("prompted");
  });

  it("counts read-aloud as the child's own work", () => {
    const c = { ...ctx, accommodations: ["read_aloud" as const] };
    expect(run(TO_REVIEW, newSitting(), c).mode).toBe("accommodated");
  });
});

describe("the review", () => {
  it("lets the adult overrule a mark and say how they worked", () => {
    const s = run([...TO_REVIEW, { type: "verdict", itemId: "q3", verdict: "correct" }, { type: "mode", mode: "modelled" }]);
    expect(s.verdicts.q3).toBe("correct");
    expect(s.mode).toBe("modelled");
    expect(countRight(s, ctx)).toBe(3);
  });

  it("ignores a verdict for a question that is not on the worksheet", () => {
    const s = run(TO_REVIEW);
    expect(run([{ type: "verdict", itemId: "q99", verdict: "correct" }], s)).toBe(s);
  });

  it("saves once however many times Save is pressed", () => {
    const saving = run([...TO_REVIEW, { type: "save" }]);
    expect(saving.saving).toBe(true);
    expect(run([{ type: "save" }], saving)).toBe(saving);
  });

  it("cannot be changed while it is being saved", () => {
    const saving = run([...TO_REVIEW, { type: "save" }]);
    expect(run([{ type: "verdict", itemId: "q1", verdict: "wrong" }], saving)).toBe(saving);
    expect(run([{ type: "mode", mode: "modelled" }], saving)).toBe(saving);
  });

  it("a failed save says why and can be tried again", () => {
    const s = run([...TO_REVIEW, { type: "save" }, { type: "saveFailed", error: "Nothing was recorded." }]);
    expect([s.phase, s.saving, s.error]).toEqual(["review", false, "Nothing was recorded."]);
    expect(run([{ type: "save" }, { type: "saved" }], s).phase).toBe("saved");
  });

  it("is not 'saved' unless a save was under way", () => {
    const s = run(TO_REVIEW);
    expect(run([{ type: "saved" }], s)).toBe(s);
  });

  it("takes the answers off the screen once it is saved", () => {
    const s = run([...TO_REVIEW, { type: "save" }, { type: "saved" }]);
    expect(s.expected).toEqual({});
  });
});

describe("what is sent to the server", () => {
  it("to be marked: the typed answers, and nothing for a spoken question", () => {
    expect(answersToMark(run(TO_HANDBACK), ctx)).toEqual([
      { itemId: "q1", answer: "19" },
      { itemId: "q3", answer: "367" },
    ]);
  });

  it("to be saved: every question once, with the adult's verdict", () => {
    const s = run([...TO_REVIEW, { type: "verdict", itemId: "q3", verdict: "correct" }]);
    expect(entriesToSave(s, ctx)).toEqual([
      { itemId: "q1", typed: "19", verdict: "correct" },
      { itemId: "q2", verdict: "correct" },
      { itemId: "q3", typed: "367", verdict: "correct" },
    ]);
  });

  it("counts what the child had a go at", () => {
    expect(countAnswered(run(TO_HANDBACK), ctx)).toBe(3);
    const blank = run([
      { type: "start", working: "alone" },
      { type: "next", itemId: "q1" },
      { type: "heard", itemId: "q2", verdict: "skipped" },
      { type: "typed", itemId: "q3", value: "  " },
      { type: "next", itemId: "q3" },
    ]);
    expect(countAnswered(blank, ctx)).toBe(0);
  });
});

describe("an event that does not belong", () => {
  const states: Record<Phase, Sitting> = {
    start: newSitting(),
    questions: run([{ type: "start", working: "alone" }]),
    handback: run(TO_HANDBACK),
    marking: run([...TO_HANDBACK, { type: "mark" }]),
    review: run(TO_REVIEW),
    saved: run([...TO_REVIEW, { type: "save" }, { type: "saved" }]),
  };
  const events: Record<SittingEvent["type"], SittingEvent> = {
    start: { type: "start", working: "helped" },
    typed: { type: "typed", itemId: "q1", value: "7" },
    next: { type: "next", itemId: "q1" },
    heard: { type: "heard", itemId: "q2", verdict: "wrong" },
    back: { type: "back" },
    mark: { type: "mark" },
    marked: { type: "marked", results: RESULTS },
    markFailed: { type: "markFailed", error: "x" },
    verdict: { type: "verdict", itemId: "q1", verdict: "wrong" },
    mode: { type: "mode", mode: "modelled" },
    save: { type: "save" },
    saved: { type: "saved" },
    saveFailed: { type: "saveFailed", error: "x" },
    resume: { type: "resume", saved: { working: "alone", index: 1, typed: {}, heard: {}, handedBack: false } },
  };
  const allowed: Record<Phase, SittingEvent["type"][]> = {
    start: ["start", "resume"],
    questions: ["typed", "next", "back", "heard"],
    handback: ["back", "mark"],
    marking: ["marked", "markFailed"],
    review: ["verdict", "mode", "save"],
    saved: [],
  };

  for (const phase of Object.keys(states) as Phase[]) {
    for (const type of Object.keys(events) as SittingEvent["type"][]) {
      if (allowed[phase].includes(type)) continue;
      it(`${type} changes nothing during ${phase}`, () => {
        expect(step(states[phase], events[type], ctx)).toBe(states[phase]);
      });
    }
  }
});

describe("whatever is tapped, in whatever order", () => {
  // A small deterministic generator, so a failure can be replayed.
  function taps(seed: number) {
    let x = seed;
    const next = () => {
      x = (x * 1664525 + 1013904223) % 4294967296;
      return x / 4294967296;
    };
    return <T,>(from: readonly T[]): T => from[Math.floor(next() * from.length)];
  }
  const ids = ["q1", "q2", "q3", "q9"];
  const verdicts = ["correct", "wrong", "skipped", "unsure"] as const;

  it("the answers are on the screen only during the review", () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const pick = taps(seed);
      let s = newSitting();
      for (let n = 0; n < 60; n += 1) {
        const event: SittingEvent = pick<SittingEvent>([
          { type: "start", working: pick(["alone", "helped"] as const) },
          { type: "typed", itemId: pick(ids), value: pick(["", "7", "19", "x".repeat(40)]) },
          { type: "next", itemId: pick(ids) },
          { type: "heard", itemId: pick(ids), verdict: pick(verdicts) },
          { type: "back" },
          { type: "mark" },
          { type: "marked", results: RESULTS },
          { type: "markFailed", error: "no" },
          { type: "verdict", itemId: pick(ids), verdict: pick(verdicts) },
          { type: "mode", mode: "prompted" },
          { type: "save" },
          { type: "saved" },
          { type: "saveFailed", error: "no" },
        ]);
        s = step(s, event, ctx);

        const where = `seed ${seed}, tap ${n} (${event.type})`;
        if (s.phase !== "review") expect(s.expected, where).toEqual({});
        expect(s.index, where).toBeGreaterThanOrEqual(0);
        expect(s.index, where).toBeLessThan(ctx.items.length);
        expect(Object.keys(s.typed).every((id) => id === "q1" || id === "q3"), where).toBe(true);
        expect(Object.keys(s.heard).every((id) => id === "q2"), where).toBe(true);
        expect(Object.values(s.typed).every((v) => v.length <= MAX_TYPED), where).toBe(true);
        if (s.phase === "review" || s.phase === "saved") {
          expect(Object.keys(s.verdicts).sort(), where).toEqual(["q1", "q2", "q3"]);
        }
        if (s.phase === "saved") expect(entriesToSave(s, ctx), where).toHaveLength(3);
      }
    }
  });
});

describe("surviving a page reload", () => {
  const NOW = 1_800_000_000_000;
  const midway = run([
    { type: "start", working: "helped" },
    { type: "typed", itemId: "q1", value: "19" },
    { type: "next", itemId: "q1" },
    { type: "heard", itemId: "q2", verdict: "wrong" },
  ]);

  it("picks up on the same question with everything entered so far", () => {
    const saved = readSaved(saveable(midway, ctx, NOW), ctx, NOW + 5_000);
    expect(saved).toEqual({ working: "helped", index: 2, typed: { q1: "19" }, heard: { q2: "wrong" }, handedBack: false });
    const resumed = run([{ type: "resume", saved: saved! }]);
    expect([resumed.phase, resumed.index, resumed.working]).toEqual(["questions", 2, "helped"]);
    expect(resumed.typed).toEqual(midway.typed);
    expect(resumed.heard).toEqual(midway.heard);
  });

  it("keeps nothing before it starts or after it is saved", () => {
    expect(saveable(newSitting(), ctx, NOW)).toBeNull();
    expect(saveable(run([...TO_REVIEW, { type: "save" }, { type: "saved" }]), ctx, NOW)).toBeNull();
  });

  // The review's answers came from the server. They are asked for again,
  // by the adult, rather than written into the browser's storage.
  it("never writes an answer from the key into storage, even during the review", () => {
    const stored = saveable(run(TO_REVIEW), ctx, NOW)!;
    expect(stored).not.toContain("376");
    expect(stored).not.toContain("no carry");
    expect(stored).not.toContain("frog");
    expect(stored).not.toMatch(/expected|verdicts/);
    expect(readSaved(stored, ctx, NOW)?.handedBack).toBe(true);
  });

  it("comes back to the hand-back screen, not the review, if it had got that far", () => {
    const saved = readSaved(saveable(run(TO_REVIEW), ctx, NOW), ctx, NOW)!;
    const resumed = run([{ type: "resume", saved }]);
    expect(resumed.phase).toBe("handback");
    expect(resumed.expected).toEqual({});
  });

  it("is forgotten after two hours", () => {
    const stored = saveable(midway, ctx, NOW);
    expect(readSaved(stored, ctx, NOW + SAVED_FOR_MS)).not.toBeNull();
    expect(readSaved(stored, ctx, NOW + SAVED_FOR_MS + 1)).toBeNull();
    expect(readSaved(stored, ctx, NOW - 1)).toBeNull();
  });

  it("is ignored if the worksheet is not the one it was saved for", () => {
    const stored = saveable(midway, ctx, NOW);
    const other = { ...ctx, items: [item("q1", "number"), item("q2", "adult")] };
    expect(readSaved(stored, other, NOW)).toBeNull();
    const reordered = { ...ctx, items: [ctx.items[1], ctx.items[0], ctx.items[2]] };
    expect(readSaved(stored, reordered, NOW)).toBeNull();
  });

  const good = () => JSON.parse(saveable(midway, ctx, NOW)!) as Record<string, unknown>;
  it.each([
    ["nothing", null],
    ["not JSON", "{"],
    ["not an object", "7"],
    ["null", "null"],
    ["an old format", JSON.stringify({ ...good(), v: 0 })],
    ["no time", JSON.stringify({ ...good(), at: "now" })],
    ["a question number off the end", JSON.stringify({ ...good(), index: 3 })],
    ["a negative question number", JSON.stringify({ ...good(), index: -1 })],
    ["a fractional question number", JSON.stringify({ ...good(), index: 1.5 })],
    ["an unknown way of working", JSON.stringify({ ...good(), working: "cheating" })],
    ["no typed answers", JSON.stringify({ ...good(), typed: null })],
    ["no ids", JSON.stringify({ ...good(), ids: "q1,q2,q3" })],
  ])("treats %s as nothing to resume", (_label, raw) => {
    expect(readSaved(raw, ctx, NOW)).toBeNull();
  });

  it("takes only what belongs: typing for typed questions, a real verdict for spoken ones", () => {
    const tampered = JSON.stringify({
      ...good(),
      typed: { q1: "9".repeat(500), q2: "typed into a spoken question", q3: 42, q9: "extra" },
      heard: { q1: "correct", q2: "perfect", q9: "correct" },
    });
    expect(readSaved(tampered, ctx, NOW)).toEqual({
      working: "helped",
      index: 2,
      typed: { q1: "9".repeat(MAX_TYPED) },
      heard: {},
      handedBack: false,
    });
  });

  it("only resumes from the start screen", () => {
    const saved = readSaved(saveable(midway, ctx, NOW), ctx, NOW)!;
    const busy = run(TO_HANDBACK);
    expect(run([{ type: "resume", saved }], busy)).toBe(busy);
  });
});
