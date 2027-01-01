-- The forecasts of a series follow the bank's last charge, and yearly ones get theirs linked.

CREATE OR REPLACE FUNCTION public.bank_sync_recurrence_input(p_user uuid, p_space uuid, p_today date)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH seen AS MATERIALIZED (
    SELECT f.account_id,
      min((least(f.synced_at, i.last_updated_at) AT TIME ZONE 'America/Sao_Paulo')::date) AS seen_on
    FROM public.bank_feed_accounts f
    LEFT JOIN public.bank_feed_items i ON i.user_id = f.user_id AND i.item_id = f.item_id
    JOIN public.accounts a ON a.id = f.account_id AND a.archived_at IS NULL
    WHERE f.space_id = p_space AND f.user_id = p_user
    GROUP BY f.account_id
  )
  SELECT jsonb_build_object(
    'moves', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'entry_id', e.id, 'party_key', i.party_key, 'kind', e.kind, 'amount_cents', e.amount_cents,
        'date', e.start_month + (e.day - 1), 'account_id', e.account_id, 'seen_on', s.seen_on,
        'category_id', e.category_id, 'description', e.description, 'merchant_name', i.merchant_name,
        'counterparty_name', i.counterparty_name, 'bank_description', i.bank_description,
        'category_name', c.name, 'series_id', e.series_id,
        'series_gone', e.series_id IS NOT NULL AND r.id IS NULL
      ) ORDER BY e.id), '[]')
      FROM public.entries e
      JOIN public.entry_bank_info i ON i.entry_id = e.id AND i.space_id = p_space
      JOIN seen s ON s.account_id = e.account_id
      LEFT JOIN public.categories c ON c.id = e.category_id
      LEFT JOIN public.entries r ON r.id = e.series_id AND r.space_id = p_space
      WHERE e.space_id = p_space AND e.user_id = p_user
        AND e.kind IN ('income', 'expense')
        AND e.recurrence = 'none'
        AND e.start_month >= date_trunc('month', p_today - 400)::date
        -- An installment ends by itself; an ignored one is not wanted.
        AND NOT EXISTS (
          SELECT 1 FROM public.bank_entry_links l JOIN public.bank_transactions t ON t.id = l.bank_transaction_id
          WHERE l.entry_id = e.id AND t.total_installments > 1
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.entry_overrides o WHERE o.entry_id = e.id AND o.skipped
        )
    ),
    'series', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'entry_id', e.id, 'description', e.description, 'kind', e.kind,
        'amount_cents', e.amount_cents, 'day', e.day, 'category_id', e.category_id,
        'start_month', e.start_month
      ) ORDER BY e.id), '[]')
      FROM public.entries e
      WHERE e.space_id = p_space AND e.user_id = p_user
        AND e.recurrence = 'monthly'
        AND (e.end_month IS NULL OR e.end_month > date_trunc('month', p_today)::date)
    ),
    'yearly', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'entry_id', e.id, 'description', e.description, 'kind', e.kind,
        'amount_cents', e.amount_cents, 'day', e.day, 'category_id', e.category_id,
        'start_month', e.start_month
      ) ORDER BY e.id), '[]')
      FROM public.entries e
      WHERE e.space_id = p_space AND e.user_id = p_user
        AND e.recurrence = 'yearly'
        AND (e.end_month IS NULL OR e.end_month > date_trunc('month', p_today)::date)
    ),
    'known', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'entry_id', e.id, 'match_key', d.match_key, 'kind', d.kind,
        'amount_cents', d.amount_cents, 'day', d.day, 'last_on', d.last_on,
        -- An account no longer connected says nothing: nothing stops by its silence.
        'seen_on', coalesce(s.seen_on, d.last_on),
        'ended', e.end_month IS NOT NULL
      ) ORDER BY d.id), '[]')
      FROM public.detected_recurrences d
      LEFT JOIN public.entries e ON e.id = d.entry_id AND e.space_id = d.space_id
      LEFT JOIN seen s ON s.account_id = e.account_id
      WHERE d.space_id = p_space AND d.user_id = p_user
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.bank_sync_apply_recurrences(p_user uuid, p_space uuid, p_today date, p_changes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  item record;
  source public.entries;
  v_id uuid;
  v_detected integer := 0;
  v_followed integer := 0;
  v_stopped integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('bank_materialize:' || p_space::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.spaces WHERE id = p_space AND user_id = p_user) THEN
    RAISE EXCEPTION 'space not found' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT coalesce(array_agg(d.id ORDER BY d.id), '{}') FROM public.detected_recurrences d WHERE d.space_id = p_space)
    IS DISTINCT FROM (SELECT coalesce(array_agg(k::uuid ORDER BY k::uuid), '{}') FROM jsonb_array_elements_text(p_changes -> 'known') k)
  THEN
    RETURN jsonb_build_object('detected', 0, 'followed', 0, 'stopped', 0);
  END IF;

  FOR item IN
    SELECT * FROM jsonb_to_recordset(p_changes -> 'create')
      AS c(move_id uuid, move_ids uuid[], first_on date, over boolean, subscription boolean,
        match_key text, description text, day smallint)
  LOOP
    SELECT * INTO source FROM public.entries e
    WHERE e.id = item.move_id AND e.space_id = p_space AND e.user_id = p_user;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO public.entries (
      user_id, space_id, kind, description, amount_cents, account_id, category_id, budget_group,
      tags, start_month, day, recurrence, end_month, repeat_source, subscription
    ) VALUES (
      p_user, p_space, source.kind, left(item.description, 120), source.amount_cents, source.account_id,
      source.category_id, source.budget_group, source.tags,
      date_trunc('month', item.first_on)::date, item.day, 'monthly',
      CASE WHEN item.over THEN source.start_month END, 'detected',
      nullif(item.subscription AND source.kind = 'expense', false)
    ) RETURNING id INTO v_id;
    -- What already went by is the bank's to tell: the forecast starts ahead of today.
    INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, skipped, deleted)
    SELECT v_id, p_user, p_space, m::date, true, true
    FROM generate_series(date_trunc('month', item.first_on),
      CASE WHEN item.over THEN source.start_month ELSE p_today END, interval '1 month') m
    WHERE m <= source.start_month
      OR m::date + least(item.day::int, extract(day FROM m + interval '1 month' - interval '1 day')::int) - 1 <= p_today;
    INSERT INTO public.detected_recurrences (user_id, space_id, entry_id, match_key, kind, amount_cents, day, last_on)
    VALUES (p_user, p_space, v_id, left(item.match_key, 400), source.kind::text, source.amount_cents, item.day,
      source.start_month + (source.day - 1));
    UPDATE public.entries e SET series_id = v_id
    WHERE e.id = ANY (item.move_ids) AND e.space_id = p_space AND e.user_id = p_user;
    v_detected := v_detected + 1;
  END LOOP;

  FOR item IN
    SELECT * FROM jsonb_to_recordset(p_changes -> 'follow')
      AS f(id uuid, move_id uuid, amount_cents bigint, day smallint, last_on date)
  LOOP
    UPDATE public.entries e SET
      amount_cents = item.amount_cents,
      day = item.day,
      category_id = coalesce(e.category_id, m.category_id),
      budget_group = coalesce(e.budget_group, m.budget_group)
    FROM public.detected_recurrences d, public.entries m
    WHERE d.id = item.id AND d.space_id = p_space AND e.id = d.entry_id AND e.space_id = p_space
      AND m.id = item.move_id AND m.space_id = p_space AND m.kind = e.kind
      AND private.is_untouched_recurrence(e, d);
    v_followed := v_followed + (CASE WHEN FOUND THEN 1 ELSE 0 END);
    UPDATE public.detected_recurrences d SET
      amount_cents = item.amount_cents, day = item.day, last_on = item.last_on
    WHERE d.id = item.id AND d.space_id = p_space;
  END LOOP;

  FOR item IN
    SELECT d.* FROM public.detected_recurrences d
    WHERE d.space_id = p_space
      AND d.id IN (SELECT s::uuid FROM jsonb_array_elements_text(p_changes -> 'stopped') s)
  LOOP
    -- A subscription that stopped is history worth keeping; any other bill just goes.
    UPDATE public.entries e SET end_month = date_trunc('month', d.last_on)::date
    FROM public.detected_recurrences d
    WHERE d.id = item.id AND e.id = d.entry_id AND e.space_id = p_space AND e.subscription
      AND e.start_month <= d.last_on AND private.is_untouched_recurrence(e, d);
    IF FOUND THEN
      v_stopped := v_stopped + 1;
      CONTINUE;
    END IF;
    DELETE FROM public.entries e USING public.detected_recurrences d
    WHERE d.id = item.id AND e.id = d.entry_id AND e.space_id = p_space
      AND private.is_untouched_recurrence(e, d);
    v_stopped := v_stopped + (CASE WHEN FOUND THEN 1 ELSE 0 END);
    -- Dropped by the sync, not by the user: it may be found again.
    UPDATE public.entries e SET series_id = NULL
    FROM public.detected_recurrences d
    WHERE d.id = item.id AND e.series_id = d.entry_id AND e.space_id = p_space
      AND NOT EXISTS (SELECT 1 FROM public.entries r WHERE r.id = d.entry_id);
    DELETE FROM public.detected_recurrences d WHERE d.id = item.id;
  END LOOP;

  UPDATE public.entries e SET series_id = l.series_id
  FROM jsonb_to_recordset(coalesce(p_changes -> 'links', '[]')) AS l(move_id uuid, series_id uuid)
  WHERE e.id = l.move_id AND e.space_id = p_space AND e.user_id = p_user AND e.recurrence = 'none'
    AND EXISTS (SELECT 1 FROM public.entries r WHERE r.id = l.series_id AND r.space_id = p_space);

  -- Whoever said it repeats, the next ones are expected to be what the bank last
  -- charged; an amount the user changed after that charge arrived stands until the next one.
  WITH latest AS (
    SELECT DISTINCT ON (m.series_id) m.series_id, m.kind, m.amount_cents, m.created_at
    FROM public.entries m
    WHERE m.space_id = p_space AND m.user_id = p_user AND m.series_id IS NOT NULL AND m.recurrence = 'none'
    ORDER BY m.series_id, m.start_month DESC, m.day DESC, m.created_at DESC, m.id
  )
  UPDATE public.entries s SET amount_cents = latest.amount_cents
  FROM latest
  WHERE s.id = latest.series_id AND s.space_id = p_space AND s.user_id = p_user
    AND s.recurrence IN ('monthly', 'yearly')
    AND (s.end_month IS NULL OR s.end_month >= date_trunc('month', p_today)::date)
    AND latest.created_at > s.updated_at
    AND latest.kind = s.kind
    AND sign(latest.amount_cents) = sign(s.amount_cents)
    AND latest.amount_cents <> s.amount_cents
    -- Under half (or over double) it is not the same bill.
    AND abs(latest.amount_cents) BETWEEN abs(s.amount_cents) / 2.0 AND abs(s.amount_cents) * 2.0;

  RETURN jsonb_build_object('detected', v_detected, 'followed', v_followed, 'stopped', v_stopped);
END;
$$;
