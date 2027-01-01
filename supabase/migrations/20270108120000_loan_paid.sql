-- What was already paid of a loan: the sum of the payments the bank lists, so
-- the contract, what was paid and what is owed today can be compared. Null when
-- the bank lists none. Then what is already there is refreshed.
ALTER TABLE public.bank_loans ADD COLUMN paid_cents bigint;

CREATE OR REPLACE FUNCTION private.refresh_bank_assets(p_user uuid, p_space uuid)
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
    CASE WHEN btrim(coalesce(i.label, '')) <> '' AND i.label !~* 'pluggy' THEN btrim(i.label)
      ELSE private.feed_institution(ARRAY(SELECT f.name FROM public.bank_feed_accounts f
        WHERE f.user_id = p_user AND f.item_id = r.item_id ORDER BY f.created_at, f.id)) END, r.payload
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

  INSERT INTO public.bank_loans AS b (user_id, space_id, source, external_id, institution, name, contract_cents, paid_cents,
    remaining_cents, installment_cents, installments_total, installments_paid, installments_overdue, yearly_cost,
    payroll, started_on, ends_on, settled)
  SELECT p_user, p_space, c.source, c.external_id, c.institution,
    coalesce(nullif(btrim(c.payload ->> 'productName'), ''), 'Empréstimo'),
    round(coalesce((c.payload ->> 'contractAmount')::numeric, 0) * 100), p.paid, n.remaining,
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
  CROSS JOIN LATERAL (SELECT round(sum((v ->> 'paidAmount')::numeric) * 100) AS paid
    FROM jsonb_array_elements(CASE jsonb_typeof(c.payload -> 'payments' -> 'releases')
      WHEN 'array' THEN c.payload -> 'payments' -> 'releases' ELSE '[]' END) v) p
  WHERE c.kind = 'loan'
  ON CONFLICT (space_id, source, external_id) DO UPDATE SET
    institution = excluded.institution, name = excluded.name, contract_cents = excluded.contract_cents,
    paid_cents = excluded.paid_cents,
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

DO $$
DECLARE
  s record;
BEGIN
  FOR s IN SELECT DISTINCT user_id, space_id FROM public.bank_feed_items WHERE space_id IS NOT NULL LOOP
    PERFORM private.refresh_bank_assets(s.user_id, s.space_id);
  END LOOP;
END
$$;
