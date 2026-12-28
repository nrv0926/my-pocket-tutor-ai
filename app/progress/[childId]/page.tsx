import LocalTime from "@/components/LocalTime";
import Link from "next/link";
import { notFound } from "next/navigation";
import NextStepCard from "@/components/NextStepCard";
import ProgressTracker from "@/components/ProgressTracker";
import { isRepeatedStruggle, summarize } from "@/lib/progressEngine";
import { getServerSupabase } from "@/lib/supabaseServer";
import { recommend, type ObservationRow } from "@/lib/recommend";
import type { ProgressRecord } from "@/types/progress";

export const dynamic = "force-dynamic";

/**
 * Per-child progress page. Four sections:
 *
 *   1. Skills practiced       — unique skills with practice counts
 *   2. Repeated struggles     — skills appearing as struggling >= 3 times
 *   3. Difficulty history     — chronological per-session difficulty
 *   4. Independence           — how often the child completed solo
 */
export default async function ChildProgressPage({
  params,
}: {
  params: { childId: string };
}) {
  const supabase = getServerSupabase();

  const [childRes, recordsRes] = await Promise.all([
    supabase
      .from("children")
      .select("id, nickname, grade, location, kind")
      .eq("id", params.childId)
      .single(),
    supabase
      .from("progress_records")
      .select(
        "id, child_id, session_id, skill, status, difficulty, parent_feedback, completed_independently, mode_of_support, notes, created_at"
      )
      .eq("child_id", params.childId)
      .order("created_at", { ascending: false }),
  ]);

  if (childRes.error || !childRes.data) notFound();
  const child = childRes.data;

  // A class has no individual next step: the evidence is per learner and
  // item_observations refuses class profiles outright.
  const isClass = child.kind === "class";

  const obsRes = isClass
    ? { data: [] }
    : await supabase
        .from("item_observations")
        .select(
          "item_id, session_id, skill_id, topic_id, mode_of_support, status, score, max_points, attempt, exclude_from_adaptation, created_at, learning_sessions!inner(closed_at, excluded_from_adaptation)"
        )
        .eq("child_id", params.childId)
        .order("created_at", { ascending: false })
        .limit(400);

  const observations: ObservationRow[] = (obsRes.data ?? []).map((r) => {
    type Joined = { closed_at: string | null; excluded_from_adaptation: boolean | null };
    const joined = r.learning_sessions as unknown as Joined | Joined[];
    const session = Array.isArray(joined) ? joined[0] : joined;
    const closedAt = session?.closed_at ?? null;
    return {
      itemId: r.item_id as string,
      sessionId: r.session_id as string,
      sessionClosedAt: closedAt,
      // The adult set this whole sitting aside (migration 0010). Still in
      // history, out of the decision.
      sessionExcluded: Boolean(session?.excluded_from_adaptation),
      skillId: (r.skill_id ?? null) as string | null,
      topicId: (r.topic_id ?? null) as string | null,
      modeOfSupport: r.mode_of_support,
      status: r.status,
      score: r.score === null ? null : Number(r.score),
      maxPoints: r.max_points === null ? null : Number(r.max_points),
      attempt: Number(r.attempt),
      excludeFromAdaptation: Boolean(r.exclude_from_adaptation),
      createdAt: r.created_at as string,
    };
  });

  const nextStep = isClass ? null : recommend(observations);

  // Read-only: what has been recorded question by question. Without it this
  // page said "No sessions yet" to an adult who had just saved a worksheet.
  const counted = observations.filter(
    (o) => o.attempt === 1 && o.sessionClosedAt && o.status === "scored" && o.maxPoints,
  );
  const sittings = new Set(counted.map((o) => o.sessionId)).size;
  const rightFirstGo = counted.filter((o) => (o.score ?? 0) >= (o.maxPoints ?? 0)).length;

  const records: ProgressRecord[] = (recordsRes.data ?? []).map((r) => ({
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
  const summary = summarize(records);

  // -------------- derived views --------------
  const practicedBySkill = new Map<
    string,
    { count: number; lastSeen: string; status: ProgressRecord["status"] }
  >();
  for (const r of records) {
    const prev = practicedBySkill.get(r.skill);
    practicedBySkill.set(r.skill, {
      count: (prev?.count ?? 0) + 1,
      lastSeen: prev && prev.lastSeen > r.createdAt ? prev.lastSeen : r.createdAt,
      status: prev?.status ?? r.status,
    });
  }

  const skillsList = [...practicedBySkill.entries()]
    .sort((a, b) => b[1].lastSeen.localeCompare(a[1].lastSeen))
    .map(([skill, v]) => ({ skill, ...v }));

  const uniqueSkills = [...new Set(records.map((r) => r.skill))];
  const repeatedStruggles = uniqueSkills.filter((s) =>
    isRepeatedStruggle(records, s, 3)
  );

  const difficultyHistory = records
    .filter((r) => r.difficulty)
    .slice(0, 12)
    .map((r) => ({
      when: r.createdAt,
      skill: r.skill,
      difficulty: r.difficulty!,
      feedback: r.parentFeedback,
    }));

  const independent = records.filter((r) => r.completedIndependently === true).length;
  const withHelp = records.filter((r) => r.completedIndependently === false).length;
  const independencePct =
    records.length === 0 ? 0 : Math.round((independent / (independent + withHelp || 1)) * 100);

  // -------------- render --------------
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-pop-magenta">
            Progress · {child.nickname}
          </p>
          <h1 className="mt-1 font-display text-3xl text-pop-night">How things are going.</h1>
          <p className="mt-1 text-sm text-pop-night/60">
            {child.grade === "K" ? "Kindergarten" : `Grade ${child.grade}`}
          </p>
        </div>
        <Link
          href={`/start?child=${params.childId}`}
          className="inline-flex min-h-[44px] items-center rounded-full bg-pop-pink px-4 py-2 text-sm font-semibold text-pop-night hover:bg-pop-yellow"
        >
          New plan
        </Link>
      </header>

      <ProgressTracker summary={summary} />

      {/* Counted evidence, ahead of the summaries: it is the only part of
          this page that says what to do rather than what happened. A class
          shows nothing — the evidence is per learner. */}
      {nextStep && (
        <div className="mt-8">
          <NextStepCard rec={nextStep} />
        </div>
      )}

      {records.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-pop-night bg-white p-8 text-center text-sm text-pop-night/60 shadow-pop-sm">
          {sittings > 0
            ? `${sittings} worksheet${sittings === 1 ? "" : "s"} recorded so far: ${rightFirstGo} of ${counted.length} questions right. Answer "too easy, just right or too hard" under a worksheet and the skills it practised show up here too.`
            : "Nothing recorded yet. Make a plan, do the worksheet and say how it went, and this page fills in."}
        </p>
      ) : (
        <div className="mt-8 space-y-6">
          {/* 1. Skills practiced */}
          <section className="rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
            <h2 className="mb-3 font-display text-xl text-pop-night">Skills practiced</h2>
            <ul className="divide-y divide-cream-200 text-sm">
              {skillsList.map((s) => (
                <li key={s.skill} className="flex items-center justify-between py-2">
                  <span className="text-pop-night">{s.skill}</span>
                  <span className="flex items-center gap-2 text-pop-night/60">
                    <span>×{s.count}</span>
                    <span className="rounded-full bg-pop-cream px-2 py-0.5 text-xs capitalize">
                      {s.status}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* 2. Repeated struggles */}
          <section className="rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
            <h2 className="mb-3 font-display text-xl text-pop-night">Repeated struggles</h2>
            {repeatedStruggles.length === 0 ? (
              <p className="text-sm text-pop-night/60">
                None right now — nothing has come up as struggling three or more times in a row.
              </p>
            ) : (
              <>
                <p className="mb-3 text-sm text-pop-night/80">
                  These skills have shown up as <strong>struggling</strong> three or
                  more times. Consider stepping back to a simpler micro-skill next session.
                </p>
                <ul className="ml-5 list-disc space-y-1 text-sm text-pop-night">
                  {repeatedStruggles.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {/* 3. Difficulty history */}
          <section className="rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
            <h2 className="mb-3 font-display text-xl text-pop-night">Difficulty history</h2>
            {difficultyHistory.length === 0 ? (
              <p className="text-sm text-pop-night/60">
                Difficulty will appear here as you complete sessions.
              </p>
            ) : (
              <ol className="space-y-2 text-sm">
                {difficultyHistory.map((d, i) => (
                  <li key={i} className="flex items-center justify-between">
                    <span className="text-pop-night/60"><LocalTime iso={d.when} dateOnly /></span>
                    <span className="flex-1 px-3 truncate text-pop-night">{d.skill}</span>
                    <span
                      className={[
                        "rounded-full px-2 py-0.5 text-xs capitalize",
                        d.difficulty === "easy"
                          ? "bg-pop-cyan text-pop-magenta"
                          : d.difficulty === "hard"
                            ? "bg-pop-tangerine text-pop-night"
                            : "bg-pop-cream text-pop-night/80",
                      ].join(" ")}
                    >
                      {d.difficulty}
                    </span>
                    {d.feedback && (
                      <span className="ml-2 text-xs text-pop-night/60">
                        ({d.feedback.replaceAll("_", " ")})
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* 4. Independence */}
          <section className="rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
            <h2 className="mb-3 font-display text-xl text-pop-night">Completed independently</h2>
            <div className="flex flex-wrap items-end gap-6">
              <div>
                <p className="font-display text-4xl text-pop-magenta">{independencePct}%</p>
                <p className="text-xs text-pop-night/60">of sessions answered solo</p>
              </div>
              <div className="text-sm text-pop-night/80">
                <p>
                  <strong>{independent}</strong> session{independent === 1 ? "" : "s"} on their own
                </p>
                <p>
                  <strong>{withHelp}</strong> session{withHelp === 1 ? "" : "s"} with help
                </p>
              </div>
            </div>
            {independencePct < 50 && independent + withHelp > 2 && (
              <p className="mt-3 text-xs text-pop-night/60">
                Tip: when independence drops below 50%, the next session&apos;s difficulty will
                step down automatically.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
