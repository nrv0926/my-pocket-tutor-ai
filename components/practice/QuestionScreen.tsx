"use client";

import { useEffect, useRef, useState } from "react";
import type { PracticeItem } from "@/lib/practice";
import { MAX_TYPED } from "@/lib/practiceFlow";
import type { CaptureVerdict } from "@/types/progress";

const ADULT_TAPS: { verdict: CaptureVerdict; label: string }[] = [
  { verdict: "correct", label: "Got it" },
  { verdict: "wrong", label: "Not yet" },
  { verdict: "skipped", label: "Didn't try" },
  { verdict: "unsure", label: "Couldn't tell" },
];

/**
 * One question, filling the screen.
 *
 * A number is typed and "Next" moves on; nothing here says right or wrong,
 * because the answer is not on this device yet. A spoken answer is marked by
 * the grown-up on the strip underneath, which is the same four choices the
 * paper version gives them.
 *
 * "Next" sits in the same row as the answer box on purpose. A phone's number
 * pad covers the lower half of the screen and an iPhone's has no Enter key,
 * so a button below the box can end up under the keyboard with no way to
 * reach it. Whatever keeps the box in view keeps the button in view.
 *
 * An empty box cannot be sent by "Next" or by Enter — only by "I don't know
 * yet", so a question is never skipped by a stray key press.
 */
export default function QuestionScreen({
  item,
  index,
  total,
  typed,
  heard,
  signed,
  onTyped,
  onNext,
  onBack,
  onHeard,
  onPeek,
}: {
  item: PracticeItem;
  index: number;
  total: number;
  typed: string;
  /** The grown-up's earlier tap, when they have come back to this question. */
  heard: CaptureVerdict | null;
  /**
   * Offer a plus/minus key. A tablet's number pad has no minus sign, so
   * without this a below-zero answer cannot be typed on one at all.
   */
  signed: boolean;
  onTyped: (value: string) => void;
  onNext: () => void;
  onBack: (() => void) | null;
  onHeard: (verdict: CaptureVerdict) => void;
  /** Fetch this question's answer for the grown-up. Null if it failed. */
  onPeek: () => Promise<string | null>;
}) {
  const box = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [peeked, setPeeked] = useState<string | null>(null);
  const [peeking, setPeeking] = useState(false);
  const answered = typed.trim() !== "";

  useEffect(() => {
    setPeeked(null);
    setPeeking(false);
    if (item.answerMode === "number") box.current?.focus();
    else heading.current?.focus();
  }, [item.id, item.answerMode]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col px-4 pb-10 sm:px-6">
      <p className="font-display text-xs uppercase tracking-widest text-pop-night/60">
        Question {index + 1} of {total}
      </p>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`h-2 flex-1 rounded-full border-2 border-pop-night ${
              i < index ? "bg-pop-night" : i === index ? "bg-pop-pink" : "bg-white"
            }`}
          />
        ))}
      </div>

      <h1
        ref={heading}
        tabIndex={-1}
        className="mt-8 whitespace-pre-wrap break-words text-2xl font-semibold leading-relaxed text-pop-night focus-visible:outline-none sm:text-3xl"
      >
        {item.prompt}
      </h1>

      {item.answerMode === "number" ? (
        <form
          className="mt-8"
          onSubmit={(e) => {
            e.preventDefault();
            if (answered) onNext();
          }}
        >
          <label htmlFor="practice-answer" className="mb-2 block text-lg font-medium text-pop-night/80">
            Type your answer
          </label>
          <div className="flex items-stretch gap-2">
            {signed && (
              <button
                type="button"
                aria-label="Plus or minus"
                onClick={() => {
                  onTyped(typed.startsWith("-") ? typed.slice(1) : `-${typed}`);
                  box.current?.focus();
                }}
                className="shrink-0 rounded-2xl border-[3px] border-pop-night bg-white px-3 font-display text-2xl text-pop-night"
              >
                ±
              </button>
            )}
            <input
              id="practice-answer"
              ref={box}
              value={typed}
              onChange={(e) => onTyped(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={MAX_TYPED}
              className="w-full min-w-0 rounded-2xl border-[3px] border-pop-night bg-white px-3 py-3 text-center font-display text-3xl text-pop-night outline-none focus:ring-4 focus:ring-pop-pink/40 sm:text-4xl"
            />
            <button
              type="submit"
              disabled={!answered}
              className="shrink-0 rounded-2xl border-[3px] border-pop-night bg-pop-pink px-4 font-display text-lg text-pop-night shadow-pop-sm hover:bg-pop-yellow disabled:bg-white disabled:text-pop-night/40 disabled:shadow-none"
            >
              Next
            </button>
          </div>
          {!answered && (
            <button
              type="button"
              onClick={onNext}
              className="mt-4 rounded-full border-[3px] border-pop-night bg-white px-5 py-3 text-base font-medium text-pop-night hover:bg-pop-cream"
            >
              I don&apos;t know yet
            </button>
          )}
        </form>
      ) : (
        <div className="mt-8">
          <p className="text-lg font-medium text-pop-night/80">
            Say your answer out loud, or show your grown-up.
          </p>
          <div className="mt-6 rounded-2xl border-[3px] border-dashed border-pop-night/50 bg-white p-4">
            <p className="font-display text-xs uppercase tracking-widest text-pop-night/60">
              Grown-up: how did that go?
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {ADULT_TAPS.map((tap) => (
                <button
                  key={tap.verdict}
                  type="button"
                  aria-pressed={heard === tap.verdict}
                  onClick={() => onHeard(tap.verdict)}
                  className={`rounded-xl border-[3px] border-pop-night px-3 py-3 text-base font-medium hover:bg-pop-cyan ${
                    heard === tap.verdict ? "bg-pop-night text-pop-cream hover:text-pop-night" : "bg-pop-cream text-pop-night"
                  }`}
                >
                  {tap.label}
                </button>
              ))}
            </div>
            <div className="mt-3 text-sm text-pop-night/70" aria-live="polite">
              {peeked !== null ? (
                <p>
                  Answer: <strong className="text-pop-night">{peeked || "none given"}</strong>
                </p>
              ) : (
                <button
                  type="button"
                  disabled={peeking}
                  className="underline disabled:opacity-60"
                  onClick={async () => {
                    setPeeking(true);
                    const answer = await onPeek();
                    setPeeked(answer ?? "We couldn't fetch it just now.");
                    setPeeking(false);
                  }}
                >
                  {peeking ? "Fetching…" : "Show me the answer"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="mt-6 self-start text-base text-pop-night/70 underline"
        >
          Go back one
        </button>
      )}
    </div>
  );
}
