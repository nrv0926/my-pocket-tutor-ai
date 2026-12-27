import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld, fakeSupabase, seedChild, type FakeWorld } from "./helpers/fakeSupabase";

/**
 * lib/generation.ts is the one road every model call takes. What it
 * guarantees — quota first, nothing unparsed returned, every outcome logged
 * without a word of content — it guarantees for all four features at once,
 * so it is tested here once rather than four times by reading source.
 */

let world: FakeWorld;
const calls: string[] = [];
let reply: () => Promise<unknown>;

vi.mock("@/lib/supabaseServer", () => ({ getServerSupabase: () => fakeSupabase(world) }));
vi.mock("@/lib/aiService", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/aiService")>();
  return {
    ...real,
    generate: async (req: { parse?: (raw: unknown) => unknown }) => {
      calls.push("generate");
      const raw = await reply();
      return {
        result: req.parse ? req.parse(raw) : raw,
        usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheCreationTokens: 0 },
        model: "claude-test",
        attempts: 2,
      };
    },
  };
});

import { UserFacingError } from "@/lib/actionErrors";
import { AIOutputError, AIServiceError } from "@/lib/aiService";
import { generateForUser } from "@/lib/generation";
import { QuotaExceededError } from "@/lib/quota";

const prompt = { system: "SYSTEM TEXT", user: "the parent typed this about their child", version: "analysis@2026-12-27.1" };
const parse = (raw: unknown) => raw as { n: number };
const log = () => world.tables.ai_calls;
const failure = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);

beforeEach(() => {
  world = createWorld();
  calls.length = 0;
  reply = async () => ({ n: 1 });
  const rpc = world.rpc.consume_ai_quota;
  world.rpc.consume_ai_quota = (args) => {
    calls.push("quota");
    return rpc(args);
  };
});

describe("one road for every generation", () => {
  it("spends the daily allowance before the model is called", async () => {
    await generateForUser({ prompt, parse });
    expect(calls).toEqual(["quota", "generate"]);
  });

  it("does not call the model once the allowance is spent, and logs that it was refused", async () => {
    world.rpc.consume_ai_quota = () => ({ data: [{ allowed: false, used: 20 }], error: null });
    const err = await failure(generateForUser({ prompt, parse }));
    expect(err).toBeInstanceOf(QuotaExceededError);
    expect(err).toBeInstanceOf(UserFacingError);
    expect(calls).toEqual([]);
    expect(log()).toHaveLength(1);
    expect(log()[0]).toMatchObject({ status: "quota_exceeded", error_class: "QuotaExceededError" });
  });

  it("returns what the parser made of the reply, never the reply itself", async () => {
    reply = async () => ({ n: "7", extra: "dropped" });
    const { result } = await generateForUser({ prompt, parse: (raw) => ({ n: Number((raw as { n: string }).n) }) });
    expect(result).toEqual({ n: 7 });
  });

  it("logs a success with what it cost and how often the model was asked again", async () => {
    const child = seedChild(world);
    await generateForUser({ childId: String(child.id), prompt, parse });
    expect(log()[0]).toMatchObject({
      status: "ok",
      model: "claude-test",
      prompt_version: "analysis@2026-12-27.1",
      child_id: child.id,
      input_tokens: 100,
      output_tokens: 50,
      output_retries: 1,
    });
  });

  it("lets the content check change the value, and logs what it did as counts", async () => {
    const { result } = await generateForUser({
      prompt,
      parse,
      audit: (parsed) => ({ value: { n: parsed.n + 41 }, quality: { keysCorrected: 2, itemsDropped: 1 } }),
    });
    expect(result).toEqual({ n: 42 });
    expect(log()[0]).toMatchObject({ keys_corrected: 2, items_dropped: 1 });
  });

  it("never writes the prompt or the reply into the log", async () => {
    reply = async () => ({ n: 1, secret: "the child's worksheet answers" });
    await generateForUser({ prompt, parse });
    const written = JSON.stringify(log());
    expect(written).not.toContain("parent typed");
    expect(written).not.toContain("SYSTEM TEXT");
    expect(written).not.toContain("worksheet answers");
  });
});

describe("when the model call fails", () => {
  it("logs the failure by class name and gives the person a sentence, not a stack", async () => {
    reply = async () => {
      throw new AIServiceError("busy", "RateLimitError", prompt.version);
    };
    const err = await failure(generateForUser({ prompt, parse }));
    expect(err).toBeInstanceOf(UserFacingError);
    expect(err?.message).toMatch(/full right now/);
    expect(log()[0]).toMatchObject({ status: "error", error_class: "RateLimitError" });
    expect((err as Error & { cause?: unknown }).cause).toBeInstanceOf(AIServiceError);
  });

  it("does the same for a reply that could not be used", async () => {
    reply = async () => {
      throw new AIOutputError("wrong_shape", prompt.version);
    };
    const err = await failure(generateForUser({ prompt, parse }));
    expect(err?.message).toMatch(/came back incomplete/);
    expect(log()[0]).toMatchObject({ status: "error", error_class: "AIOutputError" });
  });

  it("passes on anything it has no sentence for, still logged", async () => {
    reply = async () => {
      throw new TypeError("boom");
    };
    const err = await failure(generateForUser({ prompt, parse }));
    expect(err).toBeInstanceOf(TypeError);
    expect(log()[0]).toMatchObject({ status: "error", error_class: "TypeError" });
  });
});

describe("a database that has not had migration 0012 yet", () => {
  it("still gets its log line, without the three new columns", async () => {
    world.fail["ai_calls.insert"] = (payload) =>
      payload && typeof payload === "object" && "keys_corrected" in payload
        ? { code: "PGRST204", message: "Could not find the 'keys_corrected' column of 'ai_calls' in the schema cache" }
        : undefined;
    await generateForUser({ prompt, parse });
    expect(log()).toHaveLength(1);
    expect(log()[0]).toMatchObject({ status: "ok", input_tokens: 100 });
    expect(log()[0]).not.toHaveProperty("keys_corrected");
  });

  it("never lets a logging failure fail the generation the person is waiting on", async () => {
    world.fail["ai_calls.insert"] = { code: "08006", message: "connection failure" };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = await generateForUser({ prompt, parse });
    quiet.mockRestore();
    expect(result).toEqual({ n: 1 });
  });
});
