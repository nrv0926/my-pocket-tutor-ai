"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NOT_YOURS, SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { parseAnalysisResult } from "@/lib/analysisSchema";
import { generateForUser } from "@/lib/generation";
import { checkedAnalysis } from "@/lib/planChecks";
import { buildReportCardPrompt } from "@/lib/prompts";
import { getRole } from "@/lib/role";
import { mapToSkillIds } from "@/lib/skillGapEngine";
import { getServerSupabase } from "@/lib/supabaseServer";
import { UPLOADS_BUCKET } from "@/lib/uploadBucket";
import {
  HEIC_ADVICE,
  imageSizeReason,
  isOwnUploadPath,
  kindOf,
  neutralName,
  rejectReason,
  sizeReason,
  sniffType,
  storagePath,
} from "@/lib/uploadRules";
import { removeUpload, sweepStaleUploads } from "@/lib/uploadStorage";
import type { Accommodation, Grade, LearningNeed } from "@/types/child";
import type { AnalysisResult } from "@/types/session";

/**
 * Turn an uploaded report card into a plan, in two steps.
 *
 *   beginUpload    we choose where the file will go and hand back a
 *                  one-time permission to put it there
 *   (the browser sends the file straight to private storage)
 *   analyzeUpload  we read it once, write the plan, and remove it
 *
 * It used to be one step, with the file travelling inside the request to
 * this server. That capped a "10 MB" upload at the framework's 1 MB body
 * limit, so most phone photos failed. Now the file never passes through us
 * on the way in, which is also what the privacy page has always said.
 *
 * There is no OCR step and there should not be one. Claude reads PDFs and
 * photos itself, which matters because a real report card arrives as a phone
 * photo taken at an angle — and because the table structure is most of the
 * meaning. Which column a comment sits in tells you the strand; OCR flattens
 * that away.
 */

const UNREADABLE =
  "We couldn't read that file. It may be damaged, or it may not be the kind of file its name suggests.";
const NOT_SET_UP =
  "Uploads aren't switched on for this site yet. Paste the text in instead, and let us know.";

const BeginSchema = z.object({
  childId: z.string().uuid(),
  type: z.string().max(100),
  size: z.number().int().min(0),
});

export async function beginUpload(input: {
  childId: string;
  /** What the browser thinks the file is. Checked again from the bytes. */
  type: string;
  size: number;
}): Promise<{ uploadId: string; path: string; token: string }> {
  const parsed = BeginSchema.parse(input);

  // The same rules the browser applied, because a limit enforced only
  // there is not a limit. The name is ours, so only type and size matter.
  const refused = rejectReason({ type: parsed.type, size: parsed.size, name: neutralName(parsed.type) });
  if (refused) throw new UserFacingError(refused);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS returns no row unless this child is theirs, so this is the check.
  const { data: child, error: childErr } = await supabase
    .from("children")
    .select("id")
    .eq("id", parsed.childId)
    .single();
  if (childErr || !child) throw new UserFacingError(NOT_YOURS);

  await sweepStaleUploads(supabase, user.id);

  const uploadId = randomUUID();
  const fileName = neutralName(parsed.type);
  const path = storagePath(user.id, uploadId, fileName);

  // The row comes first and says the file is NOT known to be gone. If this
  // request or the next one dies, that row is how the file gets found.
  const { error: rowErr } = await supabase.from("uploads").insert({
    id: uploadId,
    child_id: parsed.childId,
    file_name: fileName,
    file_type: parsed.type,
    storage_path: path,
    processing_status: "pending",
    deleted_after_processing: false,
  });
  if (rowErr) {
    console.error(`[uploads] could not record an upload: ${rowErr.code}`);
    throw new UserFacingError("We couldn't start that upload. Please try again.");
  }

  const { data: signed, error: signErr } = await supabase.storage
    .from(UPLOADS_BUCKET)
    .createSignedUploadUrl(path);
  if (signErr || !signed?.token) {
    await supabase
      .from("uploads")
      .update({ processing_status: "failed", deleted_after_processing: true })
      .eq("id", uploadId);
    console.error("[uploads] storage refused to issue an upload URL — is supabase/storage.sql applied?");
    throw new UserFacingError(NOT_SET_UP);
  }

  return { uploadId, path, token: signed.token };
}

