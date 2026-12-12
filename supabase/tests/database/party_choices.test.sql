-- Same-party names and categories (migration 20261214120000_rename_same_party).
BEGIN;
SELECT plan(17);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', '{"full_name":"User B"}');
INSERT INTO public.spaces (id, user_id, name, kind, sort) VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'A', 'business', 1);
SELECT public.seed_space_defaults('a0000000-0000-0000-0000-000000000001');
INSERT INTO public.banks (id, user_id, space_id, name) VALUES
  ('a1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Bank A');
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type) VALUES
  ('a2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Checking', 'checking');
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source, label) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'item-a', 'a0000000-0000-0000-0000-000000000001', 'manual', 'Bank A');
INSERT INTO public.bank_feed_accounts (id, user_id, space_id, source, external_id, item_id, institution, name, type, subtype, balance_cents, synced_at, account_id, mapping_source) VALUES
  ('a7000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'pluggy', 'ext-a', 'item-a', 'Bank A', 'Conta', 'BANK', 'CHECKING_ACCOUNT', 0, now(), 'a2000000-0000-0000-0000-000000000001', 'manual');

CREATE TEMP TABLE k ON COMMIT DROP AS SELECT
  'p:' || repeat('a', 64) AS person, 'm:' || repeat('b', 64) AS shop,
  (SELECT id FROM public.categories WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND name = 'Condomínio') AS cat;
GRANT SELECT ON k TO authenticated;

-- Bank transactions: t1–t4 Pix with Maria (t4 incoming), t5–t6 a shop's CNPJ
-- with two different descriptions (a payment facilitator).
INSERT INTO public.bank_transactions (id, user_id, space_id, feed_account_id, external_id, date, amount_cents, description, status, synced_at, party_key)
SELECT ('a8000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001',
  'a7000000-0000-0000-0000-000000000001', 'tx-' || n, '2026-03-10', amount, d, 'POSTED', now(), p
FROM (VALUES
  (1, -5000, 'Pix enviado', (SELECT person FROM k)),
  (2, -5000, 'Pix enviado', (SELECT person FROM k)),
  (3, -5000, 'Pix enviado', (SELECT person FROM k)),
  (4, 5000, 'Pix recebido', (SELECT person FROM k)),
  (5, -900, 'PAG*Barbearia', (SELECT shop FROM k)),
  (6, -900, 'PAG*Padaria', (SELECT shop FROM k))
) AS v(n, amount, d, p);
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence)
SELECT ('a3000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001',
  kind::public.entry_kind, d, amount, 'a2000000-0000-0000-0000-000000000001', '2026-03-01', 10, 'none'
FROM (VALUES
  (1, 'expense', -5000, 'Pix enviado'),
  (2, 'expense', -5000, 'Pix enviado'),
  (3, 'expense', -5000, 'Já renomeada'),
  (4, 'income', 5000, 'Pix recebido'),
  (5, 'expense', -900, 'PAG*Barbearia'),
  (6, 'expense', -900, 'PAG*Padaria')
) AS v(n, kind, amount, d);
-- e1 is linked before anything is remembered.
INSERT INTO public.bank_entry_links (user_id, space_id, bank_transaction_id, entry_id) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001');

CREATE FUNCTION pg_temp.act_as(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;

-- rename_entries ---------------------------------------------------------------
SELECT lives_ok($$ SELECT public.rename_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000001']::uuid[], '  Diarista  ', (SELECT person FROM k)) $$,
  'rename applies and remembers');
SELECT is((SELECT description FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000001'),
  'Diarista', 'the entry is renamed, trimmed');
SELECT is((SELECT name FROM public.party_names WHERE party_key = (SELECT person FROM k)),
  'Diarista', 'the party keeps the name');
SELECT throws_ok($$ SELECT public.rename_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000099']::uuid[], 'X') $$, 'P0001', 'not_found',
  'an entry outside the space is refused');
SELECT throws_ok($$ SELECT public.rename_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000001']::uuid[], '   ') $$, 'P0001', 'invalid_reference',
  'a blank name is refused');
SELECT lives_ok($$ INSERT INTO public.party_categories (user_id, space_id, party_key, kind, category_id, budget_group)
    VALUES ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001',
      (SELECT person FROM k), 'expense', (SELECT cat FROM k), 'comfort') $$,
  'the owner remembers a category for a direction');
SELECT lives_ok($$ SELECT public.remember_party_category('a0000000-0000-0000-0000-000000000001',
    (SELECT person FROM k), '', 'expense', (SELECT cat FROM k), NULL) $$,
  'remembering again for the same party and direction updates it');
SELECT lives_ok($$ SELECT public.remember_party_category('a0000000-0000-0000-0000-000000000001',
    (SELECT person FROM k), '', 'expense', (SELECT cat FROM k), 'comfort') $$,
  'and again');
SELECT results_eq($$ SELECT count(*)::int, max(budget_group) FROM public.party_categories
    WHERE party_key = (SELECT person FROM k) AND kind = 'expense' $$,
  $$ VALUES (1, 'comfort'::text) $$, 'one row per party and direction, with the last choice');
SELECT lives_ok($$ SELECT public.rename_entries('a0000000-0000-0000-0000-000000000001',
    ARRAY['a3000000-0000-0000-0000-000000000005']::uuid[], 'Barbearia do Zé', (SELECT shop FROM k),
    'pag barbearia') $$, 'a merchant name is remembered with its description key');

RESET ROLE;
-- New links: entries are born with what was remembered.
INSERT INTO public.bank_entry_links (user_id, space_id, bank_transaction_id, entry_id)
SELECT '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001',
  ('a8000000-0000-0000-0000-00000000000' || n)::uuid, ('a3000000-0000-0000-0000-00000000000' || n)::uuid
FROM generate_series(2, 6) n;

SELECT results_eq($$ SELECT description, category_id, budget_group FROM public.entries
    WHERE id = 'a3000000-0000-0000-0000-000000000002' $$,
  $$ VALUES ('Diarista'::text, (SELECT cat FROM k), 'comfort'::text) $$,
  'a new expense of the party is born with its name and category');
SELECT is((SELECT description FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000003'),
  'Já renomeada', 'an entry the user already renamed keeps its name');
SELECT results_eq($$ SELECT description, category_id FROM public.entries
    WHERE id = 'a3000000-0000-0000-0000-000000000004' $$,
  $$ VALUES ('Diarista'::text, NULL::uuid) $$,
  'an income of the party gets the name but not the expense category');
SELECT is((SELECT description FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000006'),
  'PAG*Padaria', 'another shop under the same CNPJ is not renamed');

-- Changing one entry later changes only that one.
UPDATE public.entries SET description = 'Só esta', category_id = NULL, budget_group = NULL
WHERE id = 'a3000000-0000-0000-0000-000000000002';
UPDATE public.bank_entry_links SET entry_id = entry_id
WHERE bank_transaction_id = 'a8000000-0000-0000-0000-000000000002';
SELECT is((SELECT description FROM public.entries WHERE id = 'a3000000-0000-0000-0000-000000000002'),
  'Só esta', 'a later edit of one entry is not overwritten');

-- Isolation.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM public.party_names), 0, 'B sees none of A''s names');
SELECT throws_ok($$ INSERT INTO public.party_categories (user_id, space_id, party_key, kind, category_id)
    VALUES ('00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001',
      (SELECT person FROM k), 'income', (SELECT cat FROM k)) $$, '42501', NULL,
  'B cannot remember for A');

SELECT * FROM finish();
ROLLBACK;
