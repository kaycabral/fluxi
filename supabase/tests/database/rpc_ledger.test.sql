-- Ledger RPCs: apply_entry_changes and undo_last_action (migration 20261201120000_data_api).
BEGIN;
SELECT plan(39);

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

INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence) VALUES
  ('b3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000001', 'expense', 'B entry', -100, 'b2000000-0000-0000-0000-000000000001', '2026-01-01', 1, 'none');

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;

-- insert + undo add: a created entry is only removed by its undo
SELECT isnt(
  public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "undo": {"capture": [], "add": ["a3000000-0000-0000-0000-0000000000c1"]},
    "insert_entries": [{"id": "a3000000-0000-0000-0000-0000000000c1", "kind": "expense", "description": "New",
      "amount_cents": -700, "account_id": "a2000000-0000-0000-0000-000000000001", "start_month": "2026-04-01",
      "day": 3, "recurrence": "none"}],
    "replace_parts": [{"entry_id": "a3000000-0000-0000-0000-0000000000c1", "parts": [
      {"id": "a4000000-0000-0000-0000-0000000000c1", "label": "Half", "bps": 5000, "day": 3}]}]
  }'),
  NULL, 'an undoable insert returns a token');
SELECT results_eq(
  $$ SELECT user_id, space_id, tags, repeat_every, month_by::text FROM public.entries WHERE id = 'a3000000-0000-0000-0000-0000000000c1' $$,
  $$ VALUES ('00000000-0000-0000-0000-00000000000a'::uuid, 'a0000000-0000-0000-0000-000000000001'::uuid, '{}'::text[], 1::smallint, 'day') $$,
  'insert sets owner, space and defaults');
SELECT is((SELECT count(*)::int FROM public.entry_parts WHERE entry_id = 'a3000000-0000-0000-0000-0000000000c1'), 1,
  'insert creates its parts');
SELECT results_eq(
  $$ SELECT entry_ids, entries FROM public.undo_snapshots WHERE space_id = 'a0000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('{a3000000-0000-0000-0000-0000000000c1}'::uuid[], '[]'::jsonb) $$,
  'the undo of a create records no rows, only the id to remove');

-- update + replace parts (kept id keeps its payment) + overrides
SELECT lives_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "expect": [{"id": "a3000000-0000-0000-0000-000000000001", "updated_at": "2000-01-01T00:00:00+00:00"}],
    "undo": {"capture": ["a3000000-0000-0000-0000-000000000001"]},
    "update_entries": [{"id": "a3000000-0000-0000-0000-000000000001", "kind": "expense", "description": "Rent 2",
      "amount_cents": -110000, "account_id": "a2000000-0000-0000-0000-000000000001", "start_month": "2026-01-01",
      "day": 6, "recurrence": "monthly", "tags": ["home"]}],
    "replace_parts": [{"entry_id": "a3000000-0000-0000-0000-000000000001", "parts": [
      {"id": "a4000000-0000-0000-0000-000000000001", "label": "Advance", "bps": 4000, "day": 20},
      {"id": "a4000000-0000-0000-0000-000000000002", "label": "Rest", "bps": 6000, "day": 5, "next_month": true, "sort": 1}]}],
    "replace_overrides": [{"entry_id": "a3000000-0000-0000-0000-000000000001", "overrides": [
      {"entry_id": "a3000000-0000-0000-0000-000000000001", "month": "2026-05-01", "amount_cents": -1}]}]
  }') $$, 'a full update applies');
SELECT results_eq($$ SELECT description, day, tags FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('Rent 2', 6::smallint, '{home}'::text[]) $$, 'update_entries writes the fields');
SELECT results_eq($$ SELECT id, label FROM public.entry_parts WHERE entry_id = 'a3000000-0000-0000-0000-000000000001' ORDER BY sort $$,
  $$ VALUES ('a4000000-0000-0000-0000-000000000001'::uuid, 'Advance'), ('a4000000-0000-0000-0000-000000000002'::uuid, 'Rest') $$,
  'replace_parts upserts in place and adds new parts');
SELECT is((SELECT count(*)::int FROM public.occurrence_payments WHERE id = 'a5000000-0000-0000-0000-000000000001'), 1,
  'a kept part keeps its payment');
