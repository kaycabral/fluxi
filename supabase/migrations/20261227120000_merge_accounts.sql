-- Merging accounts, and what it takes to clean up after it.
--
-- 1. What the user adds by hand counts on a bank-fed account too (it used to be
--    hidden up to today). The sync's opening balance only makes up for the
--    bank's entries, and the rest is made up for in the app's core
--    (`anchoredAccounts`), which holds the recurrence rules. So a folded
--    hand-made entry moves the balance of an account without a feed only.
CREATE OR REPLACE FUNCTION public.ledger_window(p_space_id uuid, p_from date, p_before date DEFAULT NULL)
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
  connected AS MATERIALIZED (
    SELECT DISTINCT f.account_id FROM public.bank_feed_accounts f
    WHERE f.space_id = p_space_id AND f.account_id IS NOT NULL
  ),
  banked AS MATERIALIZED (
    SELECT DISTINCT l.entry_id FROM public.bank_entry_links l
    WHERE l.space_id = p_space_id AND l.entry_id IS NOT NULL
  ),
  folded AS MATERIALIZED (
    SELECT e.account_id, e.to_account_id, e.amount_cents,
      EXISTS (SELECT 1 FROM banked b WHERE b.entry_id = e.id) AS from_bank,
      e.start_month + least(
        e.day::int,
        extract(day FROM e.start_month + interval '1 month' - interval '1 day')::int
      ) - 1 AS lands_on
    FROM public.entries e
    WHERE e.space_id = p_space_id
      AND e.start_month < p_from
      AND NOT EXISTS (SELECT 1 FROM ruled r WHERE r.id = e.id)
  ),
  effects AS (
    SELECT account_id, amount_cents AS cents, from_bank, lands_on FROM folded
    UNION ALL
    SELECT to_account_id, -amount_cents, from_bank, lands_on FROM folded WHERE to_account_id IS NOT NULL
  ),
  moved AS (
    SELECT x.account_id, min(x.lands_on) AS first_day,
      sum(x.cents) FILTER (
        WHERE x.from_bank OR NOT EXISTS (SELECT 1 FROM connected c WHERE c.account_id = x.account_id)
      ) AS cents
    FROM effects x GROUP BY x.account_id
  )
  SELECT jsonb_build_object(
    'first_month', (SELECT min(e.start_month) FROM public.entries e WHERE e.space_id = p_space_id),
    'connected_account_ids', (SELECT coalesce(jsonb_agg(c.account_id ORDER BY c.account_id), '[]') FROM connected c),
    'balances', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'account_id', a.id,
        'cents', a.opening_balance_cents + coalesce(m.cents, 0),
        'first_day', m.first_day
      ) ORDER BY a.id), '[]')
      FROM public.accounts a LEFT JOIN moved m ON m.account_id = a.id
      WHERE a.space_id = p_space_id
    ),
    'entries', (
      SELECT coalesce(jsonb_agg(
        to_jsonb(e) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at'] || jsonb_build_object(
          'from_bank', i.entry_id IS NOT NULL,
          'merchant_name', i.merchant_name,
          'counterparty_name', i.counterparty_name,
          'bank_description', i.bank_description
        ) ORDER BY e.start_month, e.created_at, e.id), '[]')
      FROM public.entries e
      LEFT JOIN public.entry_bank_info i ON i.entry_id = e.id AND i.space_id = p_space_id
      WHERE e.space_id = p_space_id
        AND CASE WHEN EXISTS (SELECT 1 FROM ruled r WHERE r.id = e.id) THEN p_before IS NULL
          ELSE e.start_month >= p_from AND (p_before IS NULL OR e.start_month < p_before) END
    ),
    'parts', (
      SELECT coalesce(jsonb_agg(to_jsonb(p) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY p.entry_id, p.sort, p.id), '[]')
      FROM public.entry_parts p WHERE p.space_id = p_space_id AND p_before IS NULL
    ),
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o WHERE o.space_id = p_space_id AND p_before IS NULL
    ),
    -- A part may land the month after its occurrence: payments start one month
    -- earlier, and consecutive blocks still never overlap.
    'payments', (
      SELECT coalesce(jsonb_agg(to_jsonb(y) - ARRAY['id', 'user_id', 'space_id', 'created_at']
        ORDER BY y.entry_id, y.month, y.id), '[]')
      FROM public.occurrence_payments y
      WHERE y.space_id = p_space_id
        AND y.month >= p_from - interval '1 month'
        AND (p_before IS NULL OR y.month < p_before - interval '1 month')
    )
  );
$$;

