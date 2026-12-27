import type { AchievementLevel } from "@/types/child";
import type {
  AnalysisResult,
  Difficulty,
  Differentiation,
  ExtraKind,
  LessonExtra,
  MaterialKind,
  TeachingMaterial,
  Worksheet,
  WorksheetQuestion,
  WorksheetVariant,
} from "@/types/session";
import { OutputShapeError, isRecord, oneOf, text, textList, wholeNumber } from "@/lib/outputParse";

/**
 * What the model sent, turned into what the app can trust.
 *
 * Until now every response was `JSON.parse(text) as T` and stored as it
 * came. That is a cast, not a check: a numeric answer where a string was
 * expected, a missing section or a stray tenth one all went straight into
 * the row and failed later, in a renderer, in front of the adult.
 *
 * The rule here is the one lib/worksheetIds.ts already set for worksheets:
 * repair what can be repaired safely, refuse only what would leave the plan
 * unusable. A parent has already waited for this response, so a fourth tip
 * is trimmed rather than fatal — but a plan with no worksheet is not a plan.
 *
 * Nothing here judges whether the content is RIGHT. That is
 * lib/worksheetQuality.ts. This only makes the shape true.
 */

export const FEEDBACK_QUESTION = "Was this too easy, just right, or too hard?";

const MAX_QUESTIONS = 12;

const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];
const MATERIAL_KINDS: MaterialKind[] = ["cards", "wordList", "sentences", "script"];
const EXTRA_KINDS: ExtraKind[] = ["exitTicket", "homework", "challenge", "decodable"];
const LEVELS: AchievementLevel[] = ["1", "2", "3", "4"];

const EXTRA_TITLE: Record<ExtraKind, string> = {
  exitTicket: "Exit ticket",
  homework: "Homework",
  challenge: "Challenge",
  decodable: "Decodable story",
};

// ------------------------------------------------------------- worksheets

function parseQuestion(v: unknown): WorksheetQuestion | null {
  if (!isRecord(v)) return null;
  const prompt = text(v.prompt);
  if (!prompt) return null;
  // imageUrl is deliberately not carried over: nothing renders it, and a URL
  // chosen by a model is not something to hand a browser later.
  return {
    id: text(v.id, 40),
    prompt,
    answer: text(v.answer),
    difficulty: oneOf(v.difficulty, DIFFICULTIES) ?? "medium",
  };
}

function parseWorksheet(v: unknown): Worksheet | null {
  if (!isRecord(v) || !Array.isArray(v.questions)) return null;
  const questions = v.questions
    .map(parseQuestion)
    .filter((q): q is WorksheetQuestion => q !== null)
    .slice(0, MAX_QUESTIONS);
  if (questions.length === 0) return null;
  return {
    title: text(v.title, 200) || "Practice",
    difficulty: oneOf(v.difficulty, DIFFICULTIES) ?? "medium",
    questions,
  };
}

function parseAnswerKey(v: unknown): { questionId: string; answer: string }[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isRecord)
    .map((e) => ({ questionId: text(e.questionId, 40), answer: text(e.answer) }))
    .filter((e) => e.questionId.length > 0 || e.answer.length > 0)
    .slice(0, MAX_QUESTIONS * 2);
}

function parseVariants(v: unknown): WorksheetVariant[] {
  if (!Array.isArray(v)) return [];
  const out: WorksheetVariant[] = [];
  for (const entry of v) {
    if (!isRecord(entry)) continue;
    const level = oneOf(entry.level, LEVELS);
    const worksheet = parseWorksheet(entry.worksheet);
    // One sheet per level: the renderer keys on the level, so a second
    // "Level 2" would collide with the first rather than sit beside it.
    if (!level || !worksheet || out.some((o) => o.level === level)) continue;
    out.push({ level, worksheet, answerKey: parseAnswerKey(entry.answerKey) });
  }
  return out;
}

// ------------------------------------------------- inside HOW TO TEACH IT

