import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SUBJECTS, SUBJECT_NAMES, STORED_SUBJECTS, subjectName } from "@/types/child";

const published = JSON.parse(readFileSync("data/ontario/subjects.json", "utf8")) as {
  subjects: { id: string; name: string }[];
};

/**
 * A subject's name is Ontario's, not ours (CLAUDE.md §6). The names the
 * screens show live in types/child.ts so a client component can use them
 * without pulling the curriculum in; this holds them to the published index.
 */
describe("the subject names people read", () => {
  it.each(Object.entries(SUBJECT_NAMES))("%s is named as Ontario names it", (id, name) => {
    expect(published.subjects.find((s) => s.id === id)?.name).toBe(name);
  });

  it("names every subject the app offers", () => {
    for (const s of SUBJECTS) expect(SUBJECT_NAMES[s].length).toBeGreaterThan(0);
  });

  it("gives a row saved under an old name its current one", () => {
    expect(subjectName("reading")).toBe("Language");
    expect(subjectName("writing")).toBe("Language");
    expect(subjectName("math")).toBe("Mathematics");
  });

  it("never shows a raw id for anything a row can hold", () => {
    for (const stored of STORED_SUBJECTS) expect(subjectName(stored)).toMatch(/^[A-Z]/);
  });
});
