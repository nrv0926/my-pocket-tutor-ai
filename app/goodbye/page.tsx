import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Account deleted — AI Pocket Tutor",
  robots: { index: false },
};

/**
 * Where "Delete my account" lands. Public, because by the time it renders
 * there is no account to be signed in to.
 *
 * It says exactly what happened, including the one thing that may not have:
 * the sign-in email lives with our sign-in provider and, unless this
 * project has chosen to automate it (supabase/decisions), is removed by a
 * person afterwards.
 */
export default function GoodbyePage({ searchParams }: { searchParams: { email?: string } }) {
  const emailKept = searchParams.email === "kept";

  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-widest text-pop-magenta">Done</p>
      <h1 className="mt-1 font-display text-3xl text-pop-night">Your account has been deleted.</h1>

      <p className="mt-4 text-pop-night/80">
        Every profile, plan, worksheet, uploaded file and progress record is gone from our
        database and storage. There is no copy to restore from, and nothing was kept back.
      </p>

      {emailKept ? (
        <div className="mt-6 rounded-2xl border-[3px] border-pop-night bg-pop-cream p-5 text-sm text-pop-night">
          <p className="font-medium">One thing is still on file: your sign-in email address.</p>
          <p className="mt-2 text-pop-night/80">
            It is held by our sign-in provider with nothing attached to it, and we remove
            these by hand. If you want it gone today, email{" "}
            <span className="text-pop-night">privacy@aipockettutor.app</span> from that
            address. If you sign in again before then, you will start with an empty account.
          </p>
        </div>
      ) : (
        <p className="mt-4 text-pop-night/80">
          Your sign-in email address has been removed as well.
        </p>
      )}

      <p className="mt-8">
        <Link
          href="/"
          className="rounded-full border-[3px] border-pop-night bg-pop-pink px-5 py-3 font-display text-xs uppercase tracking-wide text-pop-night shadow-pop-sm hover:bg-pop-yellow"
        >
          Back to the home page
        </Link>
      </p>
    </div>
  );
}
