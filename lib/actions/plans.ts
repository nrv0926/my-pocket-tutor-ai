"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NOT_YOURS, SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { generateForUser } from "@/lib/generation";
import { buildWeeklyPlanPrompt } from "@/lib/prompts";
import { NoGapsError } from "@/lib/planErrors";
import { parseWeeklyPlan } from "@/lib/planSchema";
import { getServerSupabase } from "@/lib/supabaseServer";
import type { Accommodation, Grade, LearningNeed } from "@/types/child";
import type { WeeklyPlan } from "@/types/plan";

/**
 * Build a four-week plan for one child.
 *
 * The generator has existed since April with nothing calling it. It writes
 * five short sessions a week from the child's most recent skill gaps, keeps
 * Friday for review plus one small win, and never skips a phonics stage.
 *
 * It plans from real gaps or it does not plan. A child with no sessions has
 * nothing to build a month out of, and inventing the gaps would make every
 * one of the twenty sessions fiction — so that case is an error the page
 * explains, not a plan we make up (CLAUDE.md §6).
 */
const InputSchema = z.object({ childId: z.string().uuid() });

export async function createWeeklyPlan(input: { childId: string }) {
  const { childId } = InputSchema.parse(input);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS returns no row unless this child belongs to the signed-in user, so
  // the select is the ownership check.
  const { data: child, error: childErr } = await supabase
    .from("children")
    .select("grade, age, curriculum, learning_needs, accommodations, strengths, weaknesses, parent_goal")
    .eq("id", childId)
    .single();
  if (childErr || !child) throw new UserFacingError(NOT_YOURS);

  // The gaps come from the most recent session that actually found some.
  const { data: rows } = await supabase
    .from("learning_sessions")
    .select("top_skill_gaps, created_at")
    .eq("child_id", childId)
    .order("created_at", { ascending: false })
    .limit(5);

  const gaps = (rows ?? [])
    .map((r) => (r.top_skill_gaps ?? []) as string[])
    .find((g) => g.length > 0);

  if (!gaps) throw new NoGapsError();

  const prompt = buildWeeklyPlanPrompt({
    child: {
      grade: child.grade as Grade,
      age: child.age ?? null,
      curriculum: child.curriculum as "ontario" | "common-core" | "other",
      learningNeeds: (child.learning_needs ?? []) as LearningNeed[],
      accommodations: (child.accommodations ?? []) as Accommodation[],
      strengths: child.strengths ?? null,
      weaknesses: child.weaknesses ?? null,
      parentGoal: child.parent_goal ?? null,
    },
    topSkillGaps: gaps,
  });

  // A plan is twenty sessions the page indexes by week and day, so a reply
  // that is not exactly that is repaired or refused before it is stored.
  const { result: plan } = await generateForUser<WeeklyPlan>({
    childId,
    prompt,
    parse: parseWeeklyPlan,
  });

  const { error: insertErr } = await supabase.from("learning_plans").insert({
    child_id: childId,
    source_gaps: gaps,
    plan,
  });

  if (insertErr) {
    console.error(`[plans] insert failed: ${insertErr.code}`);
    throw new UserFacingError(
      "The plan was written, but we couldn't save it. Please try again — if it keeps happening, let us know.",
    );
  }

  revalidatePath(`/plan/${childId}`);
  revalidatePath("/dashboard");
  redirect(`/plan/${childId}`);
}

/**
 * Mark one session of a plan done, or undo it.
 *
 * The key is week and day — "2:Wed" — because that is what identifies a
 * session inside a plan and it survives the plan being re-read. Toggling
 * rather than only setting, since the commonest correction is ticking the
 * wrong row.
 *
 * Read-modify-write on a small array. Two devices racing would let one win,
 * which for "did we do Wednesday" is an acceptable answer.
 */
export async function togglePlanSession(input: {
  childId: string;
  key: string;
}): Promise<string[]> {
  const { childId, key } = z
    .object({
      childId: z.string().uuid(),
      key: z.string().regex(/^[1-4]:(Mon|Tue|Wed|Thu|Fri)$/),
    })
    .parse(input);

  const supabase = getServerSupabase();

  // RLS scopes this to the owner, so a plan that is not theirs returns no
  // row and the update below touches nothing.
  const { data: row, error } = await supabase
    .from("learning_plans")
    .select("id, completed")
    .eq("child_id", childId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !row) throw new UserFacingError("There's no plan here to update. It may have been deleted.");

  const done = new Set((row.completed ?? []) as string[]);
  if (done.has(key)) done.delete(key);
  else done.add(key);
  const next = [...done].sort();

  const { error: updateErr } = await supabase
    .from("learning_plans")
    .update({ completed: next })
    .eq("id", row.id);

  if (updateErr) {
    console.error(`[plans] update failed: ${updateErr.code}`);
    throw new UserFacingError("We couldn't save that tick. Please try again.");
  }

  revalidatePath(`/plan/${childId}`);
  return next;
}

/** Delete a four-week plan. The sessions it was built from are untouched. */
export async function deleteWeeklyPlan(input: { planId: string }): Promise<void> {
  const planId = z.string().uuid().parse(input.planId);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS scopes the delete to the owner; "no row came back" is the check.
  const { data, error } = await supabase
    .from("learning_plans")
    .delete()
    .eq("id", planId)
    .select("child_id");
  if (error) {
    console.error(`[plans] delete failed: ${error.code}`);
    throw new UserFacingError("We couldn't delete that plan. Please try again.");
  }
  if (!data || data.length === 0) throw new UserFacingError(NOT_YOURS);

  const childId = String(data[0].child_id);
  revalidatePath(`/plan/${childId}`);
  revalidatePath("/dashboard");
  redirect(`/plan/${childId}`);
}

export async function deleteWeeklyPlanAction(input: { planId: string }): Promise<ActionResult> {
  return asResult("deleteWeeklyPlan", "We couldn't delete that plan. Please try again.", async () => {
    await deleteWeeklyPlan(input);
    return undefined;
  });
}

export async function createWeeklyPlanAction(input: { childId: string }): Promise<ActionResult> {
  return asResult("createWeeklyPlan", "We couldn't build that plan. Please try again.", async () => {
    await createWeeklyPlan(input);
    return undefined;
  });
}

export async function togglePlanSessionAction(input: {
  childId: string;
  key: string;
}): Promise<ActionResult<string[]>> {
  return asResult("togglePlanSession", "We couldn't save that tick. Please try again.", () =>
    togglePlanSession(input),
  );
}
