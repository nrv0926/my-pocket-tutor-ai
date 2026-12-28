import { forwardRef } from "react";

/**
 * Something optional, folded away until it is wanted.
 *
 * A plain <details>, so it opens without JavaScript and a screen reader
 * announces it as what it is. Fields inside a closed one still submit with
 * their form.
 */
const Fold = forwardRef<
  HTMLDetailsElement,
  { title: string; hint?: string; defaultOpen?: boolean; children: React.ReactNode }
>(function Fold({ title, hint, defaultOpen = false, children }, ref) {
  return (
    <details
      ref={ref}
      open={defaultOpen}
      className="group rounded-xl border-[3px] border-pop-night bg-pop-cream"
    >
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-medium text-pop-night [&::-webkit-details-marker]:hidden">
        <span>
          {title}
          {hint && <span className="block text-xs font-normal text-pop-night/65">{hint}</span>}
        </span>
        <span aria-hidden className="text-xl leading-none transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <div className="space-y-6 border-t-[3px] border-pop-night bg-white p-4">{children}</div>
    </details>
  );
});

export default Fold;
