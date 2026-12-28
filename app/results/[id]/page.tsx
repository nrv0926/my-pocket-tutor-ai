import LocalTime from "@/components/LocalTime";
import Link from "next/link";
import { notFound } from "next/navigation";
import AnalysisResultCard from "@/components/AnalysisResultCard";
import ConfirmDelete from "@/components/ConfirmDelete";
import Fold from "@/components/Fold";
import PlanBridge from "@/components/PlanBridge";
import StartAtTop from "@/components/StartAtTop";
import WorksheetWays from "@/components/WorksheetWays";
import WorksheetClient from "@/app/worksheet/[id]/WorksheetClient";
import CaptureClient from "./CaptureClient";
import type { Accommodation } from "@/components/CaptureCard";
import { getServerSupabase } from "@/lib/supabaseServer";
import { subjectName } from "@/types/child";
import type { AnalysisResult, Worksheet } from "@/types/session";

export const dynamic = "force-dynamic";

/**
 * The single landing page after an analysis. One scroll, three sections:
 *
 *   1. Analysis     — the 9-section structured plan
 *   2. Worksheet    — to do on screen (/practice) or print (/print), with
 *                     an answer-key toggle for the adult
 *   3. Feedback     — too easy / just right / too hard + completed
 *                     independently → writes progress_records
 *
 * The top offers two things only: go to the worksheet, or print the plan.
 */
