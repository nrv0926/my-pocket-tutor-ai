-- =====================================================================
-- AI Pocket Tutor — storage bucket + object policies
-- Run AFTER schema.sql and policies.sql.
--
-- This replaces the manual dashboard steps described in the comment
-- block at the end of policies.sql, so the whole database can be
-- bootstrapped from the SQL editor in three pastes.
-- =====================================================================

-- Private bucket. `public = false` is the non-negotiable bit (CLAUDE.md
-- §3): objects are reachable only through short-lived signed URLs.
insert into storage.buckets (id, name, public)
values ('child-uploads', 'child-uploads', false)
on conflict (id) do update set public = false;

-- The same limits lib/uploadRules.ts enforces, held by the bucket itself.
-- The browser uploads straight here (a file never passes through our
-- server on the way in), so these two lines are what stop a signed-in
-- person pushing a 2 GB video into storage with their own token.
update storage.buckets
   set file_size_limit    = 10485760,          -- 10 MB
       allowed_mime_types = array['image/png','image/jpeg','image/webp','application/pdf','text/plain']
 where id = 'child-uploads';

-- A signed-in user may only touch objects under their own auth.uid()
-- folder. Every object is written to `{userId}/{uploadId}-{name}`
-- (lib/uploadRules.ts), so the first path segment is the owner check.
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
