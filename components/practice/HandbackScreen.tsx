"use client";

import HoldButton from "./HoldButton";

/**
 * The child is finished, and the screen changes hands.
 *
 * The answers are not here yet. They are fetched when the grown-up holds
 * the button, so a child working alone reaches the end of the worksheet and
 * not the end of the answer key.
 */
export default function HandbackScreen({
  answered,
  total,
  error,
  onBack,
  onMark,
}: {
  answered: number;
  total: number;
  error: string | null;
  onBack: () => void;
  onMark: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl px-4 pb-10 pt-6 text-center sm:px-6">
      <h1 className="font-display text-4xl text-pop-night">All done!</h1>
      <p className="mt-3 text-xl text-pop-night/80">
        {answered === total
          ? "You answered every question."
          : `You answered ${answered} of ${total} questions.`}
      </p>
      <p className="mt-1 text-xl text-pop-night/80">Now give this back to your grown{"\u2011"}up.</p>

      <button
        type="button"
        onClick={onBack}
        className="mt-6 text-base text-pop-night/70 underline"
      >
        Go back and check my answers
      </button>

      <div className="mt-10 rounded-2xl border-[3px] border-dashed border-pop-night/50 bg-white p-4 text-left">
        <p className="font-display text-xs uppercase tracking-widest text-pop-night/60">Grown-up</p>
        <p className="mt-1 text-sm text-pop-night/80">
          Press and hold to see the answers and go over it together. Nothing is saved until you say so.
        </p>
        {error && (
          <p
            role="alert"
            className="mt-3 rounded-xl border-[3px] border-pop-night bg-pop-tangerine px-3 py-2 text-sm text-pop-night"
          >
            {error} Their answers are still here.
          </p>
        )}
        <div className="mt-3">
          <HoldButton size="large" label="Hold to go over it together" onHeld={onMark} />
        </div>
      </div>
    </div>
  );
}
