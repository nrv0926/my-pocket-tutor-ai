"use client";

/** Asked of the grown-up, after a held press or the browser's Back button. */
export default function LeavePrompt({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  return (
    <div role="alertdialog" aria-label="Leave practice" className="mx-auto mb-4 max-w-xl px-4 sm:px-6">
      <div className="rounded-2xl border-[3px] border-pop-night bg-white p-4 shadow-pop-sm">
        <p className="font-medium text-pop-night">Leave now?</p>
        <p className="mt-1 text-sm text-pop-night/80">
          Nothing from this sitting has been saved, so it will be as if it never started.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="button"
            autoFocus
            onClick={onStay}
            className="rounded-full border-[3px] border-pop-night bg-pop-pink px-4 py-2 text-sm font-semibold text-pop-night"
          >
            Keep going
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="rounded-full border-[3px] border-pop-night bg-white px-4 py-2 text-sm font-medium text-pop-night"
          >
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}
