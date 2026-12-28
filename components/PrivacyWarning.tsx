"use client";

import { useState } from "react";

/**
 * MUST appear before any file upload. Cannot be bypassed via a setting.
 * The parent ticks "this is safe to analyze" — the upload UI stays disabled
 * until they do.
 */
export default function PrivacyWarning({
  onConfirm,
}: {
  onConfirm: (confirmed: boolean) => void;
}) {
  const [checked, setChecked] = useState(false);

  return (
    <section
      className="rounded-2xl border border-pop-night bg-pop-tangerine p-5 text-pop-night"
      aria-label="Privacy reminder"
    >
      <h3 className="font-display text-lg">Before you upload</h3>
      <p className="mt-2 text-sm text-pop-night/80">
        Please remove or cover any personal information such as your child&apos;s
        full name, school name, address, student number, phone number, or
        anything else that could identify them. <strong>Is this safe to
        analyze?</strong>
      </p>
      <label className="mt-4 flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border-[3px] border-pop-night bg-white p-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-6 w-6 shrink-0 rounded border-pop-night text-pop-magenta focus:ring-forest-500"
          checked={checked}
          onChange={(e) => {
            setChecked(e.target.checked);
            onConfirm(e.target.checked);
          }}
        />
        <span>
          I&apos;ve checked the file. It does not contain identifying information,
          and I&apos;m okay with sharing it for analysis.
        </span>
      </label>
    </section>
  );
}
