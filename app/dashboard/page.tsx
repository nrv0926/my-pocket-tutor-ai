import LocalTime from "@/components/LocalTime";
import Link from "next/link";
import { redirect } from "next/navigation";
import ContinueCard from "@/components/ContinueCard";
import ProgressTracker from "@/components/ProgressTracker";
import { getRole } from "@/lib/role";
import { getServerSupabase } from "@/lib/supabaseServer";
import { sweepStaleUploads } from "@/lib/uploadStorage";
import { summarize } from "@/lib/progressEngine";
import { continuityFor } from "@/lib/continuity";
import { subjectName } from "@/types/child";
import type { ProgressRecord } from "@/types/progress";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // The role decides the wording and which controls exist at all, so it is
  // asked before the first plan rather than defaulted into silently.
  if (!getRole()) redirect("/welcome?next=%2Fdashboard");

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Middleware already redirected unauthenticated users; keep this for safety.
  if (!user) return null;

  // "If something interrupts it, the file is cleared the next time you open
  // the app" (privacy page). This is that: one small query, and a call to
  // storage only when an interrupted upload is actually found.
  await sweepStaleUploads(supabase, user.id);

  // Pull the parent's children, recent sessions, and progress records in
  // parallel. RLS scopes everything to this auth.uid().
  const [childrenRes, sessionsRes, progressRes] = await Promise.all([
    supabase
      .from("children")
      .select("id, nickname, grade, location, kind")
      .order("created_at", { ascending: true }),
    supabase
      .from("learning_sessions")
      .select("id, child_id, subject, created_at, analysis_result")
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("progress_records")
      .select("id, child_id, session_id, skill, status, difficulty, parent_feedback, completed_independently, mode_of_support, notes, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const children = childrenRes.data ?? [];
  // An empty dashboard is three boxes of zeros and two buttons that both
  // mean "make a profile". A first-timer goes straight there instead.
  if (children.length === 0) redirect("/children/new");
  const sessions = sessionsRes.data ?? [];
  const progressRows: ProgressRecord[] = (progressRes.data ?? []).map((r) => ({
    id: r.id,
    childId: r.child_id,
    sessionId: r.session_id,
    skill: r.skill,
    status: r.status,
    difficulty: r.difficulty,
    parentFeedback: r.parent_feedback,
    completedIndependently: r.completed_independently,
    modeOfSupport: r.mode_of_support,
    notes: r.notes,
    createdAt: r.created_at,
  }));
  const summary = summarize(progressRows);

  // The thread to pick back up, per learner. Shaped from rows already loaded
  // above rather than a fresh query — the data was always here, it just had
  // nowhere to be said.
  const threads = new Map(
    children.map((c) => [c.id, continuityFor(c.id, sessions, progressRows)])
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-pop-magenta">
            Your dashboard
          </p>
          <h1 className="mt-1 font-display text-3xl text-pop-night">Welcome back.</h1>
          <p className="mt-1 truncate text-sm text-pop-night/60">{user.email}</p>
        </div>
        <Link
          href="/start"
          className="inline-flex min-h-[48px] items-center justify-center rounded-full border-[3px] border-pop-night bg-pop-pink px-6 py-2.5 font-display text-sm uppercase tracking-wide text-pop-night shadow-pop-sm hover:bg-pop-yellow"
        >
          Make a new plan
        </Link>
      </header>

      <div className="grid gap-6 md:grid-cols-3">
        <section className="min-w-0 md:col-span-2">
          <h2 className="mb-3 font-display text-xl text-pop-night">Your learners</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {children.map((c) => (
              <li key={c.id} className="flex min-w-0">
                <ContinueCard
                  nickname={c.nickname}
                  grade={c.grade}
                  kind={(c.kind ?? "student") as "student" | "class"}
                  continuity={threads.get(c.id)!}
                />
              </li>
            ))}
            <li className="flex">
              <Link
                href="/children/new"
                className="flex min-h-[56px] w-full items-center justify-center rounded-2xl border border-dashed border-pop-night bg-pop-cream p-4 text-sm text-pop-night/80 hover:bg-white"
              >
                + Add another profile
              </Link>
            </li>
          </ul>

          <h2 className="mb-3 mt-8 font-display text-xl text-pop-night">Recent sessions</h2>
          {sessions.length === 0 ? (
            <p className="text-sm text-pop-night/60">
              Your recent sessions will appear here.
            </p>
          ) : (
            <ul className="space-y-2">
              {sessions.map((s) => {
                const title =
                  (s.analysis_result as { whatINotice?: string } | null)?.whatINotice?.slice(0, 80) ??
                  `${s.subject} session`;
                return (
                  <li key={s.id}>
                    <Link
                      href={`/results/${s.id}`}
                      className="flex items-center justify-between gap-4 rounded-xl border-[3px] border-pop-night bg-white p-4 text-sm shadow-pop-sm hover:bg-pop-cream"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-pop-night">{title}</span>
                        <span className="block text-xs text-pop-night/60">
                          {subjectName(s.subject)} · <LocalTime iso={s.created_at} />
                        </span>
                      </span>
                      <span className="shrink-0 text-pop-magenta">Open</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="min-w-0">
          <h2 className="mb-3 font-display text-xl text-pop-night">Progress</h2>
          <ProgressTracker summary={summary} />
        </aside>
      </div>
    </div>
  );
}