SELECT results_eq($$ SELECT month FROM public.entry_overrides WHERE entry_id = 'a3000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('2026-05-01'::date) $$, 'replace_overrides replaces every override');
SELECT is((SELECT jsonb_array_length(entries) FROM public.undo_snapshots WHERE space_id = 'a0000000-0000-0000-0000-000000000001'), 1,
  'the undo records the entry as it was');
SELECT is((SELECT entries -> 0 ->> 'description' FROM public.undo_snapshots WHERE space_id = 'a0000000-0000-0000-0000-000000000001'), 'Rent',
  'the recorded row is the one before the change');

-- stale
SELECT throws_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "expect": [{"id": "a3000000-0000-0000-0000-000000000001", "updated_at": "2000-01-01T00:00:00+00:00"}],
    "delete_entries": ["a3000000-0000-0000-0000-000000000001"]}') $$,
  'P0001', 'stale', 'a change computed from an older version is refused');
SELECT is((SELECT count(*)::int FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000001'), 1,
  'a stale change writes nothing');

-- skip, delete-from, payments
SELECT lives_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "skip_occurrences": [{"entry_id": "a3000000-0000-0000-0000-000000000001", "month": "2026-05-01"},
                         {"entry_id": "a3000000-0000-0000-0000-000000000001", "month": "2026-06-01"}],
    "upsert_payments": [{"entry_id": "a3000000-0000-0000-0000-000000000001", "month": "2026-02-01",
                         "part_id": "a4000000-0000-0000-0000-000000000002", "paid_on": "2026-03-05"},
                        {"entry_id": "a3000000-0000-0000-0000-000000000001", "month": "2026-01-01",
                         "part_id": "a4000000-0000-0000-0000-000000000001", "paid_on": "2026-01-09"}]
  }') $$, 'skips and payments apply');
SELECT results_eq($$ SELECT month, skipped, deleted, amount_cents FROM public.entry_overrides WHERE entry_id = 'a3000000-0000-0000-0000-000000000001' ORDER BY month $$,
  $$ VALUES ('2026-05-01'::date, true, true, -1::bigint), ('2026-06-01'::date, true, true, NULL::bigint) $$,
  'skip_occurrences marks an existing override and creates a new one');
SELECT results_eq($$ SELECT paid_on FROM public.occurrence_payments WHERE entry_id = 'a3000000-0000-0000-0000-000000000001' ORDER BY month $$,
  $$ VALUES ('2026-01-09'::date), ('2026-03-05'::date) $$, 'upsert_payments inserts and updates the date');
SELECT lives_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "delete_overrides_from": [{"entry_id": "a3000000-0000-0000-0000-000000000001", "month": "2026-06-01"}],
    "move_payments": [{"id": "a5000000-0000-0000-0000-000000000001", "entry_id": "a3000000-0000-0000-0000-0000000000c1",
                       "part_id": "a4000000-0000-0000-0000-0000000000c1"}]
  }') $$, 'delete-from and a payment move apply');
SELECT results_eq($$ SELECT month FROM public.entry_overrides WHERE entry_id = 'a3000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('2026-05-01'::date) $$, 'delete_overrides_from keeps the earlier months');
SELECT results_eq($$ SELECT entry_id, part_id FROM public.occurrence_payments WHERE id = 'a5000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('a3000000-0000-0000-0000-0000000000c1'::uuid, 'a4000000-0000-0000-0000-0000000000c1'::uuid) $$,
  'move_payments re-points a payment');
SELECT lives_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "delete_payments": ["a5000000-0000-0000-0000-000000000001"],
    "delete_entries": ["a3000000-0000-0000-0000-000000000002"]}') $$, 'deletes apply');
SELECT is((SELECT count(*)::int FROM public.occurrence_payments WHERE id = 'a5000000-0000-0000-0000-000000000001'), 0,
  'delete_payments removes the payment');
