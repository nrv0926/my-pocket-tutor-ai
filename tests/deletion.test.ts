import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createWorld, fakeSupabase, putObject, seedChild, type FakeWorld, type Row } from "./helpers/fakeSupabase";

/**
 * The four deletions the privacy page promises, and editing a profile.
 *
 * Each case asks the same three questions: is the thing gone, is everything
 * under it gone, and is everything that belongs to someone else — or to a
 * sibling — still there. The database half of this is proven against real
 * Postgres in supabase/tests/deletion.sql; this is the half that lives in
 * the server actions.
 */

let world: FakeWorld;
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

vi.mock("@/lib/supabaseServer", () => ({
  getServerSupabase: () => fakeSupabase(world),
  getCurrentUser: async () => (world.userId ? { id: world.userId } : null),
  ensureUserRow: async () => {
    if (world.userId && !world.tables.users.some((u) => u.id === world.userId)) {
      world.tables.users.push({ id: world.userId, email: world.email });
    }
  },
}));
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

import { NOT_YOURS } from "@/lib/actionErrors";
import { deleteAccount, deleteAccountAction } from "@/lib/actions/account";
import {
  createChildAction,
  deleteChild,
  deleteChildAction,
  updateChildAction,
} from "@/lib/actions/children";
import { deleteWeeklyPlan, deleteWeeklyPlanAction } from "@/lib/actions/plans";
import { deleteSession, deleteSessionAction } from "@/lib/actions/deleteSession";
import type { ChildInput } from "@/types/child";

const redirectOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: Error) => (e.message.startsWith("NEXT_REDIRECT;") ? e.message.slice("NEXT_REDIRECT;".length) : `THREW ${e.message}`),
  );

const count = (table: string, where: (r: Row) => boolean = () => true) =>
  world.tables[table].filter(where).length;
const bucket = () => world.buckets["child-uploads"];

/** One child with one of everything hanging off it. */
function family(childOver: Row = {}) {
  const child = seedChild(world, childOver);
  const session: Row = { id: randomUUID(), child_id: child.id, upload_id: null, created_at: "2026-12-01T00:00:00Z" };
  world.tables.learning_sessions.push(session);
  world.tables.learning_plans.push({ id: randomUUID(), child_id: child.id, plan: { weeks: [] } });
  world.tables.progress_records.push({ id: randomUUID(), child_id: child.id, session_id: session.id });
  world.tables.item_observations.push({ id: randomUUID(), child_id: child.id, session_id: session.id });
  world.tables.ai_calls.push({ id: randomUUID(), user_id: child.user_id, child_id: child.id });
  return { child, session };
}

const profile = (over: Partial<ChildInput> = {}): ChildInput => ({
  kind: "student",
  nickname: "Learner",
  age: 8,
  grade: "3",
  location: "ON-CA",
  curriculum: "ontario",
  learningNeeds: [],
  accommodations: [],
  mainConcern: null,
  strengths: null,
  weaknesses: null,
  parentGoal: null,
  ...over,
});

beforeEach(() => {
  world = createWorld();
});

describe("editing a profile", () => {
  it("moves a child up a grade and keeps everything else they have", async () => {
    const { child } = family();
    const res = await updateChildAction({ childId: String(child.id), ...profile({ grade: "4", age: 9 }) });
    expect(res).toEqual({ ok: true, data: { id: child.id } });
    expect(world.tables.children[0]).toMatchObject({ grade: "4", age: 9 });
    expect(count("learning_sessions")).toBe(1);
  });

  it("cannot turn one learner into a class, whatever the form sends", async () => {
    const { child } = family();
    await updateChildAction({ childId: String(child.id), ...profile({ kind: "class" }) });
    expect(world.tables.children[0].kind).toBe("student");
  });

  it("refuses a profile that is not theirs and changes nothing", async () => {
    const { child } = family({ user_id: OTHER, nickname: "Theirs" });
    const res = await updateChildAction({ childId: String(child.id), ...profile({ nickname: "Mine now" }) });
    expect(res).toEqual({ ok: false, error: NOT_YOURS });
    expect(world.tables.children[0].nickname).toBe("Theirs");
  });

  it("says why when a box is too long, in our words rather than the validator's", async () => {
    const { child } = family();
    const res = await updateChildAction({
      childId: String(child.id),
      ...profile({ strengths: "x".repeat(1001) }),
    });
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/under 1,000 characters/) });
  });

  it("holds a new profile to the same limits", async () => {
    world.tables.users.push({ id: world.userId, email: world.email });
    expect((await createChildAction(profile({ parentGoal: "y".repeat(1000) }))).ok).toBe(true);
    expect((await createChildAction(profile({ parentGoal: "y".repeat(1001) }))).ok).toBe(false);
    expect((await createChildAction(profile({ nickname: "   " }))).ok).toBe(false);
    expect(count("children")).toBe(1);
  });
});

