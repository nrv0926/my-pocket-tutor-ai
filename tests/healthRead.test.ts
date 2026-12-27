import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld, fakeSupabase, type FakeWorld } from "./helpers/fakeSupabase";

let world: FakeWorld;

vi.mock("@/lib/supabaseServer", () => ({
  getServerSupabase: () => fakeSupabase(world),
  isSupabaseConfigured: () => true,
}));

import { readHealth } from "@/lib/health";

const call = (over: Record<string, unknown> = {}) => ({
  user_id: world.userId,
  status: "ok",
  error_class: null,
  latency_ms: 40_000,
  model: "claude-opus-4-7",
  input_tokens: 3000,
  output_tokens: 2400,
  cache_read_tokens: 0,
  created_at: new Date().toISOString(),
  output_retries: 0,
  keys_corrected: 0,
  items_dropped: 0,
  ...over,
});

beforeEach(() => {
  world = createWorld();
});

/**
 * The health panel is how the person running this finds out the checks are
 * firing. A prompt that starts producing wrong answer keys shows up here as
 * a number that climbs, instead of in an email from a teacher.
 */
describe("what the checks did, as the health panel reads it", () => {
  it("adds up corrections, removals and second asks across successful plans", async () => {
    world.tables.ai_calls.push(
      call({ keys_corrected: 2, items_dropped: 1, output_retries: 1 }),
      call({ keys_corrected: 1 }),
      call({ status: "error", error_class: "RateLimitError", keys_corrected: 99 }),
    );
    const health = await readHealth();
    expect(health?.checks).toEqual({ keysCorrected: 3, itemsDropped: 1, askedAgain: 1 });
    expect(health).toMatchObject({ total: 3, ok: 2, failed: 1 });
  });

  it("counts only the signed-in person's own calls", async () => {
    world.tables.ai_calls.push(call({ keys_corrected: 1 }), call({ user_id: "someone-else", keys_corrected: 50 }));
    const health = await readHealth();
    expect(health?.total).toBe(1);
    expect(health?.checks?.keysCorrected).toBe(1);
  });

  it("still reports on a database that has not had migration 0012, and says the checks were not measured", async () => {
    world.tables.ai_calls.push(call());
    world.fail["ai_calls.select"] = (payload) =>
      String((payload as { columns?: string } | null)?.columns).includes("keys_corrected")
        ? { code: "42703", message: "column ai_calls.keys_corrected does not exist" }
        : undefined;
    const health = await readHealth();
    expect(health).not.toBeNull();
    expect(health?.ok).toBe(1);
    expect(health?.checks).toBeNull();
  });

  it("ignores calls older than the window", async () => {
    world.tables.ai_calls.push(
      call(),
      call({ created_at: new Date(Date.now() - 30 * 86_400_000).toISOString(), keys_corrected: 7 }),
    );
    const health = await readHealth(7);
    expect(health?.total).toBe(1);
    expect(health?.checks?.keysCorrected).toBe(0);
  });
});
