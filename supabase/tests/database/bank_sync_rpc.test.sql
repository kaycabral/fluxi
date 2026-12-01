-- The bank sync's whole write surface (20261202120000_bank_sync_rpc): four
-- definer functions only `service_role` (the Edge Function's secret key) may
-- execute; the API roles reach none of them, nor the private helpers behind.
BEGIN;
SELECT plan(14);

SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname LIKE 'bank\_sync\_%'
     AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']),
  4,
  'the four bank_sync_* functions are SECURITY DEFINER with an empty search_path'
);

SELECT ok(
  has_function_privilege('service_role', 'public.bank_sync_record_item(uuid, text, text, jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_route_item(uuid, text, text[], text[], text)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_materialize(uuid, uuid, date)', 'EXECUTE'),
  'service_role executes every bank_sync_* function'
);

SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_record_item(uuid, text, text, jsonb)', 'EXECUTE'), 'anon cannot record items');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_record_item(uuid, text, text, jsonb)', 'EXECUTE'), 'authenticated cannot record items');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_route_item(uuid, text, text[], text[], text)', 'EXECUTE'), 'anon cannot route items');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_route_item(uuid, text, text[], text[], text)', 'EXECUTE'), 'authenticated cannot route items');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date)', 'EXECUTE'), 'anon cannot write the feed');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date)', 'EXECUTE'), 'authenticated cannot write the feed');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_materialize(uuid, uuid, date)', 'EXECUTE'), 'anon cannot materialize');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_materialize(uuid, uuid, date)', 'EXECUTE'), 'authenticated cannot materialize');

SELECT ok(NOT has_function_privilege('authenticated', 'private.materialize_bank_feed(uuid, uuid, date)', 'EXECUTE'), 'authenticated cannot reach private.materialize_bank_feed');
SELECT ok(NOT has_function_privilege('authenticated', 'private.route_bank_feed_item(uuid, text, text[], text[], text)', 'EXECUTE'), 'authenticated cannot reach private.route_bank_feed_item');
SELECT ok(NOT has_function_privilege('authenticated', 'private.auto_link_bank_feed(uuid, uuid)', 'EXECUTE'), 'authenticated cannot reach private.auto_link_bank_feed');

-- A malformed payload is refused before anything is written.
SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT public.bank_sync_feed_account(gen_random_uuid(), gen_random_uuid(), 'pluggy', '{}', '{}', current_date)$$,
  '22023',
  NULL,
  'bank_sync_feed_account refuses a non-array transaction list'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
