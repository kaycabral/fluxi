-- One release: the payment of a card's bill is a transfer however it was made,
-- a person the bank only gives the CPF of can be named, and yearly and
-- fortnightly recurrences are detected.

-- 1. The payment of a bill (step 1b and 2 of the materialization).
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
  v_bill_payments uuid[];
  v_extra uuid;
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

  -- What a card's bill lists as its payments, whatever the bank calls them
  -- there (paid by Pix from another bank, it is just an incoming transfer).
  SELECT coalesce(array_agg(DISTINCT t.id), '{}') INTO v_bill_payments
  FROM public.bank_transactions t
  JOIN public.bank_feed_accounts f ON f.id = t.feed_account_id AND f.space_id = t.space_id
  JOIN private.bank_raw_records b ON b.user_id = p_user AND b.source = f.source
    AND b.kind = 'bill' AND b.parent_id = f.external_id
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE jsonb_typeof(b.payload -> 'payments') WHEN 'array' THEN b.payload -> 'payments' ELSE '[]' END) p
  WHERE t.user_id = p_user AND t.space_id = p_space AND f.type = 'CREDIT' AND t.amount_cents > 0
    AND left(p ->> 'paymentDate', 10) = t.date::text
    AND round((p ->> 'amount')::numeric * 100) = t.amount_cents;

  -- 1b. Split: a bank transfer whose two transactions no longer qualify
  -- (`private.feed_transfer_pair`) goes back to one single per transaction.
  -- The entry (its id, description, tags, payment) stays with the negative
  -- side as an expense; the positive side's link goes and step 3
  -- materializes it as a new income. The same for a card payment that took the
  -- transfer between the user's own accounts made to cover it, when the real
  -- payment is still there as an expense: step 2 pairs each with its own.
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
      AND (
        NOT private.feed_transfer_pair(o.category, o.operation_type,
          CASE WHEN i.id = ANY (v_bill_payments) THEN 'Credit card payment' ELSE i.category END, i.operation_type)
        OR (i.category = 'Credit card payment' AND o.category LIKE 'Same person transfer%' AND EXISTS (
          SELECT 1 FROM private.mapped_bank_transactions(p_user, p_space) x
          JOIN public.bank_entry_links lx ON lx.bank_transaction_id = x.id
          JOIN public.entries ex ON ex.id = lx.entry_id AND ex.kind = 'expense'
          WHERE x.category = 'Credit card payment' AND x.amount_cents = o.amount_cents
            AND abs(x.date - i.date) <= 3
        ))
      )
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
      SELECT m.id, m.date, m.amount_cents, m.description, m.operation_type, m.account_id,
        CASE WHEN m.id = ANY (v_bill_payments) THEN 'Credit card payment' ELSE m.category END AS category,
        l.id AS link_id, l.entry_id, e.kind AS entry_kind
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
      CASE WHEN a.entry_id <> b.entry_id THEN b.entry_id END AS extra_id,
      a.account_id AS out_account, b.account_id AS in_account,
      a.amount_cents AS out_amount, a.date AS out_date,
      a.description AS out_description
    FROM free a
    JOIN free b
      ON a.amount_cents < 0
      AND b.amount_cents = -a.amount_cents
      AND a.account_id <> b.account_id
      AND abs(a.date - b.date) <= 3
      -- Two that already are singles only when the bank says what both are.
      AND (a.link_id IS NULL OR b.link_id IS NULL OR b.id = ANY (v_bill_payments)
        OR (private.feed_transfer_strong(a.category, a.operation_type)
          AND private.feed_transfer_strong(b.category, b.operation_type)))
      AND private.feed_transfer_pair(a.category, a.operation_type, b.category, b.operation_type)
    ORDER BY
      -- A bill's payment with a bill's payment, before a mere transfer of the same amount.
      (a.category IS NOT DISTINCT FROM b.category) DESC,
      abs(a.date - b.date),
      a.date,
      a.id,
      b.id
  LOOP
    CONTINUE WHEN r.out_id = ANY (v_used) OR r.in_id = ANY (v_used);
    v_used := v_used || r.out_id || r.in_id;
    v_entry := r.entry_id;
    v_extra := r.extra_id;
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
        series_id = NULL,
        start_month = date_trunc('month', r.out_date)::date,
        day = extract(day FROM r.out_date)::smallint,
        updated_at = now()
      WHERE e.id = v_entry AND e.user_id = p_user AND e.space_id = p_space;
    END IF;
    INSERT INTO public.bank_entry_links (user_id, space_id, bank_transaction_id, entry_id)
    VALUES (p_user, p_space, r.out_id, v_entry), (p_user, p_space, r.in_id, v_entry)
    ON CONFLICT (bank_transaction_id) DO UPDATE SET entry_id = excluded.entry_id, updated_at = now();
    -- The other side was a single of its own: both are one transfer now.
    DELETE FROM public.entries e
    WHERE e.id = v_extra AND e.user_id = p_user AND e.space_id = p_space;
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

