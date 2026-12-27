"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { getServerSupabase } from "@/lib/supabaseServer";
import { removeAllUploads } from "@/lib/uploadStorage";

const NOTHING_REMOVED =
  "We couldn't delete your account just now, and nothing was removed. Please try again in a minute — if it keeps failing, use the Contact link at the bottom of the page and we'll do it for you.";

/**
 * Delete the whole account.
 *
 * In order, and the order is the design:
 *
 *   1. Stored files. Storage is not a table, so nothing cascades to it, and
 *      a child's work must not outlive the account. If the folder cannot be
 *      emptied, stop — the rows deleted next are how a file is found again.
 *   2. The person's own row in public.users, as the person, through
 *      row-level security. Every table that holds a family's data cascades
 *      from that row, so this is one statement and one transaction
 *      (supabase/tests/deletion.sql proves what is left: nothing).
 *   3. The sign-in identity, if this project has chosen to install the
 *      function that can remove it (supabase/decisions). "No such function"
 *      is the ordinary answer and is not an error.
 *   4. Sign out, and say plainly which of the two endings this was.
 *
 * No service-role key is involved at any step (CLAUDE.md §3).
 */
export async function deleteAccount(input: { confirm: string }): Promise<void> {
  const { confirm } = z.object({ confirm: z.string().max(40) }).parse(input);
  if (confirm.trim().toUpperCase() !== "DELETE") {
    throw new UserFacingError("Type DELETE in the box to confirm.");
  }

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  if (!(await removeAllUploads(supabase, user.id))) {
    console.error("[account] stored files could not be removed; nothing deleted");
    throw new UserFacingError(NOTHING_REMOVED);
  }

  const { data: gone, error } = await supabase.from("users").delete().eq("id", user.id).select("id");
  if (error) {
    console.error(`[account] delete failed: ${error.code}`);
    throw new UserFacingError(NOTHING_REMOVED);
  }
  if (!gone || gone.length === 0) {
    // Either there was never a row (nothing to delete, carry on) or the
    // policy that allows this has not been applied yet.
    const { data: still } = await supabase.from("users").select("id").eq("id", user.id).maybeSingle();
    if (still) {
      console.error("[account] no row deleted — is supabase/migrations/0012_pilot_hardening.sql applied?");
      throw new UserFacingError(NOTHING_REMOVED);
    }
  }

  const { error: identityErr } = await supabase.rpc("delete_auth_identity");

  try {
    await supabase.auth.signOut();
  } catch {
    // The data is gone either way; a session that outlives it can read nothing.
  }

  redirect(identityErr ? "/goodbye?email=kept" : "/goodbye");
}

export async function deleteAccountAction(input: { confirm: string }): Promise<ActionResult> {
  return asResult("deleteAccount", NOTHING_REMOVED, async () => {
    await deleteAccount(input);
    return undefined;
  });
}
