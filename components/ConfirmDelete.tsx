"use client";

import { useState } from "react";
import { deleteAccountAction } from "@/lib/actions/account";
import { deleteChildAction } from "@/lib/actions/children";
import { deleteWeeklyPlanAction } from "@/lib/actions/plans";
import { deleteSessionAction } from "@/lib/actions/deleteSession";
import { COULD_NOT_REACH, failureOf, isRedirectSignal } from "@/lib/actionResult";

export type DeleteTarget =
  | { kind: "child"; childId: string }
  | { kind: "session"; sessionId: string }
  | { kind: "plan"; planId: string }
  | { kind: "account" };

/**
 * One delete button, asked twice.
 *
 * Deleting here is permanent and there is no undo to offer, so the first
 * tap only opens the question and the page has to be told again. The whole
 * account additionally has to be typed for, because it is the one mistake
 * that takes every child's history with it.
 */
export default function ConfirmDelete({
  target,
  label,
  consequence,
}: {
  target: DeleteTarget;
  /** The button, e.g. "Delete this profile". */
  label: string;
  /** What goes, in one or two plain sentences. */
  consequence: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  const needsTyping = target.kind === "account";
  const ready = !needsTyping || typed.trim().toUpperCase() === "DELETE";

  async function run() {
    switch (target.kind) {
      case "child":
        return deleteChildAction({ childId: target.childId });
      case "session":
        return deleteSessionAction({ sessionId: target.sessionId });
      case "plan":
        return deleteWeeklyPlanAction({ planId: target.planId });
      case "account":
        return deleteAccountAction({ confirm: typed });
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border-[3px] border-pop-night bg-white px-4 py-2 text-sm font-medium text-pop-night hover:bg-pop-tangerine"
      >
        {label}
      </button>
    );
  }

  return (
    <div role="alertdialog" aria-label={label} className="rounded-xl border-[3px] border-pop-night bg-white p-4">
      <p className="font-medium text-pop-night">Are you sure?</p>
      <p className="mt-1 text-sm text-pop-night/80">{consequence} This cannot be undone.</p>

      {needsTyping && (
        <label className="mt-3 block text-sm text-pop-night/80">
          Type <strong>DELETE</strong> to confirm.
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            maxLength={12}
            className="mt-1 block w-full rounded-lg border-[3px] border-pop-night bg-pop-cream px-3 py-2 text-pop-night"
          />
        </label>
      )}

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy || !ready}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              // Redirects when it works; only a failure comes back.
              const failure = failureOf(await run());
              if (failure) setError(failure);
            } catch (err) {
              if (isRedirectSignal(err)) throw err;
              setError(COULD_NOT_REACH);
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-full border-[3px] border-pop-night bg-pop-tangerine px-4 py-2 text-sm font-semibold text-pop-night disabled:opacity-50"
        >
          {busy ? "Deleting…" : "Yes, delete it"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError(null);
          }}
          className="rounded-full border-[3px] border-pop-night bg-white px-4 py-2 text-sm font-medium text-pop-night hover:bg-pop-cream disabled:opacity-50"
        >
          Keep it
        </button>
      </div>

      {error && (
        <p className="mt-3 rounded-lg border-[3px] border-pop-night bg-pop-tangerine px-3 py-2 text-sm text-pop-night">
          {error}
        </p>
      )}
    </div>
  );
}
