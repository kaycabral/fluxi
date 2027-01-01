-- Space and bank-connection RPCs: create_space, map_feed_account, assign_feed_item (migration 20261201120000_data_api).
BEGIN;
SELECT plan(41);

-- Fixtures, as the owner: users A and B (the auth trigger creates their
-- profiles and personal spaces) and one more space each with fixed ids, seeded
-- like any new space. A's space gets a row in every table.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}');

INSERT INTO public.spaces (id, user_id, name, kind, sort) VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'A work', 'business', 1),
  ('b0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'B work', 'business', 1);
SELECT public.seed_space_defaults('a0000000-0000-0000-0000-000000000001');
SELECT public.seed_space_defaults('b0000000-0000-0000-0000-000000000001');

INSERT INTO public.banks (id, user_id, space_id, name, updated_at) VALUES
  ('a1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Bank A', '2000-01-01'),
  ('b1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000001', 'Bank B', '2000-01-01');
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type) VALUES
  ('a2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Checking A', 'checking'),
  ('a2000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Card A', 'credit'),
  ('b2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Checking B', 'checking');
-- e1: monthly expense, with an override and a payment;
-- e2: one-off materialized from a bank transaction.
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence, updated_at) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Rent', -100000, 'a2000000-0000-0000-0000-000000000001', '2026-01-01', 5, 'monthly', '2000-01-01'),
  ('a3000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Coffee', -500, 'a2000000-0000-0000-0000-000000000001', '2026-03-01', 10, 'none', '2000-01-01');
INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, amount_cents) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', '2026-02-01', -90000);
INSERT INTO public.occurrence_payments (id, user_id, space_id, entry_id, month, paid_on) VALUES
  ('a5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', '2026-01-01', '2026-01-05');
INSERT INTO public.undo_snapshots (user_id, space_id, token, entry_ids, entries, entry_overrides, occurrence_payments) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', '{}', '[]', '[]', '[]');
INSERT INTO public.goals (user_id, space_id, name, kind, budget_group, start_month) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Emergency', 'emergency', 'investment', '2026-01-01');
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source, label) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'item-a', 'a0000000-0000-0000-0000-000000000001', 'manual', 'Bank A');
INSERT INTO public.bank_feed_accounts (id, user_id, space_id, source, external_id, item_id, institution, name, type, subtype, balance_cents, synced_at, account_id, mapping_source) VALUES
  ('a7000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'pluggy', 'ext-a', 'item-a', 'Bank A', 'Conta', 'BANK', 'CHECKING_ACCOUNT', 0, now(), 'a2000000-0000-0000-0000-000000000001', 'manual');
INSERT INTO public.bank_transactions (id, user_id, space_id, feed_account_id, external_id, date, amount_cents, description, status, synced_at, merchant_name) VALUES
  ('a8000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000001', 'tx-a', '2026-03-10', -500, 'Coffee', 'POSTED', now(), 'Cafe X');
INSERT INTO public.bank_entry_links (id, user_id, space_id, bank_transaction_id, entry_id) VALUES
  ('a9000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002');
INSERT INTO public.categorization_rules (user_id, space_id, pattern, min_cents, max_cents, budget_group) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'coffee', 0, 1000, 'comfort');

CREATE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

CREATE TEMP TABLE pa ON COMMIT DROP AS
  SELECT id FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000a' AND kind = 'personal';
GRANT SELECT ON pa TO authenticated;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;

-- create_space ----------------------------------------------------------------
SELECT is(public.create_space('ac000000-0000-0000-0000-000000000001', 'Shop', 'store'), true, 'a space is created');
SELECT results_eq($$ SELECT user_id, kind::text, icon, sort FROM public.spaces WHERE id = 'ac000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('00000000-0000-0000-0000-00000000000a'::uuid, 'business', 'store', 2) $$, 'owned by the viewer, at the end of the list');
SELECT is((SELECT count(*)::int FROM public.budget_groups WHERE space_id = 'ac000000-0000-0000-0000-000000000001'), 6,
  'its budget groups are seeded');
SELECT is((SELECT count(*)::int FROM public.budget_versions WHERE space_id = 'ac000000-0000-0000-0000-000000000001'), 1,
  'its first budget version is seeded');
SELECT ok((SELECT count(*) FROM public.categories WHERE space_id = 'ac000000-0000-0000-0000-000000000001') > 0,
  'its categories are seeded');
SELECT is(public.create_space('ac000000-0000-0000-0000-000000000001', 'Shop', 'store'), false, 'a replay is a no-op');
SELECT throws_ok($$ SELECT public.create_space(gen_random_uuid(), '', 'store') $$, '23514', NULL, 'the name is checked');
RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT is(public.create_space('ac000000-0000-0000-0000-000000000001', 'Steal', 'store'), false,
  'another user''s space id is a no-op');
RESET ROLE;
SELECT is((SELECT name FROM public.spaces WHERE id = 'ac000000-0000-0000-0000-000000000001'), 'Shop', 'the space is untouched');

-- map_feed_account ------------------------------------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001', '{"kind": "none"}', '2026-03-31'), 'not_found',
  'another user''s feed account is not found');
RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT is(public.map_feed_account(gen_random_uuid(), '{"kind": "none"}', '2026-03-31'), 'not_found', 'unknown feed account');
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001',
    '{"kind": "account", "account_id": "a2000000-0000-0000-0000-000000000002", "allowed_types": ["checking"]}', '2026-03-31'),
  'invalid_account', 'an incompatible account is refused');
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001',
    '{"kind": "account", "account_id": "b2000000-0000-0000-0000-000000000001", "allowed_types": ["checking"]}', '2026-03-31'),
  'invalid_account', 'an account of another user is refused');
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001', '{"kind": "none"}', '2026-03-31'), 'ok', 'unmapping');
SELECT results_eq($$ SELECT account_id, mapping_source FROM public.bank_feed_accounts WHERE id = 'a7000000-0000-0000-0000-000000000001' $$,
  $$ VALUES (NULL::uuid, 'manual') $$, 'the choice is the user''s');
SELECT is((SELECT count(*)::int FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000002'), 0,
  'what it materialized is deleted');
SELECT is((SELECT count(*)::int FROM public.bank_entry_links WHERE id = 'a9000000-0000-0000-0000-000000000001'), 0,
  'with its link');
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001',
    '{"kind": "account", "account_id": "a2000000-0000-0000-0000-000000000001", "allowed_types": ["checking"]}', '2026-03-31'),
  'ok', 'mapping to an account');
SELECT is((SELECT account_id FROM public.bank_feed_accounts WHERE id = 'a7000000-0000-0000-0000-000000000001'),
  'a2000000-0000-0000-0000-000000000001'::uuid, 'the account is mapped');
SELECT ok((SELECT count(*) FROM public.bank_entry_links l JOIN public.bank_transactions t ON t.id = l.bank_transaction_id
    WHERE t.feed_account_id = 'a7000000-0000-0000-0000-000000000001' AND l.entry_id IS NOT NULL) = 1,
  'the space is materialized right away');
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001',
    '{"kind": "create", "bank_id": "ab000000-0000-0000-0000-000000000001", "bank_name": "Bank New",
      "account_id": "ad000000-0000-0000-0000-000000000001", "account_name": "Conta", "account_type": "checking"}', '2026-03-31'),
  'ok', 'creating an account in a new bank');
SELECT results_eq($$ SELECT b.name, a.name, a.type::text, f.account_id FROM public.accounts a
    JOIN public.banks b ON b.id = a.bank_id JOIN public.bank_feed_accounts f ON f.account_id = a.id
    WHERE a.id = 'ad000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('Bank New', 'Conta', 'checking', 'ad000000-0000-0000-0000-000000000001'::uuid) $$, 'bank and account created and mapped');
SELECT is(public.map_feed_account('a7000000-0000-0000-0000-000000000001',
    '{"kind": "create", "bank_id": "a1000000-0000-0000-0000-000000000001",
      "account_id": "ad000000-0000-0000-0000-000000000002", "account_name": "Conta 2", "account_type": "checking"}', '2026-03-31'),
  'ok', 'creating an account in an existing bank');
SELECT is((SELECT bank_id FROM public.accounts WHERE id = 'ad000000-0000-0000-0000-000000000002'),
  'a1000000-0000-0000-0000-000000000001'::uuid, 'in that bank');

-- assign_feed_item ------------------------------------------------------------
RESET ROLE;
-- A twin of the feed account already in the personal space (an earlier move),
-- holding a copy of tx-a; the source also has tx-a2.
INSERT INTO public.bank_feed_accounts (id, user_id, space_id, source, external_id, item_id, institution, name, type, subtype, balance_cents, synced_at)
SELECT 'a7000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', id, 'pluggy', 'ext-a', 'item-a', 'Bank A', 'Conta', 'BANK', 'CHECKING_ACCOUNT', 0, now() FROM pa;
INSERT INTO public.bank_transactions (user_id, space_id, feed_account_id, external_id, date, amount_cents, description, status, synced_at)
SELECT '00000000-0000-0000-0000-00000000000a', id, 'a7000000-0000-0000-0000-000000000002', 'tx-a', '2026-03-10', -500, 'Coffee', 'POSTED', now() FROM pa;
INSERT INTO public.bank_transactions (user_id, space_id, feed_account_id, external_id, date, amount_cents, description, status, synced_at) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000001', 'tx-a2', '2026-03-11', -700, 'Tea', 'POSTED', now());
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source) VALUES
  ('00000000-0000-0000-0000-00000000000b', 'item-b', 'b0000000-0000-0000-0000-000000000001', 'manual');
