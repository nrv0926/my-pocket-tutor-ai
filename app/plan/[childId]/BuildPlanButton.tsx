"use client";

import { useState } from "react";
import LoadingState from "@/components/LoadingState";
import { createWeeklyPlanAction } from "@/lib/actions/plans";
import { COULD_NOT_REACH, failureOf, isRedirectSignal } from "@/lib/actionResult";

export default function BuildPlanButton({
  childId,
  label,
}: {
  childId: string;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            // Redirects to the plan when it works; only a failure comes back.
            const failure = failureOf(await createWeeklyPlanAction({ childId }));
            if (failure) setError(failure);
          } catch (err) {
            if (isRedirectSignal(err)) throw err;
            setError(COULD_NOT_REACH);
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-full border-[3px] border-pop-night bg-pop-pink px-4 py-2.5 font-display text-xs uppercase tracking-wide text-pop-night shadow-pop-sm transition-all hover:bg-pop-yellow disabled:opacity-60"
      >
        {busy ? "Building…" : label}
      </button>
      {busy && <LoadingState label="Writing four weeks…" />}
      {error && (
        <p className="w-full rounded-xl border-[3px] border-pop-night bg-pop-tangerine px-3 py-2 text-sm text-pop-night">
          {error}
        </p>
      )}
    </div>
  );
}
