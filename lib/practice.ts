import { sameNumber } from "@/lib/answerCheck";
import { arrivesAt, readKey, scoreTyped } from "@/lib/typedAnswer";
import type { Accommodation } from "@/types/child";
import type { CaptureVerdict, ModeOfSupport } from "@/types/progress";
import type { Difficulty, Worksheet } from "@/types/session";

/**
 * A worksheet answered on a screen instead of on paper.
 *
 * The child reads each question on the adult's device, inside the adult's
 * session. There is no child account, no chat, and no model call while the
 * child is on the screen — the questions were written, checked and saved
 * before the screen was handed over (docs/assessment handoff: "the learner
 * can select or enter answers while the adult controls the session").
 *
 * Two kinds of question, decided here and nowhere else:
 *
 *   number  the answer is one number, so it can be typed and marked with
 *           certainty;
 *   adult   everything else — a word read aloud, a sentence, a drawing, a
 *           list. A screen cannot hear a child read, so the adult marks it,
 *           exactly as on paper.
 *
 * Pure and dependency-free, so the same rules run in the browser (to pick
 * the keyboard) and on the server (to mark). The server is the one that
 * holds the answers. How a single answer is read is lib/typedAnswer.ts.
 */

export type AnswerMode = "number" | "adult";

/** What the browser is given: the question, never its answer. */
export interface PracticeItem {
  id: string;
  prompt: string;
  difficulty: Difficulty;
  answerMode: AnswerMode;
}

type KeyEntry = { questionId: string; answer: string };

/**
 * The answer a typed response is marked against, or null when it must not
 * be marked by machine.
 *
 * A question carries a short answer of its own and the key carries one too,
 * often with its working. When both state a number they have to state the
 * same one. If they do not, one of them is wrong and we cannot know which —
 * and telling a child they were wrong when they were right is the one
 * mistake this must not make. Those go to the adult, who can see both.
 */
export function expectedAnswer(question: { answer?: string }, key: KeyEntry | undefined): string | null {
  const own = (question.answer ?? "").trim();
  const keyed = (key?.answer ?? "").trim();
  const ownKey = readKey(own);
  const keyKey = readKey(keyed);

  if (ownKey && keyKey) {
    if (!sameNumber(ownKey.value, keyKey.value)) return null;
    // Same number; keep the one that names its unit.
    return keyKey.unit && !ownKey.unit ? keyed : own;
  }
  if (ownKey) return arrivesAt(keyed, ownKey.value) === false ? null : own;
  if (keyKey) return keyed;
  return null;
}

/** What the adult is shown as the answer: the key's wording, with its working. */
export function displayAnswer(question: { answer?: string }, key: KeyEntry | undefined): string {
  return (key?.answer ?? "").trim() || (question.answer ?? "").trim();
}

function keyOf(answerKey: KeyEntry[], id: string): KeyEntry | undefined {
  return answerKey.find((k) => k.questionId === id);
}

/** The questions as the child's screen needs them. No answer leaves here. */
export function toPracticeItems(worksheet: Worksheet, answerKey: KeyEntry[]): PracticeItem[] {
  return worksheet.questions.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    difficulty: q.difficulty,
    answerMode: expectedAnswer(q, keyOf(answerKey, q.id)) === null ? "adult" : "number",
  }));
}

/**
 * Whether any typed answer on this worksheet is below zero.
 *
 * A tablet's number pad has no minus key, so a sitting with a negative
 * answer in it needs one drawn on the screen. Asked of the whole worksheet,
 * not of one question, so the key's presence says nothing about any single
 * answer.
 */
export function needsMinusKey(worksheet: Worksheet, answerKey: KeyEntry[]): boolean {
  return worksheet.questions.some((q) => {
    const expected = expectedAnswer(q, keyOf(answerKey, q.id));
    return expected !== null && (readKey(expected)?.value ?? 0) < 0;
  });
}

export type Working = "alone" | "helped";

/**
 * How the sitting counts. Reading the question aloud is not the skill being
 * measured, so a standing read-aloud accommodation still counts as the
 * child's own work — the same default the adult's capture card uses.
 */
export function modeFor(working: Working, accommodations: Accommodation[]): ModeOfSupport {
  if (working === "helped") return "prompted";
  return accommodations.includes("read_aloud") ? "accommodated" : "independent";
}

// ------------------------------------------------------- a whole sitting

export interface PracticeResult {
  itemId: string;
  /** Present for typed answers; the adult's own tap decides the rest. */
  verdict: CaptureVerdict | null;
  /** The answer, released now that the sitting is over. */
  expected: string;
}

/**
 * Mark a whole sitting. Runs on the server, where the answers are.
 *
 * Every question comes back with its answer for the review, in worksheet
 * order. Only number questions come back with a verdict; an id the
 * worksheet does not contain is ignored rather than trusted.
 */
export function markSitting(
  worksheet: Worksheet,
  answerKey: KeyEntry[],
  answers: { itemId: string; answer?: string | null }[],
): PracticeResult[] {
  const typed = new Map(answers.map((a) => [a.itemId, a.answer ?? ""]));
  return worksheet.questions.map((q) => {
    const key = keyOf(answerKey, q.id);
    const expected = expectedAnswer(q, key);
    const shown = displayAnswer(q, key);
    if (expected === null) return { itemId: q.id, verdict: null, expected: shown };
    return { itemId: q.id, verdict: scoreTyped(typed.get(q.id), expected).verdict, expected: shown };
  });
}

export interface SittingEntry {
  itemId: string;
  /** What was typed, for a number question. Ignored for any other. */
  typed?: string | null;
  /** What the adult settled on after going over it. */
  verdict: CaptureVerdict;
}

export interface SettledItem {
  itemId: string;
  verdict: CaptureVerdict;
  /** What is stored of the child's answer: a number, or nothing. */
  answer: string | null;
  /** What the machine made of a typed answer, before the adult looked. */
  suggested: CaptureVerdict | null;
}

/**
 * Turn a reviewed sitting into what gets saved. Runs on the server.
 *
 * The verdict is the adult's: they were there, and the review is where a
 * slip of the finger gets put right. What is STORED of the child's typing is
 * decided here, not by the browser, so the rule that only a number is kept
 * does not depend on the page behaving.
 *
 * Null when the entries are not exactly this worksheet's questions, once
 * each. A sitting is saved whole or not at all.
 */
export function settleSitting(
  worksheet: Worksheet,
  answerKey: KeyEntry[],
  entries: SittingEntry[],
): SettledItem[] | null {
  const byId = new Map(entries.map((e) => [e.itemId, e]));
  if (byId.size !== entries.length || entries.length !== worksheet.questions.length) return null;

  const settled: SettledItem[] = [];
  for (const q of worksheet.questions) {
    const entry = byId.get(q.id);
    if (!entry) return null;
    const expected = expectedAnswer(q, keyOf(answerKey, q.id));
    if (expected === null) {
      settled.push({ itemId: q.id, verdict: entry.verdict, answer: null, suggested: null });
    } else {
      const score = scoreTyped(entry.typed, expected);
      settled.push({ itemId: q.id, verdict: entry.verdict, answer: score.stored, suggested: score.verdict });
    }
  }
  return settled;
}
