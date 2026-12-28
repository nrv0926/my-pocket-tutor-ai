"use client";

import type { ModeOfSupport } from "@/types/progress";

export type Verdict = "correct" | "wrong" | "skipped" | "unsure";

export interface CaptureRow {
  itemId: string;
  verdict: Verdict;
  mode: ModeOfSupport;
  excluded: boolean;
}

const VERDICTS: { v: Verdict; label: string; hint: string }[] = [
  { v: "correct", label: "Right", hint: "Got it" },
  { v: "wrong", label: "Wrong", hint: "Did not get it" },
  { v: "skipped", label: "Skipped", hint: "Did not try it" },
  // The honest option. A mumbled answer, handwriting she cannot read back:
  // without this she has to guess right or wrong, and a guess is worse
  // evidence than an admission. Saves as pending_review, carries no score,
  // and stays out of the decision until she confirms it.
  { v: "unsure", label: "Not sure", hint: "Could not tell — decide later" },
];

// Plain words. The difference that matters is the last one: help that did
// not hand over the thing being tested still counts as their own work.
const MODES: { m: ModeOfSupport; label: string }[] = [
  { m: "independent", label: "On their own" },
  { m: "prompted", label: "Needed a nudge" },
  { m: "modelled", label: "I showed them" },
  { m: "accommodated", label: "Help, but not this skill" },
];

/**
 * One question on the adult's record card. On a phone the four verdicts sit
 * in one row and the kind of help is a single picker, so five questions fit
 * in about two screens instead of five.
 */
export default function CaptureItem({
  number,
  prompt,
  expected,
  row,
  onChange,
}: {
  number: number;
  prompt: string;
  expected?: string;
  row: CaptureRow;
  onChange: (patch: Partial<CaptureRow>) => void;
}) {
  return (
    <li
      className={`rounded-xl border-[3px] p-3 ${
        row.excluded
          ? "border-dashed border-pop-night/40 bg-pop-cream/60"
          : "border-pop-night bg-pop-cream"
      }`}
    >
      <div className="mb-2">
        <span className="font-display text-sm text-pop-night/60">{number}.</span>{" "}
        <span className="text-pop-night">{prompt}</span>
        {expected && <p className="mt-0.5 text-sm text-pop-night/60">Expected: {expected}</p>}
      </div>

      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {VERDICTS.map((v) => (
          <button
            key={v.v}
            type="button"
            aria-pressed={row.verdict === v.v}
            title={v.hint}
            onClick={() => onChange({ verdict: v.v })}
            className={`min-h-[3rem] rounded-lg border-[3px] border-pop-night px-0.5 text-xs font-semibold leading-tight sm:text-sm ${
              row.verdict === v.v
                ? "bg-pop-cyan text-pop-night"
                : "bg-white text-pop-night/70 hover:bg-pop-cream"
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>

      <label className="mt-2 flex items-center gap-2 sm:hidden">
        <span className="shrink-0 text-sm font-semibold text-pop-night/70">Help</span>
        <select
          value={row.mode}
          onChange={(e) => onChange({ mode: e.target.value as ModeOfSupport })}
          className={`min-h-[44px] w-full rounded-lg border-[3px] border-pop-night px-2 text-base text-pop-night ${
            row.mode === "independent" ? "bg-white" : "bg-pop-pink"
          }`}
        >
          {MODES.map((m) => (
            <option key={m.m} value={m.m}>
              {m.label}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-2 hidden grid-cols-4 gap-2 sm:grid">
        {MODES.map((m) => (
          <button
            key={m.m}
            type="button"
            aria-pressed={row.mode === m.m}
            onClick={() => onChange({ mode: m.m })}
            className={`min-h-[2.75rem] rounded-lg border-[3px] border-pop-night px-2 text-xs font-semibold leading-tight ${
              row.mode === m.m
                ? "bg-pop-pink text-pop-night"
                : "bg-white text-pop-night/70 hover:bg-pop-cream"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-pop-night/70">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0"
          checked={row.excluded}
          onChange={(e) => onChange({ excluded: e.target.checked })}
        />
        Don&apos;t count this one — it doesn&apos;t test the skill
      </label>
    </li>
  );
}