describe("deleting a profile", () => {
  it("removes the child and everything saved for them", async () => {
    const { child } = family();
    expect(await redirectOf(deleteChild({ childId: String(child.id) }))).toBe("/dashboard");
    for (const table of ["children", "learning_sessions", "learning_plans", "progress_records", "item_observations", "uploads"]) {
      expect(count(table), table).toBe(0);
    }
  });

  it("leaves a sibling, and another family, exactly as they were", async () => {
    const { child } = family({ nickname: "Going" });
    family({ nickname: "Staying" });
    family({ user_id: OTHER, nickname: "Someone else's" });
    await redirectOf(deleteChild({ childId: String(child.id) }));
    expect(world.tables.children.map((c) => c.nickname).sort()).toEqual(["Someone else's", "Staying"]);
    expect(count("learning_sessions")).toBe(2);
    expect(count("progress_records")).toBe(2);
  });

  it("keeps the usage log, with the child's id removed from it", async () => {
    const { child } = family();
    await redirectOf(deleteChild({ childId: String(child.id) }));
    expect(world.tables.ai_calls).toHaveLength(1);
    expect(world.tables.ai_calls[0].child_id).toBeNull();
  });

  it("cannot delete a profile that belongs to someone else", async () => {
    const { child } = family({ user_id: OTHER });
    expect(await deleteChildAction({ childId: String(child.id) })).toEqual({ ok: false, error: NOT_YOURS });
    expect(count("children")).toBe(1);
    expect(count("learning_sessions")).toBe(1);
  });

  it("removes a stored file that had not been cleared yet, before the rows that point to it", async () => {
    const { child } = family();
    const path = `${world.userId}/${randomUUID()}-upload.jpg`;
    putObject(world, path, Buffer.from("x"));
    world.tables.uploads.push({ id: randomUUID(), child_id: child.id, storage_path: path, deleted_after_processing: false });
    await redirectOf(deleteChild({ childId: String(child.id) }));
    expect(bucket().has(path)).toBe(false);
  });

  it("deletes nothing if that file cannot be removed — the row is how it would be found again", async () => {
    const { child } = family();
    const path = `${world.userId}/${randomUUID()}-upload.jpg`;
    putObject(world, path, Buffer.from("x"));
    world.tables.uploads.push({ id: randomUUID(), child_id: child.id, storage_path: path, deleted_after_processing: false });
    world.fail["storage.remove"] = { code: "500", message: "storage unavailable" };
    const res = await deleteChildAction({ childId: String(child.id) });
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/nothing was deleted/) });
    expect(count("children")).toBe(1);
    expect(count("uploads")).toBe(1);
  });
});

describe("deleting a saved plan", () => {
  it("removes the plan and what was recorded about it, and nothing else of the child's", async () => {
    const { child, session } = family();
    const kept: Row = { id: randomUUID(), child_id: child.id, upload_id: null };
    world.tables.learning_sessions.push(kept);
    world.tables.progress_records.push({ id: randomUUID(), child_id: child.id, session_id: kept.id });

    expect(await redirectOf(deleteSession({ sessionId: String(session.id) }))).toBe("/dashboard");

    expect(world.tables.learning_sessions.map((s) => s.id)).toEqual([kept.id]);
    expect(count("item_observations")).toBe(0);
    // Not left behind with a blank session_id, steering the next plan from
    // a session nobody can see.
    expect(world.tables.progress_records.map((p) => p.session_id)).toEqual([kept.id]);
    expect(count("children")).toBe(1);
    expect(count("learning_plans")).toBe(1);
  });

  it("removes the record of the file it was made from", async () => {
    const { child, session } = family();
    const uploadId = randomUUID();
    world.tables.uploads.push({ id: uploadId, child_id: child.id, storage_path: `${world.userId}/${uploadId}-upload.pdf`, deleted_after_processing: true });
    session.upload_id = uploadId;
    await redirectOf(deleteSession({ sessionId: String(session.id) }));
    expect(count("uploads")).toBe(0);
  });

  it("cannot delete someone else's plan", async () => {
    const { session } = family({ user_id: OTHER });
    expect(await deleteSessionAction({ sessionId: String(session.id) })).toEqual({ ok: false, error: NOT_YOURS });
    expect(count("learning_sessions")).toBe(1);
    expect(count("progress_records")).toBe(1);
  });

  it("removes nothing if the feedback cannot be removed", async () => {
    const { session } = family();
    world.fail["progress_records.delete"] = { code: "57014", message: "timeout" };
    expect((await deleteSessionAction({ sessionId: String(session.id) })).ok).toBe(false);
    expect(count("learning_sessions")).toBe(1);
  });
});

