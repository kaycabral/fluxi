-- What `quality_report` counts (*_operator_quality), against what was there before.
BEGIN;
SELECT plan(12);

CREATE FUNCTION pg_temp.q() RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.operator_quality(90, 5, ARRAY['pix', 'enviado', 'recebido'], 'Renda') $$;
CREATE TEMP TABLE before AS SELECT pg_temp.q() AS q;
-- How much a count grew.
CREATE FUNCTION pg_temp.more(subject text, what text) RETURNS int LANGUAGE sql AS $$
  SELECT (pg_temp.q() -> subject ->> what)::int - (q -> subject ->> what)::int FROM before $$;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('b9000000-0000-4000-8000-000000000001', 'quality@test.local', '{}');
CREATE TEMP TABLE me AS SELECT 'b9000000-0000-4000-8000-000000000001'::uuid AS u, s.id AS s,
  (SELECT id FROM public.categories c WHERE c.space_id = s.id AND c.group_name = 'Renda' ORDER BY name LIMIT 1) AS income,
  (SELECT id FROM public.categories c WHERE c.space_id = s.id AND c.name = 'Condomínio') AS spend
  FROM public.spaces s WHERE s.user_id = 'b9000000-0000-4000-8000-000000000001';
INSERT INTO public.banks (id, user_id, space_id, name) SELECT 'b9100000-0000-4000-8000-000000000001', u, s, 'B' FROM me;
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type)
  SELECT 'b9200000-0000-4000-8000-000000000001', u, s, 'b9100000-0000-4000-8000-000000000001', 'C', 'checking' FROM me;
INSERT INTO public.bank_feed_items (user_id, item_id, space_id, space_source, label, last_updated_at)
  SELECT u, 'quality-item', s, 'manual', 'B', now() FROM me;
INSERT INTO public.bank_feed_accounts (id, user_id, space_id, source, external_id, item_id, institution, name, type, subtype, balance_cents, synced_at, account_id, mapping_source)
  SELECT 'b9300000-0000-4000-8000-000000000001', u, s, 'pluggy', 'quality-acc', 'quality-item', 'B', 'C', 'BANK', 'CHECKING_ACCOUNT', 70000, now(),
    'b9200000-0000-4000-8000-000000000001', 'manual' FROM me;
-- The person gave Maria a name and a category before.
INSERT INTO public.party_names (user_id, space_id, party_key, description_key, name)
  SELECT u, s, 'p:' || repeat('a', 64), '', 'Maria' FROM me;
INSERT INTO public.party_categories (user_id, space_id, party_key, description_key, kind, category_id)
  SELECT u, s, 'p:' || repeat('a', 64), '', 'expense', spend FROM me;
INSERT INTO public.categorization_rules (user_id, space_id, pattern, min_cents, max_cents, category_id)
  SELECT u, s, 'mercado azul', 0, 100000, spend FROM me;
INSERT INTO public.bank_transactions (id, user_id, space_id, feed_account_id, external_id, date, amount_cents, description, status, synced_at, party_key, category)
SELECT ('b9400000-0000-4000-8000-00000000000' || n)::uuid, u, s, 'b9300000-0000-4000-8000-000000000001', 'quality-' || n,
  current_date - 20 - n, amount, d, 'POSTED', now(), p, c
FROM me, (VALUES
  (1, -5000, 'Pix enviado', 'p:' || repeat('a', 64), NULL),
  (2, -900, 'Mercado Azul', NULL, NULL),
  (3, -700, 'Pix enviado', NULL, NULL),
  (4, 3000, 'Pix recebido', NULL, 'Same person transfer - PIX'),
  (5, 9000, 'Empresa', NULL, 'Salary')
) v(n, amount, d, p, c);
SELECT private.materialize_bank_feed(u, s, current_date) FROM me;

SELECT is(ARRAY[pg_temp.more('categories', 'transactions'), pg_temp.more('categories', 'without')], ARRAY[5, 3], 'what the bank brought, and what has no category');
SELECT is(ARRAY[pg_temp.more('categories', 'automatic'), pg_temp.more('categories', 'automatic_changed')], ARRAY[2, 0], 'a rule and a remembered choice are automatic');
SELECT is(ARRAY[pg_temp.more('names', 'automatic'), pg_temp.more('names', 'automatic_changed')], ARRAY[1, 0], 'and so is a remembered name');
SELECT is(pg_temp.more('names', 'nameless'), 2, 'only bank jargon names no one');
SELECT is((SELECT count(*)::int FROM private.automatic_choices WHERE value LIKE '%Maria%'), 0, 'the name itself is not kept');

UPDATE public.entries e SET description = 'Outra', category_id = NULL FROM me
  WHERE e.space_id = me.s AND e.description = 'Maria';
SELECT is(ARRAY[pg_temp.more('categories', 'automatic_changed'), pg_temp.more('names', 'automatic_changed')], ARRAY[1, 1], 'correcting them counts');

UPDATE public.entries e SET category_id = me.income FROM me WHERE e.space_id = me.s AND e.description = 'Pix recebido';
SELECT is(ARRAY[pg_temp.more('income', 'money_in'), pg_temp.more('income', 'unclassified'), pg_temp.more('income', 'as_income'),
  pg_temp.more('income', 'own_transfer_as_income'), pg_temp.more('income', 'salary_outside_income')], ARRAY[2, 1, 1, 1, 1], 'the income that looks wrong');

SELECT is(ARRAY[pg_temp.more('balances', 'accounts'), pg_temp.more('balances', 'different')], ARRAY[1, 0], 'the balance is the bank''s');
UPDATE public.accounts SET opening_balance_cents = opening_balance_cents + 1 WHERE id = 'b9200000-0000-4000-8000-000000000001';
SELECT is(pg_temp.more('balances', 'different'), 1, 'one cent off is seen');

-- A monthly series from 70 days ago: due twice or three times since, one of them came.
INSERT INTO public.entries (id, user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence, repeat_source, created_at)
  SELECT 'b9500000-0000-4000-8000-000000000001', u, s, 'expense', 'Luz', -900, 'b9200000-0000-4000-8000-000000000001',
    date_trunc('month', current_date - 70)::date, extract(day FROM current_date - 22)::smallint, 'monthly', 'detected', now() - interval '70 days' FROM me;
UPDATE public.entries e SET series_id = 'b9500000-0000-4000-8000-000000000001' FROM me WHERE e.space_id = me.s AND e.description = 'Mercado Azul';
SELECT ok(pg_temp.more('forecasts', 'due') BETWEEN 2 AND 3 AND pg_temp.more('forecasts', 'came') = 1, 'what was due, and what came');

INSERT INTO public.detected_recurrences (user_id, space_id, entry_id, match_key, kind, amount_cents, day, last_on)
  SELECT u, s, e, 'k' || e, 'expense', -900, extract(day FROM current_date - 22)::smallint, current_date FROM me,
    unnest(ARRAY['b9500000-0000-4000-8000-000000000001', 'b9500000-0000-4000-8000-000000000002']::uuid[]) e;
SELECT is(ARRAY[pg_temp.more('recurrences', 'detected'), pg_temp.more('recurrences', 'deleted'), pg_temp.more('recurrences', 'edited')],
  ARRAY[2, 1, 0], 'a detected series that is gone was deleted by the person');
UPDATE public.entries SET day = CASE day WHEN 1 THEN 2 ELSE 1 END WHERE id = 'b9500000-0000-4000-8000-000000000001';
SELECT is(pg_temp.more('recurrences', 'edited'), 1, 'and one they moved was edited');

SELECT * FROM finish();
ROLLBACK;
