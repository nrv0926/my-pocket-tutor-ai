import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * lib/aiService.ts is the one door to the model, and until now nothing
 * tested it: every other suite runs against the stub. These drive the real
 * code with a fake SDK transport, so the retry, the budget and the error
 * mapping are exercised without spending a token.
 */

const sdk = vi.hoisted(() => ({ stream: vi.fn() }));

vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic {
    messages = { stream: (...args: unknown[]) => sdk.stream(...args) };
  }
  return { ...real, default: FakeAnthropic };
});

import { APIConnectionError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import { AIOutputError, AIServiceError, extractJson, generate } from "@/lib/aiService";
import { explainAIFailure } from "@/lib/aiFailure";
import { UserFacingError } from "@/lib/actionErrors";
import { OutputShapeError } from "@/lib/outputParse";

const VERSION = "analysis@2026-01-01.1";

function reply(text: string, over: { stop?: string; input?: number; output?: number } = {}) {
  return {
    finalMessage: async () => ({
      content: [{ type: "text", text }],
      stop_reason: over.stop ?? "end_turn",
      usage: { input_tokens: over.input ?? 100, output_tokens: over.output ?? 50 },
    }),
  };
}

const failing = (err: unknown) => ({
  finalMessage: async () => {
    throw err;
  },
});

const apiError = (status: number) =>
  APIError.generate(status, { type: "error", error: { type: "x", message: "secret-detail" } }, "secret-detail", new Headers());

const needsOk = (raw: unknown) => {
  if (typeof raw !== "object" || raw === null || !("ok" in raw)) {
    throw new OutputShapeError(["ok is missing"]);
  }
  return raw as { ok: boolean };
};

const ask = (over: Partial<Parameters<typeof generate>[0]> = {}) =>
  generate({ system: "SYS", user: "USER", promptVersion: VERSION, parse: needsOk, ...over });

const caught = async (p: Promise<unknown>) => p.then(
  () => {
    throw new Error("expected a rejection");
  },
  (e: unknown) => e,
);

beforeEach(() => {
  sdk.stream.mockReset();
  process.env.ANTHROPIC_API_KEY = "test-key";
  delete process.env.AI_BUDGET_SECONDS;
  delete process.env.ANTHROPIC_MODEL;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  vi.restoreAllMocks();
});

describe("without an API key", () => {
  it("returns the stub through the caller's parser, and calls nothing", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const seen: unknown[] = [];
    const out = await generate({
      system: "s",
      user: "u",
      promptVersion: VERSION,
      parse: (raw) => {
        seen.push(raw);
        return "parsed";
      },
    });
    expect(out).toMatchObject({ result: "parsed", usage: null, attempts: 0 });
    expect(seen).toHaveLength(1);
    expect(sdk.stream).not.toHaveBeenCalled();
  });
});

describe("a good reply", () => {
  it("is parsed and returned with what it cost", async () => {
    sdk.stream.mockReturnValueOnce(reply('{"ok":true}', { input: 1200, output: 340 }));
    const out = await ask();
    expect(out.result).toEqual({ ok: true });
    expect(out.attempts).toBe(1);
    expect(out.usage).toEqual({ inputTokens: 1200, outputTokens: 340, cacheReadTokens: 0, cacheCreationTokens: 0 });
    expect(out.model).toBe("claude-opus-4-7");
  });

  it("sends the prompt as given, and no sampling parameters", async () => {
    sdk.stream.mockReturnValueOnce(reply('{"ok":true}'));
    process.env.ANTHROPIC_MODEL = "claude-sonnet-5-6";
    await ask({ maxTokens: 1000 });
    const [body, options] = sdk.stream.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(body).toMatchObject({
      model: "claude-sonnet-5-6",
      max_tokens: 1000,
      system: "SYS",
      messages: [{ role: "user", content: "USER" }],
    });
    for (const banned of ["temperature", "top_p", "top_k"]) expect(body).not.toHaveProperty(banned);
    // Stoppable from our side, and one transport retry rather than the SDK's
    // default two, so the wall-clock budget means what it says.
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.maxRetries).toBe(1);
  });

  it("puts an attached file before the text that refers to it", async () => {
    sdk.stream.mockReturnValue(reply('{"ok":true}'));
    await ask({ attachment: { kind: "pdf", mediaType: "application/pdf", data: "AAAA" } });
    await ask({ attachment: { kind: "image", mediaType: "image/jpeg", data: "BBBB" } });
    const content = (i: number) =>
      (sdk.stream.mock.calls[i][0] as { messages: { content: { type: string }[] }[] }).messages[0].content;
    expect(content(0).map((b) => b.type)).toEqual(["document", "text"]);
    expect(content(1).map((b) => b.type)).toEqual(["image", "text"]);
  });
});

