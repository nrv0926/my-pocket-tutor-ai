import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Decisions about exposure that are easy to undo by accident. Each one is a
 * line in a config file or the absence of an import, which is exactly the
 * kind of thing a later change removes without anyone deciding to.
 */

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.(tsx?|mjs)$/.test(entry)) out.push(full);
  }
  return out;
}

const appCode = [...sources("app"), ...sources("components"), ...sources("lib"), "middleware.ts"];
const read = (file: string) => readFileSync(file, "utf8");
const pkg = JSON.parse(read("package.json")) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

describe("the image optimizer", () => {
  it("is switched off", () => {
    // /_next/image exists in every Next app, used or not, and fetches and
    // decodes files on request. Two of the advisories still open against
    // Next 14 are in it. With this set it answers 404 before reading a
    // parameter — checked against `next start`, not assumed.
    expect(read("next.config.mjs")).toMatch(/images:\s*\{\s*unoptimized:\s*true\s*\}/);
  });

  it("is not needed: nothing imports next/image", () => {
    // If you add next/image, images will still render (unoptimized). Decide
    // then whether to turn the optimizer back on, with the framework on a
    // supported version first.
    const users = appCode.filter((file) => /from\s+["']next\/image["']/.test(read(file)));
    expect(users).toEqual([]);
  });
});

describe("the framework", () => {
  it("is not older than the last patched 14.2 release", () => {
    const [major, minor, patch] = pkg.dependencies.next.replace(/^[^\d]*/, "").split(".").map(Number);
    const atLeast = major > 14 || (major === 14 && (minor > 2 || (minor === 2 && patch >= 35)));
    expect(atLeast, `next ${pkg.dependencies.next} predates 14.2.35`).toBe(true);
  });
});

describe("nothing watches the people using this (CLAUDE.md §3)", () => {
  const PACKAGES =
    /analytics|speed-insights|posthog|plausible|hotjar|mixpanel|amplitude|segment|fullstory|clarity|sentry|gtag|pixel/i;
  // As they appear in a page: a host or a call, not an English word.
  const IN_CODE =
    /google-analytics\.com|googletagmanager\.com|gtag\(|@vercel\/analytics|@vercel\/speed-insights|posthog\.(com|init)|plausible\.io|hotjar\.com|mixpanel\.|amplitude\.com|segment\.(com|io)|fullstory\.com|clarity\.ms|facebook\.net|fbq\(|sentry\.io|@sentry\//i;

  it("no analytics, tracking or session-replay package is installed", () => {
    const installed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(installed.filter((name) => PACKAGES.test(name))).toEqual([]);
  });

  it("no page loads one from a script tag either", () => {
    const offenders = appCode.filter((file) => IN_CODE.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it("no component injects raw HTML", () => {
    // Plans are model output shown to an adult. They are rendered as text;
    // the day one is rendered as HTML is the day a prompt injection in a
    // pasted report card becomes script in a parent's browser.
    const offenders = appCode.filter((file) => /dangerouslySetInnerHTML/.test(read(file)));
    expect(offenders).toEqual([]);
  });
});

describe("one way to own a row (docs/SETUP_RUNBOOK.md §6)", () => {
  const applied = [
    "supabase/schema.sql",
    "supabase/policies.sql",
    "supabase/storage.sql",
    ...readdirSync("supabase/migrations").map((f) => `supabase/migrations/${f}`),
  ];

  it("the SQL a project is built from has exactly one SECURITY DEFINER function", () => {
    // consume_ai_quota: it writes a counter keyed on auth.uid() and takes no
    // id. Anything else that needs to write user data runs as the user.
    const definers = new Set<string>();
    for (const file of applied) {
      const sql = read(file);
      for (const m of sql.matchAll(
        /create or replace function\s+public\.(\w+)\s*\([^)]*\)[^;$]*?security definer/gi,
      )) {
        definers.add(m[1]);
      }
    }
    expect([...definers]).toEqual(["consume_ai_quota"]);
  });

  it("the identity-deletion function is opt-in, and nothing applies it by default", () => {
    for (const file of applied) expect(read(file), file).not.toMatch(/function\s+public\.delete_auth_identity/);
    const optIn = read("supabase/decisions/delete_auth_identity.sql");
    expect(optIn).toMatch(/NOT PART OF THE SCHEMA/);
    // Its safety argument is that it takes no arguments.
    expect(optIn).toMatch(/function public\.delete_auth_identity\(\)\s*\n\s*returns void/);
    expect(optIn).toMatch(/revoke all on function public\.delete_auth_identity\(\) from anon/);
  });

  it("the account can be deleted by its owner and nobody else", () => {
    const policies = read("supabase/policies.sql");
    expect(policies).toMatch(/create policy "users self delete"\s*\n\s*on public\.users for delete using \(auth\.uid\(\) = id\)/);
  });
});
