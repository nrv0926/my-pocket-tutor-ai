import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createWorld, fakeSupabase, seedChild, type FakeWorld, type Row } from "./helpers/fakeSupabase";

/**
 * The server half of on-screen practice, as the page calls it.
 *
 * The answers to a worksheet are the one thing a child's screen must not be
 * given early, and these three actions are the only doors they can leave
 * by. Each is checked for who may open it, what comes out, and — for the
 * one that writes — exactly what is written.
 */

let world: FakeWorld;
let saves: Row[] = [];

vi.mock("@/lib/supabaseServer", () => ({ getServerSupabase: () => fakeSupabase(world) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import {
  peekAnswerAction,
  savePracticeAction,
  scorePracticeAction,
} from "@/lib/actions/practice";
import { NOT_YOURS, SIGNED_OUT } from "@/lib/actionErrors";
import { loadPracticeSession } from "@/lib/practiceSession";

const WORKSHEET = {
  title: "Practice",
  difficulty: "easy",
  questions: [
    { id: "q1", prompt: "12 + 7 = ?", answer: "19", difficulty: "easy" },
    { id: "q2", prompt: "Read this word: frog", answer: "frog", difficulty: "easy" },
    { id: "q3", prompt: "231 + 145 = ?", answer: "376", difficulty: "medium" },
  ],
};
const ANSWER_KEY = [
  { questionId: "q1", answer: "19" },
  { questionId: "q2", answer: "frog" },
  { questionId: "q3", answer: "376 — no carry needed" },
];

function seedSession(childOver: Row = {}, sessionOver: Row = {}): string {
  const child = seedChild(world, childOver);
  const id = randomUUID();
  world.tables.learning_sessions.push({
    id,
    child_id: child.id,
    subject: "Mathematics",
    worksheet: WORKSHEET,
    answer_key: ANSWER_KEY,
    analysis_result: null,
    top_skill_gaps: [],
    closed_at: null,
    created_at: new Date().toISOString(),
    ...sessionOver,
  });
  return id;
}

const KEY = "11111111-1111-4111-8111-111111111111";
const reviewed = (over: Partial<Parameters<typeof savePracticeAction>[0]> = {}) => ({
  captureKey: KEY,
  mode: "independent" as const,
  entries: [
    { itemId: "q1", typed: "19", verdict: "correct" as const },
    { itemId: "q2", verdict: "correct" as const },
    { itemId: "q3", typed: "367", verdict: "wrong" as const },
  ],
  ...over,
});

beforeEach(() => {
  world = createWorld();
  saves = [];
  world.rpc.save_capture_rows = (args) => {
    saves.push(args);
    return { data: { saved: (args.p_rows as unknown[]).length, attempt: 1, replayed: false }, error: null };
  };
});
afterEach(() => vi.restoreAllMocks());

const rows = () => saves[0].p_rows as Row[];

describe("marking a sitting", () => {
  it("marks the typed answers and releases every answer for the review", async () => {
    const sessionId = seedSession();
    const res = await scorePracticeAction({
      sessionId,
      answers: [
        { itemId: "q1", answer: "19" },
        { itemId: "q3", answer: "367" },
      ],
    });
    expect(res).toEqual({
      ok: true,
      data: [
        { itemId: "q1", verdict: "correct", expected: "19" },
        { itemId: "q2", verdict: null, expected: "frog" },
        { itemId: "q3", verdict: "wrong", expected: "376 — no carry needed" },
      ],
    });
  });

  it("writes nothing: marking is not saving", async () => {
    const sessionId = seedSession();
    await scorePracticeAction({ sessionId, answers: [{ itemId: "q1", answer: "19" }] });
    expect(world.writes).toEqual([]);
    expect(world.tables.item_observations).toEqual([]);
  });

  it("reads a worksheet kept inside the plan when the session has none of its own", async () => {
    const sessionId = seedSession(
      {},
      { worksheet: null, answer_key: null, analysis_result: { practiceWorksheet: WORKSHEET, answerKey: ANSWER_KEY } },
    );
    const res = await scorePracticeAction({ sessionId, answers: [{ itemId: "q1", answer: "19" }] });
    expect(res.ok && res.data[0]).toEqual({ itemId: "q1", verdict: "correct", expected: "19" });
  });
});

describe("who may ask", () => {
  const calls = (sessionId: string) => [
    ["mark", () => scorePracticeAction({ sessionId, answers: [] })],
    ["peek", () => peekAnswerAction({ sessionId, itemId: "q2" })],
    ["save", () => savePracticeAction({ sessionId, ...reviewed() })],
  ] as const;

  it("nobody who is signed out", async () => {
    const sessionId = seedSession();
    world.signedOut = true;
    for (const [name, call] of calls(sessionId)) {
      expect(await call(), name).toEqual({ ok: false, error: SIGNED_OUT });
    }
    expect(world.writes).toEqual([]);
  });

  it("nobody but the account the worksheet belongs to", async () => {
    const sessionId = seedSession({ user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    for (const [name, call] of calls(sessionId)) {
      expect(await call(), name).toEqual({ ok: false, error: NOT_YOURS });
    }
    expect(saves).toEqual([]);
  });

  it("says the same thing for someone else's worksheet as for one that does not exist", async () => {
    const theirs = seedSession({ user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    const a = await scorePracticeAction({ sessionId: theirs, answers: [] });
    const b = await scorePracticeAction({ sessionId: randomUUID(), answers: [] });
    expect(a).toEqual(b);
  });

  it("not a class: a class has no one learner to observe", async () => {
    const sessionId = seedSession({ kind: "class" });
    for (const [name, call] of calls(sessionId)) {
      const res = await call();
      expect(res.ok, name).toBe(false);
      expect(!res.ok && res.error, name).toMatch(/one learner at a time.*print/i);
    }
    expect(saves).toEqual([]);
  });

  it("refuses a request that is not shaped like one, without saying why in schema-speak", async () => {
    const res = await scorePracticeAction({ sessionId: "not-a-uuid", answers: [] });
    expect(res).toEqual({ ok: false, error: "Something in that form isn't quite right. Check it and try again." });
    const long = await scorePracticeAction({
      sessionId: seedSession(),
      answers: [{ itemId: "q1", answer: "9".repeat(201) }],
    });
    expect(long.ok).toBe(false);
  });
});

describe("one answer, for the adult, during the sitting", () => {
  it("is given for a question answered out loud", async () => {
    const sessionId = seedSession();
    expect(await peekAnswerAction({ sessionId, itemId: "q2" })).toEqual({ ok: true, data: { answer: "frog" } });
  });

  // Otherwise the answer would be on the child's screen before they typed.
  it("is never given for a question the child types", async () => {
    const sessionId = seedSession();
    for (const itemId of ["q1", "q3"]) {
      const res = await peekAnswerAction({ sessionId, itemId });
      expect(res.ok, itemId).toBe(false);
      expect(JSON.stringify(res), itemId).not.toMatch(/19|376/);
      expect(!res.ok && res.error).toMatch(/go over it together at the end/);
    }
  });

  it("is refused for a question the worksheet does not have", async () => {
    const sessionId = seedSession();
    expect(await peekAnswerAction({ sessionId, itemId: "q9" })).toEqual({ ok: false, error: NOT_YOURS });
  });
});

describe("saving a reviewed sitting", () => {
  it("writes every question once, through the one capture path", async () => {
    const sessionId = seedSession();
    const res = await savePracticeAction({ sessionId, ...reviewed() });
    expect(res).toEqual({ ok: true, data: { saved: 3, attempt: 1, replayed: false } });
    expect(world.writes).toEqual(["rpc save_capture_rows"]);
    expect(saves[0].p_session_id).toBe(sessionId);
    expect(saves[0].p_capture_key).toBe(KEY);
    expect(rows().map((r) => r.item_id)).toEqual(["q1", "q2", "q3"]);
  });

  it("saves the adult's verdict as the score", async () => {
    await savePracticeAction({
      sessionId: seedSession(),
      ...reviewed({
        entries: [
          { itemId: "q1", typed: "19", verdict: "correct" },
          { itemId: "q2", verdict: "unsure" },
          { itemId: "q3", typed: "", verdict: "skipped" },
        ],
      }),
    });
    expect(rows().map((r) => [r.status, r.score, r.max_points])).toEqual([
      ["scored", 1, 1],
      ["pending_review", null, null],
      ["skipped", null, null],
    ]);
  });

  it("lets the adult overrule the machine", async () => {
    await savePracticeAction({
      sessionId: seedSession(),
      // Typed 367 for 376; the adult heard the right answer and marked it right.
      ...reviewed({ entries: [...reviewed().entries.slice(0, 2), { itemId: "q3", typed: "367", verdict: "correct" }] }),
    });
    expect(rows()[2]).toMatchObject({ item_id: "q3", status: "scored", score: 1, answer: "367" });
  });

  it("keeps the typed number, and nothing for a spoken answer", async () => {
    await savePracticeAction({ sessionId: seedSession(), ...reviewed() });
    expect(rows().map((r) => r.answer)).toEqual(["19", null, "367"]);
  });

  // Decided on the server, so it does not depend on the page behaving.
  it("stores no words a child typed, whatever the page sends", async () => {
    await savePracticeAction({
      sessionId: seedSession(),
      ...reviewed({
        entries: [
          { itemId: "q1", typed: "my name is Sam and I live at 12 Maple Street", verdict: "unsure" },
          { itemId: "q2", typed: "Sam said frog", verdict: "correct" },
          { itemId: "q3", typed: "416-555-0199", verdict: "wrong" },
        ],
      }),
    });
    expect(rows().map((r) => r.answer)).toEqual([null, null, null]);
    expect(JSON.stringify(saves)).not.toMatch(/Sam|Maple|416/);
  });

  it("records how they worked on every question and on the session", async () => {
    await savePracticeAction({ sessionId: seedSession(), ...reviewed({ mode: "prompted" }) });
    expect(rows().every((r) => r.mode_of_support === "prompted")).toBe(true);
    expect(rows().every((r) => r.exclude_from_adaptation === false)).toBe(true);
    expect(saves[0].p_mode).toBe("prompted");
  });

  it.each([
    ["a question is missing", reviewed().entries.slice(0, 2)],
    ["a question is there twice", [...reviewed().entries.slice(0, 2), reviewed().entries[0]]],
    ["a question is not on this worksheet", [...reviewed().entries.slice(0, 2), { itemId: "q9", verdict: "correct" as const }]],
  ])("saves nothing at all when %s", async (_label, entries) => {
    const res = await savePracticeAction({ sessionId: seedSession(), ...reviewed({ entries }) });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatch(/nothing was saved/);
    expect(saves).toEqual([]);
  });

  it("refuses a verdict or a way of working it does not know", async () => {
    const sessionId = seedSession();
    const bad = reviewed() as unknown as Parameters<typeof savePracticeAction>[0];
    expect((await savePracticeAction({ ...bad, sessionId, mode: "alone" as never })).ok).toBe(false);
    expect(
      (await savePracticeAction({ ...bad, sessionId, entries: [{ itemId: "q1", verdict: "perfect" as never }] })).ok,
    ).toBe(false);
    expect((await savePracticeAction({ ...bad, sessionId, captureKey: "again" })).ok).toBe(false);
    expect(saves).toEqual([]);
  });

  it("says plainly when the database would not take it", async () => {
    world.rpc.save_capture_rows = () => ({ data: null, error: { code: "57014", message: "canceling statement" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await savePracticeAction({ sessionId: seedSession(), ...reviewed() });
    expect(res).toEqual({
      ok: false,
      error: "We couldn't save those results. Nothing was recorded — please try again.",
    });
  });

  it("logs how often the adult overruled the machine — as counts, never what was typed", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const sessionId = seedSession();
    await savePracticeAction({
      sessionId,
      ...reviewed({
        entries: [
          { itemId: "q1", typed: "19", verdict: "correct" },
          { itemId: "q2", verdict: "correct" },
          { itemId: "q3", typed: "367", verdict: "correct" },
        ],
      }),
    });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0][0]).toBe(
      `[practice] saved session=${sessionId} items=3 typed=2 overruled=1 attempt=1`,
    );
  });

  it("does not count the same save twice", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    world.rpc.save_capture_rows = () => ({ data: { saved: 3, attempt: 1, replayed: true }, error: null });
    const res = await savePracticeAction({ sessionId: seedSession(), ...reviewed() });
    expect(res.ok && res.data.replayed).toBe(true);
    expect(info).not.toHaveBeenCalled();
  });
});

describe("loading a worksheet to practise", () => {
  const load = (id: string) => loadPracticeSession(fakeSupabase(world) as never, id);

  it("gives the page the learner, the questions and whether it was recorded before", async () => {
    const open = await load(seedSession({ accommodations: ["read_aloud"] }));
    expect(open).toMatchObject({ nickname: "Learner", isClass: false, closed: false, accommodations: ["read_aloud"] });
    const closed = await load(seedSession({}, { closed_at: new Date().toISOString() }));
    expect(closed?.closed).toBe(true);
  });

  it("finds nothing for another account's worksheet, or one with no questions", async () => {
    expect(await load(seedSession({ user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }))).toBeNull();
    expect(await load(seedSession({}, { worksheet: { ...WORKSHEET, questions: [] } }))).toBeNull();
    expect(await load(seedSession({}, { worksheet: null, answer_key: null }))).toBeNull();
    expect(await load(randomUUID())).toBeNull();
  });
});
