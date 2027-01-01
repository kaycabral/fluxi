-- Everything Pluggy returns is kept as it came: Open Finance only serves the
-- last 12 months, and what the app does not read today it may need tomorrow.
-- Out of the Data API (schema `private`): only the sync writes it.
CREATE TABLE private.bank_raw_records (
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  source text NOT NULL,
  kind text NOT NULL CHECK (kind IN (
    'item', 'identity', 'account', 'transaction', 'bill', 'investment', 'investment_transaction', 'loan'
  )),
  external_id text NOT NULL,
  item_id text NOT NULL,
  -- The account of a transaction or bill, the investment of its transactions.
  parent_id text,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, source, kind, external_id)
);
CREATE INDEX bank_raw_records_item_idx ON private.bank_raw_records (user_id, item_id, kind);
ALTER TABLE private.bank_raw_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.bank_raw_records FROM PUBLIC, anon, authenticated, service_role;

-- Keeps `p_records` ([{id, parent_id, payload}]); returns how many are new or changed.
CREATE FUNCTION public.bank_sync_store_raw(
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
  RETURN v_changed;
END;
$$;

-- The accounts of the item whose whole history was already read once.
CREATE FUNCTION public.bank_sync_known_accounts(p_user uuid, p_source text, p_item text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(array_agg(external_id), '{}') FROM private.bank_raw_records
  WHERE user_id = p_user AND source = p_source AND item_id = p_item AND kind = 'account';
$$;

REVOKE ALL ON FUNCTION public.bank_sync_store_raw(uuid, text, text, text, jsonb),
  public.bank_sync_known_accounts(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_store_raw(uuid, text, text, text, jsonb),
  public.bank_sync_known_accounts(uuid, text, text) TO service_role;

-- Who the other side is, to show next to the name ("CPF 123.456.789-09"), and
-- what the card network says the merchant sells (ISO 18245).
ALTER TABLE public.bank_transactions
  ADD COLUMN counterparty_document text,
  ADD COLUMN merchant_mcc integer,
  -- The instant the bank reports (midnight when it only knows the day) and the
  -- transaction's place among the others of its day and account.
  ADD COLUMN occurred_at timestamptz,
  ADD COLUMN bank_order integer;
CREATE INDEX bank_transactions_party_key_idx ON public.bank_transactions (user_id, party_key)
  WHERE party_key IS NOT NULL;

CREATE OR REPLACE VIEW public.entry_bank_info
WITH (security_invoker = true) AS
SELECT DISTINCT ON (l.entry_id)
  l.entry_id,
  l.space_id,
  nullif(btrim(t.merchant_name), '') AS merchant_name,
  nullif(btrim(t.counterparty_name), '') AS counterparty_name,
  t.description AS bank_description,
  t.party_key,
  t.counterparty_document,
  t.merchant_mcc,
  t.category AS bank_category,
  t.occurred_at,
  t.bank_order
FROM public.bank_entry_links l
LEFT JOIN public.bank_transactions t ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
WHERE l.entry_id IS NOT NULL
ORDER BY l.entry_id, (nullif(btrim(t.merchant_name), '') IS NULL), t.amount_cents, t.id;

-- Some transactions bring only the document of the other side: its name is the
-- one the same document brought in another.
CREATE OR REPLACE FUNCTION public.bank_sync_feed_account(p_user uuid, p_space uuid, p_source text, p_account jsonb, p_transactions jsonb, p_covered_from date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_now timestamptz := now();
  v_feed uuid;
  v_upserted integer;
  v_removed integer;
BEGIN
  IF jsonb_typeof(p_transactions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_transactions must be a json array' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.bank_feed_accounts AS a (
    user_id, space_id, source, external_id, item_id, institution, name, type, subtype,
    balance_cents, number_hint, card_status, holder_type, holder_key, synced_at
  )
  SELECT p_user, p_space, p_source, r.external_id, r.item_id, r.institution, r.name, r.type,
    r.subtype, r.balance_cents, r.number_hint, r.card_status, r.holder_type, r.holder_key, v_now
  FROM jsonb_populate_record(NULL::public.bank_feed_accounts, p_account) r
  ON CONFLICT (space_id, source, external_id) DO UPDATE SET
    item_id = excluded.item_id,
    institution = excluded.institution,
    name = excluded.name,
    type = excluded.type,
    subtype = excluded.subtype,
    balance_cents = excluded.balance_cents,
    number_hint = excluded.number_hint,
    card_status = excluded.card_status,
    holder_type = excluded.holder_type,
    holder_key = excluded.holder_key,
    synced_at = excluded.synced_at,
    updated_at = excluded.synced_at
  WHERE a.user_id = excluded.user_id
  RETURNING a.id INTO v_feed;
  IF v_feed IS NULL THEN
    RAISE EXCEPTION 'bank feed account upsert returned nothing';
  END IF;

  INSERT INTO public.bank_transactions (
    user_id, space_id, feed_account_id, external_id, date, amount_cents, description, status,
    category, operation_type, installment_number, total_installments, bill_month,
    merchant_name, merchant_category, counterparty_name, party_key,
    counterparty_document, merchant_mcc, occurred_at, bank_order, synced_at
  )
  SELECT p_user, p_space, v_feed, t.external_id, t.date, t.amount_cents, t.description,
    t.status, t.category, t.operation_type, t.installment_number, t.total_installments,
    t.bill_month, t.merchant_name, t.merchant_category, t.counterparty_name, t.party_key,
    t.counterparty_document, t.merchant_mcc, t.occurred_at, t.bank_order, v_now
  FROM jsonb_populate_recordset(NULL::public.bank_transactions, p_transactions) t
  ON CONFLICT (user_id, feed_account_id, external_id) DO UPDATE SET
    date = excluded.date,
    amount_cents = CASE WHEN bank_transactions.sign_flipped
      THEN -excluded.amount_cents ELSE excluded.amount_cents END,
    description = excluded.description,
    status = excluded.status,
    category = excluded.category,
    operation_type = excluded.operation_type,
    installment_number = excluded.installment_number,
    total_installments = excluded.total_installments,
    bill_month = excluded.bill_month,
    merchant_name = excluded.merchant_name,
    merchant_category = excluded.merchant_category,
    counterparty_name = coalesce(excluded.counterparty_name,
      CASE WHEN bank_transactions.party_key = excluded.party_key THEN bank_transactions.counterparty_name END),
    party_key = excluded.party_key,
    counterparty_document = excluded.counterparty_document,
    merchant_mcc = excluded.merchant_mcc,
    occurred_at = excluded.occurred_at,
    bank_order = excluded.bank_order,
    synced_at = excluded.synced_at,
    updated_at = excluded.synced_at;
  GET DIAGNOSTICS v_upserted = ROW_COUNT;

  DELETE FROM public.bank_transactions t
  WHERE t.user_id = p_user
    AND t.space_id = p_space
    AND t.feed_account_id = v_feed
    AND t.date >= p_covered_from
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_transactions) k
      WHERE k ->> 'external_id' = t.external_id
    );
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  WITH named AS (
    SELECT DISTINCT ON (n.party_key) n.party_key, n.counterparty_name
    FROM public.bank_transactions n
    WHERE n.user_id = p_user AND n.party_key IS NOT NULL AND n.counterparty_name IS NOT NULL
    ORDER BY n.party_key, n.date DESC, n.id
  )
  UPDATE public.bank_transactions t SET counterparty_name = named.counterparty_name
  FROM named
  WHERE t.user_id = p_user AND t.party_key = named.party_key AND t.counterparty_name IS NULL;

  RETURN jsonb_build_object('upserted', v_upserted, 'removed', v_removed);
END;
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
          'counterparty_document', i.counterparty_document,
          'occurred_at', i.occurred_at, 'bank_order', i.bank_order,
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
          'counterparty_document', i.counterparty_document,
          'occurred_at', i.occurred_at, 'bank_order', i.bank_order,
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
          'from_bank', false, 'merchant_name', NULL, 'counterparty_name', NULL, 'counterparty_document', NULL,
          'occurred_at', NULL, 'bank_order', NULL, 'bank_description', NULL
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
          'counterparty_document', i.counterparty_document,
          'occurred_at', i.occurred_at, 'bank_order', i.bank_order,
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
    SELECT i.entry_id, i.merchant_name, i.counterparty_name, i.counterparty_document, i.bank_description,
      i.occurred_at, i.bank_order
    FROM public.entry_bank_info i WHERE i.space_id = p_space_id
  ),
  found AS MATERIALIZED (
    SELECT e.*, i.entry_id IS NOT NULL AS from_bank,
      i.merchant_name, i.counterparty_name, i.counterparty_document, i.bank_description,
      i.occurred_at, i.bank_order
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
            normalize(concat_ws(' ', e.description, i.merchant_name, i.counterparty_name, i.counterparty_document,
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
$function$;
