-- The credit card's bills in the ledger before they are paid: one transfer a
-- bill, from the account that pays it to the card, kept by the sync from what
-- the bank says (`bank-feed/core/card-bills.ts` decides). Purchases already are
-- the expenses; this only moves the money between accounts.
ALTER TABLE public.entries
  DROP CONSTRAINT entries_repeat_source_check,
  ADD CONSTRAINT entries_repeat_source_check CHECK (repeat_source IN ('marked', 'detected', 'bill'));

CREATE TABLE private.card_bill_forecasts (
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  -- The card's account.
  account_id uuid NOT NULL REFERENCES public.accounts (id) ON DELETE CASCADE,
  bill_month date NOT NULL CHECK (extract(day FROM bill_month) = 1),
  -- No foreign key on purpose: undoing an edit deletes the entry and brings it
  -- back with the same id. No such entry = the user deleted it.
  entry_id uuid NOT NULL,
  -- As last written to the entry: different there = the user edited it.
  amount_cents bigint NOT NULL,
  due_on date NOT NULL,
  PRIMARY KEY (account_id, bill_month)
);
CREATE INDEX card_bill_forecasts_user_id_idx ON private.card_bill_forecasts (user_id);
ALTER TABLE private.card_bill_forecasts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.card_bill_forecasts FROM PUBLIC, anon, authenticated, service_role;

-- What the forecasts are worked out from, for each connected card of the space.
CREATE FUNCTION public.bank_sync_bills_input(p_user uuid, p_space uuid, p_today date)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH cards AS MATERIALIZED (
    SELECT DISTINCT ON (f.account_id) f.id AS feed_id, f.external_id, f.source, f.account_id, a.name,
      coalesce(
        -- Whoever paid the last bill pays the next one.
        (SELECT e.account_id FROM public.entries e
          JOIN public.accounts p ON p.id = e.account_id AND p.archived_at IS NULL
          WHERE e.space_id = p_space AND e.kind = 'transfer' AND e.to_account_id = f.account_id
            AND EXISTS (SELECT 1 FROM public.bank_entry_links l WHERE l.entry_id = e.id)
          ORDER BY e.start_month DESC, e.day DESC, e.id LIMIT 1),
        -- A card never paid yet: the only account of the same connection.
        (SELECT (array_agg(DISTINCT o.account_id))[1] FROM public.bank_feed_accounts o
          JOIN public.accounts p ON p.id = o.account_id AND p.archived_at IS NULL AND p.type = 'checking'
          WHERE o.user_id = p_user AND o.space_id = p_space AND o.item_id = f.item_id AND o.type = 'BANK'
          HAVING count(DISTINCT o.account_id) = 1)
      ) AS payer_id
    FROM public.bank_feed_accounts f
    JOIN public.accounts a ON a.id = f.account_id AND a.archived_at IS NULL
    WHERE f.user_id = p_user AND f.space_id = p_space AND f.type = 'CREDIT'
      AND f.card_status IS DISTINCT FROM 'cancelled'
    ORDER BY f.account_id, f.synced_at DESC, f.id
  ),
  planned AS MATERIALIZED (
    SELECT e.* FROM public.entries e JOIN cards c ON c.account_id = e.account_id
    WHERE e.space_id = p_space AND e.user_id = p_user AND e.kind IN ('income', 'expense')
      AND (e.recurrence <> 'none' OR e.start_month >= date_trunc('month', p_today)::date)
      AND NOT EXISTS (SELECT 1 FROM public.bank_entry_links l WHERE l.entry_id = e.id)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'account_id', c.account_id,
    'payer_id', c.payer_id,
    'name', c.name,
    'bills', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', r.external_id,
        'due_on', left(r.payload ->> 'dueDate', 10),
        'closed_on', left(r.payload ->> 'billClosingDate', 10),
        'total_cents', round((r.payload ->> 'totalAmount')::numeric * 100),
        'minimum_cents', round((r.payload ->> 'minimumPaymentAmount')::numeric * 100),
        'payments', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
            'date', left(p ->> 'paymentDate', 10), 'cents', round((p ->> 'amount')::numeric * 100)
          )), '[]')
          FROM jsonb_array_elements(CASE jsonb_typeof(r.payload -> 'payments')
            WHEN 'array' THEN r.payload -> 'payments' ELSE '[]' END) p
        )
      ) ORDER BY r.external_id), '[]')
      FROM private.bank_raw_records r
      WHERE r.user_id = p_user AND r.source = c.source AND r.kind = 'bill' AND r.parent_id = c.external_id
    ),
    'moves', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'date', t.date, 'amount_cents', t.amount_cents, 'bill_month', t.bill_month,
        -- Its number and what all the installments of the purchase share.
        'installment', CASE WHEN t.installment_number IS NOT NULL THEN jsonb_build_object(
          'number', t.installment_number,
          'purchase', concat_ws('|', regexp_replace(t.description, '\d+\s*/\s*\d+', ''), t.total_installments, t.amount_cents)
        ) END,
        'bill_id', r.payload -> 'creditCardMetadata' ->> 'billId',
        'payment', coalesce(t.operation_type = 'PAGAMENTO_FATURA', false) OR EXISTS (
          SELECT 1 FROM public.bank_entry_links l JOIN public.entries e ON e.id = l.entry_id
          WHERE l.bank_transaction_id = t.id AND e.kind = 'transfer' AND e.to_account_id = c.account_id
        )
      ) ORDER BY t.id), '[]')
      FROM public.bank_transactions t
      LEFT JOIN private.bank_raw_records r ON r.user_id = p_user AND r.source = c.source
        AND r.kind = 'transaction' AND r.external_id = t.external_id
      WHERE t.feed_account_id = c.feed_id AND t.date >= p_today - 120
    ),
    'planned', (
      SELECT coalesce(jsonb_agg(to_jsonb(e) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at'] ORDER BY e.id), '[]')
      FROM planned e WHERE e.account_id = c.account_id
    ),
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at'] ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o JOIN planned e ON e.id = o.entry_id WHERE e.account_id = c.account_id
    ),
    'arrived', (
      SELECT coalesce(jsonb_agg(DISTINCT m.series_id || '|' || to_char(m.start_month, 'YYYY-MM')), '[]')
      FROM public.entries m JOIN planned e ON e.id = m.series_id
      WHERE m.space_id = p_space AND e.account_id = c.account_id AND m.start_month >= date_trunc('month', p_today)::date
    )
  ) ORDER BY c.account_id), '[]')
  FROM cards c
  WHERE c.payer_id IS NOT NULL
    -- The user already plans paying it.
    AND NOT EXISTS (
      SELECT 1 FROM public.entries e
      WHERE e.space_id = p_space AND e.kind = 'transfer' AND e.to_account_id = c.account_id
        AND e.recurrence <> 'none' AND (e.end_month IS NULL OR e.end_month >= date_trunc('month', p_today)::date)
    );
