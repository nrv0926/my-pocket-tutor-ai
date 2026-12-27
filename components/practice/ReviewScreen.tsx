"use client";

import type { PracticeItem } from "@/lib/practice";
import type { CaptureVerdict, ModeOfSupport } from "@/types/progress";

// The same words the paper version's capture card uses, on purpose: an
// adult who has done one should recognise the other.
const VERDICTS: { v: CaptureVerdict; label: string }[] = [
  { v: "correct", label: "Right" },
  { v: "wrong", label: "Wrong" },
  { v: "skipped", label: "Skipped" },
  { v: "unsure", label: "Not sure" },
];

const MODES: { m: ModeOfSupport; label: string }[] = [
  { m: "independent", label: "On their own" },
  { m: "prompted", label: "Needed a nudge" },
  { m: "modelled", label: "I showed them" },
  { m: "accommodated", label: "Help, but not this skill" },
];

const TONE: Record<CaptureVerdict, string> = {
  correct: "bg-pop-cyan",
  wrong: "bg-pop-tangerine",
  skipped: "bg-pop-cream",
  unsure: "bg-pop-yellow",
};

/**
 * Going over it together, which is when the answers arrive.
 *
 * The marks shown are a starting point. The adult was there and the screen
 * was not: a number typed with a slip of the finger, or a spoken answer they
 * want to reconsider, is theirs to change before anything is saved.
 */
export default function ReviewScreen({
  nickname,
  items,
  typed,
  expected,
  verdicts,
  onVerdict,
  mode,
  onMode,
  saving,
  error,
  onSave,
}: {
  nickname: string;
  items: PracticeItem[];
  /** What the child typed, exactly as typed. It has not left this device. */
  typed: Record<string, string>;
  /** The answers, released by the server when the adult asked for them. */
  expected: Record<string, string>;
  verdicts: Record<string, CaptureVerdict>;
  onVerdict: (itemId: string, verdict: CaptureVerdict) => void;
  mode: ModeOfSupport;
  onMode: (mode: ModeOfSupport) => void;
  saving: boolean;
  error: string | null;
  onSave: () => void;
}) {
  const right = items.filter((i) => verdicts[i.id] === "correct").length;
  const unsure = items.filter((i) => verdicts[i.id] === "unsure").length;

  return (
    <div className="mx-auto max-w-2xl px-4 pb-10 sm:px-6">
      <p className="font-display text-xs uppercase tracking-widest text-pop-magenta">All done</p>
      <h1 className="mt-1 font-display text-3xl text-pop-night">Go over it together.</h1>
      <p className="mt-2 text-lg text-pop-night/80">
        {nickname} got {right} of {items.length}.
      </p>

      <ol className="mt-6 space-y-3">
        {items.map((item, i) => {
          const verdict = verdicts[item.id] ?? "unsure";
          return (
            <li
              key={item.id}
              className={`rounded-2xl border-[3px] border-pop-night p-4 shadow-pop-sm ${TONE[verdict]}`}
            >
              <p className="whitespace-pre-wrap font-medium text-pop-night">
                <span className="mr-2 font-display text-pop-night/60">{i + 1}.</span>
                {item.prompt}
              </p>
              <p className="mt-2 text-sm text-pop-night/80">
                {item.answerMode === "number" && (
                  <>
                    Typed:{" "}
                    <strong className="break-words text-pop-night">
                      {(typed[item.id] ?? "").trim() || "nothing"}
                    </strong>
                    {" · "}
                  </>
                )}
                Answer:{" "}
                <strong className="break-words text-pop-night">{expected[item.id] || "none given"}</strong>
              </p>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Question ${i + 1}`}>
                {VERDICTS.map(({ v, label }) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={verdict === v}
                    disabled={saving}
                    onClick={() => onVerdict(item.id, v)}
                    className={`rounded-full border-[3px] border-pop-night px-3 py-1.5 text-sm font-medium ${
                      verdict === v ? "bg-pop-night text-pop-cream" : "bg-white text-pop-night"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      <label className="mt-6 block">
        <span className="mb-1 block text-sm font-medium text-pop-night/80">How did they work?</span>
        <select
          value={mode}
          disabled={saving}
          onChange={(e) => onMode(e.target.value as ModeOfSupport)}
          className="w-full rounded-xl border-[3px] border-pop-night bg-white px-3 py-2.5 text-pop-night"
        >
          {MODES.map(({ m, label }) => (
            <option key={m} value={m}>
              {label}
            </option>
          ))}
        </select>
      </label>

      {unsure > 0 && (
        <p className="mt-4 rounded-xl border-[3px] border-pop-night bg-pop-yellow px-3 py-2 text-sm text-pop-night">
          {unsure} marked &ldquo;Not sure&rdquo;. {unsure === 1 ? "It is" : "They are"} saved, and left out of
          what to teach next until you decide.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border-[3px] border-pop-night bg-pop-tangerine px-3 py-2 text-sm text-pop-night"
        >
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={onSave}
        className="mt-6 w-full rounded-full border-[3px] border-pop-night bg-pop-pink px-6 py-4 font-display text-lg text-pop-night shadow-pop-sm hover:bg-pop-yellow disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save and finish"}
      </button>
    </div>
  );
}
