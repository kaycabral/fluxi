-- "Atualizar saldo de hoje" (20261211150000_bank_refresh_now): the throttle
-- lives in the database, per connection (1 h) and per user (4 in 24 h).
BEGIN;
SELECT plan(11);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.local', '{"full_name":"User C"}');
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source, label)
SELECT s.user_id, 'item-' || right(s.user_id::text, 1), s.id, 'manual', 'Bank'
FROM public.spaces s
WHERE s.kind = 'personal' AND s.user_id IN (
  '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
-- B already asked 4 times in the last day, the oldest 2 h ago.
INSERT INTO private.bank_refresh_requests (user_id, requested_at)
SELECT '00000000-0000-0000-0000-00000000000b', now() - make_interval(hours => h)
FROM generate_series(2, 5) h;

CREATE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

SELECT ok(NOT has_function_privilege('anon', 'public.request_bank_refresh()', 'EXECUTE'), 'anon cannot ask for a refresh');
SELECT ok(has_function_privilege('authenticated', 'public.request_bank_refresh()', 'EXECUTE'), 'authenticated can ask for a refresh');
SELECT ok(NOT has_table_privilege('authenticated', 'private.bank_refresh_requests', 'SELECT'), 'the request log is not readable by the API');

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT is(public.bank_refresh_available_at(), NULL, 'a user who never asked may ask now');
SELECT is(public.request_bank_refresh(), now() + interval '1 hour', 'asking returns when the next ask is allowed');
SELECT is(
  (SELECT refresh_requested_at FROM public.bank_feed_items WHERE user_id = '00000000-0000-0000-0000-00000000000a'),
  now(), 'the connection records the request');
SELECT throws_ok('SELECT public.request_bank_refresh()', 'P0001', 'refresh not available yet', 'a second ask within the hour is refused');

RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT is(public.bank_refresh_available_at(), now() - interval '5 hours' + interval '24 hours', 'four asks in a day wait for the oldest to turn a day old');
SELECT throws_ok('SELECT public.request_bank_refresh()', 'P0001', 'refresh not available yet', 'a fifth ask in a day is refused');

RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT public.request_bank_refresh()', 'P0001', 'no bank connection', 'a user without connections cannot ask');

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT public.request_bank_refresh()', 'P0001', 'not signed in', 'no session, no refresh');

SELECT * FROM finish();
ROLLBACK;
