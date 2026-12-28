"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NOT_YOURS, SIGNED_OUT, UserFacingError, asResult } from "@/lib/actionErrors";
import type { ActionResult } from "@/lib/actionResult";
import { parseAnalysisResult } from "@/lib/analysisSchema";
import { generateForUser } from "@/lib/generation";
import { checkedAnalysis } from "@/lib/planChecks";
import {
  buildAnalysisPrompt,
  buildReportCardPrompt,
  type RecentFeedbackEntry,
} from "@/lib/prompts";
import { INDEPENDENT_MODES } from "@/types/progress";
import { getRole } from "@/lib/role";
import { mapToSkillIds, skillLabel } from "@/lib/skillGapEngine";
import { getServerSupabase } from "@/lib/supabaseServer";
import { findExpectation } from "@/lib/curriculum";
import {
  continuumCovers,
  continuumFor,
  nextGradeFor,
} from "@/lib/foundationsContinuum";
import type { ItemEvidenceRow, PreviousSession } from "@/lib/prompts";
import type { GradeId } from "@/types/curriculum";
import type { Accommodation, Grade, LearningNeed, Subject } from "@/types/child";
import {
  STORED_SUBJECTS,
  SUBJECTS,
  SUBJECT_NAMES,
  normalizeSubject,
  type AchievementLevel,
  type StoredSubject,
} from "@/types/child";
import {
  extraOfferedFor,
  type AnalysisResult,
  type Difficulty,
  type ExtraKind,
  type SessionInputType,
} from "@/types/session";
import type { ParentFeedback } from "@/types/progress";

/**
 * Single end-to-end MVP path:
 *
 *   paste text  →  generate  →  check  →  save the session  →  /results/[id]
 *
 * Inputs validated. RLS scopes child reads to the parent. Uploaded files
 * are not handled here — see lib/actions/uploads.ts.
 *
 * Nothing the model writes is stored as it arrived: generateForUser() runs
 * it through parseAnalysisResult (the shape) and checkedAnalysis (the
 * content) first.
 */
const InputSchema = z.object({
  childId: z.string().uuid(),
  inputType: z.enum(["paste", "upload", "description", "plan"]),
  subject: z.enum(STORED_SUBJECTS),
  expectationCode: z.string().max(12).nullable().optional(),
  expectationProgram: z.enum(["core", "extended", "immersion"]).nullable().optional(),
  planGrade: z.enum(["K", "1", "2", "3", "4", "5", "6", "7", "8"]).nullable().optional(),
  achievementLevel: z.enum(["1", "2", "3", "4"]).nullable().optional(),
  // partialRecord: a class names only the levels it contains. A plain
  // record keyed by an enum demands every key, which would refuse nearly
  // every real class (tests/createLearningSession.test.ts).
  achievementSpread: z
    .partialRecord(z.enum(["1", "2", "3", "4"]), z.number().int().min(0).max(60))
    .nullable()
    .optional(),
  worksheetLevels: z.array(z.enum(["1", "2", "3", "4"])).max(4).optional(),
  extras: z
    .array(z.enum(["exitTicket", "homework", "challenge", "decodable"]))
    .max(4)
    .optional(),
  text: z.string().max(8000),
})
  /**
   * "plan" is the mode for an adult who already knows what to teach: she
   * picked the expectation, so there is no concern to describe and the box
   * stays empty. Every other mode is diagnostic and has nothing to work
   * from without it.
   */
  .refine((v) => v.inputType !== "plan" || !!v.expectationCode, {
    message: "Choose what to teach, or tell us what's going on.",
    path: ["expectationCode"],
  })
  .refine((v) => v.inputType === "plan" || v.text.trim().length >= 5, {
    message: "Tell us a little more so we can help.",
    path: ["text"],
  })
  // Optional does not mean "anything". Two characters is a slip, not a note.
  .refine((v) => v.text.trim().length === 0 || v.text.trim().length >= 5, {
    message: "Tell us a little more so we can help.",
    path: ["text"],
  });