-- 2. What the user calls who the bank only identifies by document. It is the
-- person's, not the entry's: every entry of that document shows it.
CREATE TABLE public.party_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  party_key text NOT NULL CHECK (party_key ~ '^p:[0-9a-f]{64}$'),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT party_people_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE,
  CONSTRAINT party_people_unique UNIQUE (space_id, party_key)
);
CREATE INDEX party_people_user_id_idx ON public.party_people (user_id);
CREATE TRIGGER party_people_updated_at BEFORE UPDATE ON public.party_people
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.party_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_people FORCE ROW LEVEL SECURITY;
CREATE POLICY party_people_owner ON public.party_people FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.party_people FROM anon, authenticated;
GRANT SELECT, DELETE ON public.party_people TO authenticated;
GRANT INSERT (user_id, space_id, party_key, name) ON public.party_people TO authenticated;
GRANT UPDATE (name) ON public.party_people TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.party_people TO service_role;

CREATE OR REPLACE VIEW public.entry_bank_info
WITH (security_invoker = true) AS
SELECT DISTINCT ON (l.entry_id)
  l.entry_id,
  l.space_id,
  nullif(btrim(t.merchant_name), '') AS merchant_name,
  coalesce(p.name, nullif(btrim(t.counterparty_name), '')) AS counterparty_name,
  t.description AS bank_description,
  t.party_key,
  t.counterparty_document,
  t.merchant_mcc,
  t.category AS bank_category,
  t.occurred_at,
  t.bank_order
FROM public.bank_entry_links l
LEFT JOIN public.bank_transactions t ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
LEFT JOIN public.party_people p ON p.space_id = l.space_id AND p.party_key = t.party_key
WHERE l.entry_id IS NOT NULL
ORDER BY l.entry_id, (nullif(btrim(t.merchant_name), '') IS NULL), t.amount_cents, t.id;

-- 3. Detected recurrences may be yearly; a fortnightly one is two monthly ones.
ALTER TABLE public.detected_recurrences
  ADD COLUMN period text NOT NULL DEFAULT 'monthly' CHECK (period IN ('monthly', 'yearly'));

CREATE OR REPLACE FUNCTION private.is_untouched_recurrence(e public.entries, d public.detected_recurrences)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT e.amount_cents = d.amount_cents AND e.day = d.day AND e.recurrence::text = d.period
    AND e.repeat_every = 1 AND e.month_by = 'day' AND e.end_month IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.entry_overrides o WHERE o.entry_id = e.id AND NOT o.deleted);
$function$;

