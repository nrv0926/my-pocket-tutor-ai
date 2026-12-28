import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) => readFileSync(path, "utf8");
const header = read("components/Header.tsx");
const menu = read("components/MobileMenu.tsx");
const dashboard = read("app/dashboard/page.tsx");
const tailwind = read("tailwind.config.ts");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "qa-preview" ? [] : tsxFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

/** The opening tag starting at `from`, braces and all. */
function openingTag(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    else if (ch === ">" && depth === 0 && source[i - 1] !== "=") return source.slice(from, i + 1);
  }
  return source.slice(from);
}

/**
 * Measured on a 390 px screen before these were written: the dashboard was
 * 643 px wide and the one button always under a thumb was Sign out. Making
 * the menu button 44 px then pushed the public pages 6 px wide at 360 px,
 * which is what the first test here is for.
 */
describe("the site on a phone", () => {
  it("lets the header's name give way instead of widening the page", () => {
    expect(header).toMatch(/<Link href="\/" className="flex min-w-0 /);
    expect(header).toMatch(/<span className="hidden min-w-0 truncate /);
    expect(header).toMatch(/<div className="ml-auto flex shrink-0 /);
  });

  it("keeps the next plan one tap away and signing out in the menu", () => {
    expect(header).toMatch(/href="\/start"\s+className="inline-flex min-h-\[44px\]/);
    expect(header).toContain('<form action="/auth/signout" method="post" className="hidden md:block">');
    expect(menu).toContain('action="/auth/signout"');
  });

  it("lets a long plan title shorten instead of pushing the dashboard wide", () => {
    expect(dashboard).toMatch(/<section className="[^"]*\bmin-w-0\b/);
    expect(dashboard).toMatch(/<aside className="[^"]*\bmin-w-0\b/);
  });

  it("sends someone with no profile straight to making one", () => {
    expect(dashboard).toContain('if (children.length === 0) redirect("/children/new");');
  });

  it("does not leave a hover colour stuck on after a tap", () => {
    expect(tailwind).toContain("hoverOnlyWhenSupported: true");
  });

  it("never sets a text field in type small enough to make an iPhone zoom in", () => {
    const small: string[] = [];
    for (const file of [...tsxFiles("app"), ...tsxFiles("components")]) {
      const source = read(file);
      for (const match of source.matchAll(/<(input|select|textarea)\b/g)) {
        const tag = openingTag(source, match.index ?? 0);
        if (/type="(checkbox|radio|file|hidden)"/.test(tag)) continue;
        if (/\btext-(xs|sm)\b/.test(tag)) small.push(`${file}: <${match[1]}>`);
      }
    }
    expect(small).toEqual([]);
  });
});