export async function createLearningSession(input: {
  childId: string;
  inputType: SessionInputType;
  /** Accepts the legacy names too; normalised before anything downstream. */
  subject: StoredSubject;
  /** Optional Ontario expectation code the adult chose to target, e.g. "B2.1". */
  expectationCode?: string | null;
  /** FSL only — which program that code belongs to. */
  expectationProgram?: "core" | "extended" | "immersion" | null;
  /**
   * Plan at a different grade than the profile sits in — the group that is
   * behind is the whole reason a teacher reaches for a lower grade. Null
   * means "use the profile's grade", which is the ordinary case.
   */
  planGrade?: GradeId | null;
  /** Ontario achievement level the learner is working at, if stated. */
  achievementLevel?: AchievementLevel | null;
  /** For a class: how many students sit at each level. */
  achievementSpread?: Partial<Record<AchievementLevel, number>> | null;
  /**
   * Give each of these levels its own worksheet. One lesson, several
   * worksheets — the class is taught together and practises apart.
   */
  worksheetLevels?: AchievementLevel[];
  /** Extra materials the adult ticked. Never volunteered. */
  extras?: ExtraKind[];
  text: string;
}) {
  const parsed = InputSchema.parse(input);

  const supabase = getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new UserFacingError(SIGNED_OUT);

  // RLS: this select returns no rows if the child isn't this parent's, so
  // we don't need a separate ownership check.
  const { data: child, error: childErr } = await supabase
    .from("children")
    .select("grade, age, curriculum, learning_needs, accommodations, strengths, weaknesses, parent_goal")
    .eq("id", parsed.childId)
    .single();
  if (childErr || !child) throw new UserFacingError(NOT_YOURS);

  const childForPrompt = {
    grade: child.grade as Grade,
    age: child.age ?? null,
    curriculum: child.curriculum as "ontario" | "common-core" | "other",
    learningNeeds: (child.learning_needs ?? []) as LearningNeed[],
    accommodations: (child.accommodations ?? []) as Accommodation[],
    strengths: child.strengths ?? null,
    weaknesses: child.weaknesses ?? null,
    parentGoal: child.parent_goal ?? null,
  };

  // Pull the most recent progress rows so the model can calibrate difficulty
  // against the parent's actual reactions, not just the current input. RLS
  // already restricts this to the signed-in parent's children.
  const { data: recentRows } = await supabase
    .from("progress_records")
    .select("created_at, skill, difficulty, parent_feedback, completed_independently")
    .eq("child_id", parsed.childId)
    .order("created_at", { ascending: false })
    .limit(5);

  const recentFeedback: RecentFeedbackEntry[] = (recentRows ?? []).map((r) => ({
    createdAt: r.created_at as string,
    skill: r.skill as string,
    difficulty: (r.difficulty ?? null) as Difficulty | null,
    parentFeedback: (r.parent_feedback ?? null) as ParentFeedback | null,
    completedIndependently: (r.completed_independently ?? null) as boolean | null,
  }));

  // Per-question evidence, which is what "she can multiply by ten and
  // cannot break a number apart" is made of. Only what counts: the first
  // attempt, scored, done unaided (or with help that did not supply the
  // skill), not flagged as off-target, from a session the adult closed.
  const { data: evidenceRows } = await supabase
    .from("item_observations")
    .select("topic_id, session_id, score, max_points, learning_sessions!inner(closed_at)")
    .eq("child_id", parsed.childId)
    .eq("attempt", 1)
    .eq("status", "scored")
    .eq("exclude_from_adaptation", false)
    .in("mode_of_support", INDEPENDENT_MODES)
    .not("learning_sessions.closed_at", "is", null)
    .order("created_at", { ascending: false })
    .limit(120);

  const itemEvidence: ItemEvidenceRow[] = (evidenceRows ?? []).map((r) => ({
    topicId: (r.topic_id ?? null) as string | null,
    label: r.topic_id ? skillLabel(r.topic_id as string) : null,
    sessionId: r.session_id as string,
    score: Number(r.score),
    maxPoints: Number(r.max_points),
  }));

  // The last plan for this child. Session two should continue session one,
  // not re-teach it — feedback alone never carried what was actually taught.
  const { data: lastRows } = await supabase
    .from("learning_sessions")
    .select("created_at, subject, analysis_result")
    .eq("child_id", parsed.childId)
    .order("created_at", { ascending: false })
    .limit(1);

  const lastRow = lastRows?.[0];
  const lastAnalysis = lastRow?.analysis_result as AnalysisResult | undefined;
  const previous: PreviousSession | null = lastRow && lastAnalysis
    ? {
        createdAt: lastRow.created_at as string,
        subject: String(lastRow.subject),
        taught: lastAnalysis.whatToTeachNext ?? [],
        nextStepPlan: lastAnalysis.nextStepPlan ?? "",
        difficulty: lastAnalysis.practiceWorksheet?.difficulty ?? null,
      }
    : null;

  // Ontario's own K-4 reading progression, so "the next rung" is theirs.
  const grade = child.grade as string;
  const progression = continuumCovers(grade)
    ? {
        current: continuumFor(grade),
        next: (() => {
          const up = nextGradeFor(grade);
          return up ? continuumFor(up) : [];
        })(),
      }
    : null;

  const role = getRole();

  // Rows written before the taxonomy fix stored Reading/Writing as subjects.
  const subject = normalizeSubject(parsed.subject);

  // The schema above accepts every subject a saved row can hold, so an old
  // session still opens. A NEW plan is only written for a subject with
  // expectations transcribed behind it (CLAUDE.md §6): a form once went on
  // offering Science and Technology after the app had stopped supporting it.
  if (!SUBJECTS.includes(subject)) {
    throw new UserFacingError(
      `We don't write plans for ${SUBJECT_NAMES[subject]} yet. Choose ${SUBJECTS.map((s) => SUBJECT_NAMES[s]).join(", ")}.`,
    );
  }

  // The grade the plan is aimed at, which is not always the grade on the
  // profile. Looking the code up under the profile's grade instead would
  // silently drop every deliberately stepped-down expectation, because
  // B1.1 at Grade 1 is a different expectation from B1.1 at Grade 3.
  const planGrade = (parsed.planGrade ?? child.grade) as GradeId;

  // Resolve the chosen code to its published wording. Looked up rather than
  // passed through, so the prompt can never carry a code the curriculum does
  // not actually contain (CLAUDE.md §6).
  const expectation = parsed.expectationCode
    ? findExpectation(
        subject,
        planGrade,
        parsed.expectationCode,
        parsed.expectationProgram ?? undefined
      )
    : null;

  const prompt =
    parsed.inputType === "paste"
      ? buildReportCardPrompt({
          child: childForPrompt,
          reportText: parsed.text,
          role,
          recentFeedback,
          itemEvidence,
        })
      : buildAnalysisPrompt({
          child: childForPrompt,
          subject: subject,
          parentInput: parsed.text.trim(),
          role,
          expectation,
          planGrade: planGrade === child.grade ? null : planGrade,
          achievementLevel: parsed.achievementLevel ?? null,
          achievementSpread: parsed.achievementSpread ?? null,
          // Only levels the room actually contains. Asking for a worksheet
          // at a level nobody sits at spends tokens on paper for no one.
          worksheetLevels: (parsed.worksheetLevels ?? []).filter(
            (l) => !parsed.achievementSpread || (parsed.achievementSpread[l] ?? 0) > 0
          ),
          // Only extras this subject offers. The picker hides the rest,
          // but a tick can outlive a subject change on a stale form.
          extras: (parsed.extras ?? []).filter((k) => extraOfferedFor(k, subject)),
          previous,
          progression,
          recentFeedback,
          itemEvidence,
        });

  // Quota, the model call, the shape check, the content checks and the log
  // line, in that order (lib/generation.ts). The ids on the questions are
  // the server's: item_observations.item_id points at them.
  const { result } = await generateForUser<AnalysisResult>({
    childId: parsed.childId,
    prompt,
    parse: parseAnalysisResult,
    audit: checkedAnalysis({ subject, grade: planGrade }),
  });
  const skillIds = mapToSkillIds(result);

  const { data: inserted, error: insertErr } = await supabase
    .from("learning_sessions")
    .insert({
      child_id: parsed.childId,
      input_type: parsed.inputType,
      subject,
      raw_input: parsed.text.trim() || null,
      analysis_result: result,
      top_skill_gaps: skillIds.length > 0 ? skillIds : result.whatToTeachNext,
      worksheet: result.practiceWorksheet,
      answer_key: result.answerKey,
      difficulty: result.practiceWorksheet.difficulty,
    })
    .select("id")
    .single();

  if (insertErr || !inserted) {
    // The code, never the message: a constraint message can quote the row.
    console.error(`[sessions] insert failed: ${insertErr?.code ?? "no row returned"}`);
    throw new UserFacingError(
      "The plan was written, but we couldn't save it. Please try again — if it keeps happening, let us know.",
    );
  }

  revalidatePath("/dashboard");
  revalidatePath(`/progress/${parsed.childId}`);

  // redirect() throws an internal NEXT_REDIRECT signal, which asResult()
  // passes through untouched.
  redirect(`/results/${inserted.id}`);
}

/**
 * What the form calls. Same work; a failure comes back as a sentence
 * instead of being thrown, because production replaces a thrown message
 * with a digest (lib/actionResult.ts).
 */
export async function createLearningSessionAction(
  input: Parameters<typeof createLearningSession>[0],
): Promise<ActionResult> {
  return asResult(
    "createLearningSession",
    "We couldn't build that plan. Please try again.",
    async () => {
      await createLearningSession(input);
      return undefined;
    },
  );
}
