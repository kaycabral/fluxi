-- How well what Fluxi does by itself goes (`quality_report`), in counts only:
-- the sign of a mistake is someone correcting it.

-- 1. What the sync chose for a bank entry, to tell later whether it stood: the
-- category's id, or the hash of the name (never the name).
CREATE TABLE private.automatic_choices (
  entry_id uuid NOT NULL REFERENCES public.entries (id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('category', 'name')),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_id, field)
);
CREATE INDEX automatic_choices_user_id_idx ON private.automatic_choices (user_id);
ALTER TABLE private.automatic_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.automatic_choices FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.name_hash(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT encode(sha256(convert_to(p_name, 'UTF8')), 'hex') $$;

-- Notes the entry as it is now. Whoever links a transaction runs the trigger
-- below: the sync, or the person undoing a change.
CREATE FUNCTION private.note_automatic(p_entry uuid, p_field text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.automatic_choices (entry_id, field, user_id, value)
  SELECT e.id, p_field, e.user_id,
    CASE p_field WHEN 'category' THEN e.category_id::text ELSE private.name_hash(e.description) END
  FROM public.entries e
  WHERE e.id = p_entry AND (p_field <> 'category' OR e.category_id IS NOT NULL)
  ON CONFLICT (entry_id, field) DO UPDATE SET value = excluded.value, created_at = now();
$$;
REVOKE ALL ON FUNCTION private.name_hash(text), private.note_automatic(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.note_automatic(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION private.apply_party_choices()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_party text;
  v_key text;
  v_bank text;
BEGIN
  IF NEW.entry_id IS NULL OR NEW.bank_transaction_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT t.party_key, t.description INTO v_party, v_bank
  FROM public.bank_transactions t
  WHERE t.id = NEW.bank_transaction_id AND t.space_id = NEW.space_id;
  IF v_party IS NULL THEN
    RETURN NEW;
  END IF;
  v_key := CASE WHEN v_party LIKE 'm:%'
    THEN pg_catalog.left(private.description_key(v_bank), 200) ELSE '' END;

  UPDATE public.entries e SET description = n.name
  FROM public.party_names n
  WHERE n.space_id = NEW.space_id AND n.party_key = v_party AND n.description_key = v_key
    AND e.id = NEW.entry_id AND e.space_id = NEW.space_id
    AND e.kind <> 'transfer' AND e.description = v_bank;
  IF FOUND THEN
    PERFORM private.note_automatic(NEW.entry_id, 'name');
  END IF;

  UPDATE public.entries e SET
    category_id = c.category_id,
    budget_group = CASE WHEN e.kind = 'expense' THEN c.budget_group END
  FROM public.party_categories c
  WHERE c.space_id = NEW.space_id AND c.party_key = v_party AND c.description_key = v_key
    AND c.kind = e.kind::text
    AND e.id = NEW.entry_id AND e.space_id = NEW.space_id
    AND e.category_id IS NULL AND e.budget_group IS NULL;
  IF FOUND THEN
    PERFORM private.note_automatic(NEW.entry_id, 'category');
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.apply_categorization_rules(p_user uuid, p_space uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  WITH target AS (
    SELECT DISTINCT ON (e.id) e.id, e.kind, r.category_id, r.budget_group
    FROM public.entries e
    LEFT JOIN LATERAL (
      SELECT private.description_key(t.merchant_name) AS merchant_key
      FROM public.bank_entry_links l
      JOIN public.bank_transactions t ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
      WHERE l.entry_id = e.id AND l.user_id = p_user AND l.space_id = p_space
        AND pg_catalog.btrim(coalesce(t.merchant_name, '')) <> ''
      ORDER BY t.amount_cents, t.id
      LIMIT 1
    ) m ON true
    JOIN public.categorization_rules r
      ON r.user_id = p_user AND r.space_id = p_space
      AND (r.merchant_key = m.merchant_key OR r.pattern = private.description_key(e.description))
      AND abs(e.amount_cents) BETWEEN r.min_cents AND r.max_cents
    WHERE e.user_id = p_user AND e.space_id = p_space
      AND e.kind <> 'transfer' AND e.recurrence = 'none'
      AND e.category_id IS NULL AND e.budget_group IS NULL
      AND EXISTS (
        SELECT 1 FROM public.bank_entry_links l
        WHERE l.entry_id = e.id AND l.user_id = p_user AND l.space_id = p_space
      )
    ORDER BY e.id, (r.merchant_key IS NOT NULL) DESC, r.created_at DESC, r.id
  ),
  done AS (
    UPDATE public.entries e SET
      category_id = t.category_id,
      budget_group = CASE WHEN t.kind = 'expense' THEN t.budget_group END,
      updated_at = now()
    FROM target t
    WHERE e.id = t.id AND e.user_id = p_user AND e.space_id = p_space
      AND (t.category_id IS NOT NULL OR (t.kind = 'expense' AND t.budget_group IS NOT NULL))
    RETURNING e.id, e.category_id
  ),
  noted AS (
    INSERT INTO private.automatic_choices (entry_id, field, user_id, value)
    SELECT d.id, 'category', p_user, d.category_id::text FROM done d WHERE d.category_id IS NOT NULL
    ON CONFLICT (entry_id, field) DO UPDATE SET value = excluded.value, created_at = now()
  )
  SELECT count(*) INTO v_count FROM done;
  RETURN v_count;
END;
$$;

-- 2. The counts, over everyone and never by person. What the core knows comes
-- in: how long a forecast waits, the words that name no one, the income group.
CREATE FUNCTION public.operator_quality(p_days integer, p_grace integer, p_jargon text[], p_income_group text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH since AS (
    SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date - least(greatest(p_days, 1), 365) AS day
  ),
  -- What the bank brought in the period.
  moves AS MATERIALIZED (
    SELECT e.id, e.kind, e.description, e.category_id, e.amount_cents, c.group_name,
      i.bank_description, i.bank_category, i.merchant_name, i.counterparty_name,
      cat.value AS auto_category, nam.value AS auto_name
    FROM public.entries e
    JOIN public.entry_bank_info i ON i.entry_id = e.id AND i.space_id = e.space_id
    LEFT JOIN public.categories c ON c.id = e.category_id
    LEFT JOIN private.automatic_choices cat ON cat.entry_id = e.id AND cat.field = 'category'
    LEFT JOIN private.automatic_choices nam ON nam.entry_id = e.id AND nam.field = 'name'
    WHERE e.kind <> 'transfer' AND e.recurrence = 'none'
      AND e.start_month + (e.day - 1) >= (SELECT day FROM since)
  ),
  -- How far the bank was seen, by account.
  seen AS (
    SELECT f.account_id, min((least(f.synced_at, i.last_updated_at) AT TIME ZONE 'America/Sao_Paulo')::date) AS day
    FROM public.bank_feed_accounts f
    LEFT JOIN public.bank_feed_items i ON i.user_id = f.user_id AND i.item_id = f.item_id
    WHERE f.account_id IS NOT NULL
    GROUP BY f.account_id
  ),
  -- Each month a monthly series was due after it existed, long enough ago for the bank to have shown it.
  due AS (
    SELECT s.id, d.due
    FROM public.entries s
    JOIN seen ON seen.account_id = s.account_id
    CROSS JOIN LATERAL generate_series(
      date_trunc('month', greatest(s.created_at::date, (SELECT day FROM since), s.start_month)),
      least(seen.day, coalesce(s.end_month, seen.day)), interval '1 month') m
    LEFT JOIN public.entry_overrides o ON o.entry_id = s.id AND o.month = m::date
    CROSS JOIN LATERAL (SELECT m::date
      + least(coalesce(o.day, s.day)::int, extract(day FROM m + interval '1 month' - interval '1 day')::int) - 1 AS due) d
    WHERE s.recurrence = 'monthly' AND s.repeat_every = 1 AND s.month_by = 'day'
      AND s.repeat_source IN ('marked', 'detected')
      AND NOT coalesce(o.skipped, false)
      AND d.due > (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date
      AND d.due >= (SELECT day FROM since)
      AND d.due + p_grace < seen.day
  ),
  detected AS (
    SELECT e.id IS NULL AS deleted, e.end_month IS NOT NULL AS ended,
      e.day <> d.day OR e.recurrence::text <> d.period OR e.repeat_every <> 1 OR e.month_by <> 'day'
        OR EXISTS (SELECT 1 FROM public.entry_overrides o WHERE o.entry_id = e.id AND NOT o.deleted) AS edited
    FROM public.detected_recurrences d
    LEFT JOIN public.entries e ON e.id = d.entry_id
    WHERE d.created_at >= (SELECT day FROM since)
  ),
  -- The balance of every connected account, summed again from what the bank
  -- brought until the last sync of its space.
  synced AS (
    SELECT space_id, max(synced_at AT TIME ZONE 'America/Sao_Paulo')::date AS day
    FROM public.bank_feed_accounts GROUP BY space_id
  ),
  balances AS (
    SELECT a.id, a.opening_balance_cents + coalesce((
        SELECT sum(CASE WHEN e.account_id = a.id THEN coalesce(o.amount_cents, e.amount_cents)
          ELSE -coalesce(o.amount_cents, e.amount_cents) END)
        FROM public.entries e
        LEFT JOIN public.entry_overrides o ON o.entry_id = e.id AND o.month = e.start_month
        WHERE (e.account_id = a.id OR (e.kind = 'transfer' AND e.to_account_id = a.id))
          AND e.recurrence = 'none' AND NOT coalesce(o.skipped, false)
          AND e.start_month + (coalesce(o.day, e.day) - 1) <= y.day
          AND EXISTS (SELECT 1 FROM public.bank_entry_links l WHERE l.entry_id = e.id)
      ), 0) AS ours,
      (SELECT sum(CASE WHEN f.type = 'CREDIT' THEN -f.balance_cents ELSE f.balance_cents END)
        FROM public.bank_feed_accounts f WHERE f.account_id = a.id) AS banks
    FROM public.accounts a
    JOIN synced y ON y.space_id = a.space_id
    WHERE EXISTS (SELECT 1 FROM public.bank_feed_accounts f WHERE f.account_id = a.id)
  )
  SELECT jsonb_build_object(
    'people', (SELECT count(DISTINCT user_id) FROM public.bank_feed_accounts),
    'choices_since', (SELECT min(created_at) FROM private.automatic_choices),
    'recurrences', (SELECT jsonb_build_object(
        'detected', count(*), 'deleted', count(*) FILTER (WHERE deleted),
        'edited', count(*) FILTER (WHERE edited AND NOT ended), 'ended', count(*) FILTER (WHERE ended),
        'marked_by_hand', (SELECT count(*) FROM public.entries e
          WHERE e.repeat_source = 'marked' AND e.created_at >= (SELECT day FROM since)))
      FROM detected),
    'forecasts', (SELECT jsonb_build_object('due', count(*), 'came', count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM public.entries e WHERE e.series_id = due.id AND e.recurrence = 'none'
          AND abs(e.start_month + (e.day - 1) - due.due) <= 15)))
      FROM due),
    'categories', (SELECT jsonb_build_object(
        'transactions', count(*), 'without', count(*) FILTER (WHERE category_id IS NULL),
        'automatic', count(auto_category),
        'automatic_changed', count(*) FILTER (WHERE auto_category <> coalesce(category_id::text, '')))
      FROM moves),
    'names', (SELECT jsonb_build_object(
        'transactions', count(*), 'renamed', count(*) FILTER (WHERE description <> bank_description),
        'automatic', count(auto_name),
        'automatic_changed', count(*) FILTER (WHERE auto_name <> private.name_hash(description)),
        'nameless', count(*) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM regexp_split_to_table(private.description_key(
            concat_ws(' ', description, merchant_name, counterparty_name)), ' ') w
          WHERE length(w) >= 3 AND w <> ALL (p_jargon))))
      FROM moves),
    'income', (SELECT jsonb_build_object(
        'money_in', count(*), 'unclassified', count(*) FILTER (WHERE category_id IS NULL),
        'as_income', count(*) FILTER (WHERE group_name = p_income_group),
        'own_transfer_as_income', count(*) FILTER (
          WHERE group_name = p_income_group AND bank_category LIKE 'Same person transfer%'),
        'salary_outside_income', count(*) FILTER (
          WHERE bank_category = 'Salary' AND group_name IS DISTINCT FROM p_income_group))
      FROM moves WHERE amount_cents > 0 AND kind = 'income'),
    'balances', (SELECT jsonb_build_object('accounts', count(*), 'different', count(*) FILTER (WHERE ours <> banks))
      FROM balances)
  );
$$;
REVOKE ALL ON FUNCTION public.operator_quality(integer, integer, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operator_quality(integer, integer, text[], text) TO service_role;
