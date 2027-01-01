-- merge_accounts (migration *_merge_into_bank_account): what moves, what is refused and who may call. The balances are proved by
-- feed-mapping.db.test.ts.
BEGIN;
SELECT plan(13);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}');
INSERT INTO public.spaces (id, user_id, name, kind, sort) VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'A work', 'business', 1);
SELECT public.seed_space_defaults('a0000000-0000-0000-0000-000000000001');
INSERT INTO public.banks (id, user_id, space_id, name) VALUES
  ('a1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Old'),
  ('a1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'New');
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type, opening_balance_cents, archived_at) VALUES
  ('a2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Old', 'checking', 1000, NULL),
  ('a2000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'New', 'investment', 200, NULL),
  ('a2000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'Card', 'credit', 0, NULL),
  ('a2000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'Gone', 'checking', 0, now()),
  ('a2000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'New 2', 'checking', 0, NULL);
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source, label) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'item', 'a0000000-0000-0000-0000-000000000001', 'manual', 'New');
INSERT INTO public.bank_feed_accounts (user_id, space_id, source, external_id, item_id, institution, name, type, subtype, balance_cents, account_id, mapping_source, synced_at)
SELECT '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'pluggy', 'ext-' || n, 'item', 'New', 'New', 'BANK', 'CHECKING_ACCOUNT', 0,
  ('a2000000-0000-0000-0000-00000000000' || n)::uuid, 'manual', now()
FROM unnest(ARRAY[2, 4, 5]) AS n;
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, to_account_id, start_month, day, recurrence) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Rent', -100, 'a2000000-0000-0000-0000-000000000001', NULL, '2026-02-01', 5, 'monthly'),
  ('a3000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'transfer', 'Between', -300, 'a2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', '2026-01-01', 10, 'none'),
  ('a3000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'transfer', 'Card bill', -50, 'a2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000003', '2026-01-01', 5, 'none');

CREATE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
CREATE FUNCTION pg_temp.merge(p_from int, p_into int) RETURNS void LANGUAGE sql AS $$
  SELECT public.merge_accounts('a0000000-0000-0000-0000-000000000001',
    ('a2000000-0000-0000-0000-00000000000' || p_from)::uuid, ('a2000000-0000-0000-0000-00000000000' || p_into)::uuid);
$$;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT pg_temp.merge(1, 2) $$, 'P0001', 'not_found', 'B cannot merge A''s accounts');
RESET ROLE;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT pg_temp.merge(2, 2) $$, 'P0001', 'invalid_reference', 'an account does not merge into itself');
SELECT throws_ok($$ SELECT pg_temp.merge(1, 3) $$, 'P0001', 'invalid_reference', 'nor into one without a bank feed');
SELECT throws_ok($$ SELECT pg_temp.merge(1, 4) $$, 'P0001', 'invalid_reference', 'nor into an archived one');
SELECT throws_ok($$ SELECT pg_temp.merge(1, 9) $$, 'P0001', 'not_found', 'nor into an unknown one');
SELECT throws_ok($$ SELECT pg_temp.merge(5, 2) $$, 'P0001', 'account_connected', 'a connected account never goes');

SELECT lives_ok($$ SELECT pg_temp.merge(1, 2) $$, 'merging');
SELECT results_eq($$ SELECT description, account_id FROM public.entries WHERE space_id = 'a0000000-0000-0000-0000-000000000001' ORDER BY description $$,
  $$ VALUES ('Card bill', 'a2000000-0000-0000-0000-000000000002'::uuid), ('Rent', 'a2000000-0000-0000-0000-000000000002'::uuid) $$,
  'the entries move and the transfer between the two goes');
SELECT is((SELECT opening_balance_cents::int FROM public.accounts WHERE id = 'a2000000-0000-0000-0000-000000000002'), 200, 'the opening balance stays the one the bank gives');
SELECT is((SELECT count(*)::int FROM public.accounts WHERE id = 'a2000000-0000-0000-0000-000000000001'), 0, 'the emptied account is gone');
SELECT is((SELECT count(*)::int FROM public.banks WHERE id = 'a1000000-0000-0000-0000-000000000001'), 0, 'with its bank');
SELECT is((SELECT count(*)::int FROM public.banks WHERE id = 'a1000000-0000-0000-0000-000000000002'), 1, 'the other bank stays');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.merge_accounts(gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) $$, '42501', NULL, 'anon cannot call merge_accounts');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
