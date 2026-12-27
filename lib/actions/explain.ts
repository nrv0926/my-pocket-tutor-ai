"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { generateForUser } from "@/lib/generation";
import { parseExplanation } from "@/lib/planSchema";
import { buildExplainPrompt } from "@/lib/prompts";
import { findExpectation } from "@/lib/curriculum";
import { getServerSupabase } from "@/lib/supabaseServer";
import type { GradeId, Program, SubjectId } from "@/types/curriculum";
import type { Explanation } from "@/types/explain";

const InputSchema = z.object({
  subject: z.string().min(1).max(40),
  grade: z.enum(["K", "1", "2", "3", "4", "5", "6", "7", "8"]),
  program: z.enum(["core", "extended", "immersion"]).nullable().optional(),
  code: z.string().min(2).max(12),
});

/**
 * Explain one expectation in plain English, once, and keep it.
 *
 * Only a signed-in person can trigger a generation. /curriculum is public,
 * and an explanation generated on view would let a crawler spend money —
 * so the public page reads the cache and only a human fills it.
 *
 * The wording handed to the model is looked up from the transcription, never
 * taken from the caller. A request naming a code that does not exist at that
 * grade is refused rather than explained, which is the same rule that stops
 * a plan quoting an expectation Ontario does not have (CLAUDE.md §6).
 */
export async function explainExpectation(input: {
  subject: string;
  grade: string;
  program?: "core" | "extended" | "immersion" | null;
  code: string;
}): Promise<Explanation> {
  const parsed = InputSchema.parse(input);

  const expectation = findExpectation(
    parsed.subject as SubjectId,
    parsed.grade as GradeId,
    parsed.code,
    (parsed.program ?? undefined) as Program["id"] | undefined
  );
  if (!expectation) {
    throw new UserFacingError(
      `${parsed.code} is not an expectation at that grade, so there is nothing to explain.`
    );
  }

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError("Sign in to add an explanation.");

  // The note for this exact expectation, if one exists. A program of null is
  // asked for with IS NULL: `.match({ program: null })` sends `program=eq.null`,
  // which compares with the text "null" and finds nothing — so for every
  // subject without a program (Language, Mathematics) a saved note was never
  // found here, and a second request paid for a second generation.
  const saved = async (): Promise<Explanation | null> => {
    const base = supabase
      .from("expectation_notes")
      .select("plain, example, try_at_home")
      .eq("subject", parsed.subject)
      .eq("grade", parsed.grade)
      .eq("code", parsed.code);
    const { data } = await (parsed.program
      ? base.eq("program", parsed.program)
      : base.is("program", null)
    ).maybeSingle();
    return data
      ? {
          plain: data.plain as string,
          example: data.example as string,
          tryAtHome: data.try_at_home as string,
        }
      : null;
  };

  // Someone may have asked while this one was being written.
  const existing = await saved();
  if (existing) return existing;

  const prompt = buildExplainPrompt({
    code: expectation.code,
    text: expectation.text,
    grade: parsed.grade,
    subject: parsed.subject,
    strandName: expectation.strandName,
  });

  // Short output, so a much smaller cap than a full plan needs. The note is
  // shown to every visitor of a public page, so it is stored only once all
  // three parts are really there.
  const { result: note } = await generateForUser<Explanation>({
    prompt,
    parse: parseExplanation,
    maxTokens: 1_000,
  });

  // Two people asking at once is a race the unique index settles. Whoever
  // loses it is shown the note that was kept, so the page and the person
  // who just asked never disagree about what the explanation says.
  const { error: insertErr } = await supabase.from("expectation_notes").insert({
    subject: parsed.subject,
    grade: parsed.grade,
    program: parsed.program ?? null,
    code: parsed.code,
    plain: note.plain,
    example: note.example,
    try_at_home: note.tryAtHome,
    created_by: user.id,
  });
  if (insertErr) {
    const kept = await saved();
    if (kept) return kept;
    console.error(`[explain] note insert failed: ${insertErr.code}`);
  }

  revalidatePath("/curriculum");
  return note;
}

export async function explainExpectationAction(
  input: Parameters<typeof explainExpectation>[0],
): Promise<ActionResult<Explanation>> {
  return asResult("explainExpectation", "We couldn't write that explanation. Please try again.", () =>
    explainExpectation(input),
  );
}