function parseMaterials(v: unknown, steps: number): TeachingMaterial[] {
  if (!Array.isArray(v)) return [];
  const out: TeachingMaterial[] = [];
  for (const entry of v) {
    if (!isRecord(entry)) continue;
    const items = textList(entry.items, 60);
    if (items.length === 0) continue;
    const step = wholeNumber(entry.step);
    const note = text(entry.note, 600);
    out.push({
      label: text(entry.label, 200) || "Materials",
      kind: oneOf(entry.kind, MATERIAL_KINDS) ?? "wordList",
      // A step that does not exist is worse than none: the card would be
      // filed under an instruction the plan never gave.
      ...(step !== null && step >= 1 && step <= steps ? { step } : {}),
      ...(note ? { note } : {}),
      items,
    });
  }
  return out.slice(0, 12);
}

function parseDifferentiation(v: unknown): Differentiation | null {
  if (!isRecord(v)) return null;
  const wholeGroup = text(v.wholeGroup);
  const needsSupport = text(v.needsSupport);
  const readyForMore = text(v.readyForMore);
  // Three tracks or none. Two is a lesson with a group left out.
  if (!wholeGroup || !needsSupport || !readyForMore) return null;
  const watchFor = text(v.watchFor);
  return { wholeGroup, needsSupport, readyForMore, ...(watchFor ? { watchFor } : {}) };
}

function parseExtras(v: unknown): LessonExtra[] {
  if (!Array.isArray(v)) return [];
  const out: LessonExtra[] = [];
  for (const entry of v) {
    if (!isRecord(entry)) continue;
    const kind = oneOf(entry.kind, EXTRA_KINDS);
    const items = textList(entry.items, 12);
    if (!kind || items.length === 0 || out.some((o) => o.kind === kind)) continue;
    const note = text(entry.note, 600);
    const extra: LessonExtra = {
      kind,
      title: text(entry.title, 200) || EXTRA_TITLE[kind],
      items,
      ...(note ? { note } : {}),
    };
    if (kind === "decodable") {
      extra.trickyWords = textList(entry.trickyWords, 12, 40);
      const stage = wholeNumber(entry.stage);
      if (stage !== null && stage >= 1 && stage <= 7) extra.stage = stage;
    }
    out.push(extra);
  }
  return out;
}

// --------------------------------------------------------- the nine sections

/**
 * Parse a nine-section plan.
 *
 * Unknown keys are dropped rather than stored: nine means nine (CLAUDE.md
 * §5), and a tenth section the renderer does not know about is dead weight
 * in the row at best.
 */
export function parseAnalysisResult(raw: unknown): AnalysisResult {
  if (!isRecord(raw)) throw new OutputShapeError(["the response was not a JSON object"]);

  const issues: string[] = [];

  const whatINotice = text(raw.whatINotice);
  if (!whatINotice) issues.push("whatINotice is empty");

  const whatToTeachNext = textList(raw.whatToTeachNext, 3);
  if (whatToTeachNext.length === 0) issues.push("whatToTeachNext is empty");

  const howToTeachIt = textList(raw.howToTeachIt, 12);
  if (howToTeachIt.length === 0) issues.push("howToTeachIt is empty");

  const practiceWorksheet = parseWorksheet(raw.practiceWorksheet);
  if (!practiceWorksheet) issues.push("practiceWorksheet has no usable questions");

  if (issues.length > 0 || !practiceWorksheet) throw new OutputShapeError(issues);

  const teachingMaterials = parseMaterials(raw.teachingMaterials, howToTeachIt.length);
  const differentiation = parseDifferentiation(raw.differentiation);
  const worksheetVariants = parseVariants(raw.worksheetVariants);
  const extras = parseExtras(raw.extras);

  return {
    whatINotice,
    keySkillGaps: textList(raw.keySkillGaps, 6),
    whatToTeachNext,
    howToTeachIt,
    ...(teachingMaterials.length > 0 ? { teachingMaterials } : {}),
    ...(differentiation ? { differentiation } : {}),
    practiceWorksheet,
    answerKey: parseAnswerKey(raw.answerKey),
    ...(worksheetVariants.length > 0 ? { worksheetVariants } : {}),
    ...(extras.length > 0 ? { extras } : {}),
    parentTips: textList(raw.parentTips, 3),
    nextStepPlan: text(raw.nextStepPlan),
    // Pinned, not parsed. CLAUDE.md §5 fixes the wording, so the model's
    // paraphrase of it is never the version that gets stored.
    feedbackQuestion: FEEDBACK_QUESTION,
  };
}
