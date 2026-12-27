import "server-only";

import { UPLOADS_BUCKET } from "@/lib/uploadBucket";
import { STALE_UPLOAD_MS, isOwnUploadPath } from "@/lib/uploadRules";
import type { getServerSupabase } from "@/lib/supabaseServer";

/**
 * Keeping the promise that an uploaded file does not stay.
 *
 * Everything here runs as the signed-in person, with the user-scoped
 * client: the storage policy lets them remove objects in their own folder
 * and nobody else's, so there is no service-role key anywhere near a
 * child's report card (CLAUDE.md §3).
 */

type Supabase = ReturnType<typeof getServerSupabase>;

/**
 * Remove one stored file. True when it is gone — including when it was
 * never there, which storage reports as success.
 */
export async function removeUpload(supabase: Supabase, path: string): Promise<boolean> {
  const { error } = await supabase.storage.from(UPLOADS_BUCKET).remove([path]);
  if (error) console.error("[uploads] could not remove a stored file");
  return !error;
}

/**
 * Clear out files whose analysis never finished.
 *
 * The file is removed in the same request that reads it, but a request can
 * die first: a closed tab between upload and analysis, or a function killed
 * at its time limit before any cleanup runs. Each upload has a row saying
 * whether its file is known to be gone, so this finds the ones that are not
 * and old enough that nothing can still be reading them.
 *
 * Best effort and silent. It runs on the way into pages people visit
 * anyway; a failure here must never be the reason one of those breaks.
 */
export async function sweepStaleUploads(supabase: Supabase, userId: string): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - STALE_UPLOAD_MS).toISOString();
    const { data: rows, error } = await supabase
      .from("uploads")
      .select("id, storage_path")
      .eq("deleted_after_processing", false)
      .lt("created_at", cutoff)
      .limit(50);
    if (error || !rows || rows.length === 0) return 0;

    const stale = rows.filter((r) => isOwnUploadPath(userId, String(r.storage_path)));
    if (stale.length === 0) return 0;

    const { error: removeErr } = await supabase.storage
      .from(UPLOADS_BUCKET)
      .remove(stale.map((r) => String(r.storage_path)));
    if (removeErr) return 0;

    const ids = stale.map((r) => String(r.id));
    await supabase.from("uploads").update({ deleted_after_processing: true }).in("id", ids);
    await supabase
      .from("uploads")
      .update({ processing_status: "failed" })
      .in("id", ids)
      .in("processing_status", ["pending", "processing"]);
    return stale.length;
  } catch {
    return 0;
  }
}

const PAGE = 100;
const MAX_ROUNDS = 20;

/**
 * Remove every file in a person's folder, whether or not a row knows about
 * it. For account deletion: Supabase will not let an account go while it
 * still owns stored objects, and a child's work must not outlive the
 * account in any case.
 *
 * Returns false if the folder could not be emptied, so the caller can stop
 * before deleting the rows that would have found those files again.
 */
export async function removeAllUploads(supabase: Supabase, userId: string): Promise<boolean> {
  const bucket = supabase.storage.from(UPLOADS_BUCKET);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data: entries, error } = await bucket.list(userId, { limit: PAGE });
    if (error) return false;
    if (!entries || entries.length === 0) return true;

    const paths: string[] = [];
    for (const entry of entries) {
      // A folder is listed as an entry with no id. Files were once stored a
      // level down, by child, so look one level in.
      if (entry.id) {
        paths.push(`${userId}/${entry.name}`);
        continue;
      }
      const { data: inner, error: innerErr } = await bucket.list(`${userId}/${entry.name}`, {
        limit: PAGE,
      });
      if (innerErr) return false;
      for (const file of inner ?? []) {
        if (file.id) paths.push(`${userId}/${entry.name}/${file.name}`);
      }
    }

    // Only empty folder markers are left; there is nothing more to remove.
    if (paths.length === 0) return true;

    const { error: removeErr } = await bucket.remove(paths);
    if (removeErr) return false;
  }
  return false;
}
