import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * The answers to a worksheet must not reach the child's screen before the
 * adult asks for them.
 *
 * tests/practice.test.ts proves toPracticeItems() carries no answer, and
 * tests/practiceActions.test.ts proves the server releases them only when
 * asked. Neither would notice someone adding `answerKey={session.answerKey}`
 * to the page "so the review can show it" — everything a server component
 * hands a client component is serialised into the page, where View Source
 * finds it. These read the source and fail on exactly that.
 */

const PAGE = "app/practice/[id]/page.tsx";
const page = readFileSync(PAGE, "utf8");

/** Props given to <PracticeClient ... /> in the page, as name -> expression. */
function propsHandedToTheBrowser(): Record<string, string> {
  const tag = page.match(/<PracticeClient\b([\s\S]*?)\/>/);
  expect(tag, "the page no longer renders <PracticeClient />").not.toBeNull();
  const props: Record<string, string> = {};
  for (const m of tag![1].matchAll(/(\w+)=\{([\s\S]*?)\}(?=\s+\w+=|\s*$)/g)) props[m[1]] = m[2].trim();
  return props;
}

describe("what the practice page gives the browser", () => {
  const props = propsHandedToTheBrowser();

  it("is this list and nothing else", () => {
    expect(
      Object.keys(props).sort(),
      "A new prop on <PracticeClient /> is a new thing in the page source. If it is an answer, " +
        "a key, a worksheet or a session object, it must not be there: release it through an " +
        "action in lib/actions/practice.ts instead. If it is safe, add it to this list.",
    ).toEqual(["accommodations", "alreadyRecorded", "childId", "items", "nickname", "sessionId", "signed"]);
  });

  it("gives the questions only through toPracticeItems(), which strips the answers", () => {
    expect(props.items).toMatch(/^toPracticeItems\(/);
  });

  it("never hands over the worksheet, the key or the session whole", () => {
    for (const [name, expression] of Object.entries(props)) {
      if (name === "items" || name === "signed") continue;
      expect(expression, name).not.toMatch(/worksheet|answerKey|answer_key|analysis/i);
      expect(expression, name).not.toMatch(/^\s*session\s*$/);
    }
    expect(page).not.toMatch(/\{\s*\.\.\.session\s*\}/);
  });

  it("gives a class the print page, not the practice screens", () => {
    expect(page).toMatch(/if \(session\.isClass\)/);
    expect(page.indexOf("session.isClass")).toBeLessThan(page.indexOf("<PracticeClient"));
  });
});

describe("the screens a child sees", () => {
  const dir = "components/practice";
  const files = [
    ...readdirSync(dir).map((f) => join(dir, f)),
    "app/practice/[id]/PracticeClient.tsx",
    "lib/practiceFlow.ts",
    "lib/practiceResume.ts",
  ];

  it("found them", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it.each(files)("%s never touches the answer key or the saved session", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).not.toMatch(/answerKey|answer_key|practiceSession|markSitting|settleSitting|displayAnswer/);
    expect(src).not.toMatch(/supabase/i);
  });

  it.each(files)("%s keeps nothing in storage that outlives the tab", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).not.toMatch(/localStorage|indexedDB|document\.cookie/);
  });

  it("asks the server for answers only through the three actions", () => {
    const client = readFileSync("app/practice/[id]/PracticeClient.tsx", "utf8");
    const imported = [...client.matchAll(/import \{([^}]+)\} from "@\/lib\/actions\/([\w/]+)"/g)].flatMap((m) =>
      m[1].split(",").map((n) => `${m[2]}:${n.trim()}`),
    );
    expect(imported.sort()).toEqual([
      "practice:peekAnswerAction",
      "practice:savePracticeAction",
      "practice:scorePracticeAction",
    ]);
  });
});

describe("no model is called while a child is on the screen", () => {
  const files = [
    "lib/actions/practice.ts",
    "lib/practiceSession.ts",
    "lib/practice.ts",
    "lib/typedAnswer.ts",
    "lib/practiceFlow.ts",
    "lib/practiceResume.ts",
    PAGE,
  ];

  it.each(files)("%s does not reach the model or the quota", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).not.toMatch(/aiService|generation|generateForUser|anthropic|@\/prompts|quota/i);
  });
});

describe("what a child typed never reaches the model", () => {
  /** Every .ts/.tsx file under a directory. */
  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
    );
  }
  const reads = [...sources("lib"), ...sources("app")].flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/\.from\("item_observations"\)\s*\.select\(\s*"([^"]*)"/g)].map((m) => ({
      file,
      columns: m[1].split(",").map((c) => c.trim()),
    })),
  );

  it("found the places recorded answers are read back", () => {
    expect(reads.length).toBeGreaterThanOrEqual(2);
  });

  // The privacy page says nothing a child types is sent to the AI. The
  // number is stored; what keeps the sentence true is that the code which
  // gathers evidence for the next plan reads scores, never the answer.
  it.each(reads)("$file reads scores, not what was typed", ({ columns }) => {
    expect(
      columns,
      "This reads item_observations.answer. If it feeds a prompt, the privacy page is no longer true. " +
        "If it only shows the adult their own child's answers, say so here and narrow this test.",
    ).not.toContain("answer");
    expect(columns).not.toContain("*");
  });
});

describe("only a signed-in adult can open it", () => {
  it("is behind the sign-in wall", () => {
    const middleware = readFileSync("middleware.ts", "utf8");
    const list = middleware.match(/PROTECTED_PREFIXES\s*=\s*\[([\s\S]*?)\]/)?.[1] ?? "";
    expect(list).toContain('"/practice"');
  });

  it("has no route a child could sign in on", () => {
    expect(readdirSync("app").filter((d) => /child|kid|student|learner|join|code/i.test(d))).toEqual(["children"]);
  });
});
