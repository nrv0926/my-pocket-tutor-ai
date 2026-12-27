# On-screen practice

Built 2026-12-27 on the branch `claude/onscreen-practice`, which sits on top
of `claude/pilot-hardening`. It needs no database migration.

## What it is

A saved worksheet can be done on a screen instead of on paper.

1. **The adult starts it** from the plan ("Do it on screen"), signed in as
   themselves, and says whether the child is working alone or with help.
2. **The child answers**, one question to a screen. A question whose answer
   is a single number is typed. Anything else — a word read aloud, a
   sentence, a drawing — is answered out loud, and the adult taps how it
   went, exactly as they would on paper.
3. **The child hands it back.** The screen says so, and shows no answers.
4. **The adult asks for the answers** with a held press. Typed answers come
   back marked.
5. **They go over it together.** The adult can change any mark and how the
   child worked.
6. **It is saved**, once, through the same path as the paper capture card.

Print is unchanged (`/print/<id>`), and a class profile only gets print.

## The rules it keeps

| Rule | Where it lives | What fails if it breaks |
| --- | --- | --- |
| No child account, no way in but the adult's session | `middleware.ts`, RLS | `tests/practicePage.test.ts`, `tests/protectedRoutes.test.ts` |
| The page gives the browser questions, never answers | `toPracticeItems()` in `lib/practice.ts`; `app/practice/[id]/page.tsx` | `tests/practice.test.ts`, `tests/practicePage.test.ts` |
| A typed question's answer is never released one at a time | `peekAnswer` in `lib/actions/practice.ts` | `tests/practiceActions.test.ts` |
| Answers appear only in the review, and are never put in browser storage | `lib/practiceFlow.ts`, `lib/practiceResume.ts` | `tests/practiceFlow.test.ts` (including 300 random tap sequences) |
| A typed answer is marked only when the mark is certain | `lib/typedAnswer.ts` | `tests/practice.test.ts` |
| A question whose key disagrees with itself is not marked by machine | `expectedAnswer()` in `lib/practice.ts` | `tests/practice.test.ts` |
| Only a number is stored of what a child typed, decided on the server | `settleSitting()`; `savePractice` | `tests/practice.test.ts`, `tests/practiceActions.test.ts` |
| No model call while a child is on the screen | no import of the AI service on any practice path | `tests/practicePage.test.ts` |
| One way into `item_observations` | `savePractice` → `saveCapture` → `save_capture_rows` | `tests/practiceActions.test.ts` |
| A double tap skips nothing and saves once | events carry the question they belong to; one capture key per sitting | `tests/practiceFlow.test.ts` |

## How a typed answer is marked

| Typed | Key | Result | Why |
| --- | --- | --- | --- |
| *(nothing)* | 19 | skipped | Not answering is different evidence from answering wrongly. |
| `19`, `19.0`, `= 19`, `019` | 19 | right | |
| `1200` / `1,200` / `1 200` | 1,200 | right | Comma and space grouping are both Canadian. |
| `1,2` | 12 | wrong | The handoff's acceptance row: malformed grouping is incorrect. |
| `1,5` | 1.5 | right | A French-Canadian number pad has a comma and no full stop. |
| `120` | 120 cm | right | There is no unit box, so a unit is not required. |
| `1.2 m` | 120 cm | not sure | Nothing here converts units, so it is never called wrong. |
| `1/2` | 0.5 | not sure | Right value, different form: the adult's call. |
| `nineteen` | 19 | not sure | Not evidence that a child cannot add. |

"Not sure" is saved as `pending_review` and stays out of what to teach next
until the adult decides — the same as on the paper card.

A question is typed only if its answer is one number. If the question's own
short answer and the answer key state different numbers, or the key's
working arrives somewhere else ("3 × 4 = 12" beside an answer of 4), nobody
is marked by machine: the adult sees both.

## What was verified, and how

- **Unit tests** — the marking rules, the state machine, the three server
  actions against the in-memory database, and static guards on the page.
- **Deliberate breaks** — 21 single-line faults were introduced one at a
  time (the answer key passed to the browser, a typed answer's key released
  early, free text stored, a double press skipping a question, and so on).
  Every one made at least one test fail.
- **A real browser** — Chrome at 360 px, driven through
  `/qa-preview/practice`: the whole sitting, Back, reload, a held press
  against a tap, a failed marking and a failed save, keyboard reach, and
  sideways scroll on every screen.

## What was not verified

- **Nothing was run against a live Supabase project.** The project is paused.
  The page's database reads and the save are exercised against the in-memory
  model in `tests/helpers/fakeSupabase.ts`, and `save_capture_rows` itself by
  the existing SQL suites, which this work does not change.
- **No real tablet or phone.** The number pad, the held press under a real
  thumb, and the French-Canadian keypad are reasoned about and tested in
  desktop Chrome with touch emulation, not on a device.
- **No real child.** Whether a six-year-old finds "I don't know yet" or hands
  the screen back when asked is a question for the first pilot family.

`/qa-preview/practice` is the way to look at it without a database: run
`npm run dev` and open that page. It 404s in production.

## Open items

See "On-screen practice — 2026-12-27" in `PRODUCT_ROADMAP.md`. The two that
are not engineering: the children's-privacy wording needs checking by
someone qualified, and account holders are owed an email before this goes
live.
