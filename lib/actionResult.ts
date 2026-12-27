/**
 * What a server action hands back to the browser when it does not redirect.
 *
 * No server imports, so client components can import the type and the
 * redirect check without dragging a server module into the bundle.
 *
 * Actions return failures as VALUES rather than throwing them, for a reason
 * that only shows up in production: Next.js replaces the message of anything
 * thrown from a server action with a generic sentence and a digest. Measured
 * against `next start` on 2026-12-27 — a thrown error reached the browser as
 * `1:E{"digest":"…"}` and nothing else — so every sentence written for a
 * parent ("You've used today's analyses", the HEIC advice, "That file is
 * 12.4 MB") was being swapped for "An error occurred in the Server
 * Components render". A returned value crosses intact.
 */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

/**
 * The sentence to show, or null when there is nothing to report.
 *
 * An action that ends in redirect() resolves to undefined in the browser —
 * the router is already on its way — whatever its declared type says. That
 * reads as "no error" here, so callers do not each have to remember it.
 */
export function failureOf(result: ActionResult<unknown> | undefined | void): string | null {
  return result && !result.ok ? result.error : null;
}

/**
 * For the catch around an action call. With failures returned as values,
 * what still throws in the browser is the request itself not arriving, or a
 * crash the action never got to describe — and the message on those is
 * Next's, not ours.
 */
export const COULD_NOT_REACH =
  "We couldn't reach the server. Check your connection and try again.";

/** Server actions throw this internal signal when they call redirect(). */
export function isRedirectSignal(err: unknown): boolean {
  return digestOf(err).startsWith("NEXT_REDIRECT");
}

/** …and this one for notFound(). Both must be rethrown, never reported. */
export function isNotFoundSignal(err: unknown): boolean {
  return digestOf(err).startsWith("NEXT_NOT_FOUND");
}

function digestOf(err: unknown): string {
  if (typeof err !== "object" || err === null || !("digest" in err)) return "";
  const digest = (err as { digest: unknown }).digest;
  return typeof digest === "string" ? digest : "";
}