export default async function ResultsPage({ params }: { params: { id: string } }) {
  const supabase = getServerSupabase();
  const { data, error } = await supabase
    .from("learning_sessions")
    .select(
      "id, child_id, subject, analysis_result, worksheet, answer_key, closed_at, excluded_from_adaptation, created_at",
    )
    .eq("id", params.id)
    .single();

  if (error || !data) notFound();

  // Whether a month already exists decides whether we offer to build one or
  // to open it. Both queries are RLS-scoped, so a session that is not theirs
  // never got this far.
  const [childRes, planRes] = await Promise.all([
    supabase
      .from("children")
      .select("nickname, kind, accommodations")
      .eq("id", data.child_id)
      .single(),
    supabase
      .from("learning_plans")
      .select("id")
      .eq("child_id", data.child_id)
      .limit(1),
  ]);
  const nickname = childRes.data?.nickname ?? "them";
  const isClass = childRes.data?.kind === "class";
  const hasPlan = (planRes.data ?? []).length > 0;

  // Once a sitting is on record, say so. The page used to offer the whole
  // marking form again with every answer pre-set to Right, which read as
  // "you still have to do this" to someone who had just done it on screen.
  const recorded = data.closed_at
    ? ((
        await supabase
          .from("item_observations")
          .select("status, score, max_points")
          .eq("session_id", data.id)
          .eq("attempt", 1)
      ).data ?? [])
    : [];
  const rightFirstGo = recorded.filter(
    (r) => r.status === "scored" && Number(r.score) >= Number(r.max_points),
  ).length;

  const result = data.analysis_result as AnalysisResult;
  const worksheet = (data.worksheet as Worksheet | null) ?? result.practiceWorksheet;
  const answerKey =
    (data.answer_key as { questionId: string; answer: string }[] | null) ??
    result.answerKey;

  const capture = (
    <CaptureClient
      sessionId={data.id}
      worksheet={worksheet}
      answerKey={answerKey}
      alreadyClosed={Boolean(data.closed_at)}
      sessionExcluded={Boolean(data.excluded_from_adaptation)}
      accommodations={(childRes.data?.accommodations ?? []) as Accommodation[]}
    />
  );

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
      <StartAtTop />
      <header className="mb-5">
        <p className="text-xs font-semibold uppercase tracking-widest text-pop-magenta">
          {nickname} · {subjectName(data.subject)}
        </p>
        <h1 className="mt-1 font-display text-3xl text-pop-night">Here&apos;s the plan.</h1>
        <p className="mt-1 text-sm text-pop-night/60">
          <LocalTime iso={data.created_at} />
        </p>
      </header>

      {/* Six buttons of equal weight sat here. Reading the plan needs none
          of them; after it there are two things to do, and the worksheet
          section below offers the screen-or-paper choice in full. */}
      <nav className="mb-6 grid gap-2 print:hidden sm:flex">
        <a
          href="#worksheet"
          className="inline-flex min-h-[48px] items-center justify-center rounded-full border-[3px] border-pop-night bg-pop-pink px-5 py-2 font-display text-xs uppercase tracking-wide text-pop-night shadow-pop-sm hover:bg-pop-yellow"
        >
          Go to the worksheet
        </a>
        <Link
          href={`/print/${data.id}`}
          className="inline-flex min-h-[48px] items-center justify-center rounded-full border-[3px] border-pop-night bg-white px-5 py-2 font-display text-xs uppercase tracking-wide text-pop-night hover:bg-pop-cream"
        >
          Print the plan
        </Link>
      </nav>

      {/* 1. Analysis */}
      <section className="mb-10">
        <AnalysisResultCard result={result} />
      </section>

      {/* 2. The month this session belongs to */}
      <section className="mb-10">
        <PlanBridge childId={data.child_id} nickname={nickname} hasPlan={hasPlan} />
      </section>

      {/* 3 + 4. Worksheet + feedback (client) */}
      <section id="worksheet" className="scroll-mt-24">
        <h2 className="mb-3 font-display text-2xl text-pop-night">Worksheet</h2>
        <WorksheetWays sessionId={data.id} nickname={nickname} isClass={isClass} />
        <WorksheetClient
          sessionId={data.id}
          childId={data.child_id}
          worksheet={worksheet}
          answerKey={answerKey}
        />
      </section>

      {/* 5. Per-question capture, for a worksheet done on paper. The adult
          fills it in; a worksheet done on screen (/practice) records itself.
          Only for one learner: a class has no individual items to observe. */}
      {!isClass && (
        <section id="capture" className="mt-10 scroll-mt-24 print:hidden">
          {data.closed_at ? (
            <div className="rounded-2xl border-[3px] border-pop-night bg-pop-lime p-5 shadow-pop-sm">
              <h2 className="font-display text-xl text-pop-night">This one is recorded.</h2>
              <p className="mt-1 text-sm text-pop-night/80">
                {recorded.length > 0 && (
                  <>
                    {nickname} got <b>{rightFirstGo} of {recorded.length}</b> right.{" "}
                  </>
                )}
                Saved <LocalTime iso={data.closed_at} />.{" "}
                {data.excluded_from_adaptation
                  ? "You marked it as not a fair test, so it stays in the history and is left out of what to teach next."
                  : "It now counts towards what to teach next."}
              </p>
              <Link
                href={`/progress/${data.child_id}`}
                className="mt-4 inline-flex min-h-[48px] items-center justify-center rounded-full border-[3px] border-pop-night bg-white px-5 py-2 font-display text-xs uppercase tracking-wide text-pop-night"
              >
                See how {nickname} is doing
              </Link>
              <div className="mt-4">
                <Fold title="Record another try" hint="Kept as a retry. The first one is what counts.">
                  {capture}
                </Fold>
              </div>
            </div>
          ) : (
            capture
          )}
        </section>
      )}

      {!data.closed_at && (
        <section id="feedback" className="mt-10 rounded-2xl border-[3px] border-pop-night bg-white p-5 text-sm text-pop-night/80 shadow-pop-sm print:hidden">
          <h2 className="font-display text-lg text-pop-night">After the worksheet</h2>
          <p className="mt-2">
            {isClass
              ? "Tell us above whether it was too easy, just right or too hard. That is what shapes the next lesson."
              : "Record how each question went above. That is what chooses the next plan."}{" "}
            <Link className="text-pop-magenta underline" href={`/progress/${data.child_id}`}>
              See how {nickname} is doing
            </Link>
          </p>
        </section>
      )}

      <section className="mt-10 print:hidden">
        <ConfirmDelete
          target={{ kind: "session", sessionId: data.id }}
          label="Delete this plan"
          consequence="This deletes the plan, its worksheet, and anything you recorded about how it went."
        />
      </section>
    </div>
  );
}
