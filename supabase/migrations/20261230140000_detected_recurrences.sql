-- What repeats every month, found by the bank sync in the bank's own
-- transactions (core/recurrence.ts decides, the RPCs below read and write).
-- Each one becomes a monthly forecast in the ledger (entries.repeat_source =
-- 'detected'), and this table remembers it: to follow the last charge, and to
-- never bring back one the user deleted.

CREATE TABLE public.detected_recurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  -- No foreign key on purpose: undoing an edit deletes the entry and brings it
  -- back with the same id. No such entry = the user deleted it.
  entry_id uuid NOT NULL,
  match_key text NOT NULL CHECK (char_length(match_key) BETWEEN 1 AND 400),
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  -- As last written to the entry: different there = the user edited it.
  amount_cents bigint NOT NULL,
  day smallint NOT NULL CHECK (day BETWEEN 1 AND 31),
  last_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT detected_recurrences_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE,
  CONSTRAINT detected_recurrences_entry_unique UNIQUE (entry_id)
);
CREATE INDEX detected_recurrences_space_id_idx ON public.detected_recurrences (space_id);
CREATE INDEX detected_recurrences_user_id_idx ON public.detected_recurrences (user_id);

CREATE TRIGGER detected_recurrences_updated_at BEFORE UPDATE ON public.detected_recurrences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.detected_recurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detected_recurrences FORCE ROW LEVEL SECURITY;
CREATE POLICY detected_recurrences_owner ON public.detected_recurrences FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
-- Only the sync touches it: the app reads the entries.
REVOKE ALL ON public.detected_recurrences FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.detected_recurrences TO service_role;

-- What the detector reads: the bank's transactions of the last months, the
-- user's monthly series still running, and what it found before.
CREATE FUNCTION public.bank_sync_recurrence_input(p_user uuid, p_space uuid, p_today date)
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
        'counterparty_name', i.counterparty_name, 'bank_description', i.bank_description
      ) ORDER BY e.id), '[]')
      FROM public.entries e
      JOIN public.entry_bank_info i ON i.entry_id = e.id AND i.space_id = p_space
      JOIN seen s ON s.account_id = e.account_id
      WHERE e.space_id = p_space AND e.user_id = p_user
        AND e.kind IN ('income', 'expense')
        AND e.recurrence = 'none'
        AND e.start_month >= date_trunc('month', p_today - 130)::date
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
        'amount_cents', e.amount_cents, 'day', e.day, 'category_id', e.category_id
      ) ORDER BY e.id), '[]')
      FROM public.entries e
      WHERE e.space_id = p_space AND e.user_id = p_user
        AND e.recurrence = 'monthly'
        AND (e.end_month IS NULL OR e.end_month >= date_trunc('month', p_today)::date)
    ),
    'known', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'entry_id', e.id, 'match_key', d.match_key, 'kind', d.kind,
        'amount_cents', d.amount_cents, 'day', d.day, 'last_on', d.last_on,
        -- An account no longer connected says nothing: nothing stops by its silence.
        'seen_on', coalesce(s.seen_on, d.last_on)
      ) ORDER BY d.id), '[]')
      FROM public.detected_recurrences d
      LEFT JOIN public.entries e ON e.id = d.entry_id AND e.space_id = d.space_id
      LEFT JOIN seen s ON s.account_id = e.account_id
      WHERE d.space_id = p_space AND d.user_id = p_user
    )
  );
$$;

-- What the detector decided. `known` = the ids it read: when they are not the
-- current ones another run got here first, and this one changes nothing.
-- A series the user edited (amount, day, repetition, a month of its own) is
-- theirs: it is neither followed nor removed.
CREATE FUNCTION public.bank_sync_apply_recurrences(p_user uuid, p_space uuid, p_today date, p_changes jsonb)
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
      AS c(move_id uuid, match_key text, description text, day smallint)
  LOOP
    SELECT * INTO source FROM public.entries e
    WHERE e.id = item.move_id AND e.space_id = p_space AND e.user_id = p_user;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO public.entries (
      user_id, space_id, kind, description, amount_cents, account_id, category_id, budget_group,
      tags, start_month, day, recurrence, repeat_source
    ) VALUES (
      p_user, p_space, source.kind, left(item.description, 120), source.amount_cents, source.account_id,
      source.category_id, source.budget_group, source.tags, source.start_month, item.day, 'monthly', 'detected'
    ) RETURNING id INTO v_id;
    -- What already went by is the bank's to tell: the forecast starts ahead of today.
    INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, skipped, deleted)
    SELECT v_id, p_user, p_space, m::date, true, true
    FROM generate_series(source.start_month, p_today, interval '1 month') m
    WHERE m = source.start_month
      OR m::date + least(item.day::int, extract(day FROM m + interval '1 month' - interval '1 day')::int) - 1 <= p_today;
    INSERT INTO public.detected_recurrences (user_id, space_id, entry_id, match_key, kind, amount_cents, day, last_on)
    VALUES (p_user, p_space, v_id, left(item.match_key, 400), source.kind::text, source.amount_cents, item.day,
      source.start_month + (source.day - 1));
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
    DELETE FROM public.entries e USING public.detected_recurrences d
    WHERE d.id = item.id AND e.id = d.entry_id AND e.space_id = p_space
      AND private.is_untouched_recurrence(e, d);
    v_stopped := v_stopped + (CASE WHEN FOUND THEN 1 ELSE 0 END);
    DELETE FROM public.detected_recurrences d WHERE d.id = item.id;
  END LOOP;

  RETURN jsonb_build_object('detected', v_detected, 'followed', v_followed, 'stopped', v_stopped);
END;
$$;

-- Whether a detected series is still as the sync wrote it.
CREATE FUNCTION private.is_untouched_recurrence(e public.entries, d public.detected_recurrences)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT e.amount_cents = d.amount_cents AND e.day = d.day AND e.recurrence = 'monthly'
    AND e.repeat_every = 1 AND e.month_by = 'day' AND e.end_month IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.entry_overrides o WHERE o.entry_id = e.id AND NOT o.deleted);
$$;

REVOKE ALL ON FUNCTION
  public.bank_sync_recurrence_input(uuid, uuid, date),
  public.bank_sync_apply_recurrences(uuid, uuid, date, jsonb),
  private.is_untouched_recurrence(public.entries, public.detected_recurrences)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.bank_sync_recurrence_input(uuid, uuid, date),
  public.bank_sync_apply_recurrences(uuid, uuid, date, jsonb)
TO service_role;
