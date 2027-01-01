-- What splitting an entry over several dates left behind: nothing reads or
-- writes it since 20261230130000_unsplit_entries emptied it. The functions
-- below are the live ones, only without the parts.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.entry_parts)
    OR EXISTS (SELECT 1 FROM public.occurrence_payments WHERE part_id IS NOT NULL) THEN
    RAISE EXCEPTION 'split entries still exist';
  END IF;
END
$$;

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
    end_month = r.end_month
  FROM jsonb_populate_recordset(null::public.entries, coalesce(p_changes -> 'update_entries', '[]')) r
  WHERE e.id = r.id AND e.space_id = p_space_id;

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

CREATE OR REPLACE FUNCTION public.ledger_forecasts(p_space_id uuid, p_today date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
      -- One that waits for the bank may land in the month after its own.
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
$function$;

CREATE OR REPLACE FUNCTION public.ledger_open_bills(p_space_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH ruled AS MATERIALIZED (
    SELECT e.id FROM public.entries e WHERE e.space_id = p_space_id AND e.recurrence <> 'none'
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
$function$;

CREATE OR REPLACE FUNCTION public.ledger_search(p_space_id uuid, p_words text[] DEFAULT '{}'::text[], p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_kind entry_kind DEFAULT NULL::entry_kind, p_bank_ids uuid[] DEFAULT '{}'::uuid[], p_account_ids uuid[] DEFAULT '{}'::uuid[], p_benefit boolean DEFAULT NULL::boolean, p_category_id uuid DEFAULT NULL::uuid, p_category_group text DEFAULT NULL::text, p_budget_group text DEFAULT NULL::text, p_tag text DEFAULT NULL::text, p_paid boolean DEFAULT NULL::boolean, p_cents_from bigint[] DEFAULT '{}'::bigint[], p_cents_to bigint[] DEFAULT '{}'::bigint[], p_from_bank boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH ruled AS MATERIALIZED (
    SELECT e.id FROM public.entries e WHERE e.space_id = p_space_id AND e.recurrence <> 'none'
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
      AND (p_category_group IS NULL OR coalesce(c.group_name, '') = p_category_group)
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
$function$;

CREATE OR REPLACE FUNCTION public.ledger_window(p_space_id uuid, p_from date, p_before date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH ruled AS MATERIALIZED (
    SELECT e.id FROM public.entries e WHERE e.space_id = p_space_id AND e.recurrence <> 'none'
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
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o WHERE o.space_id = p_space_id AND p_before IS NULL
    ),
    -- One that waits for the bank may land the month after its own: payments start one month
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
$function$;

CREATE OR REPLACE FUNCTION private.materialize_bank_feed_entries(p_user uuid, p_space uuid, p_today date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_stale uuid[];
  v_doomed uuid[];
  v_used uuid[] := '{}';
  v_entry uuid;
  v_removed integer := 0;
  v_transfers integer := 0;
  v_created integer := 0;
  v_updated integer := 0;
  v_count integer;
  v_anchored integer := 0;
  v_split integer := 0;
  v_categorized integer := 0;
  r record;
BEGIN
  IF p_user IS NULL OR p_space IS NULL OR p_today IS NULL THEN
    RAISE EXCEPTION 'materialize_bank_feed: missing argument';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = p_space AND s.user_id = p_user) THEN
    RAISE EXCEPTION 'materialize_bank_feed: unknown space for this user';
  END IF;
  -- One materialization per space at a time.
  PERFORM pg_advisory_xact_lock(hashtextextended('materialize_bank_feed:' || p_space::text, 0));

  -- 1. Removal.
  SELECT
    coalesce(array_agg(l.id), '{}'),
    coalesce(array_agg(DISTINCT l.entry_id) FILTER (WHERE l.entry_id IS NOT NULL), '{}')
  INTO v_stale, v_doomed
  FROM public.bank_entry_links l
  LEFT JOIN public.bank_transactions t ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
  LEFT JOIN public.bank_feed_accounts f ON f.id = t.feed_account_id AND f.space_id = t.space_id
  WHERE l.user_id = p_user
    AND l.space_id = p_space
    AND (t.id IS NULL OR f.account_id IS NULL OR l.entry_id IS NULL);
  -- The other link of a removed transfer goes too: its transaction is
  -- materialized again below (as a single, or paired anew).
  DELETE FROM public.bank_entry_links l
  WHERE l.user_id = p_user
    AND l.space_id = p_space
    AND (l.id = ANY (v_stale) OR l.entry_id = ANY (v_doomed));
  DELETE FROM public.entries e
  WHERE e.user_id = p_user AND e.space_id = p_space AND e.id = ANY (v_doomed);
  v_removed := cardinality(v_doomed);

  -- 1b. Split: a bank transfer whose two transactions no longer qualify
  -- (`private.feed_transfer_pair`) goes back to one single per transaction.
  -- The entry (its id, description, tags, payment) stays with the negative
  -- side as an expense; the positive side's link goes and step 3
  -- materializes it as a new income.
  FOR r IN
    SELECT e.id AS entry_id, li.id AS in_link
    FROM public.entries e
    JOIN public.bank_entry_links lo
      ON lo.entry_id = e.id AND lo.user_id = p_user AND lo.space_id = p_space
    JOIN public.bank_transactions o
      ON o.id = lo.bank_transaction_id AND o.user_id = p_user AND o.space_id = p_space
    JOIN public.bank_entry_links li
      ON li.entry_id = e.id AND li.user_id = p_user AND li.space_id = p_space AND li.id <> lo.id
    JOIN public.bank_transactions i
      ON i.id = li.bank_transaction_id AND i.user_id = p_user AND i.space_id = p_space
    WHERE e.user_id = p_user AND e.space_id = p_space
      AND e.kind = 'transfer'
      AND o.amount_cents < 0 AND i.amount_cents > 0
      AND NOT private.feed_transfer_pair(o.category, o.operation_type, i.category, i.operation_type)
  LOOP
    UPDATE public.entries e SET
      kind = 'expense',
      to_account_id = NULL,
      updated_at = now()
    WHERE e.id = r.entry_id AND e.user_id = p_user AND e.space_id = p_space;
    DELETE FROM public.bank_entry_links l
    WHERE l.id = r.in_link AND l.user_id = p_user AND l.space_id = p_space;
    v_split := v_split + 1;
  END LOOP;

  -- 2. Transfers.
  FOR r IN
    WITH state AS (
      SELECT m.*, l.id AS link_id, l.entry_id, e.kind AS entry_kind
      FROM private.mapped_bank_transactions(p_user, p_space) m
      LEFT JOIN public.bank_entry_links l
        ON l.bank_transaction_id = m.id AND l.user_id = p_user AND l.space_id = p_space
      LEFT JOIN public.entries e
        ON e.id = l.entry_id AND e.user_id = p_user AND e.space_id = p_space
    ),
    free AS (
      -- Not linked yet, or linked to a single (not a transfer).
      SELECT * FROM state
      WHERE link_id IS NULL OR entry_kind <> 'transfer'
    )
    SELECT
      a.id AS out_id, b.id AS in_id,
      coalesce(a.entry_id, b.entry_id) AS entry_id,
      a.account_id AS out_account, b.account_id AS in_account,
      a.amount_cents AS out_amount, a.date AS out_date,
      a.description AS out_description
    FROM free a
    JOIN free b
      ON a.amount_cents < 0
      AND b.amount_cents = -a.amount_cents
      AND a.account_id <> b.account_id
      AND abs(a.date - b.date) <= 3
      AND (a.link_id IS NULL OR b.link_id IS NULL)
      AND private.feed_transfer_pair(a.category, a.operation_type, b.category, b.operation_type)
    ORDER BY
      abs(a.date - b.date),
      a.date,
      a.id,
      b.id
  LOOP
    CONTINUE WHEN r.out_id = ANY (v_used) OR r.in_id = ANY (v_used);
    v_used := v_used || r.out_id || r.in_id;
    v_entry := r.entry_id;
    IF v_entry IS NULL THEN
      INSERT INTO public.entries
        (user_id, space_id, kind, description, amount_cents, account_id, to_account_id,
         start_month, day, recurrence)
      VALUES
        (p_user, p_space, 'transfer', r.out_description, r.out_amount, r.out_account, r.in_account,
         date_trunc('month', r.out_date)::date, extract(day FROM r.out_date)::smallint, 'none')
      RETURNING id INTO v_entry;
    ELSE
      UPDATE public.entries e SET
        kind = 'transfer',
        amount_cents = r.out_amount,
        account_id = r.out_account,
        to_account_id = r.in_account,
        category_id = NULL,
        budget_group = NULL,
        start_month = date_trunc('month', r.out_date)::date,
        day = extract(day FROM r.out_date)::smallint,
        updated_at = now()
      WHERE e.id = v_entry AND e.user_id = p_user AND e.space_id = p_space;
    END IF;
    INSERT INTO public.bank_entry_links (user_id, space_id, bank_transaction_id, entry_id)
    VALUES (p_user, p_space, r.out_id, v_entry), (p_user, p_space, r.in_id, v_entry)
    ON CONFLICT (bank_transaction_id) DO UPDATE SET entry_id = excluded.entry_id, updated_at = now();
    v_transfers := v_transfers + 1;
  END LOOP;

  -- 3. Singles.
  FOR r IN
    SELECT m.*
    FROM private.mapped_bank_transactions(p_user, p_space) m
    WHERE NOT EXISTS (
      SELECT 1 FROM public.bank_entry_links l
      WHERE l.bank_transaction_id = m.id AND l.user_id = p_user AND l.space_id = p_space
    )
    ORDER BY m.date, m.id
  LOOP
    INSERT INTO public.entries
      (user_id, space_id, kind, description, amount_cents, account_id, start_month, day, recurrence)
    VALUES
      (p_user, p_space,
       CASE WHEN r.amount_cents < 0 THEN 'expense' ELSE 'income' END::public.entry_kind,
       r.description, r.amount_cents, r.account_id,
       date_trunc('month', r.date)::date, extract(day FROM r.date)::smallint, 'none')
    RETURNING id INTO v_entry;
    INSERT INTO public.bank_entry_links (user_id, space_id, bank_transaction_id, entry_id)
    VALUES (p_user, p_space, r.id, v_entry);
    v_created := v_created + 1;
  END LOOP;

  -- 3a. Categorization rules, on bank entries still without category and budget group.
  v_categorized := private.apply_categorization_rules(p_user, p_space);

  -- 4. Bank-owned fields: singles, then transfers (source = negative side).
  UPDATE public.entries e SET
    amount_cents = m.amount_cents,
    account_id = m.account_id,
    start_month = date_trunc('month', m.date)::date,
    day = extract(day FROM m.date)::smallint,
    updated_at = now()
  FROM public.bank_entry_links l
  JOIN private.mapped_bank_transactions(p_user, p_space) m ON m.id = l.bank_transaction_id
  WHERE l.user_id = p_user AND l.space_id = p_space
    AND e.id = l.entry_id AND e.user_id = p_user AND e.space_id = p_space
    AND e.kind <> 'transfer' AND e.recurrence = 'none'
    AND (e.amount_cents, e.account_id, e.start_month, e.day)
      IS DISTINCT FROM
      (m.amount_cents, m.account_id, date_trunc('month', m.date)::date, extract(day FROM m.date)::smallint);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_updated := v_count;

  UPDATE public.entries e SET
    amount_cents = o.amount_cents,
    account_id = o.account_id,
    to_account_id = i.account_id,
    start_month = date_trunc('month', o.date)::date,
    day = extract(day FROM o.date)::smallint,
    updated_at = now()
  FROM public.bank_entry_links lo
  JOIN private.mapped_bank_transactions(p_user, p_space) o ON o.id = lo.bank_transaction_id,
       public.bank_entry_links li
  JOIN private.mapped_bank_transactions(p_user, p_space) i ON i.id = li.bank_transaction_id
  WHERE lo.user_id = p_user AND lo.space_id = p_space
    AND li.user_id = p_user AND li.space_id = p_space
    AND lo.entry_id = e.id AND li.entry_id = e.id
    AND o.amount_cents < 0 AND i.amount_cents > 0 AND o.account_id <> i.account_id
    AND e.user_id = p_user AND e.space_id = p_space
    AND e.kind = 'transfer' AND e.recurrence = 'none'
    AND (e.amount_cents, e.account_id, e.to_account_id, e.start_month, e.day)
      IS DISTINCT FROM
      (o.amount_cents, o.account_id, i.account_id, date_trunc('month', o.date)::date,
       extract(day FROM o.date)::smallint);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_updated := v_updated + v_count;

  -- 5. Paid on the date it happened.
  DELETE FROM public.occurrence_payments p
  USING public.entries e
  WHERE p.entry_id = e.id AND p.user_id = p_user AND p.space_id = p_space
    AND e.user_id = p_user AND e.space_id = p_space AND e.recurrence = 'none'
    AND p.month <> e.start_month
    AND EXISTS (
      SELECT 1 FROM public.bank_entry_links l
      WHERE l.entry_id = e.id AND l.user_id = p_user AND l.space_id = p_space
    );
  INSERT INTO public.occurrence_payments (user_id, space_id, entry_id, month, paid_on)
  SELECT p_user, p_space, e.id, e.start_month,
    e.start_month + (least(e.day, extract(day FROM (e.start_month + interval '1 month - 1 day'))::integer) - 1)
  FROM public.entries e
  WHERE e.user_id = p_user AND e.space_id = p_space AND e.recurrence = 'none'
    AND EXISTS (
      SELECT 1 FROM public.bank_entry_links l
      WHERE l.entry_id = e.id AND l.user_id = p_user AND l.space_id = p_space
    )
  ON CONFLICT ON CONSTRAINT occurrence_payments_occurrence_unique DO NOTHING;

  -- 6. Anchoring.
  WITH linked AS (
    SELECT DISTINCT l.entry_id
    FROM public.bank_entry_links l
    WHERE l.user_id = p_user AND l.space_id = p_space AND l.entry_id IS NOT NULL
  ),
  occurrence AS (
    SELECT e.kind, e.account_id, e.to_account_id,
      coalesce(o.amount_cents, e.amount_cents) AS amount_cents,
      e.start_month + (least(coalesce(o.day, e.day),
        extract(day FROM (e.start_month + interval '1 month - 1 day'))::integer) - 1) AS on_date
    FROM public.entries e
    JOIN linked ON linked.entry_id = e.id
    LEFT JOIN public.entry_overrides o
      ON o.entry_id = e.id AND o.month = e.start_month AND o.space_id = p_space
    WHERE e.user_id = p_user AND e.space_id = p_space AND e.recurrence = 'none'
      AND NOT coalesce(o.skipped, false)
  ),
  target AS (
    SELECT f.account_id,
      sum(CASE WHEN f.type = 'CREDIT' THEN -f.balance_cents ELSE f.balance_cents END) AS balance_cents
    FROM public.bank_feed_accounts f
    WHERE f.user_id = p_user AND f.space_id = p_space AND f.account_id IS NOT NULL
    GROUP BY f.account_id
  ),
  anchored AS (
    SELECT t.account_id,
      t.balance_cents - coalesce((
        SELECT sum(
          (CASE WHEN oc.account_id = t.account_id THEN oc.amount_cents ELSE 0 END)
          - (CASE WHEN oc.kind = 'transfer' AND oc.to_account_id = t.account_id THEN oc.amount_cents ELSE 0 END))
        FROM occurrence oc
        WHERE oc.on_date <= p_today
      ), 0) AS opening_cents
    FROM target t
  )
  UPDATE public.accounts a SET opening_balance_cents = x.opening_cents, updated_at = now()
  FROM anchored x
  WHERE a.id = x.account_id AND a.user_id = p_user AND a.space_id = p_space
    AND a.opening_balance_cents IS DISTINCT FROM x.opening_cents;
  GET DIAGNOSTICS v_anchored = ROW_COUNT;

  RETURN jsonb_build_object(
    'removed', v_removed,
    'transfers', v_transfers,
    'created', v_created,
    'updated', v_updated,
    'anchored', v_anchored,
    'split', v_split,
    'categorized', v_categorized,
    -- Kept for the deployed sync, which sums it: nothing is renamed any more.
    'named', 0
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.undo_last_action(p_space_id uuid, p_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  snap public.undo_snapshots;
BEGIN
  SELECT * INTO snap FROM public.undo_snapshots
  WHERE space_id = p_space_id AND token = p_token
    AND created_at >= now() - interval '2 minutes'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  DELETE FROM public.entries WHERE space_id = p_space_id AND id = ANY (snap.entry_ids);
  INSERT INTO public.entries
  SELECT * FROM jsonb_populate_recordset(null::public.entries, snap.entries)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  INSERT INTO public.entry_overrides
  SELECT * FROM jsonb_populate_recordset(null::public.entry_overrides, snap.entry_overrides)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  INSERT INTO public.occurrence_payments
  SELECT * FROM jsonb_populate_recordset(null::public.occurrence_payments, snap.occurrence_payments)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  UPDATE public.bank_entry_links l SET entry_id = s.entry_id
  FROM jsonb_populate_recordset(null::public.bank_entry_links, snap.bank_entry_links) s
  WHERE l.id = s.id AND l.space_id = p_space_id AND s.space_id = p_space_id;
  DELETE FROM public.undo_snapshots WHERE space_id = p_space_id;
  RETURN true;
END;
$function$;

-- Takes its foreign key, index and the unique constraint with it.
ALTER TABLE public.occurrence_payments DROP COLUMN part_id;
ALTER TABLE public.occurrence_payments
  ADD CONSTRAINT occurrence_payments_occurrence_unique UNIQUE (entry_id, month);
ALTER TABLE public.undo_snapshots DROP COLUMN entry_parts;
DROP TABLE public.entry_parts;
