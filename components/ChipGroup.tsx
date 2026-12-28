"use client";

/**
 * A row of on/off chips, each big enough for a thumb.
 *
 * 44px is the smallest target a finger reliably hits; these were 34px, which
 * on a phone is how the wrong learning need gets ticked without noticing.
 */
export default function ChipGroup<T extends string>({
  options,
  selected,
  onToggle,
  tone = "cyan",
}: {
  options: { id: T; label: string; hint?: string }[];
  selected: T[];
  onToggle: (id: T) => void;
  tone?: "cyan" | "pink";
}) {
  const on =
    tone === "pink" ? "bg-pop-pink text-pop-night" : "bg-pop-cyan text-pop-magenta";
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = selected.includes(o.id);
        return (
          <button
            key={o.id}
            type="button"
            title={o.hint}
            aria-pressed={active}
            onClick={() => onToggle(o.id)}
            className={`inline-flex min-h-[44px] items-center rounded-full border border-pop-night px-4 py-2 text-sm ${
              active ? on : "text-pop-night/80"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
