# Pilot hardening — December 2026

What this branch changed, what you have to do before it works against a real
project, and what it did not attempt. Written for Nicolas first and for the
next contributor second.

Nothing here is deployed. It is a branch; merging it and running the SQL are
your steps.

---

## 1. What you have to do

In this order. None of it can be done from the code.

1. **Run the SQL.** A fresh project: `supabase/schema.sql`, `policies.sql`,
   `storage.sql`, as before. A project that already exists: run
   `supabase/migrations/0012_pilot_hardening.sql` once. It adds columns, one
   policy and a bucket; it removes nothing and is safe to run twice.
   `/settings` shows "December 2026 update (0012)" as missing until you do.
2. **Decide about the sign-in email** (section 3). Until you do, account
   deletion removes everything except the email address, says so on screen,
   and leaves you a query to clear those by hand.
3. **Set up email sending** (custom SMTP in Supabase). Unchanged from before
   and still a blocker: without it, magic links only reach your own team.
4. **Sign in and walk one plan through**: create a profile, make a plan,
   upload a photo of a report card, delete the plan, delete the profile.
   Everything below was tested without a live database or a live model, so
   this is the first time those two are in the loop.

---

## 2. What changed

### Nothing the model writes is stored unchecked

Before: the reply was `JSON.parse`d and saved. A missing section, a number
where the renderer expected text, or a worksheet with no questions went
straight to the database and broke the results page for a parent.

Now every generation takes one road (`lib/generation.ts`): quota, the call,
a parser, the content checks, one log line.

- **Shape** (`lib/analysisSchema.ts`, `lib/planSchema.ts`). Repairs what is
  safe to repair, refuses what would be unusable, and asks the model once
  more before giving up.
- **Content** (`lib/worksheetQuality.ts`). Three checks that existed, were
  tested, and were connected to nothing:
  - an answer key that disagrees with its own arithmetic is corrected;
  - a maths question outside the grade's number range is dropped — unless
    that would leave fewer than five, in which case the check stands down;
  - a decodable passage names every word above the stage it claims.

  Each one abstains unless it is certain. The original arithmetic check
  marked `8 + __ = 13` (answer 5) as wrong, and the range check read
  `38, 39, 40` as the single number 383,940; both are fixed and pinned by
  tests.
- **The model is told first.** The grade's number range (read out of the
  transcribed curriculum, never typed) and "plain, literal wording" (ticked
  on the profile, and until now ignored) are in the prompt.

`/settings` shows how many keys were corrected, questions dropped and replies
asked for again. If those climb, the prompt needs work.

### A person is told what actually went wrong

In production, Next.js replaces the message of anything thrown from a server
action with a code. Measured against `next start`:

```
thrown:    1:E{"digest":"1008027780"}                          HTTP 500
returned:  1:{"ok":false,"error":"Z9.9 is not an expectation…"}  HTTP 200
```

Every sentence written for a parent — the daily limit, the HEIC advice,
"that file is 12 MB" — was arriving as a generic error, and only in
production. Actions a page calls now return their failure
(`lib/actionResult.ts`) and end in `Action`; `tests/actionBoundary.test.ts`
keeps it that way. Database and SDK messages no longer reach the screen.

### Upload works, and keeps its promises

- It wrote to a bucket (`uploads`) the documented setup never creates. Fixed:
  one name, in `lib/uploadBucket.ts`.
- The file travelled inside the request, which capped a "10 MB" upload at
  the framework's 1 MB body limit. Now the browser sends it straight to
  private storage on a one-time signed URL for a path the server chose —
  which is what the security page has always said.
- Phone photos are shrunk in the browser first (`lib/imageShrink.ts`).
- The stored file is named `upload.jpg`, not `Report card - <child's full
  name>.jpg`. That name used to be written to storage and to the database.
- The file is deleted after it is read, in a `finally`, whatever happened.
  If the request dies first, the upload's row says so and the file is
  cleared the next time its owner opens the app.

### The deletions the privacy page promises exist

