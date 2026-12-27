import "server-only";

import type { getServerSupabase } from "@/lib/supabaseServer";
import type { Accommodation } from "@/types/child";
import type { AnalysisResult, Worksheet } from "@/types/session";

type Supabase = ReturnType<typeof getServerSupabase>;

export interface PracticeSession {
  sessionId: string;
  childId: string;
  nickname: string;
  isClass: boolean;
  accommodations: Accommodation[];
  /** Already recorded once. Doing it again is kept as a second try. */
  closed: boolean;
  worksheet: Worksheet;
  answerKey: { questionId: string; answer: string }[];
}

/**
 * A saved worksheet and the learner it belongs to, read as the signed-in
 * person. Row-level security scopes both reads, so a session that is not
 * theirs comes back as null rather than as a hint that it exists.
 *
 * The answers are in what this returns. It is for the server: the page and
 * the actions each hand the browser only what lib/practice.ts lets through.
 */
export async function loadPracticeSession(
  supabase: Supabase,
  sessionId: string,
): Promise<PracticeSession | null> {
  const { data: session, error } = await supabase
    .from("learning_sessions")
    .select("id, child_id, worksheet, answer_key, analysis_result, closed_at")
    .eq("id", sessionId)
    .single();
  if (error || !session) return null;

  const { data: child, error: childErr } = await supabase
    .from("children")
    .select("nickname, kind, accommodations")
    .eq("id", session.child_id)
    .single();
  if (childErr || !child) return null;

  const analysis = (session.analysis_result ?? null) as AnalysisResult | null;
  const worksheet = (session.worksheet as Worksheet | null) ?? analysis?.practiceWorksheet ?? null;
  if (!worksheet || !Array.isArray(worksheet.questions) || worksheet.questions.length === 0) return null;

  return {
    sessionId: String(session.id),
    childId: String(session.child_id),
    nickname: String(child.nickname),
    isClass: child.kind === "class",
    accommodations: (child.accommodations ?? []) as Accommodation[],
    closed: Boolean(session.closed_at),
    worksheet,
    answerKey:
      (session.answer_key as { questionId: string; answer: string }[] | null) ?? analysis?.answerKey ?? [],
  };
}
