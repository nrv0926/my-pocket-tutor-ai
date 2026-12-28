"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Hamburger + drop-down nav for screens below the `md` breakpoint.
 * Renders nothing visible at `md` and above — the desktop nav in
 * Header.tsx covers that range.
 *
 * Server-fetched auth state is passed in from the parent so this stays
 * a small, focused client component (no Supabase calls).
 */
interface MobileMenuProps {
  isAuthed: boolean;
  userEmail?: string | null;
}

export default function MobileMenu({ isAuthed, userEmail }: MobileMenuProps) {
  const [open, setOpen] = useState(false);

  // Close the drawer if the viewport grows past the `md` breakpoint
  // while it's open (e.g. desktop user resizing).
  useEffect(() => {
    if (!open) return;
    const mql = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setOpen(false);
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [open]);

  // Lock body scroll while the drawer is open so the page behind doesn't
  // scroll under the user's thumb.
  useEffect(() => {
    if (!open) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        onClick={() => setOpen((v) => !v)}
        className="grid h-11 w-11 place-items-center rounded-lg border-[3px] border-pop-night bg-white text-pop-night shadow-pop-sm transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none focus:outline-none focus:ring-4 focus:ring-pop-pink/40"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {open ? (
            <>
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </>
          ) : (
            <>
              <path d="M4 6h16" />
              <path d="M4 12h16" />
              <path d="M4 18h16" />
            </>
          )}
        </svg>
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            onClick={close}
            className="fixed inset-0 top-16 z-20 bg-pop-night/40"
          />
          <nav
            id="mobile-nav-panel"
            className="fixed inset-x-0 top-16 z-30 border-b-[3px] border-pop-night bg-pop-cream shadow-pop"
          >
            <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
              <ul className="space-y-1">
                {isAuthed ? (
                  <>
                    <MobileLink href="/dashboard" onClick={close}>Dashboard</MobileLink>
                    <MobileLink href="/start" onClick={close}>New plan</MobileLink>
                    <MobileLink href="/settings" onClick={close}>Settings</MobileLink>
                  </>
                ) : (
                  <>
                    <MobileLink href="/try" onClick={close}>See a sample plan</MobileLink>
                    <MobileLink href="/#who" onClick={close}>Who it&apos;s for</MobileLink>
                    <MobileLink href="/#how" onClick={close}>How it works</MobileLink>
                    <MobileLink href="/curriculum" onClick={close}>Browse the curriculum</MobileLink>
                    <MobileLink href="/pricing" onClick={close}>Pricing</MobileLink>
                    <MobileLink href="/login" onClick={close}>Sign in</MobileLink>
                  </>
                )}
              </ul>
              {isAuthed && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t-[3px] border-pop-night pt-4">
                  {userEmail && (
                    <p className="min-w-0 truncate text-xs font-medium text-pop-night/70">
                      Signed in as {userEmail}
                    </p>
                  )}
                  <form action="/auth/signout" method="post">
                    <button
                      type="submit"
                      className="min-h-[44px] rounded-full border-[3px] border-pop-night bg-white px-4 py-2 font-display text-xs uppercase tracking-wide text-pop-night"
                    >
                      Sign out
                    </button>
                  </form>
                </div>
              )}
            </div>
          </nav>
        </>
      )}
    </div>
  );
}

function MobileLink({
  href,
  onClick,
  children,
}: {
  href: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        onClick={onClick}
        className="block rounded-xl border-[3px] border-transparent px-3 py-3 font-display text-sm uppercase tracking-wide text-pop-night hover:border-pop-night hover:bg-pop-yellow"
      >
        {children}
      </Link>
    </li>
  );
}
