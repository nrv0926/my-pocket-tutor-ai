"use client";

import { useEffect, useRef, useState } from "react";

const HOLD_MS = 1500;

/**
 * A button for the grown-up: a tap does nothing.
 *
 * A child handed a signed-in device is a tap away from the rest of the app,
 * and from the answers. A tap is something a five-year-old does by
 * accident; a press held for a second and a half is not. This is not a
 * lock, and nothing behind it needs one — it is what stops a stray tap
 * ending the sitting or turning over the answers.
 *
 * A keyboard or a screen reader cannot hold a press, and should not have to
 * time one: from those it takes two presses instead, the first of which
 * says so.
 */
export default function HoldButton({
  label,
  onHeld,
  size = "small",
}: {
  label: string;
  onHeld: () => void;
  size?: "small" | "large";
}) {
  const [filled, setFilled] = useState(0);
  const [armed, setArmed] = useState(false);
  const started = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const held = useRef(onHeld);
  held.current = onHeld;

  const stop = () => {
    started.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setFilled(0);
  };

  const start = () => {
    if (started.current !== null) return;
    started.current = performance.now();
    const tick = () => {
      if (started.current === null) return;
      const done = (performance.now() - started.current) / HOLD_MS;
      if (done >= 1) {
        stop();
        held.current();
        return;
      }
      setFilled(done);
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  useEffect(() => stop, []);

  const shape =
    size === "large"
      ? "w-full rounded-full px-6 py-4 font-display text-base"
      : "rounded-full px-3 py-1.5 font-display text-[10px] uppercase tracking-widest";

  return (
    <button
      type="button"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onBlur={() => {
        stop();
        setArmed(false);
      }}
      onClick={(e) => {
        // detail is 0 for a click that no pointer made: Enter, Space, or a
        // screen reader's activate. A finger's tap is 1, and is ignored.
        if (e.detail !== 0) return;
        if (!armed) return setArmed(true);
        setArmed(false);
        held.current();
      }}
      className={`relative touch-none select-none overflow-hidden border-[3px] border-pop-night bg-white text-pop-night ${shape}`}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-pop-yellow"
        style={{ width: `${Math.round(filled * 100)}%` }}
      />
      <span className="relative">{armed ? "Press again to confirm" : label}</span>
      <span role="status" className="sr-only">
        {armed ? "Press again to confirm." : ""}
      </span>
    </button>
  );
}
