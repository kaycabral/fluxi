-- Windowed ledger reads: ledger_window and ledger_open_bills (migration
-- 20261223140000_ledger_window). That they add up to the whole ledger is proved
-- by ledger-window.db.test.ts; here, what is folded and who may read.
BEGIN;
SELECT plan(21);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}');
INSERT INTO public.spaces (id, user_id, name, kind, sort) VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'A work', 'business', 1);
SELECT public.seed_space_defaults('a0000000-0000-0000-0000-000000000001');
INSERT INTO public.banks (id, user_id, space_id, name) VALUES
  ('a1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Bank A');
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type, opening_balance_cents) VALUES
  ('a2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Checking', 'checking', 1000),
  ('a2000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Savings', 'investment', 0);
-- Folded before March: the February expense on the 31st and the transfer.
-- Always in full: the monthly series and the one-off with an override.
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, to_account_id, start_month, day, recurrence) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Feb 31st', -100, 'a2000000-0000-0000-0000-000000000001', NULL, '2026-02-01', 31, 'none'),
  ('a3000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'transfer', 'Save', -300, 'a2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002', '2026-01-01', 10, 'none'),
  ('a3000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Rent', -50, 'a2000000-0000-0000-0000-000000000001', NULL, '2025-12-01', 5, 'monthly'),
  ('a3000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Moved', -70, 'a2000000-0000-0000-0000-000000000001', NULL, '2026-01-01', 5, 'none'),
  ('a3000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'March', -20, 'a2000000-0000-0000-0000-000000000001', NULL, '2026-03-01', 5, 'none');
INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, day) VALUES
  ('a3000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', '2026-01-01', 9);
INSERT INTO public.occurrence_payments (user_id, space_id, entry_id, month, paid_on) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', '2026-02-01', '2026-02-28'),
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000003', '2026-01-01', '2026-01-05');

CREATE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
CREATE FUNCTION pg_temp.names(data jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(e ->> 'description', ',' ORDER BY e ->> 'description') FROM jsonb_array_elements(data -> 'entries') e;
$$;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE w ON COMMIT DROP AS SELECT public.ledger_window('a0000000-0000-0000-0000-000000000001', '2026-03-01') AS data;
SELECT is(pg_temp.names(data), 'March,Moved,Rent', 'the window has its own entries and those with a rule') FROM w;
SELECT is((data #>> '{balances,0,cents}')::int, 600, 'the opening balance less what is folded') FROM w;
SELECT is((data #>> '{balances,1,cents}')::int, 300, 'a folded transfer reaches its destination') FROM w;
SELECT is(data #>> '{balances,0,first_day}', '2026-01-10', 'the first folded day') FROM w;
SELECT is(data ->> 'first_month', '2025-12-01', 'the ledger''s first month') FROM w;
SELECT is(jsonb_array_length(data -> 'overrides'), 1, 'its overrides') FROM w;
SELECT is(jsonb_array_length(data -> 'payments'), 1, 'payments from the month before on') FROM w;
SELECT ok(NOT (data #> '{entries,0}') ? 'user_id', 'no ownership columns leave') FROM w;

CREATE TEMP TABLE b ON COMMIT DROP AS SELECT public.ledger_window('a0000000-0000-0000-0000-000000000001', '2026-02-01', '2026-03-01') AS data;
SELECT is(pg_temp.names(data), 'Feb 31st', 'a block has only its plain entries') FROM b;
SELECT is((data #>> '{balances,0,cents}')::int, 700, 'and the balance before them') FROM b;
SELECT is((SELECT (public.ledger_window('a0000000-0000-0000-0000-000000000001', '2026-03-01', '2026-03-01')) #>> '{balances,0,first_day}'),
  '2026-01-10', 'an empty block still tells the balances');

SELECT is(pg_temp.names(public.ledger_open_bills('a0000000-0000-0000-0000-000000000001', '2026-02-01', '2026-03-01')),
  'March,Moved,Rent', 'bills leave out what is paid or outside the months');
SELECT is(jsonb_array_length(public.ledger_open_bills('a0000000-0000-0000-0000-000000000001', '2026-02-01', '2026-03-01') -> 'payments'),
  1, 'with the payments of the series');
SELECT is(public.usual_account('a0000000-0000-0000-0000-000000000001', '2026-01-01'),
  'a2000000-0000-0000-0000-000000000001'::uuid, 'the usual account has the most transactions');
SELECT is(public.usual_account('a0000000-0000-0000-0000-000000000001', '2027-12-01'), NULL, 'none lately, no usual account');
RESET ROLE;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT is(public.ledger_window('a0000000-0000-0000-0000-000000000001', '2026-03-01') -> 'balances', '[]'::jsonb, 'B sees no balance of A');
SELECT is(public.ledger_open_bills('a0000000-0000-0000-0000-000000000001', '2026-01-01', '2026-12-01') -> 'entries', '[]'::jsonb, 'nor a bill');
SELECT is(public.usual_account('a0000000-0000-0000-0000-000000000001', '2026-01-01'), NULL, 'nor the usual account');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.ledger_window('a0000000-0000-0000-0000-000000000001', '2026-03-01') $$, '42501', NULL, 'anon cannot call ledger_window');
SELECT throws_ok($$ SELECT public.ledger_open_bills('a0000000-0000-0000-0000-000000000001', '2026-01-01', '2026-03-01') $$, '42501', NULL, 'anon cannot call ledger_open_bills');
SELECT throws_ok($$ SELECT public.usual_account('a0000000-0000-0000-0000-000000000001', '2026-01-01') $$, '42501', NULL, 'anon cannot call usual_account');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
