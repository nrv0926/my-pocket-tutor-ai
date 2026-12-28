import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const card = readFileSync("components/CaptureCard.tsx", "utf8");
const item = readFileSync("components/CaptureItem.tsx", "utf8");
const results = readFileSync("app/results/[id]/page.tsx", "utf8");
const progress = readFileSync("app/progress/[childId]/page.tsx", "utf8");
const tracker = readFileSync("components/ProgressTracker.tsx", "utf8");

/**
 * The adult's record of a worksheet done on paper. On a phone each question
 * was 440 px of buttons; it is now one row of marks and one picker. What it
 * can record must not have changed.
 */
describe("the record card", () => {
  it("still offers every mark", () => {
    for (const verdict of ["correct", "wrong", "skipped", "unsure"]) {
      expect(item).toContain(`{ v: "${verdict}"`);
    }
    expect(item).toMatch(/VERDICTS\.map\(\(v\) => \(\s*<button/);
  });

  it("still offers every kind of help, on a phone and on a desk", () => {
    for (const mode of ["independent", "prompted", "modelled", "accommodated"]) {
      expect(item).toContain(`{ m: "${mode}"`);
    }
    expect(item).toMatch(/<select\s+value=\{row\.mode\}/);
    expect(item).toMatch(/MODES\.map\(\(m\) => \(\s*<option key=\{m\.m\} value=\{m\.m\}>/);
    expect(item).toMatch(/MODES\.map\(\(m\) => \(\s*<button/);
  });

  it("can still leave one question out", () => {
    expect(item).toContain("onChange({ excluded: e.target.checked })");
  });

  it("starts every question at right, on their own", () => {
    expect(card).toContain('verdict: "correct" as Verdict');
    expect(card).toContain('(readAloud ? "accommodated" : "independent") as ModeOfSupport');
  });

  it("saves through the one path, with the key that makes a double tap harmless", () => {
    expect(card).toContain("await onSave(rows, captureKey);");
  });
});

describe("the plan page once a sitting is on record", () => {
  it("says so instead of offering the whole form again", () => {
    expect(results).toContain("This one is recorded.");
    expect(results).toMatch(/\{data\.closed_at \? \(/);
    expect(results).toMatch(/<Fold title="Record another try"[^>]*>\s*\{capture\}/);
  });

  it("does not claim a sitting counts when the adult set it aside", () => {
    expect(results).toMatch(/data\.excluded_from_adaptation\s*\? "You marked it as not a fair test/);
  });

  it("counts only the first attempt, read as the signed-in adult", () => {
    expect(results).toMatch(/const supabase = getServerSupabase\(\);/);
    expect(results).toMatch(/\.from\("item_observations"\)[\s\S]{0,160}\.eq\("attempt", 1\)/);
    expect(results).not.toMatch(/service_role|SERVICE_ROLE/);
  });

  it("opens with two things to do, not six", () => {
    expect(results).toContain('href="#worksheet"');
    expect(results).toContain("href={`/print/${data.id}`}");
    expect(results).not.toContain("/worksheet/${");
  });

  it("keeps the record card for one learner; a class does it on paper", () => {
    expect(results).toMatch(/\{!isClass && \(\s*<section id="capture"/);
  });
});

describe("the progress page after a worksheet is recorded", () => {
  it("never says there are no sessions when one has just been saved", () => {
    expect(progress).not.toContain("No sessions yet.");
    expect(tracker).not.toContain("No sessions yet.");
    expect(progress).toMatch(/sittings > 0\s*\?/);
  });

  it("counts first attempts in finished sittings, and only reads", () => {
    expect(progress).toMatch(/o\.attempt === 1 && o\.sessionClosedAt && o\.status === "scored"/);
    expect(progress).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });
});
