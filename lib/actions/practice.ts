"use server";

import { z } from "zod";
import { NOT_YOURS, SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { saveCapture } from "@/lib/actions/observations";
import {
  displayAnswer,
  expectedAnswer,
  markSitting,
  settleSitting,
  type PracticeResult,
} from "@/lib/practice";
import { loadPracticeSession } from "@/lib/practiceSession";
import { getServerSupabase } from "@/lib/supabaseServer";

/**
 * The server half of a worksheet answered on screen.
 *
 * The child's screen is given the questions and nothing else. The answers
 * stay here until they are needed:
 *
 *   peekAnswer     one answer, for the adult, for a question answered out
 *                  loud — never for one the child types
 *   scorePractice  every answer, with the typed ones marked, once the
 *                  screen is back in the adult's hands
 *   savePractice   what the adult settled on, after going over it
 *
 * None of them calls the model: marking is arithmetic (lib/practice.ts).
 * Only savePractice writes, and it writes through saveCapture — the same
 * one path into item_observations the adult's own capture card uses.
 */

const CLASS_REFUSAL =
  "On-screen practice is for one learner at a time. For a class, print the worksheet instead.";
const STALE =
  "That doesn't match this worksheet any more, so nothing was saved. Go back to the plan and start again.";

const ItemId = z.string().min(1).max(64);
const MODES = ["independent", "prompted", "modelled", "accommodated"] as const;
const VERDICTS = ["correct", "wrong", "skipped", "unsure"] as const;

async function sessionFor(sessionId: string) {
  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  const session = await loadPracticeSession(supabase, sessionId);
  if (!session) throw new UserFacingError(NOT_YOURS);
  if (session.isClass) throw new UserFacingError(CLASS_REFUSAL);
  return session;
}

const ScoreSchema = z.object({
  sessionId: z.string().uuid(),
  answers: z.array(z.object({ itemId: ItemId, answer: z.string().max(200).nullable().optional() })).max(40),
});

/** Mark the typed answers and release every answer for the review. */
export async function scorePractice(input: {
  sessionId: string;
  answers: { itemId: string; answer?: string | null }[];
}): Promise<PracticeResult[]> {
  const parsed = ScoreSchema.parse(input);
  const session = await sessionFor(parsed.sessionId);
  return markSitting(session.worksheet, session.answerKey, parsed.answers);
}

/**
 * One answer, for the adult, while the child is still on that question.
 *
 * Only for a question answered out loud, where the adult cannot judge what
 * they heard without it. The answer to a question the child TYPES is not
 * released one at a time: it would be on the child's screen before they
 * had answered.
 */
export async function peekAnswer(input: { sessionId: string; itemId: string }): Promise<{ answer: string }> {
  const parsed = z.object({ sessionId: z.string().uuid(), itemId: ItemId }).parse(input);
  const session = await sessionFor(parsed.sessionId);

  const question = session.worksheet.questions.find((q) => q.id === parsed.itemId);
  if (!question) throw new UserFacingError(NOT_YOURS);
  const key = session.answerKey.find((k) => k.questionId === question.id);
  if (expectedAnswer(question, key) !== null) {
    throw new UserFacingError("That answer is shown when you go over it together at the end.");
  }
  return { answer: displayAnswer(question, key) };
}

const SaveSchema = z.object({
  sessionId: z.string().uuid(),
  captureKey: z.string().uuid(),
  mode: z.enum(MODES),
  entries: z
    .array(
      z.object({
        itemId: ItemId,
        typed: z.string().max(200).nullable().optional(),
        verdict: z.enum(VERDICTS),
      }),
    )
    .min(1)
    .max(40),
});

export type SavePracticeInput = z.input<typeof SaveSchema>;

/**
 * Record a sitting the adult has gone over.
 *
 * The verdicts are the adult's. What is kept of the child's typing is
 * worked out again here from the answer key, so it does not depend on what
 * the page chose to send: one well-formed number per typed question, and
 * nothing at all for a question answered out loud.
 */
export async function savePractice(
  input: SavePracticeInput,
): Promise<{ attempt: number; saved: number; replayed: boolean }> {
  const parsed = SaveSchema.parse(input);
  const session = await sessionFor(parsed.sessionId);

  const settled = settleSitting(session.worksheet, session.answerKey, parsed.entries);
  if (!settled) throw new UserFacingError(STALE);

  const result = await saveCapture({
    sessionId: session.sessionId,
    captureKey: parsed.captureKey,
    items: settled.map((s) => ({
      itemId: s.itemId,
      verdict: s.verdict,
      mode: parsed.mode,
      excluded: false,
      ...(s.answer === null ? {} : { answer: s.answer }),
    })),
  });

  // How often an adult overrules the machine is the first sign that the
  // marking is wrong somewhere. Counts and an id; never what was typed.
  if (!result.replayed) {
    const typed = settled.filter((s) => s.suggested !== null);
    const overruled = typed.filter((s) => s.suggested !== s.verdict).length;
    console.info(
      `[practice] saved session=${session.sessionId} items=${settled.length} typed=${typed.length} overruled=${overruled} attempt=${result.attempt}`,
    );
  }
  return result;
}

export async function scorePracticeAction(
  input: Parameters<typeof scorePractice>[0],
): Promise<ActionResult<PracticeResult[]>> {
  return asResult("scorePractice", "We couldn't mark that just now. Please try again.", () =>
    scorePractice(input),
  );
}

export async function peekAnswerAction(input: {
  sessionId: string;
  itemId: string;
}): Promise<ActionResult<{ answer: string }>> {
  return asResult("peekAnswer", "We couldn't fetch the answer just now.", () => peekAnswer(input));
}

export async function savePracticeAction(
  input: SavePracticeInput,
): Promise<ActionResult<{ attempt: number; saved: number; replayed: boolean }>> {
  return asResult("savePractice", "We couldn't save that. Nothing was recorded — please try again.", () =>
    savePractice(input),
  );
}