UPDATE public.spaces SET archived_at = now() WHERE id = 'ac000000-0000-0000-0000-000000000001';
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;

SELECT is(public.assign_feed_item('item-a', '2026-03-31', 'b0000000-0000-0000-0000-000000000001'), false,
  'a space of another user is refused');
SELECT is(public.assign_feed_item('item-a', '2026-03-31', 'ac000000-0000-0000-0000-000000000001'), false,
  'an archived space is refused');
SELECT is(public.assign_feed_item('item-b', '2026-03-31', (SELECT id FROM pa)), false,
  'another user''s connection is refused');
SELECT is(public.assign_feed_item('nope', '2026-03-31'), false, 'an unknown connection is refused');
SELECT is(public.assign_feed_item('item-a', '2026-03-31', (SELECT id FROM pa)), true, 'moving the connection');
SELECT results_eq($$ SELECT space_id, space_source, suggested_space_name FROM public.bank_feed_items WHERE item_id = 'item-a' $$,
  $$ VALUES ((SELECT id FROM pa), 'manual', NULL::text) $$, 'the connection is routed by the user');
SELECT results_eq($$ SELECT id FROM public.bank_feed_accounts WHERE item_id = 'item-a' $$,
  $$ VALUES ('a7000000-0000-0000-0000-000000000002'::uuid) $$, 'merged into the twin, the source is gone');
SELECT results_eq($$ SELECT external_id, space_id FROM public.bank_transactions WHERE feed_account_id = 'a7000000-0000-0000-0000-000000000002' ORDER BY 1 $$,
  $$ VALUES ('tx-a', (SELECT id FROM pa)), ('tx-a2', (SELECT id FROM pa)) $$, 'transactions moved without duplicates');
SELECT is((SELECT count(*)::int FROM public.entries e JOIN public.bank_entry_links l ON l.entry_id = e.id
    WHERE e.space_id = 'a0000000-0000-0000-0000-000000000001'), 0, 'nothing materialized stays in the old space');
SELECT is(public.assign_feed_item('item-a', '2026-03-31', 'a0000000-0000-0000-0000-000000000001'), true, 'moving it back');
SELECT results_eq($$ SELECT space_id, mapping_source FROM public.bank_feed_accounts WHERE item_id = 'item-a' $$,
  $$ VALUES ('a0000000-0000-0000-0000-000000000001'::uuid, 'auto') $$,
  'a fresh copy in the destination: the user''s old mapping is dropped, the auto-link decides again');
SELECT is(public.assign_feed_item('item-a', '2026-03-31'), true, 'pausing');
SELECT results_eq($$ SELECT i.space_id, a.space_id FROM public.bank_feed_items i JOIN public.bank_feed_accounts a USING (item_id) WHERE item_id = 'item-a' $$,
  $$ VALUES (NULL::uuid, 'a0000000-0000-0000-0000-000000000001'::uuid) $$, 'pausing keeps the data where it is');
SELECT is(public.map_feed_account((SELECT id FROM public.bank_feed_accounts WHERE item_id = 'item-a'), '{"kind": "none"}', '2026-03-31'),
  'not_found', 'a feed account of a paused connection cannot be mapped');
RESET ROLE;
SELECT is((SELECT space_id FROM public.bank_feed_items WHERE item_id = 'item-b'), 'b0000000-0000-0000-0000-000000000001'::uuid,
  'B''s connection is untouched');

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.delete_unused_account(gen_random_uuid(), gen_random_uuid()) $$, '42501', NULL, 'anon cannot call delete_unused_account');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ UPDATE public.bank_feed_accounts SET agency = '1' $$, '42501', NULL, 'the branch is the bank''s: not the user''s to write');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
