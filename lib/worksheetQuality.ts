import { sameNumber } from "@/lib/answerCheck";
import { checkPassage } from "@/lib/decodableCheck";
import { checkGradeScope, numeralsIn } from "@/lib/gradeScope";
import { checkArithmeticKey } from "@/lib/keyCheck";
import { positionalId } from "@/lib/worksheetIds";
import type { Subject } from "@/types/child";
import type { QualityCounts } from "@/types/quality";
import type { AnalysisResult, LessonExtra, Worksheet, WorksheetVariant } from "@/types/session";

/**
 * The last look at a plan before it is saved and printed.
 *
 * SERVER ONLY — it reaches the transcribed curriculum through
 * lib/gradeScope.ts. tests/clientBundle.test.ts keeps it out of the browser.
 *
 * lib/analysisSchema.ts makes the shape true. This asks whether the content
 * is right, in the few places that can be checked with certainty:
 *
 *   · every question has exactly one key entry, in question order;
 *   · a key that disagrees with its own arithmetic is corrected;
 *   · a maths item outside the grade's published number range is dropped;
 *   · a decodable passage names every word above the stage it claims.
 *
 * The checks existed and were tested, and nothing called them: a worksheet
 * went from the model to the printer untouched. Each one abstains when it is
 * not certain, and when a check would leave fewer than five questions it
 * stands down rather than hand over a thin worksheet.
 */

export interface QualityReport extends QualityCounts {
  /** Key entries that were missing and filled from the question itself. */
  keysFilled: number;
  /** Words added to a decodable passage's "teach these first" list. */
  trickyWordsAdded: number;
  /** Sheets where the range check stood down rather than drop most items. */
  scopeStoodDown: number;
}

export interface AuditContext {
  subject: Subject;
  /** The grade being PLANNED, which is not always the profile's. */
  grade: string;
}

type KeyEntry = { questionId: string; answer: string };

/**
 * A sheet is not shortened below this by the range check. CLAUDE.md §5
 * promises five to eight questions, and a check that reads numerals out of
 * prose does not get to break that promise: when it would, it is likelier
 * to have misread the lesson (a unit on millilitres) than the lesson is to
 * be wrong throughout.
 */
const MIN_AFTER_SCOPE = 5;

