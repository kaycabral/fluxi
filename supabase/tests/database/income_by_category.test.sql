-- "Reembolso" is not income: a new space gets it under "Gastos diversos" with
-- no budget group, and `ledger_search` finds what has no category.
BEGIN;
SELECT plan(4);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}');
INSERT INTO public.spaces (id, user_id, name, kind, sort) VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'A work', 'business', 1);
SELECT public.seed_space_defaults('a0000000-0000-0000-0000-000000000001');

SELECT results_eq(
  $$ SELECT group_name, default_budget_group FROM public.categories
     WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND name = 'Reembolso' $$,
  $$ VALUES ('Gastos diversos'::text, NULL::text) $$,
  'a new space keeps refunds out of the income'
);
SELECT is_empty(
  $$ SELECT 1 FROM public.categories WHERE group_name = 'Renda' AND name = 'Reembolso' $$,
  'no space has refunds as income'
);

INSERT INTO public.banks (id, user_id, space_id, name) VALUES
  ('b0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'Bank');
INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type) VALUES
  ('c0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Account', 'checking');
INSERT INTO public.entries (user_id, space_id, kind, description, amount_cents, account_id, category_id, start_month, day, recurrence, tags)
SELECT '00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'income', v.description, 100,
  'c0000000-0000-0000-0000-000000000001', v.category_id, '2026-12-01', 5, 'none', '{}'
FROM (
  SELECT 'uncategorized' AS description, NULL::uuid AS category_id
  UNION ALL SELECT 'refund', id FROM public.categories
  WHERE space_id = 'a0000000-0000-0000-0000-000000000001' AND name = 'Reembolso'
) v;

SELECT is(
  (SELECT jsonb_agg(e -> 'description') FROM jsonb_array_elements(
    public.ledger_search('a0000000-0000-0000-0000-000000000001', p_category_group => '') -> 'entries') e),
  '["uncategorized"]'::jsonb,
  'an empty main category keeps what has none'
);
SELECT is(
  jsonb_array_length(public.ledger_search('a0000000-0000-0000-0000-000000000001') -> 'entries'),
  2,
  'no main category keeps everything'
);

SELECT * FROM finish();
ROLLBACK;
