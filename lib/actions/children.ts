"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NOT_YOURS, SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { ensureUserRow, getServerSupabase } from "@/lib/supabaseServer";
import { removeUpload } from "@/lib/uploadStorage";
import type { ChildInput } from "@/types/child";

/**
 * The four free-text boxes go into every prompt for this profile, so their
 * length is a cost and a risk as well as a courtesy: without a ceiling, one
 * pasted document rides along on every plan from then on.
 */
const NOTE_LIMIT = 1000;
const note = z
  .string()
  .refine((v) => v.length <= NOTE_LIMIT, {
    message: "That's a lot for one box. Keep each one under 1,000 characters.",
  })
  .nullable()
  .optional();

const ChildInputSchema = z.object({
  nickname: z.string().trim().min(1).max(40),
  age: z.number().int().min(4).max(14).nullable(),
  kind: z.enum(["student", "class"]).default("student"),
  grade: z.enum(["K", "1", "2", "3", "4", "5", "6", "7", "8"]),
  location: z.string().min(2).max(20).default("ON-CA"),
  curriculum: z.enum(["ontario", "common-core", "other"]).default("ontario"),
  learningNeeds: z.array(z.enum(["adhd", "dyslexia", "anxiety", "esl", "other"])).max(5).default([]),
  /**
   * Deduped here rather than by a database constraint: Postgres forbids a
   * subquery in a CHECK, and the vocabulary check is the one that matters.
   * A repeated value means exactly what one does.
   */
  accommodations: z
    .array(z.enum(["read_aloud", "timed_never_counts", "plain_literal_wording"]))
    .max(6)
    .default([])
    .transform((a) => [...new Set(a)]),
  mainConcern: note,
  strengths: note,
  weaknesses: note,
  parentGoal: note,
});

type Parsed = z.infer<typeof ChildInputSchema>;

/** The columns an adult can change. `kind` is deliberately not among them. */
function editable(parsed: Parsed) {
  return {
    nickname: parsed.nickname,
    age: parsed.age,
    grade: parsed.grade,
    location: parsed.location,
    curriculum: parsed.curriculum,
    learning_needs: [...new Set(parsed.learningNeeds)],
    accommodations: parsed.accommodations,
    main_concern: parsed.mainConcern ?? null,
    strengths: parsed.strengths ?? null,
    weaknesses: parsed.weaknesses ?? null,
    parent_goal: parsed.parentGoal ?? null,
  };
}

export async function createChild(input: ChildInput): Promise<{ id: string }> {
  const parsed = ChildInputSchema.parse(input);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // First-action safety net — usually already done by /auth/callback.
  await ensureUserRow();

  const { data, error } = await supabase
    .from("children")
    .insert({ user_id: user.id, kind: parsed.kind, ...editable(parsed) })
    .select("id")
    .single();

  if (error || !data) {
    console.error(`[children] insert failed: ${error?.code ?? "no row returned"}`);
    throw new UserFacingError("We couldn't save that profile. Please try again.");
  }

  revalidatePath("/dashboard");
  return { id: data.id };
}

/**
 * Change a profile. A child moves up a grade every September, and the page
 * that creates a profile has always said "you can change anything later".
 *
 * Whether it is one learner or a class cannot be changed: per-question
 * results exist only for a learner, and switching would strand them.
 */
export async function updateChild(input: { childId: string } & ChildInput): Promise<{ id: string }> {
  const childId = z.string().uuid().parse(input.childId);
  const parsed = ChildInputSchema.parse(input);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS scopes the update to the owner; "no row came back" is the check.
  const { data, error } = await supabase
    .from("children")
    .update(editable(parsed))
    .eq("id", childId)
    .select("id");

  if (error) {
    console.error(`[children] update failed: ${error.code}`);
    throw new UserFacingError("We couldn't save those changes. Please try again.");
  }
  if (!data || data.length === 0) throw new UserFacingError(NOT_YOURS);

  revalidatePath("/dashboard");
  revalidatePath(`/progress/${childId}`);
  return { id: childId };
}

/**
 * Delete a profile and everything under it: plans, worksheets, the four-week
 * plan, progress and per-question results all cascade from the row
 * (supabase/schema.sql; proven in supabase/tests/deletion.sql).
 *
 * A stored file does not cascade — storage is not a table — so any upload
 * not yet known to be gone is removed first. If that fails nothing is
 * deleted: the rows are how a file is found again.
 */
export async function deleteChild(input: { childId: string }): Promise<void> {
  const childId = z.string().uuid().parse(input.childId);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  const { data: pending } = await supabase
    .from("uploads")
    .select("storage_path")
    .eq("child_id", childId)
    .eq("deleted_after_processing", false);
  for (const row of pending ?? []) {
    if (!(await removeUpload(supabase, String(row.storage_path)))) {
      throw new UserFacingError(
        "We couldn't remove a stored file, so nothing was deleted. Please try again in a minute.",
      );
    }
  }

  const { data, error } = await supabase.from("children").delete().eq("id", childId).select("id");
  if (error) {
    console.error(`[children] delete failed: ${error.code}`);
    throw new UserFacingError("We couldn't delete that profile. Nothing was removed — please try again.");
  }
  if (!data || data.length === 0) throw new UserFacingError(NOT_YOURS);

  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function createChildAction(input: ChildInput): Promise<ActionResult<{ id: string }>> {
  return asResult("createChild", "We couldn't save that profile. Please try again.", () =>
    createChild(input),
  );
}

export async function updateChildAction(
  input: { childId: string } & ChildInput,
): Promise<ActionResult<{ id: string }>> {
  return asResult("updateChild", "We couldn't save those changes. Please try again.", () =>
    updateChild(input),
  );
}

export async function deleteChildAction(input: { childId: string }): Promise<ActionResult> {
  return asResult("deleteChild", "We couldn't delete that profile. Please try again.", async () => {
    await deleteChild(input);
    return undefined;
  });
}