function emptyReport(): QualityReport {
  return { keysCorrected: 0, itemsDropped: 0, keysFilled: 0, trickyWordsAdded: 0, scopeStoodDown: 0 };
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The key entry that belongs to each question: by id where one matches,
 * otherwise by position — but only an entry no other question has a claim
 * on, so one answer can never be printed under two questions, and only one
 * that agrees with the question's own short answer. Position is a guess, and
 * a guess that contradicts what the question says about itself is a
 * mispairing.
 */
function pairKeys(worksheet: Worksheet, answerKey: KeyEntry[]): (KeyEntry | null)[] {
  const ids = new Set(worksheet.questions.map((q) => q.id).filter(Boolean));
  const used = new Set<number>();

  const byId = worksheet.questions.map((q) => {
    if (!q.id) return null;
    const at = answerKey.findIndex((k, i) => !used.has(i) && k.questionId === q.id);
    if (at === -1) return null;
    used.add(at);
    return answerKey[at];
  });

  return byId.map((found, i) => {
    if (found) return found;
    const positional = answerKey[i];
    if (!positional || used.has(i) || ids.has(positional.questionId)) return null;
    const own = squash(worksheet.questions[i].answer ?? "");
    if (own && !squash(positional.answer).includes(own)) return null;
    used.add(i);
    return positional;
  });
}

/** Does a written-out key state this number anywhere? */
function mentions(key: string, value: number): boolean {
  return numeralsIn(key).some((n) => sameNumber(n, Math.abs(value)));
}

interface Item {
  prompt: string;
  /** The question's own short answer. Never shown; kept for comparison. */
  answer: string;
  /** What the answer key prints, which may be the answer with its working. */
  key: string;
  difficulty: Worksheet["difficulty"];
  outOfRange: boolean;
}

/**
 * One question and its key, checked.
 *
 * A question carries its answer twice: a short one on the question ("376")
 * and the key's, which often shows the working ("376 — no carry needed").
 * They are checked separately and kept separate. A key in prose cannot be
 * recomputed, so it is replaced only when the short answer was provably
 * wrong AND the prose never states the right number — an explanation of the
 * wrong answer is worse than a bare right one.
 *
 * Returns null for a question with no answer at all (dividing by zero).
 */
function auditItem(
  q: Worksheet["questions"][number],
  paired: KeyEntry | null,
  ctx: AuditContext,
  report: QualityReport,
): Item | null {
  let answer = (q.answer ?? "").trim();
  let key = paired?.answer.trim() ?? "";

  const own = checkArithmeticKey(q.prompt, answer);
  const right = own.computedText;
  if (own.verdict === "wrong" && right === undefined) return null;

  if (right !== undefined && own.computed !== null) {
    let corrected = false;
    if (own.verdict === "wrong") {
      answer = right;
      corrected = true;
    }
    if (key) {
      const keyed = checkArithmeticKey(q.prompt, key).verdict;
      const proseForAWrongAnswer =
        own.verdict === "wrong" && keyed === "unparsed" && !mentions(key, own.computed);
      if (keyed === "wrong" || proseForAWrongAnswer) {
        key = right;
        corrected = true;
      }
    }
    if (corrected) report.keysCorrected += 1;
    if (!answer) answer = right;
  }

  if (!key && answer) {
    key = answer;
    report.keysFilled += 1;
  }

  const scope = ctx.subject === "mathematics" ? checkGradeScope(ctx.grade, { prompt: q.prompt, answer: answer || key }) : null;
  return { prompt: q.prompt, answer, key, difficulty: q.difficulty, outOfRange: scope !== null && !scope.inScope };
}

function auditSheet(
  worksheet: Worksheet,
  answerKey: KeyEntry[],
  ctx: AuditContext,
  idFor: (index: number) => string,
  report: QualityReport,
): { worksheet: Worksheet; answerKey: KeyEntry[] } | null {
  const paired = pairKeys(worksheet, answerKey);
  const audited = worksheet.questions.map((q, i) => auditItem(q, paired[i], ctx, report));
  const items = audited.filter((item): item is Item => item !== null);
  report.itemsDropped += audited.length - items.length;

  const inRange = items.filter((item) => !item.outOfRange);
  let kept = items;
  if (inRange.length < items.length) {
    if (inRange.length >= MIN_AFTER_SCOPE) {
      report.itemsDropped += items.length - inRange.length;
      kept = inRange;
    } else {
      report.scopeStoodDown += 1;
    }
  }

  if (kept.length === 0) return null;

  return {
    worksheet: {
      ...worksheet,
      questions: kept.map((item, i) => ({
        id: idFor(i),
        prompt: item.prompt,
        answer: item.answer,
        difficulty: item.difficulty,
      })),
    },
    answerKey: kept.map((item, i) => ({ questionId: idFor(i), answer: item.key })),
  };
}

/**
 * A decodable passage must not hide a word the child cannot yet sound out.
 * Any word above the declared stage goes on the "teach these first" list,
 * so the adult meets it before the child does.
 */
function auditPassage(extra: LessonExtra, report: QualityReport): LessonExtra {
  if (extra.kind !== "decodable" || extra.stage === undefined) return extra;
  const declared = extra.trickyWords ?? [];
  const check = checkPassage(extra.items, extra.stage, declared);
  if (check.ok) return extra;
  report.trickyWordsAdded += check.violations.length;
  return { ...extra, trickyWords: [...declared, ...check.violations.map((v) => v.word)] };
}

/** Audit a whole plan. Pure: the input is not changed. */
export function auditAnalysis(
  result: AnalysisResult,
  ctx: AuditContext,
): { result: AnalysisResult; quality: QualityReport } {
  const quality = emptyReport();

  // The main worksheet is never removed. If every question on it failed a
  // check, the checks are what is wrong, and the plan is kept as it came.
  const before = { ...quality };
  const main = auditSheet(result.practiceWorksheet, result.answerKey, ctx, positionalId, quality);
  if (!main) Object.assign(quality, before);

  const variants: WorksheetVariant[] = [];
  for (const v of result.worksheetVariants ?? []) {
    const sheet = auditSheet(v.worksheet, v.answerKey, ctx, (i) => `L${v.level}q${i + 1}`, quality);
    if (sheet) variants.push({ level: v.level, ...sheet });
  }

  const extras = (result.extras ?? []).map((e) => auditPassage(e, quality));

  // Rebuilt field by field so an emptied list is left out rather than stored
  // as [], which is how the parser writes a plan that never had one.
  const { worksheetVariants: _variants, extras: _extras, ...rest } = result;
  return {
    quality,
    result: {
      ...rest,
      ...(main ? { practiceWorksheet: main.worksheet, answerKey: main.answerKey } : {}),
      ...(variants.length > 0 ? { worksheetVariants: variants } : {}),
      ...(extras.length > 0 ? { extras } : {}),
    },
  };
}
