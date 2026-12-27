import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { UserFacingError, asResult, describeError } from "@/lib/actionErrors";
import { isNotFoundSignal, isRedirectSignal } from "@/lib/actionResult";
import { NoGapsError } from "@/lib/planErrors";

/**
 * A production build of Next.js strips the message from anything a server
 * action throws. So an action's failure has to come back as a value, and
 * the only messages allowed to cross word for word are the ones written for
 * a person.
 */

const FALLBACK = "That didn't save. Try again.";

const signal = (digest: string) => Object.assign(new Error("signal"), { digest });

afterEach(() => vi.restoreAllMocks());

describe("describeError", () => {
  it("shows a message written for a person exactly as written", () => {
    expect(describeError(new UserFacingError("That file is 12.4 MB."), FALLBACK)).toBe("That file is 12.4 MB.");
    expect(describeError(new NoGapsError(), FALLBACK)).toMatch(/no session to plan from/);
  });

  it("shows our own validation message, but never zod's", () => {
    const schema = z
      .object({ text: z.string().min(5), age: z.number() })
      .refine((v) => v.text !== "hello", { message: "Tell us a little more so we can help." });

    const ours = schema.safeParse({ text: "hello", age: 7 });
    expect(describeError(!ours.success && ours.error, FALLBACK)).toBe("Tell us a little more so we can help.");

    const theirs = schema.safeParse({ text: "hi", age: "seven" });
    const said = describeError(!theirs.success && theirs.error, FALLBACK);
    expect(said).not.toMatch(/String must contain|Expected number/);
    expect(said).toMatch(/isn't quite right/);
  });

  it("replaces everything else with the fallback", () => {
    const leaky = new Error('duplicate key value violates unique constraint "users_email_key"');
    expect(describeError(leaky, FALLBACK)).toBe(FALLBACK);
    expect(describeError("a string", FALLBACK)).toBe(FALLBACK);
    expect(describeError(undefined, FALLBACK)).toBe(FALLBACK);
  });
});

describe("asResult", () => {
  it("returns what the action returned", async () => {
    expect(await asResult("t", FALLBACK, async () => ({ id: "abc" }))).toEqual({ ok: true, data: { id: "abc" } });
  });

  it("returns a person's message as a value instead of throwing it", async () => {
    const out = await asResult("t", FALLBACK, async () => {
      throw new UserFacingError("You've used today's analyses (20/20).");
    });
    expect(out).toEqual({ ok: false, error: "You've used today's analyses (20/20)." });
  });

  it("rethrows redirect() and notFound(), which work by throwing", async () => {
    const redirect = signal("NEXT_REDIRECT;replace;/results/1;307;");
    const missing = signal("NEXT_NOT_FOUND");
    await expect(asResult("t", FALLBACK, async () => { throw redirect; })).rejects.toBe(redirect);
    await expect(asResult("t", FALLBACK, async () => { throw missing; })).rejects.toBe(missing);
  });

  it("logs an unexpected failure by class name only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await asResult("saveThing", FALLBACK, async () => {
      throw new RangeError("Jordan wrote: my teacher is Mrs Example");
    });
    expect(out).toEqual({ ok: false, error: FALLBACK });
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0].join(" ");
    expect(line).toContain("saveThing");
    expect(line).toContain("RangeError");
    expect(line).not.toMatch(/Jordan|Example/);
  });

  it("does not log the failures a person caused and can fix", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await asResult("t", FALLBACK, async () => { throw new UserFacingError("Too big."); });
    await asResult("t", FALLBACK, async () => z.string().parse(7));
    expect(log).not.toHaveBeenCalled();
  });
});

describe("the signals Next throws", () => {
  it("are told apart from real errors by their digest", () => {
    expect(isRedirectSignal(signal("NEXT_REDIRECT;push;/x;307;"))).toBe(true);
    expect(isNotFoundSignal(signal("NEXT_NOT_FOUND"))).toBe(true);
    for (const not of [new Error("NEXT_REDIRECT in the message only"), null, "NEXT_REDIRECT", { digest: 7 }]) {
      expect(isRedirectSignal(not)).toBe(false);
      expect(isNotFoundSignal(not)).toBe(false);
    }
  });
});
