"use client";

import { SESSION_MODES } from "@/lib/sessionModes";
import type { SessionInputType } from "@/types/session";

/** The three ways in, side by side, so none of them needs scrolling to find. */
export default function SessionModePicker({
  value,
  onChange,
}: {
  value: SessionInputType;
  onChange: (mode: SessionInputType) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium text-pop-night/80">Start from</legend>
      <div className="grid grid-cols-3 gap-2">
        {SESSION_MODES.map((m) => (
          <label
            key={m.id}
            title={m.desc}
            className={`flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border-[3px] border-pop-night px-1.5 py-2 text-center text-sm font-semibold leading-tight has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-pop-pink/40 ${
              value === m.id ? "bg-pop-cyan text-pop-night" : "bg-white text-pop-night"
            }`}
          >
            <input
              type="radio"
              name="mode"
              value={m.id}
              checked={value === m.id}
              onChange={() => onChange(m.id)}
              className="sr-only"
            />
            {m.title}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
