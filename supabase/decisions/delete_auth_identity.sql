-- =====================================================================
-- NOT PART OF THE SCHEMA. Do not run this without deciding to.
--
-- What it is for
-- --------------
-- "Delete my account" removes everything a family has stored — profiles,
-- plans, worksheets, progress, uploads, the call log — through row-level
-- security, as the signed-in person (policies.sql, "users self delete").
-- What it cannot remove is the sign-in identity itself: the row in
-- auth.users, which holds an email address. That table is Supabase's, and
-- there are only two ways for an app to delete from it:
--
--   A. the service-role key, held by the web server; or
--   B. a SECURITY DEFINER function, held by the database.
--
-- Both are things this project has rules against, on purpose:
--
--   A. DEPLOY.md keeps SUPABASE_SERVICE_ROLE_KEY unset, and CLAUDE.md §3
--      keeps that key out of anything running on behalf of a signed-in
--      user. Choosing A puts a key that bypasses every policy into the
--      deployment, for one button.
--   B. docs/SETUP_RUNBOOK.md §6: "A SECURITY DEFINER function that writes
--      user data is a second path."
--
-- So this is a decision for Nicolas, not a default. Until it is made, the
-- app tells the person the truth: everything is deleted now, and the
-- sign-in email is removed by us afterwards. The runbook has the query
-- that lists identities waiting to be removed by hand.
--
-- If the decision is B, this is the whole of it
-- ---------------------------------------------
-- It takes no arguments. There is no id to pass, so there is no ownership
-- to prove and none to get wrong: the only row it can ever touch is the
-- caller's own. It refuses a signed-out caller. That is the argument for
-- treating it as an exception to the rule rather than a breach of it —
-- the rule exists because a definer function that accepts an id has to
-- re-prove ownership by hand, and this one accepts nothing.
--
-- The app already looks for it: lib/actions/account.ts calls
-- delete_auth_identity() after the data is gone and treats "no such
-- function" as the normal answer. Running this file is the only step.
--
-- Supabase will refuse to delete a user who still owns storage objects, so
-- the app removes those first. Run from the SQL editor, the function is
-- owned by `postgres`, which is what lets it reach auth.users.
--
-- To undo:  drop function public.delete_auth_identity();
-- =====================================================================

create or replace function public.delete_auth_identity()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.delete_auth_identity() from public;
revoke all on function public.delete_auth_identity() from anon;
grant execute on function public.delete_auth_identity() to authenticated;

comment on function public.delete_auth_identity() is
  'Opt-in (supabase/decisions). Deletes the caller''s own auth.users row and nothing else. Takes no arguments by design.';
