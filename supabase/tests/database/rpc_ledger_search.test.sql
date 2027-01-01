-- ledger_search and ledger_similar_words (migrations *_ledger_search, *_ledger_search_value): what it filters and
-- who may read. That it finds what the core finds is proved by
-- ledger-window.db.test.ts.
BEGIN;
SELECT plan(23);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}');
INSERT INTO public.spaces (id, user_id, name, kind, sort) VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'A work', 'business', 1);
SELECT public.seed_space_defaults('a0000000-0000-0000-0000-000000000001');
INSERT INTO public.banks (id, user_id, space_id, name) VALUES
  ('a1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Bank A');
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type, opening_balance_cents) VALUES
  ('a2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Checking', 'checking', 0),
  ('a2000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Meal', 'benefit', 0);
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence, tags) VALUES
  ('a3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Pão de Açúcar', -100, 'a2000000-0000-0000-0000-000000000001', '2020-02-01', 31, 'none', '{Mês}'),
  ('a3000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Lunch 100%', -300, 'a2000000-0000-0000-0000-000000000002', '2026-01-01', 10, 'none', '{}'),
  ('a3000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'expense', 'Rent', -50, 'a2000000-0000-0000-0000-000000000001', '2025-12-01', 5, 'monthly', '{}');
INSERT INTO public.occurrence_payments (user_id, space_id, entry_id, month, paid_on) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', '2020-02-01', '2020-02-28');

CREATE FUNCTION pg_temp.names(data jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(e ->> 'description', ',' ORDER BY e ->> 'description') FROM jsonb_array_elements(data -> 'entries') e;
$$;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001')), 'Lunch 100%,Pão de Açúcar,Rent', 'no filter: everything');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{acucar,pao}')), 'Pão de Açúcar', 'words in any order, without accents, however old');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{mes}')), 'Pão de Açúcar', 'tags are searched');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{%}')), 'Lunch 100%', 'a wildcard is plain text');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_from_bank => false)), 'Lunch 100%,Pão de Açúcar,Rent', 'by hand');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_from_bank => true)), NULL, 'nothing from the bank');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_benefit => true)), 'Lunch 100%', 'benefit accounts');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_from => '2026-03-01')), 'Rent', 'a series is kept for the core to place');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_to => '2020-12-01')), 'Pão de Açúcar', 'nothing that starts after the period');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_paid => false)), 'Lunch 100%,Rent', 'paid one-offs leave the unpaid ones');
SELECT is(jsonb_array_length(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{acucar}') -> 'payments'), 1, 'with their payments');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{3}', p_cents_from => '{300}', p_cents_to => '{399}')), 'Lunch 100%,Rent', 'by value, either sign; a series is left to the core');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{lunch,1}', p_cents_from => '{-1,100}', p_cents_to => '{-1,199}')), 'Lunch 100%', 'a number in the text still matches');
SELECT is(pg_temp.names(public.ledger_search('a0000000-0000-0000-0000-000000000001', p_words => '{pao,9}', p_cents_from => '{-1,900}', p_cents_to => '{-1,999}')), NULL, 'text and value must both match');
SELECT ok(NOT (public.ledger_search('a0000000-0000-0000-0000-000000000001') #> '{entries,0}') ? 'user_id', 'no ownership columns leave');
SELECT is(public.ledger_similar_words('a0000000-0000-0000-0000-000000000001', '{lumch,acucer}'), '{lunch,acucar}', 'the nearest word of a typo');
SELECT is(public.ledger_similar_words('a0000000-0000-0000-0000-000000000001', '{ren,pao,zzzzzzzz}'), '{ren,pao,zzzzzzzz}', 'what is found, too short or like nothing stays');
SELECT is(public.ledger_similar_words('a0000000-0000-0000-0000-000000000001', '{1001}'), '{1001}', 'a number is never another');
SELECT is(public.ledger_similar_words('a0000000-0000-0000-0000-000000000001', '{}'), '{}', 'no words');
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is(public.ledger_search('a0000000-0000-0000-0000-000000000001') -> 'entries', '[]'::jsonb, 'B finds nothing of A');
SELECT is(public.ledger_similar_words('a0000000-0000-0000-0000-000000000001', '{lumch}'), '{lumch}', 'nor learns the words of A');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.ledger_search('a0000000-0000-0000-0000-000000000001') $$, '42501', NULL, 'anon cannot call ledger_search');
SELECT throws_ok($$ SELECT public.ledger_similar_words('a0000000-0000-0000-0000-000000000001', '{lumch}') $$, '42501', NULL, 'anon cannot call ledger_similar_words');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
