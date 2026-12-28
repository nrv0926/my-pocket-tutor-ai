import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SESSION_MODES, sessionMode } from "@/lib/sessionModes";

const form = readFileSync("app/session/new/NewSessionForm.tsx", "utf8");
const page = readFileSync("app/session/new/page.tsx", "utf8");
const subjects = readFileSync("components/SubjectPicker.tsx", "utf8");
const start = readFileSync("app/start/page.tsx", "utf8");

/**
 * The form an adult fills in on a phone. Measured before this was written:
 * the box they came to type in started 2.2 screens down, under a curriculum
 * picker and four extras most of them never touch.
 */
describe("the new-plan form", () => {
  it("puts the text box above everything optional", () => {
    const box = form.indexOf("<textarea");
    const fold = form.indexOf("<Fold");
    expect(box).toBeGreaterThan(-1);
    expect(fold).toBeGreaterThan(box);
    expect(form.indexOf("<MaterialsPicker")).toBeGreaterThan(fold);
  });

  it("offers only the subjects the app supports, from the one list", () => {
    expect(subjects).toContain("SUBJECTS.map");
    // A hand-typed <option> here kept Science and Technology on offer after
    // the app stopped writing plans for it.
    expect(form).not.toMatch(/<option value="(science-technology|language|mathematics|french)"/);
    expect(form).toContain("<SubjectPicker");
  });

  it("does not send what a report card plan would ignore", () => {
    // prompts/reportCardPrompt.ts takes the comment and the profile, nothing else.
    expect(form).toMatch(/const usesCurriculum = mode !== "paste"/);
    expect(form).toMatch(/expectationCode: usesCurriculum \? expectation \|\| null : null/);
    expect(form).toMatch(/extras: usesCurriculum \? extras : \[\]/);
    expect(form).toMatch(/\{usesCurriculum && \(\s*<Fold/);
    expect(form).toMatch(/\{showLevel && usesCurriculum && \(/);
    expect(form).toMatch(/achievementLevel: usesCurriculum && !isClass \? level : null/);
  });

  it("asks for the achievement level after the box, never before it", () => {
    expect(form.indexOf("<LevelControls")).toBeGreaterThan(form.indexOf("<textarea"));
  });

  it("starts in the adult's own words unless a door said otherwise", () => {
    expect(SESSION_MODES[0].id).toBe("description");
    expect(form).toContain('?? "description"');
    expect(page).toContain("initialMode={searchParams.mode}");
    expect(start).toContain("&mode=description");
  });

  it("labels the box for the way in that was chosen", () => {
    expect(new Set(SESSION_MODES.map((m) => m.label)).size).toBe(SESSION_MODES.length);
    expect(sessionMode("plan").label).toMatch(/optional/i);
    for (const m of SESSION_MODES) expect(m.title.length, m.title).toBeLessThanOrEqual(12);
  });

  it("only accepts a mode the form actually has", () => {
    expect(form).toMatch(/SESSION_MODES\.find\(\(m\) => m\.id === initialMode\)/);
  });

  it("has one full-width button, and says how long the wait is", () => {
    expect(form).toMatch(/type="submit"[\s\S]{0,200}w-full/);
    expect(form).toContain("Make the plan");
    expect(form).toMatch(/keep this page open/i);
  });

  it("says nothing about our build phases to a parent", () => {
    expect(page).not.toMatch(/Phase \d/);
  });
});
