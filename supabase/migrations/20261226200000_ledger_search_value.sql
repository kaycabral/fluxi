-- ledger_search also finds by value: a word that reads as an amount matches the
-- entries whose amount (either sign) is in its range, besides any text with it.
-- `p_cents_from`/`p_cents_to` go with `p_words`, one each; negative (or absent)
-- = that word is not a value. An entry with a rule (series, parts, overrides)
-- may have other amounts in its occurrences, so the core decides on those.
--
-- Replaced instead of overloaded, or the Data API could not tell which one a
-- call means; the new arguments have defaults, so the app still running while
-- this deploys keeps working.
DROP FUNCTION public.ledger_search(uuid, text[], date, date, public.entry_kind, uuid[], uuid[], boolean, uuid, text, text, text, boolean);
CREATE FUNCTION public.ledger_search(
  p_space_id uuid,
  p_words text[] DEFAULT '{}',
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_kind public.entry_kind DEFAULT NULL,
  p_bank_ids uuid[] DEFAULT '{}',
  p_account_ids uuid[] DEFAULT '{}',
  p_benefit boolean DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_category_group text DEFAULT NULL,
  p_budget_group text DEFAULT NULL,
  p_tag text DEFAULT NULL,
  p_paid boolean DEFAULT NULL,
  p_cents_from bigint[] DEFAULT '{}',
  p_cents_to bigint[] DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH ruled AS MATERIALIZED (
    SELECT e.id FROM public.entries e WHERE e.space_id = p_space_id AND e.recurrence <> 'none'
    UNION SELECT p.entry_id FROM public.entry_parts p WHERE p.space_id = p_space_id
    UNION SELECT o.entry_id FROM public.entry_overrides o WHERE o.space_id = p_space_id
  ),
  chosen_accounts AS MATERIALIZED (
    SELECT a.id FROM public.accounts a
    WHERE a.space_id = p_space_id
      AND (cardinality(p_bank_ids) = 0 OR a.bank_id = ANY (p_bank_ids))
      AND (cardinality(p_account_ids) = 0 OR a.id = ANY (p_account_ids))
      AND (p_benefit IS NULL OR (a.type = 'benefit') = p_benefit)
  ),
  info AS MATERIALIZED (
    SELECT i.entry_id, i.merchant_name, i.counterparty_name, i.bank_description
    FROM public.entry_bank_info i WHERE i.space_id = p_space_id
  ),
  found AS MATERIALIZED (
    SELECT e.*, i.entry_id IS NOT NULL AS from_bank,
      i.merchant_name, i.counterparty_name, i.bank_description
    FROM public.entries e
    LEFT JOIN info i ON i.entry_id = e.id
    LEFT JOIN public.categories c ON c.id = e.category_id AND c.space_id = p_space_id
    LEFT JOIN ruled r ON r.id = e.id
    WHERE e.space_id = p_space_id
      AND (p_to IS NULL OR e.start_month <= p_to)
      AND (p_from IS NULL OR r.id IS NOT NULL OR e.start_month >= p_from)
      AND (p_kind IS NULL OR e.kind = p_kind)
      AND EXISTS (SELECT 1 FROM chosen_accounts a WHERE a.id IN (e.account_id, e.to_account_id))
      AND (p_category_id IS NULL OR e.category_id = p_category_id)
      AND (p_category_group IS NULL OR c.group_name = p_category_group)
      AND (p_budget_group IS NULL OR e.budget_group = p_budget_group)
      AND (p_tag IS NULL OR p_tag = ANY (e.tags))
      AND (p_paid IS NULL OR r.id IS NOT NULL OR p_paid = EXISTS (
        SELECT 1 FROM public.occurrence_payments y WHERE y.entry_id = e.id AND y.month = e.start_month
      ))
      AND (cardinality(p_words) = 0 OR (
        -- As `searchKey` in the app: decomposed, without marks, lower case.
        SELECT bool_and(
          strpos(k.key, w.word) > 0
          -- A value: any occurrence of an entry with a rule may have it.
          OR (w.cents_from >= 0 AND (r.id IS NOT NULL OR abs(e.amount_cents) BETWEEN w.cents_from AND w.cents_to))
        )
        FROM (
          SELECT lower(regexp_replace(
            normalize(concat_ws(' ', e.description, i.merchant_name, i.counterparty_name,
              i.bank_description, c.name, array_to_string(e.tags, ' ')), NFD),
            '[\u0300-\u036f\u005e\u0060\u00a8\u00af\u00b4\u00b7\u00b8]', '', 'g'
          )) AS key
        ) k, unnest(p_words, p_cents_from, p_cents_to) AS w (word, cents_from, cents_to)
      ))
  )
  SELECT jsonb_build_object(
    'connected_account_ids', (
      SELECT coalesce(jsonb_agg(DISTINCT f.account_id), '[]') FROM public.bank_feed_accounts f
      WHERE f.space_id = p_space_id AND f.account_id IS NOT NULL
    ),
    'entries', (
      SELECT coalesce(jsonb_agg(
        to_jsonb(e) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY e.start_month, e.created_at, e.id), '[]') FROM found e
    ),
    'parts', (
      SELECT coalesce(jsonb_agg(to_jsonb(p) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY p.entry_id, p.sort, p.id), '[]')
      FROM public.entry_parts p JOIN found e ON e.id = p.entry_id WHERE p.space_id = p_space_id
    ),
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o JOIN found e ON e.id = o.entry_id WHERE o.space_id = p_space_id
    ),
    'payments', (
      SELECT coalesce(jsonb_agg(to_jsonb(y) - ARRAY['id', 'user_id', 'space_id', 'created_at']
        ORDER BY y.entry_id, y.month, y.id), '[]')
      FROM public.occurrence_payments y JOIN found e ON e.id = y.entry_id WHERE y.space_id = p_space_id
    )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.ledger_search(
  uuid, text[], date, date, public.entry_kind, uuid[], uuid[], boolean, uuid, text, text, text, boolean, bigint[], bigint[]
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_search(
  uuid, text[], date, date, public.entry_kind, uuid[], uuid[], boolean, uuid, text, text, text, boolean, bigint[], bigint[]
) TO authenticated;
