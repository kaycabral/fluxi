-- Data API access rules (migration 20261201120000_data_api): what `anon`,
-- `authenticated` and `service_role` can read and write, table by table and
-- column by column, plus the definer bridges and account erasure.
BEGIN;
SELECT plan(141);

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
-- e1: monthly expense split in one part, with an override and a payment;
-- e2: one-off materialized from a bank transaction.
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence, updated_at) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Rent', -100000, 'a2000000-0000-0000-0000-000000000001', '2026-01-01', 5, 'monthly', '2000-01-01'),
  ('a3000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Coffee', -500, 'a2000000-0000-0000-0000-000000000001', '2026-03-01', 10, 'none', '2000-01-01');
INSERT INTO public.entry_parts (id, entry_id, user_id, space_id, label, bps, day) VALUES
  ('a4000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'All', 10000, 5);
INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, amount_cents) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', '2026-02-01', -90000);
INSERT INTO public.occurrence_payments (id, user_id, space_id, entry_id, month, part_id, paid_on) VALUES
  ('a5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', '2026-01-01', 'a4000000-0000-0000-0000-000000000001', '2026-01-05');
INSERT INTO public.undo_snapshots (user_id, space_id, token, entry_ids, entries, entry_parts, entry_overrides, occurrence_payments) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', '{}', '[]', '[]', '[]', '[]');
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

-- anon: nothing but the health probe -----------------------------------------
SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT 1 FROM public.accounts $$, '42501', NULL, 'anon cannot read accounts');
SELECT throws_ok($$ SELECT 1 FROM public.bank_entry_links $$, '42501', NULL, 'anon cannot read bank_entry_links');
SELECT throws_ok($$ SELECT 1 FROM public.bank_feed_accounts $$, '42501', NULL, 'anon cannot read bank_feed_accounts');
SELECT throws_ok($$ SELECT 1 FROM public.bank_feed_items $$, '42501', NULL, 'anon cannot read bank_feed_items');
SELECT throws_ok($$ SELECT 1 FROM public.bank_transactions $$, '42501', NULL, 'anon cannot read bank_transactions');
SELECT throws_ok($$ SELECT 1 FROM public.banks $$, '42501', NULL, 'anon cannot read banks');
SELECT throws_ok($$ SELECT 1 FROM public.budget_group_targets $$, '42501', NULL, 'anon cannot read budget_group_targets');
SELECT throws_ok($$ SELECT 1 FROM public.budget_groups $$, '42501', NULL, 'anon cannot read budget_groups');
SELECT throws_ok($$ SELECT 1 FROM public.budget_versions $$, '42501', NULL, 'anon cannot read budget_versions');
SELECT throws_ok($$ SELECT 1 FROM public.categories $$, '42501', NULL, 'anon cannot read categories');
SELECT throws_ok($$ SELECT 1 FROM public.categorization_rules $$, '42501', NULL, 'anon cannot read categorization_rules');
SELECT throws_ok($$ SELECT 1 FROM public.entries $$, '42501', NULL, 'anon cannot read entries');
SELECT throws_ok($$ SELECT 1 FROM public.entry_overrides $$, '42501', NULL, 'anon cannot read entry_overrides');
SELECT throws_ok($$ SELECT 1 FROM public.entry_parts $$, '42501', NULL, 'anon cannot read entry_parts');
SELECT throws_ok($$ SELECT 1 FROM public.goals $$, '42501', NULL, 'anon cannot read goals');
SELECT throws_ok($$ SELECT 1 FROM public.occurrence_payments $$, '42501', NULL, 'anon cannot read occurrence_payments');
SELECT throws_ok($$ SELECT 1 FROM public.spaces $$, '42501', NULL, 'anon cannot read spaces');
SELECT throws_ok($$ SELECT 1 FROM public.undo_snapshots $$, '42501', NULL, 'anon cannot read undo_snapshots');
SELECT throws_ok($$ SELECT 1 FROM public.user_settings $$, '42501', NULL, 'anon cannot read user_settings');
SELECT throws_ok($$ SELECT 1 FROM public.profiles $$, '42501', NULL, 'anon cannot read profiles');
SELECT throws_ok($$ SELECT 1 FROM public.entry_bank_info $$, '42501', NULL, 'anon cannot read entry_bank_info');
SELECT throws_ok($$ SELECT 1 FROM public.feed_account_stats $$, '42501', NULL, 'anon cannot read feed_account_stats');
SELECT ok(public.health_check(), 'anon calls health_check');
SELECT throws_ok($$ INSERT INTO public.banks (user_id, space_id, name) VALUES ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'x') $$, '42501', NULL, 'anon cannot insert');
SELECT throws_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{}') $$, '42501', NULL, 'anon cannot call the RPCs');
SELECT throws_ok($$ SELECT public.delete_own_account() $$, '42501', NULL, 'anon cannot call delete_own_account');
SELECT throws_ok($$ SELECT public.ensure_own_personal_space() $$, '42501', NULL, 'anon cannot call ensure_own_personal_space');
RESET ROLE;

