-- =====================================================================
-- 0012  What a pilot with real families needs from the database
--
-- Run once against an existing project, in the Supabase SQL editor. It is
-- idempotent: running it twice changes nothing the second time. A brand-new
-- project gets all of this from schema.sql + policies.sql + storage.sql.
--
-- Three things, none of which removes or rewrites a row.
--
-- 1. THE CALL LOG LEARNS WHAT THE OUTPUT CHECKS DID
--    Every generated plan is now validated and audited before it is saved
--    (lib/analysisSchema.ts, lib/worksheetQuality.ts). The log records how
--    often the model had to be asked again, how many answer keys were
--    corrected and how many questions were dropped. Counts only: the
--    question and the answer never reach this table (CLAUDE.md §3).
--
-- 2. A PERSON CAN DELETE THEIR OWN ACCOUNT ROW
--    The privacy page has promised "delete your whole account" since
--    launch, and the button did nothing. One policy makes it real. It is
--    the same proof the other users policies use (auth.uid() = id), so it
--    is not a second ownership path, and every table that holds a family's
--    data already cascades from this row.
--
--    This removes everything in the public schema and nothing in auth: the
--    sign-in identity (an email address) is Supabase's row, and no
--    signed-in user can delete it. See supabase/decisions/ for the one-file
--    option that closes that gap, and why it is a decision rather than a
--    default.
--
-- 3. ONE UPLOADS BUCKET, WITH LIMITS
--    Migration 0001 created a bucket called `uploads`; storage.sql creates
--    `child-uploads`; the upload action wrote to the first and the setup
--    check looked for the second. A project built the documented way could
--    not upload at all. The app now uses `child-uploads` everywhere
--    (lib/uploadBucket.ts), and this makes sure it exists, is private, and
--    enforces the size and type limits itself — the browser now uploads
--    straight to storage, so the bucket is the only thing between a
--    signed-in person's token and a 2 GB file.
--
--    The old `uploads` bucket is left exactly as it is. Once you have
--    confirmed it is empty, delete it by hand from the dashboard.
-- =====================================================================

-- ---------- 1. call log ----------
alter table public.ai_calls
  add column if not exists output_retries int check (output_retries >= 0);
alter table public.ai_calls
  add column if not exists keys_corrected int check (keys_corrected >= 0);
alter table public.ai_calls
  add column if not exists items_dropped int check (items_dropped >= 0);

comment on column public.ai_calls.output_retries is
  'Times the model was asked again because a reply could not be used.';
comment on column public.ai_calls.keys_corrected is
  'Answer keys that disagreed with their own arithmetic and were fixed before saving.';
comment on column public.ai_calls.items_dropped is
  'Worksheet questions removed before saving: unanswerable, or outside the grade''s number range.';

-- ---------- 2. account deletion ----------
drop policy if exists "users self delete" on public.users;

create policy "users self delete"
  on public.users for delete using (auth.uid() = id);

-- ---------- 3. the uploads bucket ----------
insert into storage.buckets (id, name, public)
values ('child-uploads', 'child-uploads', false)
on conflict (id) do update set public = false;

update storage.buckets
   set file_size_limit    = 10485760,          -- 10 MB, matching lib/uploadRules.ts
       allowed_mime_types = array['image/png','image/jpeg','image/webp','application/pdf','text/plain']
 where id = 'child-uploads';

drop policy if exists "child uploads owner all" on storage.objects;

create policy "child uploads owner all"
  on storage.objects for all
  to authenticated
  using (
    bucket_id = 'child-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'child-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
