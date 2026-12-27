import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { findExpectation } from "@/lib/curriculum";
import { wholeNumberCeiling } from "@/lib/gradeScope";
import {
  NINE_SECTION_OUTPUT_SCHEMA,
  SYSTEM_PROMPT,
  SYSTEM_PROMPT_VERSION,
  buildAnalysisPrompt,
  buildExplainPrompt,
  buildReportCardPrompt,
  buildWeeklyPlanPrompt,
  childContext,
  numberRangeContext,
  type PromptChild,
} from "@/lib/prompts";
import { buildWorksheetPrompt } from "@/prompts/worksheetPrompt";

/**
 * CLAUDE.md §4: "change the version string when you change the prompt."
 *
 * tests/promptContract.test.ts says of this rule "we can't detect a missed
 * bump from here". This file can. Each prompt is built from fixed inputs and
 * hashed, and the hash is recorded against the version. Change the wording
 * and keep the version, and the hash no longer matches the one on record.
 *
 * To change a prompt on purpose: edit it, bump its version, run this test,
 * and copy the fingerprint it prints into tests/promptFingerprints.json.
 * SYSTEM_PROMPT sits in front of every task prompt, so changing it means
 * bumping every one of them — which is correct: every one of them changed.
 */

const recorded = JSON.parse(readFileSync("tests/promptFingerprints.json", "utf8")) as Record<string, string>;

const child: PromptChild = {
  grade: "3",
  age: 8,
  curriculum: "ontario",
  learningNeeds: ["dyslexia"],
  strengths: "Loves being read to.",
  weaknesses: "Sounding out new words.",
  parentGoal: "Read a chapter book by summer.",
};

const maths = findExpectation("mathematics", "3", "B2.1")!;
const language = findExpectation("language", "1", "B2.1")!;

type Built = { system: string; user: string; version: string };
const families: Record<string, Built[]> = {
  analysis: [
    buildAnalysisPrompt({ child, subject: "language", parentInput: "Hesitates on words with blends.", role: "parent" }),
    buildAnalysisPrompt({
      child: { ...child, accommodations: ["plain_literal_wording"] },
      subject: "mathematics",
      parentInput: "",
      role: "teacher",
      expectation: maths,
      achievementSpread: { "2": 6, "3": 14, "4": 4 },
      worksheetLevels: ["2", "3", "4"],
      extras: ["exitTicket", "homework", "challenge"],
    }),
    buildAnalysisPrompt({
      child,
      subject: "language",
      parentInput: "",
      role: "homeschooler",
      expectation: language,
      planGrade: "1",
      achievementLevel: "2",
      extras: ["decodable"],
    }),
  ],
  "report-card": [
    buildReportCardPrompt({ child, reportText: "Reads grade-level text with support.", role: "parent" }),
    buildReportCardPrompt({ child, reportText: "", attached: true, role: "teacher" }),
  ],
  "weekly-plan": [buildWeeklyPlanPrompt({ child, topSkillGaps: ["cvc-words", "initial-blends"] })],
  explain: [
    buildExplainPrompt({ code: maths.code, text: maths.text, grade: "3", subject: "mathematics", strandName: maths.strandName }),
  ],
  worksheet: [
    buildWorksheetPrompt({ child, skillId: "cvc-words", skillLabel: "CVC words", difficulty: "easy" }),
  ],
};

const fingerprint = (builds: Built[]) =>
  createHash("sha256")
    .update(builds.map((b) => `${b.system}\n\u0000\n${b.user}`).join("\n\u0001\n"))
    .digest("hex")
    .slice(0, 16);

describe("a prompt cannot change without its version changing", () => {
  it("the system prompt", () => {
    const actual = createHash("sha256").update(SYSTEM_PROMPT).digest("hex").slice(0, 16);
    expect(
      recorded[SYSTEM_PROMPT_VERSION],
      `SYSTEM_PROMPT changed, or its version did. Record "${SYSTEM_PROMPT_VERSION}": "${actual}" — after bumping the version if the wording changed.`,
    ).toBe(actual);
  });

  for (const [family, builds] of Object.entries(families)) {
    it(`the ${family} prompt`, () => {
      const version = builds[0].version;
      expect(builds.every((b) => b.version === version)).toBe(true);
      expect(version.startsWith(`${family}@`)).toBe(true);
      const actual = fingerprint(builds);
      expect(
        recorded[version],
        `The ${family} prompt's wording and its version are out of step. If you changed the wording, bump the version; then record "${version}": "${actual}".`,
      ).toBe(actual);
    });
  }

  it("keeps one fingerprint per prompt, for the version in use", () => {
    const inUse = [SYSTEM_PROMPT_VERSION, ...Object.values(families).map((b) => b[0].version)];
    expect(Object.keys(recorded).sort()).toEqual([...inUse].sort());
  });
});

