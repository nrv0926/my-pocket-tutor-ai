# Privacy — the parent-facing promise

This is the version we will paraphrase on the website. The technical controls
that back it up are in `SECURITY.md`.

---

## In one paragraph

We built AI Pocket Tutor for our own kids first. We hold your child's
information like we'd want someone to hold ours: as little as possible, only
as long as necessary, never sold, never used to train a model.

## What we ask for

To make a useful plan, we ask for:

- A **nickname** for your child (not their full name).
- Their **age** and **grade**.
- Your **location** (province / state) so we use the right curriculum.
- The **main concern**, **strengths**, **weaknesses**, **learning needs**, and
  **goal** you'd like us to focus on.

To analyze a piece of school work, we ask for either:

- A **paste-in** of the relevant text (the report card sentence, the
  worksheet question), or
- An **upload** of a worksheet, photo, or PDF.

Before any upload, we show this reminder:

> **Before uploading**, remove or cover personal information such as the
> child's full name, school name, address, student number, phone number, or
> any other identifying information. Is this safe to analyze?

## What we deliberately do not collect

- Your child's full name.
- The school's name.
- Your address or phone number.
- A student number.
- Your child's birth date.

There is nowhere in our database that could even hold these — the columns
don't exist.

## What happens to an uploaded file

1. The file is uploaded directly to a private storage bucket (it does not sit
   on our servers).
2. The AI service reads the file once to produce the analysis.
3. The file is **deleted from storage** when the analysis is finished.
4. The only thing we keep is the analysis itself, attached to your child's
   profile, so you can come back to it later.

That happens whether the analysis works or not, and there is no setting that
keeps a file. If something interrupts it part-way, the file is cleared the
next time you open the app. The file is stored under a neutral name, never the
name it had on your device.

## How we use AI

- We send the AI the minimum it needs: the child's age, grade, needs, goal,
  and the text or document you shared.
- We do **not** send your email, your account ID, or any other parents'
  data.
- We tell the AI to ignore and never repeat any personal identifier it might
  see anyway.
- We use Claude (made by Anthropic). Anthropic does not train on customer
  data submitted through the API.

## Who can see your data

- **You.** Always.
- **Us**, only when you ask for support or report a bug, and only with your
  explicit OK.
- **Nobody else.** We do not sell data. We do not run ads. There are no
  third-party trackers in the app.

## Children and the screen

AI Pocket Tutor is for **parents and teachers**. Children do not have logins
and the AI does not chat with a child.

**What changed on 27 December 2026:** a child can answer a saved worksheet on
the adult's screen instead of on paper, if the adult chooses that. The adult
opens it, signed in as themselves, and hands the device over.

- There is still no child account, and nothing for a child to sign in to.
- Nothing a child types is sent to the AI. The questions were written and
  checked before the screen was handed over, and no model is called while a
  child is using it.
- We keep the **numbers** they type and **whether each answer was right**, so
  the plan knows what to teach next. Words typed into an answer box are not
  kept: the server stores one well-formed number per typed question, and
  nothing for a question answered out loud.
- The answers stay off the screen until the adult asks for them, and nothing
  is saved until adult and child have gone over it together.
- A sitting in progress is kept in the browser tab (not on our servers) for
  up to two hours, so a reload does not lose it. It is cleared when the
  sitting is saved or left.
- Every worksheet can still be printed and done on paper.

We said we would be loud if children ever touched the app, and that we would
follow COPPA / PIPEDA rules for any under-13 feature. This is that change,
and that promise applies to it.

> **Not yet done, and needed before real families use this:** the wording
> above has not been reviewed by a privacy lawyer, and account holders have
> not been emailed about the change (see "Changes" below). Both are the
> owner's to do. Tracked in `docs/ONSCREEN_PRACTICE.md`.

## Your rights

You can, at any time:

- Edit or delete a child profile, from your dashboard or Settings.
- Delete a saved plan, from the bottom of the plan itself.
- Delete your entire account from Settings (this removes children, sessions,
  files, and progress records immediately — gone).
- Email us for a copy of your data.

Uploaded files need no deleting: each one is removed as soon as it has been
read.

One detail about deleting an account: the email address you sign in with is
held by our sign-in provider, separately from everything else. It has nothing
attached to it once your account is deleted, and the confirmation page tells
you whether it has been removed yet.

## Where data lives

- Database and file storage are hosted on Supabase (currently `us-east` for
  the MVP — moving to a Canadian region is on the Phase 2 roadmap).
- Encrypted at rest and in transit by the hosting provider's defaults.

## Changes

If we change anything in this document we will email every account holder
before the change takes effect. The current version of the document lives at
this URL and the changelog at the bottom of the page.

## Contact

privacy@aipockettutor.app *(placeholder)*
