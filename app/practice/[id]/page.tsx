import Link from "next/link";
import { notFound } from "next/navigation";
import { needsMinusKey, toPracticeItems } from "@/lib/practice";
import { loadPracticeSession } from "@/lib/practiceSession";
import { getServerSupabase } from "@/lib/supabaseServer";
import PracticeClient from "./PracticeClient";

export const dynamic = "force-dynamic";

/**
 * A saved worksheet, done on screen instead of on paper.
 *
 * Opened by the adult, inside the adult's session, on the adult's device.
 * There is no child account and nothing here talks to the model: the
 * questions were written and checked when the plan was made.
 *
 * What crosses to the browser is toPracticeItems() — the questions, and
 * how each is answered. The answers stay on the server until the adult asks
 * for them (lib/actions/practice.ts), and tests/practicePage.test.ts fails
 * if this page ever hands the browser anything else.
 */
export default async function PracticePage({ params }: { params: { id: string } }) {
  const session = await loadPracticeSession(getServerSupabase(), params.id);
  if (!session) notFound();

  if (session.isClass) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <h1 className="font-display text-3xl text-pop-night">On-screen practice is for one learner.</h1>
        <p className="mt-3 text-pop-night/80">
          {session.nickname} is a class, and a class shares one sheet of paper each rather than one
          screen. Print the worksheet instead.
        </p>
        <p className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/print/${session.sessionId}`}
            className="rounded-full border-[3px] border-pop-night bg-pop-yellow px-5 py-3 font-display text-sm text-pop-night shadow-pop-sm"
          >
            Print it
          </Link>
          <Link
            href={`/results/${session.sessionId}`}
            className="rounded-full border-[3px] border-pop-night bg-white px-5 py-3 font-display text-sm text-pop-night"
          >
            Back to the plan
          </Link>
        </p>
      </div>
    );
  }

  return (
    <PracticeClient
      sessionId={session.sessionId}
      childId={session.childId}
      nickname={session.nickname}
      items={toPracticeItems(session.worksheet, session.answerKey)}
      accommodations={session.accommodations}
      signed={needsMinusKey(session.worksheet, session.answerKey)}
      alreadyRecorded={session.closed}
    />
  );
}
