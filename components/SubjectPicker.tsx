"use client";

import { SUBJECTS, SUBJECT_NAMES, type Subject } from "@/types/child";

/** What a parent calls it, under the name Ontario gives it. */
const HINT: Partial<Record<Subject, string>> = {
  language: "reading and writing",
  mathematics: "numbers, shapes, data",
  french: "as a second language",
};

const SHORT: Partial<Record<Subject, string>> = { french: "French" };

/**
 * The subjects the app writes plans for, all in view.
 *
 * Built from SUBJECTS rather than typed out: a hand-written list here went
 * on offering Science and Technology after the app stopped supporting it.
 */
export default function SubjectPicker({
  value,
  onChange,
}: {
  value: Subject;
  onChange: (subject: Subject) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium text-pop-night/80">Subject</legend>
      <div className="grid grid-cols-3 gap-2">
        {SUBJECTS.map((s) => (
          <label
            key={s}
            title={SUBJECT_NAMES[s]}
            className={`flex min-h-[56px] cursor-pointer flex-col items-center justify-center rounded-xl border-[3px] border-pop-night px-1.5 py-2 text-center has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-pop-pink/40 ${
              value === s ? "bg-pop-night text-pop-cream" : "bg-white text-pop-night"
            }`}
          >
            <input
              type="radio"
              name="subject"
              value={s}
              checked={value === s}
              onChange={() => onChange(s)}
              className="sr-only"
            />
            <span className="text-sm font-semibold leading-tight">{SHORT[s] ?? SUBJECT_NAMES[s]}</span>
            {HINT[s] && (
              <span className={`mt-0.5 text-[11px] leading-tight ${value === s ? "text-pop-cream/75" : "text-pop-night/60"}`}>
                {HINT[s]}
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
