-- "Buscar novidades dos bancos" (20261223120000_bank_refresh_runs): one run at
-- a time per user, followed by its owner only, closed by the sync.
BEGIN;
SELECT plan(21);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}');
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source, label)
SELECT s.user_id, 'item-a', s.id, 'manual', 'Bank'
FROM public.spaces s
WHERE s.kind = 'personal' AND s.user_id = '00000000-0000-0000-0000-00000000000a';

CREATE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
CREATE TEMP TABLE run (n int, id uuid);
GRANT ALL ON run TO authenticated;

SELECT ok(NOT has_function_privilege('anon', 'public.start_bank_refresh()', 'EXECUTE'), 'anon cannot start a run');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_refresh_result(uuid)', 'EXECUTE'), 'anon cannot read a run');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_finish_run(uuid, uuid, boolean, integer)', 'EXECUTE'), 'a user cannot close a run');
SELECT ok(has_function_privilege('service_role', 'public.bank_sync_finish_run(uuid, uuid, boolean, integer)', 'EXECUTE'), 'the sync closes runs');
SELECT ok(NOT has_table_privilege('authenticated', 'private.bank_refresh_runs', 'SELECT'), 'the runs are not readable by the API');

DELETE FROM vault.secrets WHERE name IN ('pluggy_sync_url', 'pluggy_sync_token');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT public.start_bank_refresh()', 'P0001', 'bank sync not configured', 'no sync set up: refused at once');
RESET ROLE;
SELECT vault.create_secret('http://127.0.0.1:9/pluggy-sync', 'pluggy_sync_url');
SELECT vault.create_secret(repeat('t', 64), 'pluggy_sync_token');

SET LOCAL ROLE authenticated;
SELECT lives_ok('INSERT INTO run SELECT 1, public.start_bank_refresh()', 'starts a run');
SELECT is(public.start_bank_refresh(), (SELECT id FROM run WHERE n = 1), 'a second click joins the run still going');
SELECT results_eq('SELECT * FROM public.bank_refresh_result((SELECT id FROM run WHERE n = 1))',
  'VALUES (false, false, 0)', 'still running');

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SELECT is_empty('SELECT * FROM public.bank_refresh_result((SELECT id FROM run WHERE n = 1))', 'another user sees nothing');
SELECT throws_ok('SELECT public.start_bank_refresh()', 'P0001', 'no bank connection', 'a user without connections cannot start');

RESET ROLE;
SELECT public.bank_sync_finish_run('00000000-0000-0000-0000-00000000000b', (SELECT id FROM run WHERE n = 1), true, 9);
SELECT is((SELECT finished_at FROM private.bank_refresh_runs WHERE id = (SELECT id FROM run WHERE n = 1)), NULL, 'a run is closed for its own user only');
SELECT public.bank_sync_finish_run('00000000-0000-0000-0000-00000000000a', (SELECT id FROM run WHERE n = 1), true, 3);
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT results_eq('SELECT * FROM public.bank_refresh_result((SELECT id FROM run WHERE n = 1))',
  'VALUES (true, true, 3)', 'closed with what it created');

-- No throttle: the next run starts right away. The call is answered without
-- the sync closing it (401, 500...): failed at once.
INSERT INTO run SELECT 2, public.start_bank_refresh();
SELECT isnt((SELECT id FROM run WHERE n = 2), (SELECT id FROM run WHERE n = 1), 'a new run right after the last');
RESET ROLE;
INSERT INTO net._http_response (id, status_code, timed_out)
SELECT request_id, 401, false FROM private.bank_refresh_runs WHERE id = (SELECT id FROM run WHERE n = 2);
SET LOCAL ROLE authenticated;
SELECT results_eq('SELECT * FROM public.bank_refresh_result((SELECT id FROM run WHERE n = 2))',
  'VALUES (true, false, 0)', 'a refused call fails the run');

-- Never answered: dead after 170 s.
INSERT INTO run SELECT 3, public.start_bank_refresh();
RESET ROLE;
UPDATE private.bank_refresh_runs SET started_at = now() - interval '171 seconds' WHERE id = (SELECT id FROM run WHERE n = 3);
SET LOCAL ROLE authenticated;
SELECT results_eq('SELECT * FROM public.bank_refresh_result((SELECT id FROM run WHERE n = 3))',
  'VALUES (true, false, 0)', 'a run nobody answered fails');
SELECT lives_ok('INSERT INTO run SELECT 4, public.start_bank_refresh()', 'and does not block the next');

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT public.start_bank_refresh()', 'P0001', 'not signed in', 'no session, no run');
RESET ROLE;

SELECT is((SELECT schedule FROM cron.job WHERE jobname = 'pluggy-sync-hourly'), '0 0-2,4-23 * * *', 'hourly sync scheduled');
SELECT matches((SELECT command FROM cron.job WHERE jobname = 'pluggy-sync-weekly'), '"full": true', 'weekly full sync scheduled');
SELECT is_empty($$SELECT 1 FROM cron.job WHERE jobname = 'pluggy-sync-daily'$$, 'the daily job is gone');

SELECT * FROM finish();
ROLLBACK;
