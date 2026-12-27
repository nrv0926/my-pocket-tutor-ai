import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createWorld, fakeSupabase, seedChild, type FakeWorld } from "./helpers/fakeSupabase";

/**
 * The two smaller generators, as the actions run them: the four-week plan
 * and the plain-English note on /curriculum. Both used to store whatever
 * came back from the model without looking at it.
 */

let world: FakeWorld;
let modelCalls = 0;
let reply: (() => unknown) | null = null;

vi.mock("@/lib/supabaseServer", () => ({ getServerSupabase: () => fakeSupabase(world) }));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => ({ value: "parent" }), set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    const err = new Error(`NEXT_REDIRECT;${url}`);
    (err as Error & { digest: string }).digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  },
}));
vi.mock("@/lib/aiService", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/aiService")>();
  return {
    ...real,
    generate: async (req: Parameters<typeof real.generate>[0]) => {
      modelCalls += 1;
      if (!reply) return real.generate(req);
      try {
        return { result: req.parse!(reply()), usage: null, model: "claude-test", attempts: 1 };
      } catch {
        throw new real.AIOutputError("wrong_shape", req.promptVersion);
      }
    },
  };
});

import { explainExpectationAction } from "@/lib/actions/explain";
import { createWeeklyPlanAction, togglePlanSessionAction } from "@/lib/actions/plans";

const plans = () => world.tables.learning_plans;
const notes = () => world.tables.expectation_notes;

function childWithGaps(gaps: string[] = ["cvc-words", "initial-blends"]) {
  const child = seedChild(world);
  world.tables.learning_sessions.push({
    id: randomUUID(),
    child_id: child.id,
    top_skill_gaps: gaps,
    created_at: new Date().toISOString(),
  });
  return String(child.id);
}

/** A redirecting action resolves in a test by throwing Next's signal. */
const settle = (p: Promise<unknown>) => p.then((v) => v, (e: Error) => e.message);

beforeEach(() => {
  world = createWorld();
  modelCalls = 0;
  reply = null;
  delete process.env.ANTHROPIC_API_KEY;
});

describe("building a four-week plan", () => {
  it("saves four weeks of five sessions and opens the plan", async () => {
    const childId = childWithGaps();
    expect(await settle(createWeeklyPlanAction({ childId }))).toBe(`NEXT_REDIRECT;/plan/${childId}`);
    expect(plans()).toHaveLength(1);
    const plan = plans()[0].plan as { weeks: { week: number; sessions: unknown[] }[] };
    expect(plan.weeks.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    expect(plan.weeks.every((w) => w.sessions.length === 5)).toBe(true);
    expect(plans()[0].source_gaps).toEqual(["cvc-words", "initial-blends"]);
  });

  it("stores nothing when the reply is not a plan, and says so", async () => {
    const childId = childWithGaps();
    reply = () => ({ note: "Sorry, here is some advice instead." });
    const res = await settle(createWeeklyPlanAction({ childId }));
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/came back incomplete/) });
    expect(plans()).toHaveLength(0);
  });

  it("will not invent a month for a child with no session to plan from", async () => {
    const childId = String(seedChild(world).id);
    const res = await settle(createWeeklyPlanAction({ childId }));
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/no session to plan from/) });
    expect(modelCalls).toBe(0);
    expect(world.writes).not.toContain("rpc consume_ai_quota");
  });

  it("refuses a child that belongs to someone else", async () => {
    const theirs = seedChild(world, { user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    const res = await settle(createWeeklyPlanAction({ childId: String(theirs.id) }));
    expect(res).toMatchObject({ ok: false });
    expect(modelCalls).toBe(0);
  });
});

describe("ticking a session off", () => {
  it("toggles, and hands back the list the page should now show", async () => {
    const childId = childWithGaps();
    plans().push({ id: randomUUID(), child_id: childId, completed: ["1:Mon"], created_at: new Date().toISOString() });
    expect(await togglePlanSessionAction({ childId, key: "1:Tue" })).toEqual({ ok: true, data: ["1:Mon", "1:Tue"] });
    expect(await togglePlanSessionAction({ childId, key: "1:Mon" })).toEqual({ ok: true, data: ["1:Tue"] });
    expect(plans()[0].completed).toEqual(["1:Tue"]);
  });

  it("refuses a key that is not a week and a weekday", async () => {
    const childId = childWithGaps();
    plans().push({ id: randomUUID(), child_id: childId, completed: [], created_at: new Date().toISOString() });
    for (const key of ["5:Mon", "1:Sat", "1:Mon; drop table", ""]) {
      expect((await togglePlanSessionAction({ childId, key })).ok).toBe(false);
    }
    expect(plans()[0].completed).toEqual([]);
  });
});

describe("explaining an expectation in plain English", () => {
  const ask = () => explainExpectationAction({ subject: "language", grade: "3", code: "B2.1" });

  it("writes the note once, keeps it, and returns it", async () => {
    const res = await ask();
    expect(res.ok).toBe(true);
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({ subject: "language", grade: "3", code: "B2.1", created_by: world.userId });
    if (res.ok) expect(notes()[0].plain).toBe(res.data.plain);
  });

  it("returns the saved note the second time without calling the model or spending anything", async () => {
    await ask();
    const spent = world.writes.filter((w) => w === "rpc consume_ai_quota").length;
    const again = await ask();
    expect(again.ok).toBe(true);
    expect(modelCalls).toBe(1);
    expect(world.writes.filter((w) => w === "rpc consume_ai_quota")).toHaveLength(spent);
    expect(notes()).toHaveLength(1);
  });

  it("only lets a signed-in person generate one — the page is public and a crawler must not run up a bill", async () => {
    world.signedOut = true;
    const res = await ask();
    expect(res).toEqual({ ok: false, error: "Sign in to add an explanation." });
    expect(modelCalls).toBe(0);
    expect(notes()).toHaveLength(0);
  });

  it("refuses a code Ontario does not have at that grade, before anything is spent", async () => {
    const res = await explainExpectationAction({ subject: "language", grade: "3", code: "Z9.9" });
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/Z9\.9 is not an expectation/) });
    expect(modelCalls).toBe(0);
    expect(world.writes).not.toContain("rpc consume_ai_quota");
  });

  it("does not publish a note with a part missing", async () => {
    reply = () => ({ plain: "They learn to blend sounds.", example: "", tryAtHome: "Try it." });
    const res = await ask();
    expect(res.ok).toBe(false);
    expect(notes()).toHaveLength(0);
  });

  it("stops at the daily limit like every other generation", async () => {
    world.rpc.consume_ai_quota = () => ({ data: [{ allowed: false, used: 20 }], error: null });
    const res = await ask();
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/used today's analyses/) });
    expect(modelCalls).toBe(0);
  });
});
