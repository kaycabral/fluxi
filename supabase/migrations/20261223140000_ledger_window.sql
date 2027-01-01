-- The ledger in windows: a screen asks for the months it shows and gets the
-- balance everything older adds up to, instead of the whole history.
--
-- Only PLAIN entries are ever folded into that balance: one-off, whole (no
-- parts) and never adjusted (no overrides), so each lands once, whole, in its
-- start month. Everything with a rule (series, installments, splits,
-- overrides) always comes in full and is projected by the app's core, so the
-- recurrence rules live in one place only.
--
-- One statement each: the entries and the balances before them come from the
-- same snapshot, so an entry is never counted twice nor missed. SECURITY
-- INVOKER: RLS keeps every row to the session user.

-- `p_before` null: every entry with a rule plus the plain ones from `p_from`
-- on. Otherwise an older block: the plain entries of [p_from, p_before).
-- `p_from` must not be after the current month (the past of a bank-fed
-- account is the bank's: a planned entry there never counts).
CREATE FUNCTION public.ledger_window(p_space_id uuid, p_from date, p_before date DEFAULT NULL)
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
      e.start_month + least(
        e.day::int,
        extract(day FROM e.start_month + interval '1 month' - interval '1 day')::int
      ) - 1 AS lands_on
    FROM public.entries e
    WHERE e.space_id = p_space_id
      AND e.start_month < p_from
      AND NOT EXISTS (SELECT 1 FROM ruled r WHERE r.id = e.id)
      AND (
        EXISTS (SELECT 1 FROM banked b WHERE b.entry_id = e.id)
        OR NOT EXISTS (
          SELECT 1 FROM connected c WHERE c.account_id IN (e.account_id, e.to_account_id)
        )
      )
  ),
  effects AS (
    SELECT account_id, amount_cents AS cents, lands_on FROM folded
    UNION ALL
    SELECT to_account_id, -amount_cents, lands_on FROM folded WHERE to_account_id IS NOT NULL
  ),
  moved AS (
    SELECT account_id, sum(cents) AS cents, min(lands_on) AS first_day FROM effects GROUP BY account_id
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
REVOKE EXECUTE ON FUNCTION public.ledger_window(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_window(uuid, date, date) TO authenticated;

-- "Contas" on the dashboard: what can still be unpaid between two months,
-- whatever window the rest of the screen loaded. The plain entries without a
-- payment, plus everything with a rule and its payments (the core decides
-- which of its occurrences exist).
CREATE FUNCTION public.ledger_open_bills(p_space_id uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH ruled AS MATERIALIZED (
    SELECT e.id FROM public.entries e WHERE e.space_id = p_space_id AND e.recurrence <> 'none'
    UNION SELECT p.entry_id FROM public.entry_parts p WHERE p.space_id = p_space_id
    UNION SELECT o.entry_id FROM public.entry_overrides o WHERE o.space_id = p_space_id
  )
  SELECT jsonb_build_object(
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
        AND CASE WHEN EXISTS (SELECT 1 FROM ruled r WHERE r.id = e.id) THEN true
          ELSE e.start_month BETWEEN p_from AND p_to AND NOT EXISTS (
            SELECT 1 FROM public.occurrence_payments y WHERE y.entry_id = e.id AND y.month = e.start_month
          ) END
    ),
    'parts', (
      SELECT coalesce(jsonb_agg(to_jsonb(p) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY p.entry_id, p.sort, p.id), '[]')
      FROM public.entry_parts p WHERE p.space_id = p_space_id
    ),
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o WHERE o.space_id = p_space_id
    ),
    'payments', (
      SELECT coalesce(jsonb_agg(to_jsonb(y) - ARRAY['id', 'user_id', 'space_id', 'created_at']
        ORDER BY y.entry_id, y.month, y.id), '[]')
      FROM public.occurrence_payments y JOIN ruled r ON r.id = y.entry_id
      WHERE y.space_id = p_space_id AND y.month BETWEEN p_from - interval '1 month' AND p_to
    )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.ledger_open_bills(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_open_bills(uuid, date, date) TO authenticated;