describe("deleting a four-week plan", () => {
  it("removes that plan and returns to the plan page, where a new one can be built", async () => {
    const { child } = family();
    const planId = String(world.tables.learning_plans[0].id);
    expect(await redirectOf(deleteWeeklyPlan({ planId }))).toBe(`/plan/${child.id}`);
    expect(count("learning_plans")).toBe(0);
    expect(count("learning_sessions")).toBe(1);
  });

  it("cannot delete someone else's", async () => {
    family({ user_id: OTHER });
    const planId = String(world.tables.learning_plans[0].id);
    expect(await deleteWeeklyPlanAction({ planId })).toEqual({ ok: false, error: NOT_YOURS });
    expect(count("learning_plans")).toBe(1);
  });
});

describe("deleting the account", () => {
  const mine = (r: Row) => r.user_id === world.userId;

  it("needs the word typed, and does nothing without it", async () => {
    family();
    for (const confirm of ["", "delete it", "yes"]) {
      expect((await deleteAccountAction({ confirm })).ok).toBe(false);
    }
    expect(count("children")).toBe(1);
    expect(world.signedOut).toBe(false);
  });

  it("removes every row and every stored file, then signs out", async () => {
    family({ nickname: "One" });
    family({ nickname: "Two" });
    world.tables.ai_call_quota.push({ user_id: world.userId, day: "2026-12-27", count: 3 });
    putObject(world, `${world.userId}/${randomUUID()}-upload.jpg`, Buffer.from("x"));
    // Files were once stored a level down, by child.
    putObject(world, `${world.userId}/old-child-folder/${randomUUID()}-scan.pdf`, Buffer.from("x"));

    const to = await redirectOf(deleteAccount({ confirm: " delete " }));

    expect(to).toBe("/goodbye?email=kept");
    expect(count("users")).toBe(0);
    for (const table of ["children", "learning_sessions", "learning_plans", "progress_records", "item_observations", "uploads", "ai_calls", "ai_call_quota"]) {
      expect(count(table), table).toBe(0);
    }
    expect(bucket().size).toBe(0);
    expect(world.signedOut).toBe(true);
  });

  it("touches nothing that belongs to anyone else", async () => {
    family();
    family({ user_id: OTHER });
    putObject(world, `${OTHER}/${randomUUID()}-upload.jpg`, Buffer.from("theirs"));
    await redirectOf(deleteAccount({ confirm: "DELETE" }));
    expect(world.tables.users.map((u) => u.id)).toEqual([OTHER]);
    expect(count("children")).toBe(1);
    expect(count("learning_sessions")).toBe(1);
    expect(count("ai_calls")).toBe(1);
    expect(bucket().size).toBe(1);
  });

  it("removes the files first, and stops if it cannot — the rows are how they would be found", async () => {
    family();
    putObject(world, `${world.userId}/${randomUUID()}-upload.jpg`, Buffer.from("x"));
    world.fail["storage.remove"] = { code: "500", message: "storage unavailable" };
    const res = await deleteAccountAction({ confirm: "DELETE" });
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/nothing was removed/) });
    expect(count("children", mine)).toBe(1);
    expect(world.signedOut).toBe(false);
  });

  it("says so, and keeps the person signed in, when the database has not been updated to allow it", async () => {
    family();
    world.noDeletePolicy = ["users"];
    const res = await deleteAccountAction({ confirm: "DELETE" });
    expect(res.ok).toBe(false);
    expect(count("users")).toBe(1);
    expect(count("children")).toBe(1);
    expect(world.signedOut).toBe(false);
  });

  it("says the sign-in email is gone only when it really is", async () => {
    family();
    world.rpc.delete_auth_identity = () => ({ data: null, error: null });
    expect(await redirectOf(deleteAccount({ confirm: "DELETE" }))).toBe("/goodbye");
    expect(world.writes).toContain("rpc delete_auth_identity");
  });

  it("asks for the identity to be removed only after the data is gone", async () => {
    family();
    world.rpc.delete_auth_identity = () => ({ data: null, error: null });
    await redirectOf(deleteAccount({ confirm: "DELETE" }));
    expect(world.writes.indexOf("delete users")).toBeLessThan(world.writes.indexOf("rpc delete_auth_identity"));
  });

  it("finishes cleanly for someone who signed in and never created anything", async () => {
    expect(await redirectOf(deleteAccount({ confirm: "DELETE" }))).toBe("/goodbye?email=kept");
    expect(world.signedOut).toBe(true);
  });

  it("refuses a signed-out caller", async () => {
    family();
    world.signedOut = true;
    expect((await deleteAccountAction({ confirm: "DELETE" })).ok).toBe(false);
    expect(count("children")).toBe(1);
  });
});
