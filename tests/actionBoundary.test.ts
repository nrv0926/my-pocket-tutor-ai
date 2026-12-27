import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * What a person is told when something goes wrong.
 *
 * In production, Next.js replaces the message of anything thrown from a
 * server action with a digest (measured against `next start`: the browser
 * received `1:E{"digest":"…"}` and nothing else). Every sentence written for
 * a parent — the daily limit, the HEIC advice, "that file is 12 MB" — was
 * being swapped for a generic error, and it only showed up in production.
 *
 * So an action a page calls RETURNS its failure (lib/actionResult.ts), and
 * by convention its name ends in "Action". These tests are that convention,
 * enforced: a client component that reaches for the throwing version, or
 * prints a caught error's message, fails the build here rather than in
 * front of someone.
 */

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const clientFiles = [...sources("app"), ...sources("components")].filter((file) =>
  /^\s*["']use client["']/m.test(readFileSync(file, "utf8")),
);

/**
 * Read-only lookups into the transcribed curriculum, and the role form
 * (posted by a <form>, which shows nothing on failure). Neither has a
 * sentence to lose.
 */
const EXEMPT = new Set(["curriculum", "role"]);

describe("the boundary between a page and its server actions", () => {
  it("found the client components to check", () => {
    expect(clientFiles.length).toBeGreaterThan(10);
  });

  it("client components call only the actions that return their failures", () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const file of clientFiles) {
      const src = readFileSync(file, "utf8");
      const imports = src.matchAll(
        /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']@\/lib\/actions\/([a-z]+)["']/g,
      );
      for (const [, typeOnly, names, module] of imports) {
        if (typeOnly || EXEMPT.has(module)) continue;
        for (const raw of names.split(",")) {
          const name = raw.trim().split(/\s+as\s+/)[0];
          if (!name || name.startsWith("type ")) continue;
          checked += 1;
          if (!name.endsWith("Action")) offenders.push(`${file}: ${name}`);
        }
      }
    }
    expect(checked, "found no action imports to check").toBeGreaterThan(8);
    expect(offenders, "import the …Action wrapper, which returns { ok, error }").toEqual([]);
  });

  it("every such action really does return a result", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const file of sources("lib/actions")) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/export async function (\w+Action)\s*\([^)]*\)\s*:\s*Promise<([^>]+(?:<[^>]*>)?[^>]*)>/g)) {
        checked += 1;
        if (!m[2].startsWith("ActionResult")) wrong.push(`${file}: ${m[1]} returns Promise<${m[2]}>`);
      }
    }
    expect(checked).toBeGreaterThan(12);
    expect(wrong).toEqual([]);
  });

  it("no client component shows a caught error's own message", () => {
    // What is caught in the browser after this change is a failed request
    // or a crash, and the message on those is the framework's.
    const offenders = clientFiles.filter((file) => {
      const src = readFileSync(file, "utf8");
      return /@\/lib\/actions\//.test(src) && /err(or)?\.message/.test(src);
    });
    expect(offenders).toEqual([]);
  });

  it("server actions never put a database or SDK message in front of a person", () => {
    // `Could not save: ${error.message}` is how a constraint name, a column
    // name, or a quoted row reaches the screen.
    const offenders: string[] = [];
    for (const file of sources("lib/actions")) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (/throw new \w*Error\(/.test(line) && /\.message/.test(lines.slice(i, i + 3).join(" "))) {
          offenders.push(`${file}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