CREATE OR REPLACE FUNCTION public.bank_sync_recurrence_input(p_user uuid, p_space uuid, p_today date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'category_name', c.name, 'bank_category', i.bank_category, 'merchant_mcc', i.merchant_mcc, 'series_id', e.series_id,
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
        AND e.start_month >= date_trunc('month', p_today - 800)::date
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
        'id', d.id, 'entry_id', e.id, 'match_key', d.match_key, 'kind', d.kind, 'period', d.period,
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
$function$;

CREATE OR REPLACE FUNCTION public.bank_sync_apply_recurrences(p_user uuid, p_space uuid, p_today date, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        match_key text, description text, day smallint, period text)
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
      date_trunc('month', item.first_on)::date, item.day, coalesce(item.period, 'monthly')::public.recurrence,
      CASE WHEN item.over THEN source.start_month END, 'detected',
      nullif(item.subscription AND source.kind = 'expense', false)
    ) RETURNING id INTO v_id;
    -- What already went by is the bank's to tell: the forecast starts ahead of today.
    INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, skipped, deleted)
    SELECT v_id, p_user, p_space, m::date, true, true
    FROM generate_series(date_trunc('month', item.first_on),
      CASE WHEN item.over THEN source.start_month ELSE p_today END,
      CASE WHEN item.period = 'yearly' THEN interval '1 year' ELSE interval '1 month' END) m
    WHERE m <= source.start_month
      OR m::date + least(item.day::int, extract(day FROM m + interval '1 month' - interval '1 day')::int) - 1 <= p_today;
    INSERT INTO public.detected_recurrences (user_id, space_id, entry_id, match_key, kind, amount_cents, day, last_on, period)
    VALUES (p_user, p_space, v_id, left(item.match_key, 400), source.kind::text, source.amount_cents, item.day,
      source.start_month + (source.day - 1), coalesce(item.period, 'monthly'));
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
$function$;

-- 4. What one owns and owes at the bank, from what Pluggy sends (the raw
-- records): investments, loans and the limit of the cards.
-- When an investment or a loan was last listed: one the bank drops is gone.
ALTER TABLE private.bank_raw_records ADD COLUMN seen_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.bank_sync_store_raw(
  p_user uuid, p_source text, p_item text, p_kind text, p_records jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed integer;
BEGIN
  INSERT INTO private.bank_raw_records AS r (user_id, source, kind, external_id, item_id, parent_id, payload)
  SELECT DISTINCT ON (n.id) p_user, p_source, p_kind, n.id, p_item, n.parent_id, n.payload
  FROM jsonb_to_recordset(p_records) AS n(id text, parent_id text, payload jsonb)
  ORDER BY n.id
  ON CONFLICT (user_id, source, kind, external_id) DO UPDATE SET
    item_id = excluded.item_id, parent_id = excluded.parent_id, payload = excluded.payload, updated_at = now()
  WHERE r.payload IS DISTINCT FROM excluded.payload;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  IF p_kind IN ('investment', 'loan') THEN
    UPDATE private.bank_raw_records r SET seen_at = now()
    WHERE r.user_id = p_user AND r.source = p_source AND r.kind = p_kind
      AND r.external_id IN (SELECT n ->> 'id' FROM jsonb_array_elements(p_records) n);
  END IF;
  RETURN v_changed;
END;
$$;

ALTER TABLE public.goals ADD CONSTRAINT goals_id_space_unique UNIQUE (id, space_id);

CREATE TABLE public.bank_investments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  source text NOT NULL,
  external_id text NOT NULL,
  institution text NOT NULL,
  name text NOT NULL,
  subtype text,
  -- "100% CDI": the share and what of.
  rate_percent numeric,
  rate_type text,
  -- What redeeming it today would pay; 0 once all of it was redeemed.
  balance_cents bigint NOT NULL,
  invested_cents bigint NOT NULL,
  -- Balance + redeemed - invested.
  profit_cents bigint NOT NULL,
  -- Money invested, each part weighed by its days: what the profit is a yield of.
  average_cents bigint NOT NULL,
  first_on date,
  -- Last day the bank's balance is of, or the day the last of it was redeemed.
  last_on date,
  due_on date,
  liquid_on date,
  goal_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_investments_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE,
  CONSTRAINT bank_investments_goal_fk FOREIGN KEY (goal_id, space_id)
    REFERENCES public.goals (id, space_id) ON DELETE SET NULL (goal_id),
  CONSTRAINT bank_investments_unique UNIQUE (space_id, source, external_id)
);
CREATE TABLE public.bank_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  source text NOT NULL,
  external_id text NOT NULL,
  institution text NOT NULL,
  name text NOT NULL,
  contract_cents bigint NOT NULL,
  remaining_cents bigint NOT NULL,
  installment_cents bigint,
  installments_total integer,
  installments_paid integer,
  installments_overdue integer NOT NULL DEFAULT 0,
  -- Total cost a year: 0.62 = 62%.
  yearly_cost numeric,
  -- Taken off the payroll: it never goes through an account.
  payroll boolean NOT NULL DEFAULT false,
  started_on date,
  ends_on date,
  settled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_loans_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE,
  CONSTRAINT bank_loans_unique UNIQUE (space_id, source, external_id)
);
CREATE INDEX bank_investments_user_id_idx ON public.bank_investments (user_id);
CREATE INDEX bank_investments_goal_id_idx ON public.bank_investments (goal_id);
CREATE INDEX bank_loans_user_id_idx ON public.bank_loans (user_id);
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bank_investments', 'bank_loans'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t || '_updated_at', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
      'USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()))', t || '_owner', t);
    -- The bank's: the user only says which goal an investment is for.
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END
$$;
GRANT UPDATE (goal_id) ON public.bank_investments TO authenticated;