SELECT is((SELECT count(*)::int FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000002'), 0,
  'delete_entries removes the entry');
SELECT is((SELECT entry_id FROM public.bank_entry_links WHERE id = 'a9000000-0000-0000-0000-000000000001'), NULL,
  'a deleted bank entry leaves its link as a tombstone');

-- another space / user
SELECT lives_ok($$ SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "delete_entries": ["b3000000-0000-0000-0000-000000000001"],
    "update_entries": [{"id": "b3000000-0000-0000-0000-000000000001", "kind": "expense", "description": "hijack",
      "amount_cents": -1, "account_id": "b2000000-0000-0000-0000-000000000001", "start_month": "2026-01-01",
      "day": 1, "recurrence": "none"}]}') $$, 'ids of another user are ignored');
SELECT throws_ok($$ SELECT public.apply_entry_changes('b0000000-0000-0000-0000-000000000001', '{
    "insert_entries": [{"id": "a3000000-0000-0000-0000-0000000000c9", "kind": "expense", "description": "x",
      "amount_cents": -1, "account_id": "a2000000-0000-0000-0000-000000000001", "start_month": "2026-01-01",
      "day": 1, "recurrence": "none"}]}') $$, '23503', NULL, 'inserting into another user''s space is refused');
SELECT throws_ok($$ SELECT public.apply_entry_changes(
    (SELECT id FROM public.spaces WHERE user_id = auth.uid() AND kind = 'personal'), '{
    "insert_entries": [{"id": "a3000000-0000-0000-0000-0000000000c9", "kind": "expense", "description": "x",
      "amount_cents": -1, "account_id": "a2000000-0000-0000-0000-000000000001", "start_month": "2026-01-01",
      "day": 1, "recurrence": "none"}]}') $$, '23503', NULL, 'an account of another space is refused');
RESET ROLE;
SELECT is((SELECT description FROM public.entries WHERE id = 'b3000000-0000-0000-0000-000000000001'), 'B entry',
  'B''s entry is untouched');

-- undo_last_action ------------------------------------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE tok ON COMMIT DROP AS SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "undo": {"capture": ["a3000000-0000-0000-0000-000000000001"]},
    "delete_entries": ["a3000000-0000-0000-0000-000000000001"]}') AS token;
SELECT is((SELECT count(*)::int FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000001'), 0, 'the entry is deleted');
SELECT is(public.undo_last_action('a0000000-0000-0000-0000-000000000001', gen_random_uuid()), false,
  'another token does not undo');
SELECT is(public.undo_last_action('b0000000-0000-0000-0000-000000000001', (SELECT token FROM tok)), false,
  'the token does not work in another space');
SELECT is(public.undo_last_action('a0000000-0000-0000-0000-000000000001', (SELECT token FROM tok)), true,
  'the right token undoes');
SELECT results_eq($$ SELECT description, updated_at FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000001' $$,
  $$ VALUES ('Rent 2', now()) $$, 'the entry comes back as it was');
SELECT is((SELECT count(*)::int FROM public.entry_parts WHERE entry_id = 'a3000000-0000-0000-0000-000000000001'), 2,
  'its parts come back');
SELECT is((SELECT count(*)::int FROM public.entry_overrides WHERE entry_id = 'a3000000-0000-0000-0000-000000000001'), 1,
  'its overrides come back');
SELECT is((SELECT count(*)::int FROM public.occurrence_payments WHERE entry_id = 'a3000000-0000-0000-0000-000000000001'), 1,
  'its payments come back');
SELECT is(public.undo_last_action('a0000000-0000-0000-0000-000000000001', (SELECT token FROM tok)), false,
  'an undo is consumed');
RESET ROLE;
-- bank links are re-pointed; an expired record does not undo
UPDATE public.bank_entry_links SET entry_id = 'a3000000-0000-0000-0000-000000000001' WHERE id = 'a9000000-0000-0000-0000-000000000001';
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
TRUNCATE tok;
INSERT INTO tok SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "undo": {"capture": ["a3000000-0000-0000-0000-000000000001"]},
    "delete_entries": ["a3000000-0000-0000-0000-000000000001"]}');
SELECT ok(public.undo_last_action('a0000000-0000-0000-0000-000000000001', (SELECT token FROM tok)), 'undo of a bank entry');
SELECT is((SELECT entry_id FROM public.bank_entry_links WHERE id = 'a9000000-0000-0000-0000-000000000001'),
  'a3000000-0000-0000-0000-000000000001'::uuid, 'the bank link is re-pointed at the restored entry');
TRUNCATE tok;
INSERT INTO tok SELECT public.apply_entry_changes('a0000000-0000-0000-0000-000000000001', '{
    "undo": {"capture": ["a3000000-0000-0000-0000-000000000001"]}, "delete_entries": []}');
RESET ROLE;
UPDATE public.undo_snapshots SET created_at = now() - interval '3 minutes';
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT is(public.undo_last_action('a0000000-0000-0000-0000-000000000001', (SELECT token FROM tok)), false,
  'an expired record does not undo');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
