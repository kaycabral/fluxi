-- Which recurrence a bank transaction is an occurrence of, so the one the user
-- (or the sync) starts it from shows as its first. No foreign key on purpose:
-- undo deletes and re-creates entries with the same id, and a link to a series
-- that no longer exists says "this does not repeat" to the detector.
ALTER TABLE public.entries ADD COLUMN series_id uuid;
GRANT UPDATE (series_id) ON public.entries TO authenticated;

-- "Assinatura" is what the user says (or the sync's first guess, written down),
-- no longer read from the category and the name on every screen. What shows as
-- one today stays one.
UPDATE public.entries e SET subscription = true
WHERE e.subscription IS NULL AND e.kind = 'expense' AND e.recurrence IN ('monthly', 'yearly')
  AND (e.end_month IS NULL OR e.end_month > e.start_month)
  AND (lower(e.description) || ' ' || coalesce((SELECT lower(c.name) FROM public.categories c WHERE c.id = e.category_id), ''))
    ~ '\m(assinaturas?|streamings?|apps?|aplicativos?|software|nuvem|cloud|internet|celular|telefonia|academia|clube|premium|netflix|spotify|youtube|disney|max|prime|icloud|google|microsoft|adobe|canva|chatgpt|openai|claude|anthropic|starlink|deezer|globoplay|playstation|xbox|nintendo|dropbox|github|vercel|supabase)\M';

CREATE OR REPLACE FUNCTION public.apply_entry_changes(p_space_id uuid, p_changes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_viewer uuid := auth.uid();
  v_token uuid;
  v_expected int;
  v_locked int;
  v_capture uuid[];
  v_added uuid[];
  v_item jsonb;
BEGIN
  IF v_viewer IS NULL THEN
    RAISE EXCEPTION 'apply_entry_changes: no signed-in viewer' USING ERRCODE = '42501';
  END IF;

  v_expected := jsonb_array_length(coalesce(p_changes -> 'expect', '[]'));
  IF v_expected > 0 THEN
    SELECT count(*) INTO v_locked FROM (
      SELECT e.id
      FROM public.entries e
      JOIN jsonb_to_recordset(p_changes -> 'expect') AS x(id uuid, updated_at timestamptz)
        ON x.id = e.id AND x.updated_at = e.updated_at
      WHERE e.space_id = p_space_id
      FOR UPDATE OF e
    ) AS l;
    IF v_locked <> v_expected THEN
      RAISE EXCEPTION 'stale' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_changes ? 'undo' AND jsonb_typeof(p_changes -> 'undo') = 'object' THEN
    v_capture := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_changes -> 'undo' -> 'capture', '[]'))::uuid);
    v_added := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_changes -> 'undo' -> 'add', '[]'))::uuid);
    v_token := gen_random_uuid();
    DELETE FROM public.undo_snapshots WHERE created_at < now() - interval '2 minutes';
    INSERT INTO public.undo_snapshots AS u
      (user_id, space_id, token, entry_ids, entries, entry_overrides,
       occurrence_payments, bank_entry_links)
    VALUES (
      v_viewer, p_space_id, v_token,
      ARRAY(SELECT DISTINCT unnest(v_capture || v_added)),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.entries t
        WHERE t.space_id = p_space_id AND t.id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.entry_overrides t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.occurrence_payments t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.bank_entry_links t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]')
    )
    ON CONFLICT (space_id) DO UPDATE SET
      token = excluded.token,
      entry_ids = excluded.entry_ids,
      entries = excluded.entries,
      entry_overrides = excluded.entry_overrides,
      occurrence_payments = excluded.occurrence_payments,
      bank_entry_links = excluded.bank_entry_links,
      created_at = now();
  END IF;

  DELETE FROM public.entries
  WHERE space_id = p_space_id
    AND id IN (SELECT jsonb_array_elements_text(coalesce(p_changes -> 'delete_entries', '[]'))::uuid);

  INSERT INTO public.entries
    (id, user_id, space_id, kind, description, amount_cents, account_id, to_account_id,
     category_id, budget_group, tags, start_month, day, recurrence, repeat_every, month_by,
     installments, end_month, repeat_source, subscription)
  SELECT r.id, v_viewer, p_space_id, r.kind, r.description, r.amount_cents, r.account_id,
    r.to_account_id, r.category_id, r.budget_group, coalesce(r.tags, '{}'), r.start_month, r.day,
    r.recurrence, coalesce(r.repeat_every, 1), coalesce(r.month_by, 'day'), r.installments,
    r.end_month, r.repeat_source, r.subscription
  FROM jsonb_populate_recordset(null::public.entries, coalesce(p_changes -> 'insert_entries', '[]')) r;

  UPDATE public.entries e SET
    kind = r.kind,
    description = r.description,
    amount_cents = r.amount_cents,
    account_id = r.account_id,
    to_account_id = r.to_account_id,
    category_id = r.category_id,
    budget_group = r.budget_group,
    tags = coalesce(r.tags, '{}'),
    start_month = r.start_month,
    day = r.day,
    recurrence = r.recurrence,
    repeat_every = coalesce(r.repeat_every, 1),
    month_by = coalesce(r.month_by, 'day'),
    installments = r.installments,
    end_month = r.end_month,
    subscription = r.subscription
  FROM jsonb_populate_recordset(null::public.entries, coalesce(p_changes -> 'update_entries', '[]')) r
  WHERE e.id = r.id AND e.space_id = p_space_id;

  UPDATE public.entries e SET series_id = r.series_id
  FROM jsonb_to_recordset(coalesce(p_changes -> 'link_series', '[]')) AS r(entry_id uuid, series_id uuid)
  WHERE e.id = r.entry_id AND e.space_id = p_space_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_changes -> 'replace_overrides', '[]')) LOOP
    DELETE FROM public.entry_overrides
    WHERE space_id = p_space_id AND entry_id = (v_item ->> 'entry_id')::uuid;
    INSERT INTO public.entry_overrides
      (entry_id, user_id, space_id, month, amount_cents, day, skipped, deleted)
    SELECT r.entry_id, v_viewer, p_space_id, r.month, r.amount_cents, r.day,
      coalesce(r.skipped, false), coalesce(r.deleted, false)
    FROM jsonb_populate_recordset(null::public.entry_overrides, v_item -> 'overrides') r;
  END LOOP;

  INSERT INTO public.entry_overrides AS o (entry_id, user_id, space_id, month, skipped, deleted)
  SELECT r.entry_id, v_viewer, p_space_id, r.month, true, true
  FROM jsonb_to_recordset(coalesce(p_changes -> 'skip_occurrences', '[]')) AS r(entry_id uuid, month date)
  ON CONFLICT (entry_id, month) DO UPDATE SET skipped = true, deleted = true
  WHERE o.space_id = p_space_id;

  DELETE FROM public.entry_overrides o
  USING jsonb_to_recordset(coalesce(p_changes -> 'delete_overrides_from', '[]')) AS r(entry_id uuid, month date)
  WHERE o.space_id = p_space_id AND o.entry_id = r.entry_id AND o.month >= r.month;

  DELETE FROM public.occurrence_payments
  WHERE space_id = p_space_id
    AND id IN (SELECT jsonb_array_elements_text(coalesce(p_changes -> 'delete_payments', '[]'))::uuid);

  UPDATE public.occurrence_payments op SET entry_id = r.entry_id
  FROM jsonb_to_recordset(coalesce(p_changes -> 'move_payments', '[]')) AS r(id uuid, entry_id uuid)
  WHERE op.id = r.id AND op.space_id = p_space_id;

  INSERT INTO public.occurrence_payments AS op (user_id, space_id, entry_id, month, paid_on)
  SELECT v_viewer, p_space_id, r.entry_id, r.month, r.paid_on
  FROM jsonb_to_recordset(coalesce(p_changes -> 'upsert_payments', '[]'))
    AS r(entry_id uuid, month date, paid_on date)
  ON CONFLICT ON CONSTRAINT occurrence_payments_occurrence_unique
  DO UPDATE SET paid_on = excluded.paid_on
  WHERE op.space_id = p_space_id;

  RETURN v_token;
END;
$function$;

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

  RETURN jsonb_build_object('detected', v_detected, 'followed', v_followed, 'stopped', v_stopped);
END;
$$;
