/**
 * Ontario publishes the elementary curriculum for Grades 1-8, and elementary
 * schools run to Grade 8. K-8 is the whole of it — the earlier K-6 cut was
 * ours, not the Ministry's.
 */
export type Grade = "K" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8";

export const GRADES: Grade[] = ["K", "1", "2", "3", "4", "5", "6", "7", "8"];

export function gradeName(grade: string): string {
  return grade === "K" ? "Kindergarten" : `Grade ${grade}`;
}

/**
 * Subjects the app generates plans for, named as Ontario names them.
 *
 * Reading and Writing are NOT subjects — both are strands of Language, and a
 * teacher spots the difference at once. Rows saved under the old names still
 * resolve through LEGACY_SUBJECTS in lib/curriculum.ts.
 */
export type Subject = "language" | "mathematics" | "science-technology" | "french";

/**
 * The subjects actually offered today.
 *
 * science-technology is absent on purpose: its strand names are transcribed
 * but none of its expectations are, so a plan for it would have nothing to
 * resolve against while the prompt still says to work from the Ontario
 * curriculum. It stays in the Subject union and in STORED_SUBJECTS so a
 * session already saved under it still resolves and still renders.
 *
 * Put it back here in the same commit that adds the expectations, and flip
 * `supported` in data/ontario/subjects.json with it — a test asserts the two
 * lists agree.
 */
export const SUBJECTS: Subject[] = ["language", "mathematics", "french"];

/**
 * Values accepted on the way in, including the three written before the
 * rename. Spelled out rather than spread so zod sees a literal tuple.
 */
export const STORED_SUBJECTS = [
  "language",
  "mathematics",
  "science-technology",
  "french",
  "reading",
  "writing",
  "math",
] as const;

export type StoredSubject = (typeof STORED_SUBJECTS)[number];

/**
 * Fold a stored value onto a current subject. Reading and Writing were never
 * subjects — they are Language strands — so both normalise to "language" and
 * the strand is recovered separately via lib/curriculum.ts.
 */
export function normalizeSubject(stored: StoredSubject | string): Subject {
  switch (stored) {
    case "reading":
    case "writing":
    case "language":
      return "language";
    case "math":
    case "mathematics":
      return "mathematics";
    case "science-technology":
      return "science-technology";
    case "french":
      return "french";
    default:
      return "language";
  }
}

/**
 * Ontario's own name for each subject, for anywhere a person reads one.
 * tests/subjectNames.test.ts holds these to data/ontario/subjects.json.
 */
export const SUBJECT_NAMES: Record<Subject, string> = {
  language: "Language",
  mathematics: "Mathematics",
  "science-technology": "Science and Technology",
  french: "French as a Second Language",
};

export function subjectName(stored: StoredSubject | string): string {
  return SUBJECT_NAMES[normalizeSubject(stored)];
}

export type LearningNeed = "adhd" | "dyslexia" | "anxiety" | "esl" | "other";

/**
 * Standing accommodations: what the adult does every session to make the
 * work fair. See migration 0011.
 *
 * Not a diagnosis and never rendered as one (CLAUDE.md §7). A learning need
 * is something the adult told us about the child; an accommodation is
 * something the adult does about the work. The second is a fact about the
 * sitting, which is why it can change what capture counts.
 */
export type Accommodation = "read_aloud" | "timed_never_counts" | "plain_literal_wording";

export const ACCOMMODATIONS: { id: Accommodation; label: string; hint: string }[] = [
  {
    id: "read_aloud",
    label: "I read the questions aloud",
    hint: "Counts as their own work, because reading the question is not the skill being measured.",
  },
  {
    id: "timed_never_counts",
    label: "Timed rounds never count",
    hint: "Speed is not what we are measuring for this learner.",
  },
  {
    id: "plain_literal_wording",
    label: "Plain, literal wording",
    hint: "No idioms or figures of speech in the questions.",
  },
];

export type Role = "parent" | "homeschooler" | "teacher";

export const ROLES: Role[] = ["parent", "homeschooler", "teacher"];

export function isRole(value: unknown): value is Role {
  return value === "parent" || value === "homeschooler" || value === "teacher";
}

/**
 * A profile is either one learner or a whole class.
 *
 * Both live in the same table so row-level security keeps proving ownership
 * through user_id — see the comment in supabase/schema.sql.
 */
export type LearnerKind = "student" | "class";

export const LEARNER_KINDS: LearnerKind[] = ["student", "class"];

export function isLearnerKind(v: unknown): v is LearnerKind {
  return v === "student" || v === "class";
}

export interface Child {
  id: string;
  userId: string;
  kind: LearnerKind;
  nickname: string;
  age: number | null;
  grade: Grade;
  /** ISO-style region code, e.g. "ON-CA" for Ontario, Canada. */
  location: string;
  curriculum: "ontario" | "common-core" | "other";
  learningNeeds: LearningNeed[];
  strengths: string | null;
  weaknesses: string | null;
  parentGoal: string | null;
  createdAt: string;
}

export interface ChildInput {
  kind: LearnerKind;
  nickname: string;
  age: number | null;
  grade: Grade;
  location: string;
  curriculum: Child["curriculum"];
  learningNeeds: LearningNeed[];
  accommodations: Accommodation[];
  mainConcern: string | null;
  strengths: string | null;
  weaknesses: string | null;
  parentGoal: string | null;
}

/**
 * Ontario's achievement chart — the scale on every provincial report card.
 *
 * Level 3 is the provincial standard, not a middling grade, and a teacher
 * reads these without explanation. Kept as strings so they round-trip through
 * a form and a JSON column without turning into numbers.
 */
export type AchievementLevel = "1" | "2" | "3" | "4";

export const ACHIEVEMENT_LEVELS: AchievementLevel[] = ["1", "2", "3", "4"];

export const ACHIEVEMENT_LABEL: Record<AchievementLevel, string> = {
  "1": "Below the provincial standard",
  "2": "Approaching the provincial standard",
  "3": "At the provincial standard",
  "4": "Above the provincial standard",
};

/** Short form for a chip or a dropdown row. */
export const ACHIEVEMENT_SHORT: Record<AchievementLevel, string> = {
  "1": "Below standard",
  "2": "Approaching",
  "3": "At standard",
  "4": "Above standard",
};

export function isAchievementLevel(v: unknown): v is AchievementLevel {
  return v === "1" || v === "2" || v === "3" || v === "4";
}
