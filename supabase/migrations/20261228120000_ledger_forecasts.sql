-- What it takes to tell which forecasts already gave way to the bank
-- (`core/forecast.ts`): on a bank-fed account only the bank's transactions are
-- real, and what the user planned is a forecast until its date passes.
--
-- * `coverage`: per connected account, the first day the bank reports and the
--   last day its data was seen (the older of our read and the bank's own
--   update, in São Paulo). Nothing is given up outside of it, so history from
--   before the connection and a connection that stopped lose nothing.
-- * `forecasts`: the user's own entries that touch only connected accounts and
--   may land after the day they were created (created later = a record of
--   something that already happened), with their parts, overrides and payments.
-- * `bank`: the recent bank entries a forecast may correspond to.
--
-- SECURITY INVOKER: RLS keeps every row to the session user.
CREATE FUNCTION public.ledger_forecasts(p_space_id uuid, p_today date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH coverage AS MATERIALIZED (
    SELECT f.account_id,
      min((SELECT min(t.date) FROM public.bank_transactions t WHERE t.feed_account_id = f.id)) AS covered_from,
      min((least(f.synced_at, i.last_updated_at) AT TIME ZONE 'America/Sao_Paulo')::date) AS seen_on
    FROM public.bank_feed_accounts f
    LEFT JOIN public.bank_feed_items i ON i.user_id = f.user_id AND i.item_id = f.item_id
    WHERE f.space_id = p_space_id AND f.account_id IS NOT NULL
    GROUP BY f.account_id
  ),
  forecasts AS MATERIALIZED (
    SELECT e.*, (e.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS created_on
    FROM public.entries e
    JOIN coverage c ON c.account_id = e.account_id AND c.covered_from IS NOT NULL
    WHERE e.space_id = p_space_id
      AND (e.to_account_id IS NULL OR EXISTS (
        SELECT 1 FROM coverage d WHERE d.account_id = e.to_account_id AND d.covered_from IS NOT NULL
      ))
      AND NOT EXISTS (
        SELECT 1 FROM public.bank_entry_links l WHERE l.space_id = p_space_id AND l.entry_id = e.id
      )
      AND e.start_month <= p_today + 31
      -- A part may land in the month after its occurrence.
      AND (e.recurrence <> 'none' OR e.start_month + interval '2 months' > e.created_at)
  )
  SELECT jsonb_build_object(
    'coverage', (
      SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.account_id), '[]')
      FROM coverage c WHERE c.covered_from IS NOT NULL
    ),
    'forecasts', (
      SELECT coalesce(jsonb_agg(
        to_jsonb(e) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at'] || jsonb_build_object(
          'from_bank', false, 'merchant_name', NULL, 'counterparty_name', NULL, 'bank_description', NULL
        ) ORDER BY e.id), '[]')
      FROM forecasts e
    ),
    'parts', (
      SELECT coalesce(jsonb_agg(to_jsonb(p) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY p.entry_id, p.sort, p.id), '[]')
      FROM public.entry_parts p JOIN forecasts e ON e.id = p.entry_id WHERE p.space_id = p_space_id
    ),
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o JOIN forecasts e ON e.id = o.entry_id WHERE o.space_id = p_space_id
    ),
    'payments', (
      SELECT coalesce(jsonb_agg(to_jsonb(y) - ARRAY['id', 'user_id', 'space_id', 'created_at']
        ORDER BY y.entry_id, y.month, y.id), '[]')
      FROM public.occurrence_payments y JOIN forecasts e ON e.id = y.entry_id WHERE y.space_id = p_space_id
    ),
    'bank', (
      SELECT coalesce(jsonb_agg(
        to_jsonb(e) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at'] || jsonb_build_object(
          'from_bank', true,
          'merchant_name', i.merchant_name,
          'counterparty_name', i.counterparty_name,
          'bank_description', i.bank_description
        ) ORDER BY e.id), '[]')
      FROM public.entries e
      JOIN public.entry_bank_info i ON i.entry_id = e.id AND i.space_id = p_space_id
      WHERE e.space_id = p_space_id
        AND EXISTS (SELECT 1 FROM forecasts)
        -- From the oldest day still open: a connection may have stopped a while ago.
        AND e.start_month + (e.day - 1) BETWEEN
          (SELECT least(p_today, min(c.seen_on)) - 35 FROM coverage c) AND p_today
    )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.ledger_forecasts(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_forecasts(uuid, date) TO authenticated;
