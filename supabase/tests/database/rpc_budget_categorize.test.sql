-- Budget and categorize RPCs (migration 20261201120000_data_api).
BEGIN;
SELECT plan(27);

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

INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence) VALUES
  ('b3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000001', 'expense', 'B entry', -100, 'b2000000-0000-0000-0000-000000000001', '2026-01-01', 1, 'none');

-- A transfer and an income next to the fixtures' expenses.
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, to_account_id, start_month, day, recurrence) VALUES
  ('a3000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'transfer', 'Card bill', -300, 'a2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002', '2026-03-01', 10, 'none');
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence) VALUES
  ('a3000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'income', 'Salary', 900000, 'a2000000-0000-0000-0000-000000000001', '2026-03-01', 5, 'monthly');
UPDATE public.categories SET archived_at = now()
WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND name = 'IPTU';
CREATE TEMP TABLE ids ON COMMIT DROP AS SELECT
  (SELECT id FROM public.categories WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND name = 'Condomínio') AS cat,
  (SELECT id FROM public.categories WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND name = 'IPTU') AS archived_cat,
  (SELECT id FROM public.categories WHERE space_id = 'b0000000-0000-0000-0000-000000000001' AND name = 'Condomínio') AS b_cat;
GRANT SELECT ON ids TO authenticated;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;

-- categorize_entries ----------------------------------------------------------
SELECT lives_ok($$ SELECT public.categorize_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-0000000000f1', 'a3000000-0000-0000-0000-0000000000f2']::uuid[],
    true, true, (SELECT cat FROM ids), 'comfort',
    '{"pattern": "coffee", "min_cents": 300, "max_cents": 900000}') $$, 'categorize applies');
SELECT results_eq($$ SELECT id, category_id, budget_group FROM public.entries
    WHERE id IN ('a3000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-0000000000f1', 'a3000000-0000-0000-0000-0000000000f2') ORDER BY id $$,
  $$ VALUES ('a3000000-0000-0000-0000-000000000002'::uuid, (SELECT cat FROM ids), 'comfort'),
            ('a3000000-0000-0000-0000-0000000000f1'::uuid, NULL, NULL),
            ('a3000000-0000-0000-0000-0000000000f2'::uuid, (SELECT cat FROM ids), NULL) $$,
  'transfers get neither, incomes no budget group');
SELECT results_eq($$ SELECT pattern, merchant_key, min_cents, max_cents, category_id, budget_group FROM public.categorization_rules WHERE min_cents = 300 $$,
  $$ VALUES ('coffee', NULL::text, 300::bigint, 900000::bigint, (SELECT cat FROM ids), 'comfort') $$, 'the rule is recorded');
SELECT lives_ok($$ SELECT public.categorize_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000002']::uuid[], false, true, NULL, NULL) $$, 'clearing only the budget group');
SELECT results_eq($$ SELECT category_id, budget_group FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000002' $$,
  $$ VALUES ((SELECT cat FROM ids), NULL::text) $$, 'p_set_category false keeps the category');
SELECT throws_ok($$ SELECT public.categorize_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000002']::uuid[], true, false, (SELECT archived_cat FROM ids)) $$,
  'P0001', 'invalid_reference', 'an archived category is refused');
SELECT throws_ok($$ SELECT public.categorize_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000002']::uuid[], true, false, (SELECT b_cat FROM ids)) $$,
  'P0001', 'invalid_reference', 'a category of another user is refused');
SELECT throws_ok($$ SELECT public.categorize_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000002']::uuid[], false, true, NULL, 'nope') $$,
  'P0001', 'invalid_reference', 'an unknown budget group is refused');
SELECT throws_ok($$ SELECT public.categorize_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000002', 'b3000000-0000-0000-0000-000000000001']::uuid[], false, true, NULL, 'comfort') $$,
  'P0001', 'not_found', 'an entry of another user is refused');
SELECT is((SELECT budget_group FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000002'), NULL,
  'a refused categorize writes nothing');

-- remove_budget_group ---------------------------------------------------------
INSERT INTO public.budget_groups (user_id, space_id, key, name, color)
VALUES ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'p_unused', 'Unused', 'wine');
SELECT throws_ok($$ INSERT INTO public.budget_groups (user_id, space_id, key, name, color)
  VALUES ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'p_twin', 'Twin', 'wine') $$,
  '23505', NULL, 'two groups of a space never share a color');
