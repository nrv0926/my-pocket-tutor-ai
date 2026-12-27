import { ZodError } from "zod";
import { isNotFoundSignal, isRedirectSignal, type ActionResult } from "@/lib/actionResult";

/**
 * An error whose message was written for the person using the app.
 *
 * Only these reach the screen word for word. Anything else — a database
 * message, an SDK error, a bug — is replaced by the caller's fallback,
 * because those were written for a developer and can carry details that are
 * nobody else's business.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

export const SIGNED_OUT = "You've been signed out. Sign in again and it will pick up where you left off.";
export const NOT_YOURS = "We couldn't find that. It may have been deleted, or it belongs to another account.";
const BAD_INPUT = "Something in that form isn't quite right. Check it and try again.";

/**
 * The sentence to show for a failure.
 *
 * A zod refinement carries a message we wrote ("Tell us a little more so we
 * can help."), so that is shown. Zod's own messages describe a schema, not a
 * form, so those are not.
 */
export function describeError(err: unknown, fallback: string): string {
  if (err instanceof UserFacingError) return err.message;
  if (err instanceof ZodError) {
    const ours = err.issues.find((i) => i.code === "custom" && i.message.trim().length > 0);
    return ours ? ours.message : BAD_INPUT;
  }
  return fallback;
}

/**
 * Run an action and return its outcome as a value.
 *
 * redirect() and notFound() work by throwing, so those two are rethrown
 * untouched. Everything else becomes `{ ok: false, error }`. An unexpected
 * failure is logged by class name only — messages can echo what a parent
 * typed, and CLAUDE.md §3 keeps that out of the logs.
 */
export async function asResult<T>(
  label: string,
  fallback: string,
  run: () => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (err) {
    if (isRedirectSignal(err) || isNotFoundSignal(err)) throw err;
    if (!(err instanceof UserFacingError) && !(err instanceof ZodError)) {
      const name = err instanceof Error && err.name ? err.name : "UnknownError";
      console.error(`[action:${label}] failed with ${name}`);
    }
    return { ok: false, error: describeError(err, fallback) };
  }
}
