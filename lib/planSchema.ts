import type { Explanation } from "@/types/explain";
import type { PlanDay, PlanSession, PlanWeek, WeeklyPlan } from "@/types/plan";
import { OutputShapeError, isRecord, text, wholeNumber } from "@/lib/outputParse";

/**
 * The two smaller responses: a four-week plan and a plain-English gloss on
 * one expectation. Same rule as lib/analysisSchema.ts — repair what is safe
 * to repair, refuse what would be unusable.
 */

const DAYS: PlanDay[] = ["Mon", "Tue", "Wed", "Thu", "Fri"];

// ---------------------------------------------------------- four-week plan

function parseDay(v: unknown): PlanDay | null {
  const s = text(v).slice(0, 3).toLowerCase();
  return DAYS.find((d) => d.toLowerCase() === s) ?? null;
}

function parsePlanSession(v: unknown): PlanSession | null {
  if (!isRecord(v)) return null;
  const day = parseDay(v.day);
  const activity = text(v.activity, 600);
  if (!day || !activity) return null;
  const minutes = wholeNumber(v.minutes);
  return {
    day,
    // Ten or fifteen and nothing else: the plan page prints the number, and
    // a session the adult cannot fit in is a session that does not happen.
    minutes: minutes !== null && minutes > 12 ? 15 : 10,
    skill: text(v.skill, 300),
    activity,
    parentTip: text(v.parentTip, 600),
  };
}

export function parseWeeklyPlan(raw: unknown): WeeklyPlan {
  if (!isRecord(raw) || !Array.isArray(raw.weeks)) {
    throw new OutputShapeError(["the plan has no weeks"]);
  }

  const weeks: PlanWeek[] = [];
  raw.weeks.forEach((entry, index) => {
    if (!isRecord(entry) || !Array.isArray(entry.sessions)) return;
    const declared = wholeNumber(entry.week);
    const week = declared !== null && declared >= 1 && declared <= 4 ? declared : index + 1;
    if (week < 1 || week > 4 || weeks.some((w) => w.week === week)) return;

    // "2:Wed" identifies a session when the adult ticks it off, so a day can
    // appear once per week. The first one wins.
    const sessions: PlanSession[] = [];
    for (const s of entry.sessions.map(parsePlanSession)) {
      if (s && !sessions.some((have) => have.day === s.day)) sessions.push(s);
    }
    if (sessions.length === 0) return;
    sessions.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));

    // The page prints the focus as the week's heading and the skill as each
    // session's title; neither may be blank.
    const focus = text(entry.focus, 300) || sessions.find((s) => s.skill)?.skill || `Week ${week}`;
    for (const s of sessions) if (!s.skill) s.skill = focus;

    weeks.push({ week: week as PlanWeek["week"], focus, sessions });
  });

  if (weeks.length === 0) throw new OutputShapeError(["the plan has no usable sessions"]);
  weeks.sort((a, b) => a.week - b.week);
  return { weeks };
}

// ------------------------------------------------------------ explanations

export function parseExplanation(raw: unknown): Explanation {
  if (!isRecord(raw)) throw new OutputShapeError(["the response was not a JSON object"]);
  const plain = text(raw.plain, 1_500);
  const example = text(raw.example, 1_500);
  const tryAtHome = text(raw.tryAtHome, 1_500);
  const missing = [
    !plain && "plain",
    !example && "example",
    !tryAtHome && "tryAtHome",
  ].filter((m): m is string => Boolean(m));
  if (missing.length > 0) throw new OutputShapeError(missing.map((m) => `${m} is empty`));
  return { plain, example, tryAtHome };
}