describe("a reply that cannot be used", () => {
  it("is asked for once more, and both attempts are counted in the bill", async () => {
    sdk.stream
      .mockReturnValueOnce(reply("Sorry, here you go:", { input: 100, output: 10 }))
      .mockReturnValueOnce(reply('{"ok":true}', { input: 100, output: 60 }));
    const out = await ask();
    expect(out.attempts).toBe(2);
    expect(out.usage).toMatchObject({ inputTokens: 200, outputTokens: 70 });
  });

  it("retries a wrong shape too, then gives up with the reason attached", async () => {
    sdk.stream.mockReturnValue(reply('{"nope":1}'));
    const err = (await caught(ask())) as AIOutputError;
    expect(err).toBeInstanceOf(AIOutputError);
    expect(err.reason).toBe("wrong_shape");
    expect(err.cause).toBeInstanceOf(OutputShapeError);
    expect(sdk.stream).toHaveBeenCalledTimes(2);
  });

  it("retries an empty reply", async () => {
    sdk.stream.mockReturnValueOnce(reply("   ")).mockReturnValueOnce(reply('{"ok":true}'));
    expect((await ask()).attempts).toBe(2);
  });

  it("does not retry a reply cut off at the token limit — it would be cut off again", async () => {
    sdk.stream.mockReturnValue(reply('{"ok":tr', { stop: "max_tokens" }));
    const err = (await caught(ask())) as AIOutputError;
    expect(err.reason).toBe("truncated");
    expect(sdk.stream).toHaveBeenCalledTimes(1);
  });

  it("does not retry a refusal", async () => {
    sdk.stream.mockReturnValue(reply("I can't help with that.", { stop: "refusal" }));
    expect(((await caught(ask())) as AIOutputError).reason).toBe("refused");
    expect(sdk.stream).toHaveBeenCalledTimes(1);
  });

  it("does not start a second attempt it has no time to finish", async () => {
    process.env.AI_BUDGET_SECONDS = "60";
    sdk.stream.mockReturnValue(reply("not json"));
    expect(((await caught(ask())) as AIOutputError).reason).toBe("not_json");
    expect(sdk.stream).toHaveBeenCalledTimes(1);
  });

  it("never quotes the reply in the error — that is how a child's details reach a log", async () => {
    sdk.stream.mockReturnValue(reply("Jordan Example, Room 12, struggles with reading"));
    const err = (await caught(ask())) as Error;
    expect(err.message).not.toMatch(/Jordan|Room 12|struggles/);
    expect(err.message).toContain(VERSION);
  });
});

describe("a call that fails", () => {
  const cases: [string, unknown, string, string][] = [
    ["rate limited", apiError(429), "busy", "RateLimitError"],
    ["overloaded", apiError(529), "busy", "OverloadedError"],
    ["bad key", apiError(401), "misconfigured", "AuthenticationError"],
    ["unknown model", apiError(404), "misconfigured", "NotFoundError"],
    ["bad request", apiError(400), "rejected", "BadRequestError"],
    ["too large", apiError(413), "rejected", "APIError"],
    ["server error", apiError(500), "unavailable", "InternalServerError"],
    ["no connection", new APIConnectionError({ message: "down" }), "unavailable", "APIConnectionError"],
    ["out of time", new APIUserAbortError(), "timeout", "APIUserAbortError"],
  ];

  it.each(cases)("%s is named for the log and sorted for the person", async (_label, thrown, kind, name) => {
    sdk.stream.mockReturnValue(failing(thrown));
    const err = (await caught(ask())) as AIServiceError;
    expect(err).toBeInstanceOf(AIServiceError);
    expect(err.kind).toBe(kind);
    expect(err.name).toBe(name);
    expect(err.message).not.toContain("secret-detail");
    // A failed call is not a bad reply: it is not asked again here. The SDK
    // has already retried the transport once.
    expect(sdk.stream).toHaveBeenCalledTimes(1);
  });

  it("lets anything that is not the API's doing through untouched", async () => {
    const bug = new TypeError("undefined is not a function");
    sdk.stream.mockReturnValue(failing(bug));
    expect(await caught(ask())).toBe(bug);
  });
});

describe("extractJson", () => {
  const read = (text: string) => extractJson(text, VERSION);

  it("reads a bare object", () => {
    expect(read(' {"a":1} ')).toEqual({ a: 1 });
  });

  it("reads through a markdown fence, with or without a language", () => {
    expect(read('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(read('```\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("reads past a sentence before or after the object", () => {
    expect(read('Here is the plan:\n{"a":{"b":"}"}}\nHope that helps!')).toEqual({ a: { b: "}" } });
  });

  it("says empty for nothing and not_json for prose", () => {
    expect(() => read("  ")).toThrowError(/empty/);
    expect(() => read("I think the answer is 12.")).toThrowError(/not_json/);
    expect(() => read('{"a": }')).toThrowError(/not_json/);
  });
});

describe("what the person is told", () => {
  it("has a sentence for every way a generation fails", () => {
    const kinds = ["busy", "timeout", "misconfigured", "rejected", "unavailable"] as const;
    const reasons = ["empty", "truncated", "refused", "not_json", "wrong_shape"] as const;
    const said = [
      ...kinds.map((k) => explainAIFailure(new AIServiceError(k, "X", VERSION))),
      ...reasons.map((r) => explainAIFailure(new AIOutputError(r, VERSION))),
    ];
    for (const s of said) {
      expect(s).toBeInstanceOf(UserFacingError);
      expect(s!.message.length).toBeGreaterThan(40);
      // Plain words: no status codes, class names or prompt versions.
      expect(s!.message).not.toMatch(/\b\d{3}\b|Error|prompt|JSON|analysis@/);
    }
  });

  it("keeps the real error attached for whoever reads the log", () => {
    const real = new AIServiceError("busy", "RateLimitError", VERSION);
    expect(explainAIFailure(real)!.cause).toBe(real);
  });

  it("tells a cut-off plan apart from a merely broken one", () => {
    const cut = explainAIFailure(new AIOutputError("truncated", VERSION))!.message;
    const broken = explainAIFailure(new AIOutputError("not_json", VERSION))!.message;
    expect(cut).toMatch(/cut off/);
    expect(cut).not.toBe(broken);
  });

  it("has nothing to say about errors that are not the AI's", () => {
    expect(explainAIFailure(new Error("database is down"))).toBeNull();
    expect(explainAIFailure(undefined)).toBeNull();
  });
});