export async function analyzeUpload(input: { uploadId: string }): Promise<void> {
  const { uploadId } = z.object({ uploadId: z.string().uuid() }).parse(input);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS again: the row is only visible through a child that is theirs.
  const { data: upload, error: uploadErr } = await supabase
    .from("uploads")
    .select("id, child_id, file_type, storage_path, processing_status")
    .eq("id", uploadId)
    .single();
  if (uploadErr || !upload) throw new UserFacingError(NOT_YOURS);

  const path = String(upload.storage_path);
  const childId = String(upload.child_id);
  if (!isOwnUploadPath(user.id, path)) throw new UserFacingError(NOT_YOURS);

  // Claim it. Two taps on the button are two requests, and only the one
  // whose update still finds the row pending gets to spend an analysis.
  const { data: claimed, error: claimErr } = await supabase
    .from("uploads")
    .update({ processing_status: "processing" })
    .eq("id", uploadId)
    .eq("processing_status", "pending")
    .select("id");
  if (claimErr || !claimed || claimed.length === 0) {
    throw new UserFacingError(
      "That file is already being read, or has been. Choose it again if you want a fresh plan.",
    );
  }

  let sessionId: string | null = null;
  let finalType = String(upload.file_type);
  try {
    const { data: child, error: childErr } = await supabase
      .from("children")
      .select("grade, age, curriculum, learning_needs, accommodations, strengths, weaknesses, parent_goal")
      .eq("id", childId)
      .single();
    if (childErr || !child) throw new UserFacingError(NOT_YOURS);

    const { data: blob, error: downloadErr } = await supabase.storage
      .from(UPLOADS_BUCKET)
      .download(path);
    if (downloadErr || !blob) {
      throw new UserFacingError(
        "The file didn't finish uploading, so there was nothing to read. Please choose it again.",
      );
    }
    const bytes = Buffer.from(await blob.arrayBuffer());

    // The bucket enforces the size too, but the bytes are here now and the
    // answer is free.
    const sizeBad = sizeReason(bytes.byteLength);
    if (sizeBad) throw new UserFacingError(sizeBad);

    // What it actually is, not what the browser called it. A phone's reported
    // type is a guess from the extension and is regularly wrong or empty, so
    // the bytes decide — otherwise we either refuse a file we can read or
    // accept one we cannot and find out after it has travelled.
    const sniffed = sniffType(bytes);
    if (sniffed === "image/heic") throw new UserFacingError(HEIC_ADVICE);

    // A .txt has no signature to match, so an unrecognised file is only
    // trusted when it was declared as text and reads as text.
    const declared = kindOf(String(upload.file_type));
    const kind = sniffed ? kindOf(sniffed) : declared === "text" && looksLikeText(bytes) ? "text" : null;
    if (!kind) throw new UserFacingError(UNREADABLE);
    const mediaType = sniffed ?? "text/plain";
    finalType = mediaType;

    if (kind === "image") {
      const tooBig = imageSizeReason(bytes.byteLength);
      if (tooBig) throw new UserFacingError(tooBig);
    }

    // A .txt file is already text, so it goes in the prompt rather than as an
    // attachment — cheaper, and the model reads it identically.
    const asText = kind === "text" ? bytes.toString("utf8").slice(0, 8000).trim() : "";
    if (kind === "text" && asText.length < 5) throw new UserFacingError("That file is empty.");

    const prompt = buildReportCardPrompt({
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
      reportText: asText,
      attached: kind !== "text",
      role: getRole(),
    });

    const { result } = await generateForUser<AnalysisResult>({
      childId,
      prompt,
      parse: parseAnalysisResult,
      // A report card covers every subject, so there is no grade range to
      // hold the worksheet to; the answer-key checks still run.
      audit: checkedAnalysis({ subject: "language", grade: String(child.grade) }),
      attachment: kind === "text" ? undefined : { kind, mediaType, data: bytes.toString("base64") },
    });

    const skillIds = mapToSkillIds(result);
    const { data: inserted, error: insertErr } = await supabase
      .from("learning_sessions")
      .insert({
        child_id: childId,
        input_type: "upload",
        subject: "language",
        // The file is about to be deleted, so the row records what was read
        // rather than the contents — CLAUDE.md §3: never log file contents.
        raw_input: null,
        upload_id: uploadId,
        analysis_result: result,
        top_skill_gaps: skillIds.length > 0 ? skillIds : result.whatToTeachNext,
        worksheet: result.practiceWorksheet,
        answer_key: result.answerKey,
        difficulty: result.practiceWorksheet.difficulty,
      })
      .select("id")
      .single();

    if (insertErr || !inserted) {
      console.error(`[uploads] session insert failed: ${insertErr?.code ?? "no row returned"}`);
      throw new UserFacingError(
        "The plan was written, but we couldn't save it. Please try again — if it keeps happening, let us know.",
      );
    }
    sessionId = String(inserted.id);
  } finally {
    await settle(supabase, uploadId, path, sessionId ? "done" : "failed", finalType);
  }

  revalidatePath("/dashboard");
  revalidatePath(`/progress/${childId}`);
  redirect(`/results/${sessionId}`);
}

/**
 * The promise on the privacy page, kept in code: whatever happened, the
 * file goes. If storage will not let it go right now, the row keeps saying
 * so and sweepStaleUploads() tries again later.
 *
 * Never throws. It runs in a `finally`, where an error of its own would
 * replace the one the person actually needs to hear about.
 */
async function settle(
  supabase: ReturnType<typeof getServerSupabase>,
  uploadId: string,
  path: string,
  status: "done" | "failed",
  fileType: string,
): Promise<void> {
  try {
    const gone = await removeUpload(supabase, path);
    await supabase
      .from("uploads")
      .update({ processing_status: status, deleted_after_processing: gone, file_type: fileType })
      .eq("id", uploadId);
  } catch {
    console.error("[uploads] cleanup after analysis did not complete");
  }
}

/** No NUL bytes, and it decodes as UTF-8 without replacement characters. */
function looksLikeText(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  return !bytes.toString("utf8").includes("\uFFFD");
}

export async function beginUploadAction(
  input: Parameters<typeof beginUpload>[0],
): Promise<ActionResult<{ uploadId: string; path: string; token: string }>> {
  return asResult("beginUpload", "We couldn't start that upload. Please try again.", () =>
    beginUpload(input),
  );
}

export async function analyzeUploadAction(input: { uploadId: string }): Promise<ActionResult> {
  return asResult("analyzeUpload", "We couldn't read that file. Please try again.", async () => {
    await analyzeUpload(input);
    return undefined;
  });
}