ALTER TABLE public.bank_feed_accounts
  ADD COLUMN credit_limit_cents bigint,
  ADD COLUMN available_limit_cents bigint;

CREATE FUNCTION private.refresh_bank_assets(p_user uuid, p_space uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.current_assets (
    source text, kind text, external_id text, institution text, payload jsonb
  ) ON COMMIT DROP;
  TRUNCATE pg_temp.current_assets;
  INSERT INTO pg_temp.current_assets
  SELECT r.source, r.kind, r.external_id,
    coalesce((SELECT min(f.institution) FROM public.bank_feed_accounts f
      WHERE f.user_id = p_user AND f.item_id = r.item_id), i.label, ''), r.payload
  FROM private.bank_raw_records r
  JOIN public.bank_feed_items i ON i.user_id = r.user_id AND i.item_id = r.item_id AND i.space_id = p_space
  WHERE r.user_id = p_user AND r.kind IN ('investment', 'loan')
    -- Still listed as of the last sync of its connection.
    AND r.seen_at >= coalesce((SELECT max(f.synced_at) FROM public.bank_feed_accounts f
      WHERE f.user_id = p_user AND f.item_id = r.item_id), r.seen_at) - interval '3 days';

  DELETE FROM public.bank_investments b WHERE b.space_id = p_space AND b.user_id = p_user
    AND NOT EXISTS (SELECT 1 FROM pg_temp.current_assets c
      WHERE c.kind = 'investment' AND c.source = b.source AND c.external_id = b.external_id);
  DELETE FROM public.bank_loans b WHERE b.space_id = p_space AND b.user_id = p_user
    AND NOT EXISTS (SELECT 1 FROM pg_temp.current_assets c
      WHERE c.kind = 'loan' AND c.source = b.source AND c.external_id = b.external_id);
  -- The connection moved here from another space.
  DELETE FROM public.bank_investments b USING pg_temp.current_assets c
  WHERE b.user_id = p_user AND b.space_id <> p_space AND c.kind = 'investment'
    AND c.source = b.source AND c.external_id = b.external_id;
  DELETE FROM public.bank_loans b USING pg_temp.current_assets c
  WHERE b.user_id = p_user AND b.space_id <> p_space AND c.kind = 'loan'
    AND c.source = b.source AND c.external_id = b.external_id;

  WITH moves AS (
    SELECT t.source, t.parent_id, t.payload ->> 'type' = 'SELL' AS sold,
      left(coalesce(t.payload ->> 'tradeDate', t.payload ->> 'date'), 10)::date AS on_date,
      round(abs((t.payload ->> 'amount')::numeric) * 100) AS cents,
      coalesce((t.payload ->> 'quantity')::numeric, 0) AS quantity
    FROM private.bank_raw_records t
    WHERE t.user_id = p_user AND t.kind = 'investment_transaction'
      AND t.payload ->> 'type' IN ('BUY', 'SELL')
  ),
  said AS (
    SELECT c.*,
      coalesce(m.bought, round((c.payload ->> 'amountOriginal')::numeric * 100), 0) AS bought,
      coalesce(m.sold, 0) AS sold,
      coalesce(m.first_on, left(c.payload ->> 'purchaseDate', 10)::date) AS first_on,
      -- Redeemed when the bank says so or, as it may never say, when all that was bought was sold.
      coalesce(c.payload ->> 'status' = 'TOTAL_WITHDRAWAL', false)
        OR coalesce(m.bought_units > 0 AND m.sold_units >= m.bought_units * 0.999, false) AS over,
      m.last_sold_on
    FROM pg_temp.current_assets c
    LEFT JOIN LATERAL (
      SELECT sum(cents) FILTER (WHERE NOT v.sold) AS bought, sum(cents) FILTER (WHERE v.sold) AS sold,
        sum(quantity) FILTER (WHERE NOT v.sold) AS bought_units, sum(quantity) FILTER (WHERE v.sold) AS sold_units,
        min(on_date) AS first_on, max(on_date) FILTER (WHERE v.sold) AS last_sold_on
      FROM moves v WHERE v.source = c.source AND v.parent_id = c.external_id
    ) m ON true
    WHERE c.kind = 'investment'
  ),
  worth AS (
    SELECT s.*, CASE WHEN s.over THEN 0 ELSE round(coalesce((s.payload ->> 'balance')::numeric, 0) * 100) END AS balance,
      CASE WHEN s.over THEN coalesce(s.last_sold_on, left(s.payload ->> 'date', 10)::date)
        ELSE left(s.payload ->> 'date', 10)::date END AS last_on
    FROM said s
  )
  INSERT INTO public.bank_investments AS b (user_id, space_id, source, external_id, institution, name, subtype,
    rate_percent, rate_type, balance_cents, invested_cents, profit_cents, average_cents, first_on, last_on, due_on, liquid_on)
  SELECT p_user, p_space, w.source, w.external_id, w.institution, coalesce(nullif(btrim(w.payload ->> 'name'), ''), 'Investimento'),
    coalesce(w.payload ->> 'subtype', w.payload ->> 'type'), (w.payload ->> 'rate')::numeric, w.payload ->> 'rateType',
    w.balance, w.bought,
    -- Without what it cost there is no telling what it yielded.
    CASE WHEN w.bought > 0 THEN w.balance + w.sold - w.bought ELSE 0 END,
    greatest(coalesce((
      SELECT round(sum((CASE WHEN v.sold THEN -v.cents ELSE v.cents END) * greatest(w.last_on - v.on_date, 0))
        / nullif(w.last_on - w.first_on, 0))
      FROM moves v WHERE v.source = w.source AND v.parent_id = w.external_id
    ), w.bought), 0),
    w.first_on, w.last_on, left(w.payload ->> 'dueDate', 10)::date, left(w.payload ->> 'gracePeriodDate', 10)::date
  FROM worth w
  ON CONFLICT (space_id, source, external_id) DO UPDATE SET
    institution = excluded.institution, name = excluded.name, subtype = excluded.subtype,
    rate_percent = excluded.rate_percent, rate_type = excluded.rate_type, balance_cents = excluded.balance_cents,
    invested_cents = excluded.invested_cents, profit_cents = excluded.profit_cents,
    average_cents = excluded.average_cents, first_on = excluded.first_on, last_on = excluded.last_on,
    due_on = excluded.due_on, liquid_on = excluded.liquid_on;

  INSERT INTO public.bank_loans AS b (user_id, space_id, source, external_id, institution, name, contract_cents,
    remaining_cents, installment_cents, installments_total, installments_paid, installments_overdue, yearly_cost,
    payroll, started_on, ends_on, settled)
  SELECT p_user, p_space, c.source, c.external_id, c.institution,
    coalesce(nullif(btrim(c.payload ->> 'productName'), ''), 'Empréstimo'),
    round(coalesce((c.payload ->> 'contractAmount')::numeric, 0) * 100), n.remaining,
    round((c.payload ->> 'nextInstallmentAmount')::numeric * 100),
    (c.payload -> 'installments' ->> 'totalNumberOfInstallments')::numeric::integer,
    (c.payload -> 'installments' ->> 'paidInstallments')::numeric::integer,
    coalesce((c.payload -> 'installments' ->> 'pastDueInstallments')::numeric::integer, 0),
    (c.payload ->> 'CET')::numeric,
    c.payload ->> 'cnpjConsignee' IS NOT NULL OR coalesce(c.payload ->> 'type', '') LIKE '%COM_CONSIGNACAO%',
    left(c.payload ->> 'contractDate', 10)::date, left(c.payload ->> 'dueDate', 10)::date,
    n.remaining = 0 OR c.payload ->> 'settlementDate' IS NOT NULL AND left(c.payload ->> 'settlementDate', 10)::date <= current_date
  FROM pg_temp.current_assets c
  CROSS JOIN LATERAL (SELECT round(coalesce((c.payload -> 'payments' ->> 'contractOutstandingBalance')::numeric,
    (c.payload ->> 'totalRemainingAmount')::numeric, 0) * 100) AS remaining) n
  WHERE c.kind = 'loan'
  ON CONFLICT (space_id, source, external_id) DO UPDATE SET
    institution = excluded.institution, name = excluded.name, contract_cents = excluded.contract_cents,
    remaining_cents = excluded.remaining_cents, installment_cents = excluded.installment_cents,
    installments_total = excluded.installments_total, installments_paid = excluded.installments_paid,
    installments_overdue = excluded.installments_overdue, yearly_cost = excluded.yearly_cost,
    payroll = excluded.payroll, started_on = excluded.started_on, ends_on = excluded.ends_on, settled = excluded.settled;

  UPDATE public.bank_feed_accounts f SET
    credit_limit_cents = round((r.payload -> 'creditData' ->> 'creditLimit')::numeric * 100),
    available_limit_cents = round((r.payload -> 'creditData' ->> 'availableCreditLimit')::numeric * 100)
  FROM private.bank_raw_records r
  WHERE f.user_id = p_user AND f.space_id = p_space AND f.type = 'CREDIT'
    AND r.user_id = p_user AND r.source = f.source AND r.kind = 'account' AND r.external_id = f.external_id;

  -- The installment of a loan ends with it: the monthly series of that very
  -- amount, on an account of the same connection, stops in its last month.
  UPDATE public.entries e SET end_month = date_trunc('month', l.ends_on)::date
  FROM public.bank_loans l
  JOIN private.bank_raw_records r ON r.user_id = p_user AND r.source = l.source AND r.kind = 'loan'
    AND r.external_id = l.external_id
  WHERE l.user_id = p_user AND l.space_id = p_space AND NOT l.settled AND NOT l.payroll
    AND l.installments_overdue = 0 AND l.installment_cents > 0 AND l.ends_on >= current_date
    AND e.user_id = p_user AND e.space_id = p_space AND e.kind = 'expense' AND e.recurrence = 'monthly'
    AND e.repeat_every = 1 AND e.end_month IS NULL
    AND e.start_month <= l.ends_on AND abs(e.amount_cents + l.installment_cents) <= l.installment_cents * 0.01
    AND EXISTS (SELECT 1 FROM public.bank_feed_accounts f
      WHERE f.user_id = p_user AND f.account_id = e.account_id AND f.item_id = r.item_id);
END;
$$;
REVOKE ALL ON FUNCTION private.refresh_bank_assets(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Called by the sync after a space is materialized.
CREATE FUNCTION public.bank_sync_refresh_assets(p_user uuid, p_space uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.refresh_bank_assets(p_user, p_space);
$$;
REVOKE ALL ON FUNCTION public.bank_sync_refresh_assets(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_refresh_assets(uuid, uuid) TO service_role;
