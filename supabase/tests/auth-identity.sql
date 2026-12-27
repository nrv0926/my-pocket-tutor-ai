-- =====================================================================
-- Tests for the OPT-IN function in supabase/decisions/delete_auth_identity.sql.
--
-- run-local.sh applies that file to its throwaway database and then runs
-- this. Do not paste this into a project that has not chosen to install
-- the function: the first check will fail, which is the correct answer.
-- =====================================================================

begin;

do $$
declare
  uid_a uuid := '00000000-0000-0000-0000-0000000000ea';
  uid_b uuid := '00000000-0000-0000-0000-0000000000eb';
  n int;
  args int;
  definer boolean;
  refused boolean;
begin
  select count(*), max(pronargs), bool_and(prosecdef) into n, args, definer
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'delete_auth_identity';
  if n <> 1 then raise exception 'FAILED: expected exactly one delete_auth_identity, found %', n; end if;
  -- The whole safety argument is that it accepts nothing.
  if args <> 0 then raise exception 'FAILED: delete_auth_identity takes % argument(s); it must take none', args; end if;
  if not definer then raise exception 'FAILED: delete_auth_identity is not SECURITY DEFINER and cannot reach auth.users'; end if;
  raise notice 'ok: one function, no arguments';

  insert into auth.users (id, email) values
    (uid_a, 'identity_test_a@example.invalid'),
    (uid_b, 'identity_test_b@example.invalid');
  insert into public.users (id, email) values
    (uid_a, 'identity_test_a@example.invalid'),
    (uid_b, 'identity_test_b@example.invalid');
  insert into public.children (user_id, nickname, grade) values
    (uid_a, 'Learner A', '3'), (uid_b, 'Learner B', '2');

  -- Signed out: refused by the function itself, whatever the grants say.
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  refused := false;
  begin
    perform public.delete_auth_identity();
  exception when others then refused := true;
  end;
  reset role;
  if not refused then raise exception 'LEAK: a signed-out caller ran delete_auth_identity'; end if;
  select count(*) into n from auth.users where id in (uid_a, uid_b);
  if n <> 2 then raise exception 'LEAK: a signed-out call removed an identity'; end if;
  raise notice 'ok: a signed-out caller is refused and nothing is removed';

  -- Signed in as A: A goes, with everything under it. B does not.
  perform set_config('request.jwt.claim.sub', uid_a::text, true);
  set local role authenticated;
  perform public.delete_auth_identity();
  reset role;

  select
    (select count(*) from auth.users      where id = uid_a) +
    (select count(*) from public.users    where id = uid_a) +
    (select count(*) from public.children where user_id = uid_a)
  into n;
  if n <> 0 then raise exception 'FAILED: % of user A''s rows survived', n; end if;
  select
    (select count(*) from auth.users      where id = uid_b) +
    (select count(*) from public.users    where id = uid_b) +
    (select count(*) from public.children where user_id = uid_b)
  into n;
  if n <> 3 then raise exception 'LEAK: user B lost rows when user A deleted their identity'; end if;
  raise notice 'ok: it removes the caller and only the caller';

  raise notice '======================================';
  raise notice 'ALL IDENTITY CHECKS PASSED';
  raise notice '======================================';
end $$;

rollback;
