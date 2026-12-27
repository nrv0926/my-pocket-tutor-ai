"use client";

import Link from "next/link";
import { useState } from "react";
import type { Working } from "@/lib/practice";

/**
 * The one screen written for the adult. Everything after it is the child's.
 */
export default function StartScreen({
  links,
  nickname,
  typed,
  spoken,
  alreadyRecorded,
  onStart,
}: {
  links: { plan: string; print: string };
  nickname: string;
  /** Questions answered by typing a number, which mark themselves. */
  typed: number;
  /** Questions answered out loud or on paper, which the adult marks. */
  spoken: number;
  alreadyRecorded: boolean;
  onStart: (working: Working) => void;
}) {
  const [working, setWorking] = useState<Working>("alone");
  const total = typed + spoken;

  return (
    <div className="mx-auto max-w-xl px-4 py-10 sm:px-6">
      <p className="font-display text-xs uppercase tracking-widest text-pop-magenta">For the grown-up</p>
      <h1 className="mt-1 font-display text-3xl text-pop-night">Ready when {nickname} is.</h1>

      <p className="mt-3 text-pop-night/80">
        {total} {total === 1 ? "question" : "questions"}, one at a time.{" "}
        {typed > 0 && spoken > 0 && (
          <>
            {typed} {typed === 1 ? "is" : "are"} typed in and marked for you. The other {spoken}{" "}
            {spoken === 1 ? "is" : "are"} answered out loud, and you tap how it went.
          </>
        )}
        {typed > 0 && spoken === 0 && <>Each answer is typed in and marked for you.</>}
        {typed === 0 && spoken > 0 && (
          <>These are answered out loud, so stay close: you tap how each one went.</>
        )}
      </p>

      <fieldset className="mt-6 rounded-2xl border-[3px] border-pop-night bg-white p-4 shadow-pop-sm">
        <legend className="px-1 font-display text-xs uppercase tracking-widest text-pop-night/60">
          How are they working today?
        </legend>
        {(
          [
            ["alone", "On their own", "This is what tells us what to teach next."],
            ["helped", "With my help", "Kept in their history, and not counted as their own work."],
          ] as [Working, string, string][]
        ).map(([value, label, hint]) => (
          <label key={value} className="mt-2 flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-pop-cream">
            <input
              type="radio"
              name="working"
              className="mt-1 h-5 w-5 shrink-0 accent-pop-magenta"
              checked={working === value}
              onChange={() => setWorking(value)}
            />
            <span>
              <span className="block font-medium text-pop-night">{label}</span>
              <span className="block text-sm text-pop-night/70">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {alreadyRecorded && (
        <p className="mt-4 rounded-xl border-[3px] border-pop-night bg-pop-cream px-3 py-2 text-sm text-pop-night">
          This worksheet has already been recorded once. Doing it again is kept as a second try;
          the first one is what counts.
        </p>
      )}

      <button
        type="button"
        onClick={() => onStart(working)}
        className="mt-6 w-full rounded-full border-[3px] border-pop-night bg-pop-pink px-6 py-4 font-display text-lg text-pop-night shadow-pop-sm hover:bg-pop-yellow"
      >
        Start, then hand it over
      </button>

      <p className="mt-4 text-sm text-pop-night/70">
        To stop part-way, press and hold the button in the top corner. The answers stay off this
        screen until you ask for them at the end, and nothing is saved until you have gone over it
        together.
      </p>
      <p className="mt-3 text-sm">
        <Link href={links.print} className="text-pop-magenta underline">
          Print it instead
        </Link>
        {" · "}
        <Link href={links.plan} className="text-pop-magenta underline">
          Back to the plan
        </Link>
      </p>
    </div>
  );
}
