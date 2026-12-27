-- =====================================================================
-- AI Pocket Tutor — deletion tests
--
-- The privacy page promises four deletions: a child profile, a saved plan,
-- an uploaded file, and the whole account. This proves the database half
-- of each: that the owner CAN, that nobody else can, that nothing of the
-- owner's survives, and that nothing of anyone else's is touched.
--
-- How to run: apply schema.sql + policies.sql + storage.sql, then paste
-- this file into the SQL editor (or bash supabase/tests/run-local.sh).
-- Everything is inside BEGIN ... ROLLBACK; nothing is kept.
-- =====================================================================

begin;

do $$
declare
  uid_a uuid := '00000000-0000-0000-0000-0000000000da';
  uid_b uuid := '00000000-0000-0000-0000-0000000000db';
  child_a1 uuid; child_a2 uuid; child_b uuid;
  sess_a1 uuid; sess_a2 uuid; sess_b uuid;
  n int;
  refused boolean;
begin
  insert into auth.users (id, email) values
    (uid_a, 'delete_test_a@example.invalid'),
    (uid_b, 'delete_test_b@example.invalid');
  insert into public.users (id, email) values
    (uid_a, 'delete_test_a@example.invalid'),
    (uid_b, 'delete_test_b@example.invalid');

  -- ---------- B: one of everything, which must still be there at the end
  perform set_config('request.jwt.claim.sub', uid_b::text, true);
  set local role authenticated;

  insert into public.children (user_id, nickname, grade) values (uid_b, 'Learner B', '2')
    returning id into child_b;
  insert into public.learning_sessions (child_id, input_type, subject, analysis_result)
    values (child_b, 'description', 'language', '{}'::jsonb) returning id into sess_b;
  insert into public.learning_plans (child_id, plan) values (child_b, '{"weeks":[]}'::jsonb);
  insert into public.progress_records (child_id, session_id, skill, status)
    values (child_b, sess_b, 'cvc-words', 'practiced');
  insert into public.item_observations
    (child_id, session_id, item_id, mode_of_support, status, score, max_points)
    values (child_b, sess_b, 'q1', 'independent', 'scored', 1, 1);
  insert into public.uploads (child_id, file_name, file_type, storage_path)
    values (child_b, 'upload.pdf', 'application/pdf', uid_b::text || '/b-upload.pdf');
  insert into public.ai_calls (user_id, child_id, prompt_version, model, status, latency_ms)
    values (uid_b, child_b, 'analysis@test', 'claude-test', 'ok', 10);
  perform public.consume_ai_quota(100);

  -- ---------- A: two children, so a child delete can be told from an account delete
  reset role;
  perform set_config('request.jwt.claim.sub', uid_a::text, true);
  set local role authenticated;

  insert into public.children (user_id, nickname, grade) values (uid_a, 'Learner A1', '3')
    returning id into child_a1;
  insert into public.children (user_id, nickname, grade) values (uid_a, 'Learner A2', '5')
    returning id into child_a2;

  insert into public.learning_sessions (child_id, input_type, subject, analysis_result)
    values (child_a1, 'description', 'language', '{}'::jsonb) returning id into sess_a1;
  insert into public.learning_sessions (child_id, input_type, subject, analysis_result)
    values (child_a2, 'plan', 'mathematics', '{}'::jsonb) returning id into sess_a2;
  insert into public.learning_plans (child_id, plan) values (child_a1, '{"weeks":[]}'::jsonb);
  insert into public.learning_plans (child_id, plan) values (child_a2, '{"weeks":[]}'::jsonb);
  insert into public.progress_records (child_id, session_id, skill, status)
    values (child_a1, sess_a1, 'cvc-words', 'practiced'),
           (child_a2, sess_a2, 'regrouping', 'practiced');
  insert into public.item_observations
    (child_id, session_id, item_id, mode_of_support, status, score, max_points)
    values (child_a1, sess_a1, 'q1', 'independent', 'scored', 1, 1),
           (child_a2, sess_a2, 'q1', 'independent', 'scored', 0, 1);
  insert into public.uploads (child_id, file_name, file_type, storage_path)
    values (child_a1, 'upload.jpg', 'image/jpeg', uid_a::text || '/a-upload.jpg');
  insert into public.ai_calls (user_id, child_id, prompt_version, model, status, latency_ms)
    values (uid_a, child_a1, 'analysis@test', 'claude-test', 'ok', 10);
  insert into public.expectation_notes (subject, grade, code, plain, example, try_at_home, created_by)
    values ('language', '1', 'ZZ9.9', 'p', 'e', 't', uid_a);
  perform public.consume_ai_quota(100);

  -- =================================================================
  -- 1. Nobody else can
  -- =================================================================
  reset role;
  perform set_config('request.jwt.claim.sub', uid_b::text, true);
  set local role authenticated;

  delete from public.users where id = uid_a;
  if found then raise exception 'LEAK: user B deleted user A''s account row'; end if;
  delete from public.children where id = child_a1;
  if found then raise exception 'LEAK: user B deleted user A''s child'; end if;
  delete from public.learning_plans where child_id = child_a1;
  if found then raise exception 'LEAK: user B deleted user A''s plan'; end if;
  delete from public.progress_records where session_id = sess_a1;
  if found then raise exception 'LEAK: user B deleted user A''s progress'; end if;
  raise notice 'ok: user B cannot delete user A''s account, child, plan or progress';

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  delete from public.users;
  if found then raise exception 'LEAK: a signed-out caller deleted an account row'; end if;
  delete from public.children;
  if found then raise exception 'LEAK: a signed-out caller deleted a child'; end if;
  raise notice 'ok: a signed-out caller can delete nothing';

  -- =================================================================
  -- 2. A saved plan: the session goes, and what was recorded on it
  -- =================================================================
  reset role;
  perform set_config('request.jwt.claim.sub', uid_a::text, true);
  set local role authenticated;

  -- The order the app uses (lib/actions/deleteSession.ts): the feedback first,
  -- because the foreign key would otherwise keep those rows and merely
  -- blank their session_id — progress with no visible source.
  delete from public.progress_records where session_id = sess_a2;
  delete from public.learning_sessions where id = sess_a2;
  if not found then raise exception 'FAILED: the owner could not delete their own session'; end if;

  reset role;
  select count(*) into n from public.item_observations where session_id = sess_a2;
  if n <> 0 then raise exception 'FAILED: % observations outlived their session', n; end if;
  select count(*) into n from public.progress_records where child_id = child_a2;
  if n <> 0 then raise exception 'FAILED: % progress rows outlived their session', n; end if;
  select count(*) into n from public.children where id = child_a2;
  if n <> 1 then raise exception 'FAILED: deleting a session removed the child'; end if;
  raise notice 'ok: deleting a saved plan removes its observations and feedback, and nothing else';

  -- =================================================================
  -- 3. A child profile: everything under it goes, the sibling stays
  -- =================================================================
  perform set_config('request.jwt.claim.sub', uid_a::text, true);
  set local role authenticated;
  delete from public.children where id = child_a1;
  if not found then raise exception 'FAILED: the owner could not delete their own child profile'; end if;

  reset role;
  select
    (select count(*) from public.learning_sessions where child_id = child_a1) +
    (select count(*) from public.learning_plans    where child_id = child_a1) +
    (select count(*) from public.progress_records  where child_id = child_a1) +
    (select count(*) from public.item_observations where child_id = child_a1) +
    (select count(*) from public.uploads           where child_id = child_a1)
  into n;
  if n <> 0 then raise exception 'FAILED: % rows outlived the child profile they belonged to', n; end if;
  select count(*) into n from public.children where id = child_a2;
  if n <> 1 then raise exception 'FAILED: deleting one child removed a sibling'; end if;
  select count(*) into n from public.ai_calls where user_id = uid_a and child_id is null;
  if n <> 1 then raise exception 'FAILED: the call log row should stay, unlinked (got %)', n; end if;
  raise notice 'ok: deleting a child removes everything under it and leaves the sibling';

  -- =================================================================
  -- 4. The whole account
  -- =================================================================
  perform set_config('request.jwt.claim.sub', uid_a::text, true);
  set local role authenticated;
  delete from public.users where id = uid_a;
  if not found then raise exception 'FAILED: the owner could not delete their own account row'; end if;

  reset role;
  select
    (select count(*) from public.users          where id = uid_a) +
    (select count(*) from public.children       where user_id = uid_a) +
    (select count(*) from public.ai_calls       where user_id = uid_a) +
    (select count(*) from public.ai_call_quota  where user_id = uid_a) +
    (select count(*) from public.subscriptions  where user_id = uid_a) +
    (select count(*) from public.learning_sessions where id in (sess_a1, sess_a2)) +
    (select count(*) from public.learning_plans    where child_id in (child_a1, child_a2)) +
    (select count(*) from public.progress_records  where child_id in (child_a1, child_a2)) +
    (select count(*) from public.item_observations where child_id in (child_a1, child_a2)) +
    (select count(*) from public.uploads           where child_id in (child_a1, child_a2))
  into n;
  if n <> 0 then raise exception 'FAILED: % of user A''s rows survived deleting the account', n; end if;
  raise notice 'ok: deleting the account leaves none of its rows in any table';

  -- The call log and quota have no delete policy of their own; they went
  -- because the foreign key took them, which is the design.
  select count(*) into n from public.expectation_notes where code = 'ZZ9.9' and created_by is null;
  if n <> 1 then raise exception 'FAILED: the public note should stay, unsigned (got %)', n; end if;
  raise notice 'ok: their public curriculum note stays, with no name on it';

  -- Everything of B's, counted one table at a time.
  select
    (select count(*) from public.users             where id = uid_b) +
    (select count(*) from public.children          where id = child_b) +
    (select count(*) from public.learning_sessions where id = sess_b) +
    (select count(*) from public.learning_plans    where child_id = child_b) +
    (select count(*) from public.progress_records  where child_id = child_b) +
    (select count(*) from public.item_observations where child_id = child_b) +
    (select count(*) from public.uploads           where child_id = child_b) +
    (select count(*) from public.ai_calls          where user_id = uid_b) +
    (select count(*) from public.ai_call_quota     where user_id = uid_b)
  into n;
  if n <> 9 then raise exception 'FAILED: user B lost rows when user A left (9 expected, % found)', n; end if;
  raise notice 'ok: none of user B''s rows were touched';

  -- Stated rather than hidden: the sign-in identity is not ours to delete.
  select count(*) into n from auth.users where id = uid_a;
  if n <> 1 then raise exception 'UNEXPECTED: auth.users row gone without the opt-in function'; end if;
  raise notice 'ok: the sign-in identity remains, as documented (supabase/decisions)';

  -- A deleted account cannot be used to write again without signing in
  -- afresh: there is no users row for the foreign key to hold.
  perform set_config('request.jwt.claim.sub', uid_a::text, true);
  set local role authenticated;
  refused := false;
  begin
    insert into public.children (user_id, nickname, grade) values (uid_a, 'After', '1');
  exception when foreign_key_violation then refused := true;
  end;
  reset role;
  if not refused then raise exception 'FAILED: a deleted account could still create a child'; end if;
  raise notice 'ok: a stale session cannot write into a deleted account';

  raise notice '======================================';
  raise notice 'ALL DELETION CHECKS PASSED';
  raise notice '======================================';
end $$;

rollback;