describe("what the prompts say, since December 2026", () => {
  const flat = SYSTEM_PROMPT.replace(/\s+/g, " ");

  it("covers Kindergarten to Grade 8, which is what the app offers", () => {
    expect(flat).toMatch(/K–8 learning coach/);
    expect(flat).toMatch(/Kindergarten to Grade 8/);
    expect(SYSTEM_PROMPT).not.toMatch(/K–6/);
  });

  it("names subjects as Ontario does, and reading and writing as strands of Language", () => {
    expect(flat).toMatch(/Language, Mathematics, French as a Second Language/);
    expect(flat).toMatch(/Reading and writing are strands inside Language, not subjects/);
    expect(flat).not.toMatch(/strands: Language, Reading, Writing, Math/);
  });

  it("forbids citing an expectation code it was not handed", () => {
    expect(flat).toMatch(/Never cite an expectation code you were not given/);
  });

  it("asks a decodable passage to declare its stage, so it can be checked against it", () => {
    expect(NINE_SECTION_OUTPUT_SCHEMA).toMatch(/"stage": number/);
    const withPassage = families.analysis[2].system;
    expect(withPassage).toMatch(/"stage"/);
    expect(withPassage.replace(/\s+/g, " ")).toMatch(/Every word is checked against that stage/);
  });
});

describe("the number range a mathematics worksheet is held to", () => {
  it("is read from the transcribed curriculum, not written into the prompt", () => {
    for (const grade of ["1", "2", "3", "4", "5", "6", "7"]) {
      const ceiling = wholeNumberCeiling(grade)!;
      expect(numberRangeContext("mathematics", grade)).toContain(ceiling.toLocaleString("en-CA"));
    }
  });

  it("says nothing where Ontario states no range, and nothing outside mathematics", () => {
    expect(numberRangeContext("mathematics", "K")).toBe("");
    expect(numberRangeContext("mathematics", "8")).toBe("");
    expect(numberRangeContext("language", "3")).toBe("");
    expect(numberRangeContext("french", "3")).toBe("");
  });

  it("reaches the model for a maths plan and not for a language one", () => {
    expect(families.analysis[1].system).toContain("NUMBER RANGE");
    expect(families.analysis[0].system).not.toContain("NUMBER RANGE");
  });

  it("follows the grade being planned, not the grade on the profile", () => {
    const steppedDown = buildAnalysisPrompt({
      child, // Grade 3
      subject: "mathematics",
      parentInput: "Needs the Grade 1 foundations.",
      planGrade: "1",
    });
    const g1 = wholeNumberCeiling("1")!.toLocaleString("en-CA");
    expect(steppedDown.system).toContain(`at or below ${g1}`);
  });
});

describe("plain, literal wording", () => {
  it("is asked for when the adult ticked it on the profile, and only then", () => {
    expect(childContext(child)).not.toMatch(/literal/);
    const asked = childContext({ ...child, accommodations: ["read_aloud", "plain_literal_wording"] });
    expect(asked).toMatch(/plain and literal/);
    expect(asked).toMatch(/No idioms/);
  });

  it("is an instruction about wording, never a label for the child", () => {
    const asked = childContext({ ...child, accommodations: ["plain_literal_wording"] });
    expect(asked).not.toMatch(/autis|diagnos|condition|disorder|spectrum/i);
  });

  it("reaches every prompt that writes for the child", () => {
    const literal: PromptChild = { ...child, accommodations: ["plain_literal_wording"] };
    expect(buildAnalysisPrompt({ child: literal, subject: "language", parentInput: "Blends are hard." }).user).toMatch(/plain and literal/);
    expect(buildReportCardPrompt({ child: literal, reportText: "Reads with support." }).user).toMatch(/plain and literal/);
    expect(buildWeeklyPlanPrompt({ child: literal, topSkillGaps: ["cvc-words"] }).user).toMatch(/plain and literal/);
  });
});
