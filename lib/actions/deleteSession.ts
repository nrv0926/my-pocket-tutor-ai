"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NOT_YOURS, SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { getServerSupabase } from "@/lib/supabaseServer";
import { removeUpload } from "@/lib/uploadStorage";

/**
 * Delete a saved plan: the analysis, its worksheet, and everything recorded
 * about how it went.
 *
 * The per-question results cascade with the session. The feedback rows do
 * not — their foreign key only blanks session_id — so they are removed
 * first. Left behind, they would keep steering the next plan from a session
 * nobody can see any more. If the second delete fails the session is still
 * there and deleting again finishes the job.
 */
export async function deleteSession(input: { sessionId: string }): Promise<void> {
  const sessionId = z.string().uuid().parse(input.sessionId);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS: no row unless it is theirs.
  const { data: session, error: loadErr } = await supabase
    .from("learning_sessions")
    .select("id, child_id, upload_id")
    .eq("id", sessionId)
    .single();
  if (loadErr || !session) throw new UserFacingError(NOT_YOURS);

  const { error: progressErr } = await supabase
    .from("progress_records")
    .delete()
    .eq("session_id", sessionId);
  const { data: gone, error: deleteErr } = progressErr
    ? { data: null, error: progressErr }
    : await supabase.from("learning_sessions").delete().eq("id", sessionId).select("id");
  if (deleteErr || !gone || gone.length === 0) {
    console.error(`[sessions] delete failed: ${deleteErr?.code ?? "no row deleted"}`);
    throw new UserFacingError("We couldn't delete that plan. Please try again.");
  }

  // The record of the file it was made from goes too. The file itself went
  // when the plan was written; if it somehow did not, it goes now.
  if (session.upload_id) {
    const { data: upload } = await supabase
      .from("uploads")
      .select("storage_path, deleted_after_processing")
      .eq("id", session.upload_id)
      .maybeSingle();
    const cleared =
      !upload ||
      upload.deleted_after_processing !== false ||
      (await removeUpload(supabase, String(upload.storage_path)));
    // Kept if the file could not be removed: the row is how it is found.
    if (upload && cleared) await supabase.from("uploads").delete().eq("id", session.upload_id);
  }

  revalidatePath("/dashboard");
  revalidatePath(`/progress/${session.child_id}`);
  redirect("/dashboard");
}

export async function deleteSessionAction(input: { sessionId: string }): Promise<ActionResult> {
  return asResult("deleteSession", "We couldn't delete that plan. Please try again.", async () => {
    await deleteSession(input);
    return undefined;
  });
}