-- 2. `ledger_search` filters by origin (`p_from_bank`). Replaced, not
--    overloaded; the new argument has a default, so the app still running
--    while this deploys keeps working.
DROP FUNCTION public.ledger_search(uuid, text[], date, date, public.entry_kind, uuid[], uuid[], boolean, uuid, text, text, text, boolean, bigint[], bigint[]);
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
  p_cents_to bigint[] DEFAULT '{}',
  p_from_bank boolean DEFAULT NULL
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
      AND (p_from_bank IS NULL OR p_from_bank = (i.entry_id IS NOT NULL))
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
  uuid, text[], date, date, public.entry_kind, uuid[], uuid[], boolean, uuid, text, text, text, boolean, bigint[], bigint[], boolean
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_search(
  uuid, text[], date, date, public.entry_kind, uuid[], uuid[], boolean, uuid, text, text, text, boolean, bigint[], bigint[], boolean
) TO authenticated;

-- 3. Merge an account into another one of the same space: every entry and goal
--    moves, the transfers between the two (now from an account to itself) go,
--    and the emptied account is deleted, with its bank when that has no other.
--    `p_from_id` has no bank feed: a connected account is always the one kept,
--    and two connected ones are two real accounts. Its opening balance joins
--    the other's unless the bank says that one's balance.
--    Refusals: `not_found`, `invalid_reference` (same account, archived, or
--    kinds that do not mix), `account_connected`.
GRANT DELETE ON public.accounts TO authenticated;

CREATE FUNCTION public.merge_accounts(p_space_id uuid, p_from_id uuid, p_into_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_from public.accounts;
  v_into public.accounts;
BEGIN
  -- Not while the sync materializes the space (same lock).
  PERFORM pg_advisory_xact_lock(hashtextextended('materialize_bank_feed:' || p_space_id::text, 0));
  PERFORM 1 FROM public.accounts
  WHERE space_id = p_space_id AND id IN (p_from_id, p_into_id) ORDER BY id FOR UPDATE;
  SELECT * INTO v_from FROM public.accounts WHERE space_id = p_space_id AND id = p_from_id;
  SELECT * INTO v_into FROM public.accounts WHERE space_id = p_space_id AND id = p_into_id;
  IF v_from.id IS NULL OR v_into.id IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_from.id = v_into.id
    OR v_from.archived_at IS NOT NULL OR v_into.archived_at IS NOT NULL
    OR NOT (v_from.type = v_into.type OR (
      v_from.type IN ('checking', 'investment', 'benefit')
      AND v_into.type IN ('checking', 'investment', 'benefit')
    ))
  THEN
    RAISE EXCEPTION 'invalid_reference' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bank_feed_accounts WHERE space_id = p_space_id AND account_id = p_from_id) THEN
    RAISE EXCEPTION 'account_connected' USING ERRCODE = 'P0001';
  END IF;

  -- An undo would bring back entries of the account that is going.
  DELETE FROM public.undo_snapshots WHERE space_id = p_space_id;
  DELETE FROM public.entries
  WHERE space_id = p_space_id
    AND account_id IN (p_from_id, p_into_id) AND to_account_id IN (p_from_id, p_into_id);
  UPDATE public.entries SET
    account_id = CASE WHEN account_id = p_from_id THEN p_into_id ELSE account_id END,
    to_account_id = CASE WHEN to_account_id = p_from_id THEN p_into_id ELSE to_account_id END
  WHERE space_id = p_space_id AND p_from_id IN (account_id, to_account_id);
  UPDATE public.goals SET account_id = p_into_id WHERE space_id = p_space_id AND account_id = p_from_id;
  IF NOT EXISTS (SELECT 1 FROM public.bank_feed_accounts WHERE space_id = p_space_id AND account_id = p_into_id) THEN
    UPDATE public.accounts SET opening_balance_cents = opening_balance_cents + v_from.opening_balance_cents
    WHERE space_id = p_space_id AND id = p_into_id;
  END IF;
  DELETE FROM public.accounts WHERE space_id = p_space_id AND id = p_from_id;
  DELETE FROM public.banks b
  WHERE b.space_id = p_space_id AND b.id = v_from.bank_id
    AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.bank_id = b.id);
END;
$$;

-- 4. Delete several entries at once, as one undoable action (the undo token is
--    returned). Refused whole when one is the bank's (`bank_locked`) or none
--    is the space's (`not_found`).
CREATE FUNCTION public.delete_entries(p_space_id uuid, p_entry_ids uuid[])
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  v_ids := ARRAY(
    SELECT id FROM public.entries WHERE space_id = p_space_id AND id = ANY (p_entry_ids)
    ORDER BY id FOR UPDATE
  );
  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bank_entry_links WHERE space_id = p_space_id AND entry_id = ANY (v_ids)) THEN
    RAISE EXCEPTION 'bank_locked' USING ERRCODE = 'P0001';
  END IF;
  RETURN public.apply_entry_changes(p_space_id, jsonb_build_object(
    'undo', jsonb_build_object('capture', to_jsonb(v_ids), 'add', '[]'::jsonb),
    'delete_entries', to_jsonb(v_ids)
  ));
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.merge_accounts(uuid, uuid, uuid), public.delete_entries(uuid, uuid[])
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.merge_accounts(uuid, uuid, uuid), public.delete_entries(uuid, uuid[])
TO authenticated;
