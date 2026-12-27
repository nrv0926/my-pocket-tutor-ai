# Security overview — AI Pocket Tutor

This document describes the security model for the MVP. It is paired with
`PRIVACY.md` (the parent-facing promise) and `CLAUDE.md` §3 (binding rules
for AI contributors).

---

## Threat model in one paragraph

The most sensitive thing this app touches is **information about a real
child**: a report card, a worksheet, a parent's worry. The two failure modes
we care about most are (1) a parent's data being readable by another user and
(2) child PII (full name, school name, student number) leaking into logs,
prompts, or third-party systems. Everything below is designed around those
two failure modes.

## Authentication

- Supabase Auth handles email/password sign-in and session cookies.
- Sessions are HTTP-only, `Secure`, `SameSite=Lax`.
- The app uses `@supabase/ssr` so the server-rendered Next.js routes run with
  the **logged-in user's** Supabase client — not the service role key.

## Authorization — Row-Level Security (RLS)

RLS is enabled on every table. The policies live in
`supabase/policies.sql`. Summary:

| Table              | Read policy                                  | Write policy                                  |
| ------------------ | -------------------------------------------- | --------------------------------------------- |
| `users`            | `auth.uid() = id`                            | `auth.uid() = id`                             |
| `children`         | `auth.uid() = user_id`                       | `auth.uid() = user_id`                        |
| `learning_sessions`| `child.user_id = auth.uid()` via join check  | same                                          |
| `progress_records` | same join check                              | same                                          |
| `uploads`          | same join check                              | same                                          |
| `subscriptions`    | `auth.uid() = user_id`                       | webhook only (service role)                   |

A parent can only ever see their **own** children. A teacher in Phase 4 will
get an explicit link/grant; we will not relax RLS to enable it.

## File uploads

- Bucket name: `child-uploads`, named once in `lib/uploadBucket.ts`. Not
  configurable: the storage policy names it in SQL.
- The bucket is **private**. There is no public read path.
- The server chooses the path (`<user-id>/<upload-id>-upload.<ext>`) and issues
  a one-time **signed upload URL** for exactly that path. The browser sends the
  file straight to storage, so on the way in the bytes never pass through our
  app server. The server then reads the file once, as the signed-in user, to
  hand it to the model.
- A stored file is named for its type, never for what it was called on the
  device. A phone names a report card after the child; that name is not
  written to storage or to the database.
- Enforced three times — in the browser, in the server action, and by the
  bucket itself (`file_size_limit`, `allowed_mime_types`):
  - Max size: 10 MB; a photo must be under 7 MB as sent (the browser shrinks
    phone photos first).
  - Allowed types: `image/png`, `image/jpeg`, `image/webp`,
    `application/pdf`, `text/plain`. The type is read from the file's own
    bytes, not from its name.
- **Every file is deleted after it is read**, whether the analysis worked or
  not. There is no setting that keeps one. If a request dies before it can
  clean up (a closed tab, a function killed at its time limit), the upload's
  row still says the file is not known to be gone, and it is removed the next
  time its owner opens the upload page or starts another upload
  (`lib/uploadStorage.ts`).
- Storage paths include a random UUID — they are not guessable.

## Deleting data

- A profile, a saved plan, a four-week plan and the whole account can each be
  deleted by their owner, from the app, through row-level security. Nobody
  else can (`supabase/tests/deletion.sql`).
- Deleting the account removes stored files first, then the person's row in
  `public.users`; every table holding a family's data cascades from that row.
- **Known limit:** the sign-in identity (an email address in Supabase's
  `auth.users`) cannot be deleted by a signed-in user. It is left with nothing
  attached, the person is told so, and it is removed by hand — or
  automatically, if the opt-in in `supabase/decisions/` is adopted. See
  `docs/SETUP_RUNBOOK.md`.

## A child on the adult's screen

A saved worksheet can be answered on screen at `/practice/<session>`. It runs
inside the adult's session; there is no child account and no second way in.

- **The answer key is not in the page.** The server component passes the
  browser the questions and how each is answered, nothing else
  (`toPracticeItems`). `tests/practicePage.test.ts` fails if a prop is added.
- **Answers leave the server by three actions only** (`lib/actions/practice.ts`),
  each checked for sign-in, ownership through RLS, and class profiles:
  `peekAnswer` (one answer, only for a question answered out loud),
  `scorePractice` (all of them, once the adult asks), `savePractice`.
- **No model call** on any of those paths, and the stored answers are never
  read by code that builds a prompt.
- **What is stored is decided on the server:** one well-formed number per
  typed question, nothing for a spoken one, whatever the page sends.
- **One write path:** `savePractice` saves through `saveCapture` and
  `save_capture_rows`, idempotent on a capture key.
- **In the browser:** the rest of the page is inert while a child has the
  device, Back asks before leaving, and the two controls that end the
  sitting or reveal the answers need a held press. These turn accidents into
  questions. They are not a lock, and nothing behind them relies on one.
- A sitting in progress is kept in `sessionStorage` (this tab, two hours, no
  answers from the key) so a reload does not lose it.

## Privacy warning before upload

Every upload page renders this message before any file picker:

> **Before uploading**, remove or cover personal information such as the
> child's full name, school name, address, student number, phone number, or
> any other identifying information. Is this safe to analyze?

The upload button is disabled until the parent confirms. This UX is
implemented in `components/PrivacyWarning.tsx` and is not bypassable via a
setting.

## What we do not store

- Student full name (we store a parent-chosen nickname only).
- School name.
- Student number.
- Home address.
- Phone number.
- Birth date (we store age band / grade only).
- Raw uploaded files past the processing window (unless explicit opt-in).

The `children` table schema does not have columns for the above. They cannot
be stored even by accident through our forms.

## AI provider boundary

- All model calls go through `lib/aiService.ts`. Page code never imports the
  Anthropic SDK directly.
- We use Claude (Anthropic) only. Anthropic's API does not train on
  customer data by default — see Anthropic's commercial terms.
- Prompts include an explicit instruction to **ignore and never repeat**
  personal identifiers.
- We send Claude the minimum context needed: the child's age, grade,
  learning needs, parent goal, plus the document text or parent's description.
- We do not send the parent's email or auth token to the model.

## Logging

- We log **IDs and event types**, never file contents or prompt bodies.
- Errors are logged with stack traces but with input strings redacted.
- Production logs are short-lived (≤ 30 days).

## Secrets

- Secrets live only in `.env.local` (dev) or the hosting provider's secret
  store (prod). `.env.example` is the only env file in git.
- The Supabase service-role key is not read anywhere in the app, and the
  deployment does not hold one. `tests/freshProject.test.ts` fails if any
  file starts to.

## Dependencies

- `npm audit` is run before each release.
- No `postinstall` scripts from untrusted packages.
- Lockfile-only installs in CI.

## Reporting a vulnerability

Email **security@aipockettutor.app** (placeholder) with a short description
and reproduction steps. Please do not file public issues for security
problems.

## Out of scope for MVP (tracked in roadmap)

- SOC 2 / formal compliance audit.
- Bug bounty.
- WAF / managed rate limiting beyond the platform default.
- Field-level encryption at rest beyond Supabase defaults.