Edit a profile; delete a profile, a saved plan, a four-week plan, the whole
account. All of it runs as the signed-in person through row-level security —
the app still holds no service-role key. `supabase/tests/deletion.sql` proves
against Postgres that the owner can, nobody else can, nothing of theirs is
left, and nothing of anyone else's is touched.

The "keep my uploads" checkbox did nothing and is gone. The privacy page was
edited in three places to say only what is now true. **It promises to email
account holders before changes take effect; there are none yet, but note it.**

### Smaller things found on the way

- A saved plain-English note was never found for Language or Mathematics, so
  asking twice paid twice (`.match({ program: null })` sends `eq.null`, which
  matches nothing). Fixed with `IS NULL`.
- A class plan naming only some achievement levels would have been refused
  after the validator upgrade. Caught by a new test before it shipped.
- The system prompt still said "K–6" and listed Reading and Writing as
  curriculum strands alongside Language. Fixed, every version bumped, and
  `tests/promptFingerprints.test.ts` now fails if a prompt is edited without
  its version changing — which CLAUDE.md §4 requires and nothing checked.
- Prompt caching was switched on for a block that changed every request, so
  it cost 25% more to write and was never read back. Removed.
- `.env.example` listed settings that nothing acted on, including one
  implying file deletion could be turned off. Removed.

---

## 3. One decision that is yours

**Removing the sign-in email when an account is deleted.**

The email lives in Supabase's own table. Only two things can delete from it,
and this project has a rule against each:

| Option | What it costs |
|---|---|
| The service-role key, on the web server | A key that bypasses every policy, in the deployment, for one button. `DEPLOY.md` keeps it unset. |
| A `SECURITY DEFINER` function, in the database | `SETUP_RUNBOOK.md` §6 says a definer function that writes user data is a second ownership path. |

So neither was chosen for you. What ships: everything a family stored is
deleted immediately, the confirmation page says the email is still on file,
and the runbook has the query that lists identities to remove by hand.

If you want it automatic, `supabase/decisions/delete_auth_identity.sql` is
the second option, built to be the smallest possible exception: it takes no
arguments, so the only identity it can ever remove is the caller's own. The
app already calls it and treats its absence as normal — running that one
file is the whole change. It is tested (`supabase/tests/auth-identity.sql`).

---

## 4. What this did not do

- **Next.js is on the last 14.x release, which no longer gets fixes.**
  `npm audit --omit=dev` went from six findings to two, which are one
  package: Next, and the copy of PostCSS inside it. What is left needs Next
  15.5 or 16.
  The image optimizer, where the two remote-code-execution reports live, is
  switched off and verified to answer 404. What remains is mostly
  denial-of-service against Server Components and Server Actions. The
  upgrade changes how cookies are read and so touches sign-in; it wants a
  real magic-link test and should be its own change. **Do it before anyone
  outside the pilot can sign up.**
- **No billing.** Nothing enforces a plan. Needs your pricing decision.
- **No live-model run.** There is no API key here. The parsers and checks
  were tested against stubs, mocks and hand-written bad replies.
- **No browser test of sign-in, upload or deletion** against a real project.
- **No new features.** No standalone worksheet generator, no new subjects.

`PRODUCT_ROADMAP.md` has these in order, with the smaller follow-ups.

---

## 5. How it was checked

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx next lint` | clean |
| `npx vitest run` | 965 passed, 3 skipped (was 603) |
| `npm run build` | passes on Next 14.2.35 and zod 4.6.7 |
| `bash supabase/tests/run-local.sh` | five suites pass, including the two new ones |
| `BASE_REF=<commit before this> bash supabase/tests/run-migrations.sh` | 0004–0012 apply to the old schema and assert |
| `npm ci` from the lockfile, in an empty folder | installs |

The new tests were themselves tested: the upload, deletion and prompt suites
were each run against deliberately broken code (cleanup skipped, ownership
check removed, wrong bucket, policy widened to everyone, a prompt reworded
without a version bump) to confirm they fail. One did not at first; it was
strengthened until it did.

The in-memory database the action tests use (`tests/helpers/fakeSupabase.ts`)
is a model of row-level security and the foreign keys, not the real thing.
The real thing is what the SQL suites test. Keep the two in step.