$$;

-- Makes the space's bill forecasts be `p_bills` ([{account_id, payer_id,
-- description, bill_month, due_on, amount_cents}]). One the user deleted does not
-- come back, one they edited keeps their word until the bill is settled.
CREATE FUNCTION public.bank_sync_apply_bills(p_user uuid, p_space uuid, p_today date, p_bills jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  item record;
  known private.card_bill_forecasts;
  v_id uuid;
  v_changed integer := 0;
  v_rows integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('materialize_bank_feed:' || p_space::text, 0));

  -- Settled, or of a card that is not here anymore. One turned into a series is the user's.
  -- It is forgotten too, so it can be expected again (a payment that was reversed).
  WITH settled AS (
    DELETE FROM public.entries e USING private.card_bill_forecasts f
    WHERE f.user_id = p_user AND e.id = f.entry_id AND e.user_id = p_user AND e.recurrence = 'none'
      AND (e.space_id = p_space OR NOT EXISTS (
        SELECT 1 FROM public.bank_feed_accounts a WHERE a.account_id = f.account_id))
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_bills) AS b(account_id uuid, bill_month date)
        WHERE b.account_id = f.account_id AND b.bill_month = f.bill_month
      )
    RETURNING e.id
  )
  DELETE FROM private.card_bill_forecasts f USING settled WHERE f.entry_id = settled.id;
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  FOR item IN
    SELECT b.* FROM jsonb_to_recordset(p_bills)
      AS b(account_id uuid, payer_id uuid, description text, bill_month date, due_on date, amount_cents bigint)
    JOIN public.accounts a ON a.id = b.account_id AND a.space_id = p_space AND a.user_id = p_user
    JOIN public.accounts p ON p.id = b.payer_id AND p.space_id = p_space AND p.user_id = p_user
  LOOP
    SELECT * INTO known FROM private.card_bill_forecasts f
    WHERE f.account_id = item.account_id AND f.bill_month = item.bill_month;
    IF NOT FOUND THEN
      INSERT INTO public.entries (
        user_id, space_id, kind, description, amount_cents, account_id, to_account_id,
        start_month, day, recurrence, repeat_source
      ) VALUES (
        p_user, p_space, 'transfer', left(item.description, 120), -item.amount_cents, item.payer_id, item.account_id,
        date_trunc('month', item.due_on)::date, extract(day FROM item.due_on), 'none', 'bill'
      ) RETURNING id INTO v_id;
      INSERT INTO private.card_bill_forecasts (user_id, account_id, bill_month, entry_id, amount_cents, due_on)
      VALUES (p_user, item.account_id, item.bill_month, v_id, item.amount_cents, item.due_on);
      v_changed := v_changed + 1;
      CONTINUE;
    END IF;
    UPDATE public.entries e SET
      amount_cents = -item.amount_cents,
      account_id = item.payer_id,
      start_month = date_trunc('month', item.due_on)::date,
      day = extract(day FROM item.due_on)
    WHERE e.id = known.entry_id AND e.space_id = p_space AND e.recurrence = 'none'
      -- Untouched since the sync last wrote it.
      AND e.amount_cents = -known.amount_cents
      AND e.start_month + (e.day - 1) = known.due_on
      AND (known.amount_cents, known.due_on, e.account_id)
        IS DISTINCT FROM (item.amount_cents, item.due_on, item.payer_id);
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
      UPDATE private.card_bill_forecasts f SET amount_cents = item.amount_cents, due_on = item.due_on
      WHERE f.account_id = item.account_id AND f.bill_month = item.bill_month;
      v_changed := v_changed + 1;
    END IF;
  END LOOP;

  -- One the user deleted is remembered until it is long past.
  DELETE FROM private.card_bill_forecasts f
  WHERE f.user_id = p_user AND f.due_on < p_today - 90
    AND NOT EXISTS (SELECT 1 FROM public.entries e WHERE e.id = f.entry_id);
  RETURN jsonb_build_object('changed', v_changed);
END;
$$;

REVOKE ALL ON FUNCTION public.bank_sync_bills_input(uuid, uuid, date),
  public.bank_sync_apply_bills(uuid, uuid, date, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_bills_input(uuid, uuid, date),
  public.bank_sync_apply_bills(uuid, uuid, date, jsonb) TO service_role;
