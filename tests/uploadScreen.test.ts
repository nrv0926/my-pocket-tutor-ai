import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const box = readFileSync("components/UploadBox.tsx", "utf8");
const warning = readFileSync("components/PrivacyWarning.tsx", "utf8");
const client = readFileSync("app/upload/UploadClient.tsx", "utf8");

/**
 * CLAUDE.md section 3: the "remove personal info" warning must appear before
 * every upload, and must not be hidden behind a setting.
 */
describe("the upload screen", () => {
  it("shows the privacy reminder before the file chooser, every time", () => {
    const reminder = box.indexOf("<PrivacyWarning");
    expect(reminder).toBeGreaterThan(-1);
    expect(box.indexOf('type="file"')).toBeGreaterThan(reminder);
    expect(box).not.toMatch(/\{[^}]*&&\s*<PrivacyWarning/);
  });

  it("keeps the chooser off until the adult has ticked the box", () => {
    expect(box).toContain("const [confirmed, setConfirmed] = useState(false);");
    expect(box).toContain("disabled={!confirmed}");
    expect(box).toContain("Tick the box above first.");
  });

  it("has no way to skip the reminder", () => {
    expect(box).toMatch(/export default function UploadBox\(\{\s*onFileReady,\s*\}: \{\s*onFileReady\?: \(file: File\) => void;\s*\}\)/);
  });

  it("still asks the question in the same words", () => {
    expect(warning).toContain("Is this safe to");
    expect(warning).toContain("full name, school name, address, student number, phone number");
  });

  it("gives the tick box a target a thumb can hit", () => {
    expect(warning).toMatch(/<label className="[^"]*\bmin-h-\[48px\]/);
    expect(warning).toMatch(/type="checkbox"\s+className="[^"]*\bh-6 w-6\b/);
  });

  it("says what is happening above a full-width button", () => {
    const status = client.indexOf("{stage && <LoadingState");
    const button = client.indexOf('{busy ? "Working on it…" : "Make the plan"}');
    expect(status).toBeGreaterThan(-1);
    expect(button).toBeGreaterThan(status);
    expect(client).toContain("keep this page open");
  });

  it("asks whose it is only when there is more than one profile", () => {
    expect(client).toContain("{learners.length > 1 ? (");
  });
});
