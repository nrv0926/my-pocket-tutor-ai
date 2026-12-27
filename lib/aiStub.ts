import type { Explanation } from "@/types/explain";
import type { PlanDay, WeeklyPlan } from "@/types/plan";
import type { AnalysisResult } from "@/types/session";

/**
 * Deterministic replies for when ANTHROPIC_API_KEY is unset.
 *
 * Demo mode is a supported way to run the app (DEPLOY.md §9), so each stub
 * has to be a reply the real parser accepts: it goes through the same
 * validation as a live one. The plan and explanation stubs used to be a
 * `{ note }` object, which saved as a "plan" with no weeks in it.
 */
export function stubResponse(promptVersion: string): unknown {
  if (promptVersion.startsWith("analysis@") || promptVersion.startsWith("report-card@")) {
    return ANALYSIS;
  }
  if (promptVersion.startsWith("weekly-plan@")) return weeklyPlan();
  if (promptVersion.startsWith("explain@")) return EXPLANATION;
  return { note: "AI provider not configured — returning stub response.", promptVersion };
}

const ANALYSIS: AnalysisResult = {
  whatINotice:
    "Your child is working on grade-level material but is missing some early decoding skills. With short, focused practice they should catch up quickly.",
  keySkillGaps: [
    "Reading words with consonant blends (e.g. 'frog', 'stop')",
    "Holding the short-vowel sound in CVC words",
  ],
  whatToTeachNext: [
    "Daily 5-minute blend drill (initial blends)",
    "Re-read CVC sentences for fluency, not speed",
    "One short sentence dictation per day",
  ],
  howToTeachIt: [
    "Lay out 6 blend cards face up. Say a sound, child picks the card.",
    "Read 5 short CVC sentences out loud together, then child reads alone.",
    "Dictate one sentence; child writes; you fix one thing only.",
  ],
  practiceWorksheet: {
    title: "Blends + CVC warm-up",
    difficulty: "easy",
    questions: [
      { id: "q1", prompt: "Read: frog", answer: "frog", difficulty: "easy" },
      { id: "q2", prompt: "Read: stop", answer: "stop", difficulty: "easy" },
      { id: "q3", prompt: "Fill in: ___ at  (cat/sat/mat)", answer: "any of cat/sat/mat", difficulty: "easy" },
      { id: "q4", prompt: "Write: 'The cat sat on the mat.'", answer: "The cat sat on the mat.", difficulty: "medium" },
      { id: "q5", prompt: "Read: trip", answer: "trip", difficulty: "medium" },
    ],
  },
  answerKey: [
    { questionId: "q1", answer: "frog" },
    { questionId: "q2", answer: "stop" },
    { questionId: "q3", answer: "cat / sat / mat" },
    { questionId: "q4", answer: "The cat sat on the mat." },
    { questionId: "q5", answer: "trip" },
  ],
  parentTips: [
    "Keep it under 10 minutes; stop while it's still going well.",
    "Praise effort, not speed.",
  ],
  nextStepPlan:
    "Tomorrow, repeat the blend drill but swap in 'sl', 'sn', 'sm'. Re-read today's sentences once for fluency.",
  feedbackQuestion: "Was this too easy, just right, or too hard?",
};

const EXPLANATION: Explanation = {
  plain:
    "This is a sample explanation, shown because the AI service is not connected. A real one says in two sentences what the child is learning to do.",
  example: "A real example would show one child doing this with a real word or number.",
  tryAtHome: "A real suggestion would be a five-minute activity using what is already in the house.",
};

function weeklyPlan(): WeeklyPlan {
  const days: PlanDay[] = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const focus = [
    "Initial blends",
    "Blends in short sentences",
    "Blends at the end of words",
    "Putting it together",
  ];
  return {
    weeks: focus.map((f, i) => ({
      week: (i + 1) as 1 | 2 | 3 | 4,
      focus: f,
      sessions: days.map((day) => ({
        day,
        minutes: 10 as const,
        skill: f,
        activity:
          day === "Fri"
            ? "Review the week's words together, then pick one to celebrate."
            : "Sample session — connect the AI service to get a real one.",
        parentTip: "Stop while it is still going well.",
      })),
    })),
  };
}