-- service_role sees everything ------------------------------------------------
SET LOCAL ROLE service_role;
SELECT ok((SELECT count(*) FROM public.accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s accounts');
SELECT ok((SELECT count(*) FROM public.bank_entry_links WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s bank_entry_links');
SELECT ok((SELECT count(*) FROM public.bank_feed_accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s bank_feed_accounts');
SELECT ok((SELECT count(*) FROM public.bank_feed_items WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s bank_feed_items');
SELECT ok((SELECT count(*) FROM public.bank_transactions WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s bank_transactions');
SELECT ok((SELECT count(*) FROM public.banks WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s banks');
SELECT ok((SELECT count(*) FROM public.budget_group_targets WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s budget_group_targets');
SELECT ok((SELECT count(*) FROM public.budget_groups WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s budget_groups');
SELECT ok((SELECT count(*) FROM public.budget_versions WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s budget_versions');
SELECT ok((SELECT count(*) FROM public.categories WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s categories');
SELECT ok((SELECT count(*) FROM public.categorization_rules WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s categorization_rules');
SELECT ok((SELECT count(*) FROM public.entries WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s entries');
SELECT ok((SELECT count(*) FROM public.entry_overrides WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s entry_overrides');
SELECT ok((SELECT count(*) FROM public.entry_parts WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s entry_parts');
SELECT ok((SELECT count(*) FROM public.goals WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s goals');
SELECT ok((SELECT count(*) FROM public.occurrence_payments WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s occurrence_payments');
SELECT ok((SELECT count(*) FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s spaces');
SELECT ok((SELECT count(*) FROM public.undo_snapshots WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s undo_snapshots');
SELECT ok((SELECT count(*) FROM public.user_settings WHERE user_id = '00000000-0000-0000-0000-00000000000a') > 0, 'service_role reads A''s user_settings');
RESET ROLE;

-- user B: none of A's rows ---------------------------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM public.accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s accounts');
SELECT is((SELECT count(*)::int FROM public.bank_entry_links WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s bank_entry_links');
SELECT is((SELECT count(*)::int FROM public.bank_feed_accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s bank_feed_accounts');
SELECT is((SELECT count(*)::int FROM public.bank_feed_items WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s bank_feed_items');
SELECT is((SELECT count(*)::int FROM public.bank_transactions WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s bank_transactions');
SELECT is((SELECT count(*)::int FROM public.banks WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s banks');
SELECT is((SELECT count(*)::int FROM public.budget_group_targets WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s budget_group_targets');
SELECT is((SELECT count(*)::int FROM public.budget_groups WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s budget_groups');
SELECT is((SELECT count(*)::int FROM public.budget_versions WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s budget_versions');
SELECT is((SELECT count(*)::int FROM public.categories WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s categories');
SELECT is((SELECT count(*)::int FROM public.categorization_rules WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s categorization_rules');
SELECT is((SELECT count(*)::int FROM public.entries WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s entries');
SELECT is((SELECT count(*)::int FROM public.entry_overrides WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s entry_overrides');
SELECT is((SELECT count(*)::int FROM public.entry_parts WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s entry_parts');
SELECT is((SELECT count(*)::int FROM public.goals WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s goals');
SELECT is((SELECT count(*)::int FROM public.occurrence_payments WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s occurrence_payments');
SELECT is((SELECT count(*)::int FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s spaces');
SELECT is((SELECT count(*)::int FROM public.undo_snapshots WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s undo_snapshots');
SELECT throws_ok($$ SELECT 1 FROM public.user_settings $$, '42501', NULL, 'user_settings is not readable through the API');
SELECT is((SELECT count(*)::int FROM public.entry_bank_info WHERE space_id = 'a0000000-0000-0000-0000-000000000001'), 0, 'B reads none of A''s entry_bank_info');
SELECT is((SELECT count(*)::int FROM public.feed_account_stats WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'B reads none of A''s feed_account_stats');
SELECT results_eq($$ SELECT id FROM public.profiles $$, $$ VALUES ('00000000-0000-0000-0000-00000000000b'::uuid) $$, 'B reads only their own profile');
SELECT throws_ok($$ SELECT created_at FROM public.profiles $$, '42501', NULL, 'profile timestamps are not readable');
SELECT is_empty($$ UPDATE public.spaces SET name = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s spaces');
SELECT is_empty($$ UPDATE public.banks SET name = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s banks');
SELECT is_empty($$ UPDATE public.accounts SET name = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s accounts');
SELECT is_empty($$ UPDATE public.budget_groups SET name = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s budget_groups');
SELECT is_empty($$ UPDATE public.budget_versions SET starts_month = '2030-01-01' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s budget_versions');
SELECT is_empty($$ UPDATE public.entries SET description = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s entries');
SELECT is_empty($$ UPDATE public.entry_parts SET label = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s entry_parts');
SELECT is_empty($$ UPDATE public.entry_overrides SET day = 1 WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s entry_overrides');
SELECT is_empty($$ UPDATE public.occurrence_payments SET paid_on = '2030-01-01' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s occurrence_payments');
SELECT is_empty($$ UPDATE public.undo_snapshots SET token = gen_random_uuid() WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s undo_snapshots');
SELECT is_empty($$ UPDATE public.goals SET name = 'x' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s goals');
SELECT is_empty($$ UPDATE public.bank_feed_items SET suggested_space_name = NULL WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s bank_feed_items');
SELECT is_empty($$ UPDATE public.bank_feed_accounts SET mapping_source = 'auto' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s bank_feed_accounts');
SELECT is_empty($$ UPDATE public.bank_transactions SET space_id = space_id WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s bank_transactions');
SELECT is_empty($$ UPDATE public.bank_entry_links SET entry_id = NULL WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot update A''s bank_entry_links');
SELECT is_empty($$ DELETE FROM public.banks WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s banks');
SELECT is_empty($$ DELETE FROM public.budget_groups WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s budget_groups');
SELECT is_empty($$ DELETE FROM public.budget_versions WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s budget_versions');
SELECT is_empty($$ DELETE FROM public.budget_group_targets WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s budget_group_targets');
SELECT is_empty($$ DELETE FROM public.entries WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s entries');
SELECT is_empty($$ DELETE FROM public.entry_parts WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s entry_parts');
SELECT is_empty($$ DELETE FROM public.entry_overrides WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s entry_overrides');
SELECT is_empty($$ DELETE FROM public.occurrence_payments WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s occurrence_payments');
SELECT is_empty($$ DELETE FROM public.undo_snapshots WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s undo_snapshots');
SELECT is_empty($$ DELETE FROM public.categorization_rules WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s categorization_rules');
SELECT is_empty($$ DELETE FROM public.goals WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s goals');
SELECT is_empty($$ DELETE FROM public.bank_feed_accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s bank_feed_accounts');
SELECT is_empty($$ DELETE FROM public.bank_entry_links WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 1 $$, 'B cannot delete A''s bank_entry_links');
SELECT throws_ok($$ DELETE FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000a' $$, '42501', NULL, 'spaces are never deleted through the API');
SELECT throws_ok($$ INSERT INTO public.banks (user_id, space_id, name) VALUES ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'x') $$, '42501', NULL, 'B cannot insert as A');
SELECT throws_ok($$ INSERT INTO public.banks (user_id, space_id, name) VALUES ('00000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000001', 'x') $$, '23503', NULL, 'B cannot insert into A''s space');
SELECT throws_ok($$ INSERT INTO public.entries (user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence)
     VALUES ('00000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000001', 'expense', 'x', -1, 'a2000000-0000-0000-0000-000000000001', '2026-01-01', 1, 'none') $$,
  '23503', NULL, 'B cannot point at A''s account');
SELECT throws_ok($$ SELECT private.materialize_own_space('a0000000-0000-0000-0000-000000000001', current_date) $$, '42501', NULL, 'materialize_own_space refuses A''s space');
SELECT throws_ok($$ SELECT private.seed_own_space('a0000000-0000-0000-0000-000000000001') $$, '42501', NULL, 'seed_own_space refuses A''s space');
SELECT is((SELECT count(*)::int FROM public.entries WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'still nothing of A after B''s attempts');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.entries WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 2, 'A''s entries are intact');

-- user A: own rows, immutable columns, updated_at ------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM public.entries WHERE space_id = 'a0000000-0000-0000-0000-000000000001'), 2, 'A reads their entries');
SELECT results_eq($$ SELECT merchant_name FROM public.entry_bank_info WHERE space_id = 'a0000000-0000-0000-0000-000000000001' $$, $$ VALUES ('Cafe X') $$, 'A reads the bank info of their entries');
SELECT results_eq($$ SELECT transaction_count, entry_count FROM public.feed_account_stats WHERE user_id = '00000000-0000-0000-0000-00000000000a' $$, $$ VALUES (1, 1) $$, 'A reads their feed account stats');
SELECT throws_ok($$ UPDATE public.banks SET id = gen_random_uuid() $$, '42501', NULL, 'banks.id is not updatable');
SELECT throws_ok($$ UPDATE public.entries SET id = gen_random_uuid() $$, '42501', NULL, 'entries.id is not updatable');
SELECT throws_ok($$ UPDATE public.banks SET user_id = '00000000-0000-0000-0000-00000000000b' $$, '42501', NULL, 'banks.user_id is not updatable');
SELECT throws_ok($$ UPDATE public.entries SET user_id = '00000000-0000-0000-0000-00000000000b' $$, '42501', NULL, 'entries.user_id is not updatable');
SELECT throws_ok($$ UPDATE public.banks SET space_id = 'a0000000-0000-0000-0000-000000000001' $$, '42501', NULL, 'banks.space_id is not updatable');
SELECT throws_ok($$ UPDATE public.entries SET space_id = 'a0000000-0000-0000-0000-000000000001' $$, '42501', NULL, 'entries.space_id is not updatable');
SELECT throws_ok($$ UPDATE public.banks SET created_at = now() $$, '42501', NULL, 'banks.created_at is not updatable');
SELECT throws_ok($$ UPDATE public.entries SET created_at = now() $$, '42501', NULL, 'entries.created_at is not updatable');
SELECT throws_ok($$ UPDATE public.entries SET updated_at = now() $$, '42501', NULL, 'entries.updated_at is not updatable');
UPDATE public.banks SET name = 'Bank A2' WHERE id = 'a1000000-0000-0000-0000-000000000001';
SELECT is((SELECT updated_at FROM public.banks WHERE id = 'a1000000-0000-0000-0000-000000000001'), now(), 'updated_at is set by the trigger');
SELECT is(public.ensure_own_personal_space(), (SELECT id FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000a' AND kind = 'personal'), 'ensure_own_personal_space returns A''s personal space');
SELECT ok(public.delete_own_account(), 'A deletes their own account');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s profile is gone');
SELECT is((SELECT count(*)::int FROM public.accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s accounts cascaded');
SELECT is((SELECT count(*)::int FROM public.bank_entry_links WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s bank_entry_links cascaded');
SELECT is((SELECT count(*)::int FROM public.bank_feed_accounts WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s bank_feed_accounts cascaded');
SELECT is((SELECT count(*)::int FROM public.bank_feed_items WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s bank_feed_items cascaded');
SELECT is((SELECT count(*)::int FROM public.bank_transactions WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s bank_transactions cascaded');
SELECT is((SELECT count(*)::int FROM public.banks WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s banks cascaded');
SELECT is((SELECT count(*)::int FROM public.budget_group_targets WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s budget_group_targets cascaded');
SELECT is((SELECT count(*)::int FROM public.budget_groups WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s budget_groups cascaded');
SELECT is((SELECT count(*)::int FROM public.budget_versions WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s budget_versions cascaded');
SELECT is((SELECT count(*)::int FROM public.categories WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s categories cascaded');
SELECT is((SELECT count(*)::int FROM public.categorization_rules WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s categorization_rules cascaded');
SELECT is((SELECT count(*)::int FROM public.entries WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s entries cascaded');
SELECT is((SELECT count(*)::int FROM public.entry_overrides WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s entry_overrides cascaded');
SELECT is((SELECT count(*)::int FROM public.entry_parts WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s entry_parts cascaded');
SELECT is((SELECT count(*)::int FROM public.goals WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s goals cascaded');
SELECT is((SELECT count(*)::int FROM public.occurrence_payments WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s occurrence_payments cascaded');
SELECT is((SELECT count(*)::int FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s spaces cascaded');
SELECT is((SELECT count(*)::int FROM public.undo_snapshots WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s undo_snapshots cascaded');
SELECT is((SELECT count(*)::int FROM public.user_settings WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'A''s user_settings cascaded');
SELECT is((SELECT count(*)::int FROM public.spaces WHERE user_id = '00000000-0000-0000-0000-00000000000b'), 2, 'B is untouched');

SELECT * FROM finish();
ROLLBACK;