SELECT throws_ok($$ UPDATE public.budget_groups SET color = 'emerald' WHERE key = 'p_unused' $$,
  '23514', NULL, 'the green of money in is no group color');
SELECT is(public.remove_budget_group('a0000000-0000-0000-0000-000000000001', 'comfort'), 'archived',
  'a budget group in use is archived');
SELECT isnt((SELECT archived_at FROM public.budget_groups WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND key = 'comfort'), NULL,
  'archived_at is set');
SELECT is(public.remove_budget_group('a0000000-0000-0000-0000-000000000001', 'p_unused'), 'deleted',
  'an unused budget group is deleted');
SELECT is(public.remove_budget_group('a0000000-0000-0000-0000-000000000001', 'nope'), 'not_found', 'unknown key');
SELECT is(public.remove_budget_group('b0000000-0000-0000-0000-000000000001', 'education'), 'not_found',
  'a budget group of another user is not found');

-- budget versions -------------------------------------------------------------
CREATE TEMP TABLE v ON COMMIT DROP AS SELECT public.save_budget_version('a0000000-0000-0000-0000-000000000001',
  '2026-06-01', '{"essential": 5000, "education": 0, "goals": 1000}') AS id;
SELECT results_eq($$ SELECT budget_group, target_bps FROM public.budget_group_targets WHERE version_id = (SELECT id FROM v) ORDER BY 1 $$,
  $$ VALUES ('essential', 5000), ('goals', 1000) $$, 'a new version keeps only the non-zero targets');
SELECT is(public.save_budget_version('a0000000-0000-0000-0000-000000000001', '2026-07-01', '{"essential": 2000}', (SELECT id FROM v)),
  (SELECT id FROM v), 'editing returns the same version');
SELECT results_eq($$ SELECT b.starts_month, t.budget_group, t.target_bps FROM public.budget_versions b
    JOIN public.budget_group_targets t ON t.version_id = b.id WHERE b.id = (SELECT id FROM v) $$,
  $$ VALUES ('2026-07-01'::date, 'essential', 2000) $$, 'editing replaces the month and every target');
SELECT throws_ok($$ SELECT public.save_budget_version('a0000000-0000-0000-0000-000000000001', '2026-08-01', '{"essential": 6000, "goals": 5000}') $$,
  'P0001', 'over_budget', 'more than 100% is refused');
SELECT throws_ok($$ SELECT public.save_budget_version('a0000000-0000-0000-0000-000000000001', '2026-07-01', '{}') $$,
  '23505', NULL, 'two versions cannot start in the same month');
SELECT throws_ok($$ SELECT public.save_budget_version('a0000000-0000-0000-0000-000000000001', '2026-09-01', '{}', gen_random_uuid()) $$,
  'P0001', 'not_found', 'an unknown version is not found');
SELECT is(public.delete_budget_version('a0000000-0000-0000-0000-000000000001', (SELECT id FROM v)), 'ok', 'a version is deleted');
SELECT is(public.delete_budget_version('a0000000-0000-0000-0000-000000000001', (SELECT id FROM v)), 'not_found', 'twice: not found');
SELECT is(public.delete_budget_version('a0000000-0000-0000-0000-000000000001',
    (SELECT id FROM public.budget_versions WHERE space_id = 'a0000000-0000-0000-0000-000000000001')),
  'last_version', 'the last version stays');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.budget_versions WHERE space_id = 'b0000000-0000-0000-0000-000000000001'), 1,
  'B''s budget is untouched');

SELECT * FROM finish();
ROLLBACK;
