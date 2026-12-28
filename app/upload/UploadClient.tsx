"use client";

import { useState } from "react";
import LoadingState from "@/components/LoadingState";
import UploadBox from "@/components/UploadBox";
import { analyzeUploadAction, beginUploadAction } from "@/lib/actions/uploads";
import { COULD_NOT_REACH, failureOf, isRedirectSignal } from "@/lib/actionResult";
import { shrinkImage } from "@/lib/imageShrink";
import { getBrowserSupabase } from "@/lib/supabaseBrowser";
import { UPLOADS_BUCKET } from "@/lib/uploadBucket";
import { imageSizeReason, kindOf, rejectReason } from "@/lib/uploadRules";
import { gradeName } from "@/types/child";

type Stage = "preparing" | "uploading" | "reading";

const STAGE_LABEL: Record<Stage, string> = {
  preparing: "Getting the file ready…",
  uploading: "Uploading…",
  reading: "Reading it and writing the plan. It takes a minute or two, so keep this page open.",
};

export default function UploadClient({
  learners,
}: {
  learners: { id: string; nickname: string; grade: string }[];
}) {
  const [childId, setChildId] = useState(learners[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = stage !== null;

  // Same rules the server applies, checked here so the person hears about a
  // 40 MB file before waiting for it to travel.
  const localReason = file
    ? rejectReason({ type: file.type, size: file.size, name: file.name })
    : null;

  /**
   * Three steps, and the file takes the middle one alone: it goes from this
   * device straight to private storage, on a one-time permission the server
   * issued for one path. Returns the sentence to show if a step fails.
   */
  async function send(chosen: File): Promise<string | null> {
    setStage("preparing");
    const ready = await shrinkImage(chosen);
    if (kindOf(ready.type) === "image") {
      const tooBig = imageSizeReason(ready.size);
      if (tooBig) return tooBig;
    }

    const begun = await beginUploadAction({ childId, type: ready.type, size: ready.size });
    if (!begun.ok) return begun.error;

    setStage("uploading");
    const { error: putError } = await getBrowserSupabase()
      .storage.from(UPLOADS_BUCKET)
      .uploadToSignedUrl(begun.data.path, begun.data.token, ready, { contentType: ready.type });
    if (putError) return "The file didn't upload. Check your connection and try again.";

    setStage("reading");
    // Redirects to the plan when it works; only a failure comes back.
    return failureOf(await analyzeUploadAction({ uploadId: begun.data.uploadId }));
  }

  return (
    <div className="space-y-5">
      {learners.length > 1 ? (
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-pop-night/80">Whose is it?</span>
          <select
            value={childId}
            onChange={(e) => setChildId(e.target.value)}
            className="min-h-[48px] w-full rounded-xl border-[3px] border-pop-night bg-pop-cream px-3 py-2.5 outline-none focus:border-pop-night focus:bg-white focus:ring-4 focus:ring-pop-pink/30"
          >
            {learners.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname} ({gradeName(c.grade)})
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-sm text-pop-night/80">
          For <b className="text-pop-night">{learners[0]?.nickname}</b> · {gradeName(learners[0]?.grade ?? "")}
        </p>
      )}

      <UploadBox onFileReady={setFile} />

      {localReason && (
        <p className="rounded-xl border-[3px] border-pop-night bg-pop-tangerine px-3 py-2 text-sm text-pop-night">
          {localReason}
        </p>
      )}

      {stage && <LoadingState label={STAGE_LABEL[stage]} />}
      <button
        type="button"
        disabled={!file || !childId || busy || Boolean(localReason)}
        onClick={async () => {
          if (!file) return;
          setError(null);
          try {
            const failure = await send(file);
            if (failure) setError(failure);
          } catch (err) {
            if (isRedirectSignal(err)) throw err;
            setError(COULD_NOT_REACH);
          } finally {
            setStage(null);
          }
        }}
        className="min-h-[56px] w-full rounded-full border-[3px] border-pop-night bg-pop-pink px-6 py-3 font-display text-base uppercase tracking-wide text-pop-night shadow-pop transition-all hover:bg-pop-yellow disabled:opacity-50"
      >
        {busy ? "Working on it…" : "Make the plan"}
      </button>

      {error && (
        <p className="rounded-xl border-[3px] border-pop-night bg-pop-tangerine px-3 py-2 text-sm text-pop-night">
          {error}
        </p>
      )}
    </div>
  );
}
