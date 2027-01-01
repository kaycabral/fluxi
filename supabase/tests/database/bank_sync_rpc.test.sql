-- The bank sync's whole write surface (20261202120000_bank_sync_rpc,
-- *_bank_sync_item_gone, *_detected_recurrences, *_bank_raw_records, *_card_bill_forecasts, *_bill_payments_people_recurrences,
-- *_bank_reconnect, *_own_pluggy_access): twenty-two
-- definer functions only `service_role` (the Edge Function's secret key) may
-- execute; the API roles reach none of them, nor the private helpers behind.
BEGIN;
SELECT plan(35);

SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname LIKE 'bank\_sync\_%'
     AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']),
  22,
  'the twenty-two bank_sync_* functions are SECURITY DEFINER with an empty search_path'
);

SELECT ok(
  has_function_privilege('service_role', 'public.bank_sync_record_item(uuid, text, text, jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_route_item(uuid, text, text[], text[], text)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_item_gone(uuid, text)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_materialize(uuid, uuid, date)', 'EXECUTE'),
  'service_role executes the five that write the feed'
);

SELECT ok(
  has_function_privilege('service_role', 'public.bank_sync_refresh_assets(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.bank_sync_refresh_assets(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.bank_sync_refresh_assets(uuid, uuid)', 'EXECUTE'),
  'only service_role refreshes the assets'
);

-- What carries on a bank connected again (*_bank_reconnect).
SELECT is(
  (SELECT count(*)::int
   FROM unnest(ARRAY[
     'public.bank_sync_account_keys(uuid, text, jsonb)', 'public.bank_sync_add_item(uuid, text)',
     'public.bank_sync_items(uuid)', 'public.bank_sync_stored_accounts(uuid, text)',
     'public.bank_sync_account_rows(uuid, text, text)',
     'public.bank_sync_take_over(uuid, text, text, text, text, jsonb)',
     'public.bank_sync_replace_assets(uuid, text)'
   ]) f
   WHERE has_function_privilege('service_role', f, 'EXECUTE')
     AND NOT has_function_privilege('anon', f, 'EXECUTE')
     AND NOT has_function_privilege('authenticated', f, 'EXECUTE')),
  7, 'only service_role reconnects a bank'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'private.bank_account_keys', 'SELECT')
  AND NOT has_table_privilege('anon', 'private.bank_account_keys', 'SELECT'),
  'the API roles cannot read the account keys'
);

-- The Pluggy accesses people bring (*_own_pluggy_access).
SELECT is(
  (SELECT count(*)::int
   FROM unnest(ARRAY[
     'public.bank_sync_save_access(uuid, text)', 'public.bank_sync_access(uuid)',
     'public.bank_sync_access_refused(uuid, text)'
   ]) f
   WHERE has_function_privilege('service_role', f, 'EXECUTE')
     AND NOT has_function_privilege('anon', f, 'EXECUTE')
     AND NOT has_function_privilege('authenticated', f, 'EXECUTE')),
  3, 'only service_role reaches a sealed access'
);
SELECT is(
  (SELECT count(*)::int FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r
   WHERE has_table_privilege(r, 'private.pluggy_access', 'SELECT')),
  0, 'no API role reads the table of accesses'
);
SELECT is(
  (SELECT count(*)::int
   FROM unnest(ARRAY['public.own_pluggy_access()', 'public.remove_own_pluggy_access()']) f
   WHERE has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE')),
  2, 'who is signed in knows of their own access and removes it'
);
SELECT throws_ok(
  $$INSERT INTO private.pluggy_access (user_id, sealed) VALUES (gen_random_uuid(), 'plain')$$,
  '23514', NULL, 'an access is only stored sealed'
);

-- The recurrence detector's two (20261230140000_detected_recurrences).
SELECT ok(has_function_privilege('service_role', 'public.bank_sync_recurrence_input(uuid, uuid, date)', 'EXECUTE'), 'service_role executes bank_sync_recurrence_input');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_recurrence_input(uuid, uuid, date)', 'EXECUTE'), 'anon cannot execute bank_sync_recurrence_input');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_recurrence_input(uuid, uuid, date)', 'EXECUTE'), 'authenticated cannot execute bank_sync_recurrence_input');
SELECT ok(has_function_privilege('service_role', 'public.bank_sync_apply_recurrences(uuid, uuid, date, jsonb)', 'EXECUTE'), 'service_role executes bank_sync_apply_recurrences');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_apply_recurrences(uuid, uuid, date, jsonb)', 'EXECUTE'), 'anon cannot execute bank_sync_apply_recurrences');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_apply_recurrences(uuid, uuid, date, jsonb)', 'EXECUTE'), 'authenticated cannot execute bank_sync_apply_recurrences');

SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_record_item(uuid, text, text, jsonb)', 'EXECUTE'), 'anon cannot record items');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_record_item(uuid, text, text, jsonb)', 'EXECUTE'), 'authenticated cannot record items');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_route_item(uuid, text, text[], text[], text)', 'EXECUTE'), 'anon cannot route items');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_route_item(uuid, text, text[], text[], text)', 'EXECUTE'), 'authenticated cannot route items');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date)', 'EXECUTE'), 'anon cannot write the feed');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date)', 'EXECUTE'), 'authenticated cannot write the feed');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_item_gone(uuid, text)', 'EXECUTE'), 'anon cannot end an item');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_item_gone(uuid, text)', 'EXECUTE'), 'authenticated cannot end an item');
SELECT ok(NOT has_function_privilege('anon', 'public.bank_sync_materialize(uuid, uuid, date)', 'EXECUTE'), 'anon cannot materialize');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_materialize(uuid, uuid, date)', 'EXECUTE'), 'authenticated cannot materialize');

SELECT ok(NOT has_function_privilege('authenticated', 'private.materialize_bank_feed(uuid, uuid, date)', 'EXECUTE'), 'authenticated cannot reach private.materialize_bank_feed');
SELECT ok(NOT has_function_privilege('authenticated', 'private.route_bank_feed_item(uuid, text, text[], text[], text)', 'EXECUTE'), 'authenticated cannot reach private.route_bank_feed_item');
SELECT ok(NOT has_function_privilege('authenticated', 'private.auto_link_bank_feed(uuid, uuid)', 'EXECUTE'), 'authenticated cannot reach private.auto_link_bank_feed');

-- What Pluggy sent, as it came (*_bank_raw_records).
SELECT ok(
  has_function_privilege('service_role', 'public.bank_sync_store_raw(uuid, text, text, text, jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_known_accounts(uuid, text, text)', 'EXECUTE'),
  'service_role keeps the raw records'
);
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_store_raw(uuid, text, text, text, jsonb)', 'EXECUTE'), 'authenticated cannot write raw records');
SELECT ok(NOT has_function_privilege('authenticated', 'public.bank_sync_known_accounts(uuid, text, text)', 'EXECUTE'), 'authenticated cannot list the known accounts');
SELECT ok(
  NOT has_table_privilege('authenticated', 'private.bank_raw_records', 'SELECT')
  AND NOT has_table_privilege('anon', 'private.bank_raw_records', 'SELECT'),
  'the API roles cannot read raw records'
);

-- The forecasts of the cards' bills (*_card_bill_forecasts).
SELECT ok(
  NOT has_function_privilege('anon', 'public.bank_sync_bills_input(uuid, uuid, date)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.bank_sync_apply_bills(uuid, uuid, date, jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.bank_sync_bills_input(uuid, uuid, date)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.bank_sync_apply_bills(uuid, uuid, date, jsonb)', 'EXECUTE'),
  'the API roles cannot reach the bill forecasts'
);
SELECT ok(
  has_function_privilege('service_role', 'public.bank_sync_bills_input(uuid, uuid, date)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.bank_sync_apply_bills(uuid, uuid, date, jsonb)', 'EXECUTE'),
  'service_role keeps the bill forecasts'
);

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
