import { notFound } from "next/navigation";
import PracticePreview from "./PracticePreview";

/**
 * On-screen practice, drivable without Supabase or a sign-in.
 *
 * The real page (/practice/[id]) needs a saved session behind auth, which
 * makes the screens impossible to look at — or to drive from a browser test
 * — without a live project. This mounts the same screens over a made-up
 * worksheet, with the three server calls answered in the browser.
 *
 * Development only: 404s in production so it never ships as a public route.
 *
 *   ?fail=score | save   the first call of that kind fails, to see the retry
 *   ?recorded=1          the "already recorded once" notice
 */
export default function PracticePreviewPage({
  searchParams,
}: {
  searchParams: { fail?: string; recorded?: string };
}) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <PracticePreview
      failFirst={searchParams.fail === "score" || searchParams.fail === "save" ? searchParams.fail : null}
      alreadyRecorded={searchParams.recorded === "1"}
    />
  );
}
