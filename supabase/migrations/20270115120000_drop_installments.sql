-- Contract: an entry in installments is a monthly one that ends (the app stopped
-- writing them in the release before this one).

-- The cents that do not divide stay on the first one, as they were.
INSERT INTO public.entry_overrides AS o (entry_id, user_id, space_id, month, amount_cents)
SELECT id, user_id, space_id, start_month,
  amount_cents - trunc(amount_cents::numeric / installments)::bigint * (installments - 1)
FROM public.entries
WHERE recurrence = 'installments' AND amount_cents % installments <> 0
ON CONFLICT (entry_id, month) DO UPDATE
  SET amount_cents = coalesce(o.amount_cents, excluded.amount_cents);

ALTER TABLE public.entries
  DROP CONSTRAINT entries_installments_valid,
  DROP CONSTRAINT entries_end_month_valid,
  DROP CONSTRAINT entries_repeat_every_valid,
  DROP CONSTRAINT entries_month_by_monthly_only;

UPDATE public.entries SET
  recurrence = 'monthly',
  end_month = (start_month + make_interval(months => installments - 1))::date,
  amount_cents = trunc(amount_cents::numeric / installments)::bigint
WHERE recurrence = 'installments';

-- An enum value cannot be dropped: the type is made again without it.
ALTER TYPE public.recurrence RENAME TO recurrence_old;
CREATE TYPE public.recurrence AS ENUM ('none', 'monthly', 'yearly');
ALTER TABLE public.entries
  ALTER COLUMN recurrence TYPE public.recurrence USING recurrence::text::public.recurrence;
DROP TYPE public.recurrence_old;

ALTER TABLE public.entries
  ADD CONSTRAINT entries_end_month_valid CHECK (
    end_month IS NULL
    OR (EXTRACT(day FROM end_month) = 1 AND end_month >= start_month AND recurrence <> 'none')
  ),
  ADD CONSTRAINT entries_repeat_every_valid CHECK (
    repeat_every BETWEEN 1 AND 99 AND (repeat_every = 1 OR recurrence <> 'none')
  ),
  ADD CONSTRAINT entries_month_by_monthly_only CHECK (month_by = 'day' OR recurrence = 'monthly');

-- The same function without the column.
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
     end_month, repeat_source, subscription)
  SELECT r.id, v_viewer, p_space_id, r.kind, r.description, r.amount_cents, r.account_id,
    r.to_account_id, r.category_id, r.budget_group, coalesce(r.tags, '{}'), r.start_month, r.day,
    r.recurrence, coalesce(r.repeat_every, 1), coalesce(r.month_by, 'day'),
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

ALTER TABLE public.entries DROP COLUMN installments;
