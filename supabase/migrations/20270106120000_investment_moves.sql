-- What went into and came out of each investment, and the transaction of the
-- account each one is: the bank redeems several on one day as a single credit,
-- already without the tax, so neither the name nor the amount tells.
CREATE TABLE public.bank_investment_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  investment_id uuid NOT NULL REFERENCES public.bank_investments (id) ON DELETE CASCADE,
  on_date date NOT NULL,
  redeemed boolean NOT NULL,
  -- Before and after the tax, positive.
  gross_cents bigint NOT NULL,
  net_cents bigint NOT NULL,
  -- By id alone: a connection that changes space takes its transactions along,
  -- and the next refresh rebuilds the moves there.
  bank_transaction_id uuid REFERENCES public.bank_transactions (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_investment_moves_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE
);
CREATE INDEX bank_investment_moves_user_id_idx ON public.bank_investment_moves (user_id);
CREATE INDEX bank_investment_moves_space_id_idx ON public.bank_investment_moves (space_id);
CREATE INDEX bank_investment_moves_investment_id_idx ON public.bank_investment_moves (investment_id);
CREATE INDEX bank_investment_moves_transaction_idx ON public.bank_investment_moves (bank_transaction_id);
ALTER TABLE public.bank_investment_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_investment_moves FORCE ROW LEVEL SECURITY;
CREATE POLICY bank_investment_moves_owner ON public.bank_investment_moves FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.bank_investment_moves FROM anon, authenticated;
GRANT SELECT ON public.bank_investment_moves TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bank_investment_moves TO service_role;

-- Rebuilt whole from the raw records, after the investments themselves.
CREATE FUNCTION private.refresh_investment_moves(p_user uuid, p_space uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.bank_investment_moves WHERE user_id = p_user AND space_id = p_space;

  WITH moves AS (
    SELECT b.id AS investment_id, r.item_id, r.external_id,
      left(coalesce(r.payload ->> 'tradeDate', r.payload ->> 'date'), 10)::date AS on_date,
      r.payload ->> 'type' = 'SELL' AS redeemed,
      round(abs((r.payload ->> 'amount')::numeric) * 100)::bigint AS gross,
      round(abs(coalesce((r.payload ->> 'netAmount')::numeric, (r.payload ->> 'amount')::numeric)) * 100)::bigint AS net
    FROM public.bank_investments b
    JOIN private.bank_raw_records r ON r.user_id = p_user AND r.source = b.source
      AND r.kind = 'investment_transaction' AND r.parent_id = b.external_id
    WHERE b.user_id = p_user AND b.space_id = p_space AND r.payload ->> 'type' IN ('BUY', 'SELL')
      AND r.payload ->> 'amount' IS NOT NULL
      AND coalesce(r.payload ->> 'tradeDate', r.payload ->> 'date') IS NOT NULL
  ),
  summed AS (
    SELECT m.*, sum(m.net) OVER (PARTITION BY m.item_id, m.on_date, m.redeemed) AS day_net FROM moves m
  ),
  -- On the account it is the move itself or all of the day's, up to three days
  -- later, and always something the bank calls an investment.
  candidates AS (
    SELECT s.external_id, t.id,
      rank() OVER (PARTITION BY s.external_id ORDER BY t.date, abs(t.amount_cents) <> s.net) AS place
    FROM summed s
    JOIN public.bank_feed_accounts f ON f.user_id = p_user AND f.space_id = p_space
      AND f.item_id = s.item_id AND f.type = 'BANK'
    JOIN public.bank_transactions t ON t.feed_account_id = f.id
      AND t.date BETWEEN s.on_date AND s.on_date + 3
      AND (t.amount_cents > 0) = s.redeemed AND abs(t.amount_cents) IN (s.net, s.day_net)
      AND (t.category IN ('Investments', 'Automatic investment', 'Fixed income', 'Mutual funds', 'Variable income')
        OR t.description ~* '(aplica|resgat|invest|cdb)')
  ),
  -- Two that fit as well as each other: there is no telling which.
  found AS (
    SELECT external_id, (array_agg(id))[1] AS transaction_id FROM candidates
    WHERE place = 1 GROUP BY external_id HAVING count(*) = 1
  )
  INSERT INTO public.bank_investment_moves
    (user_id, space_id, investment_id, on_date, redeemed, gross_cents, net_cents, bank_transaction_id)
  SELECT p_user, p_space, s.investment_id, s.on_date, s.redeemed, s.gross, s.net, f.transaction_id
  FROM summed s LEFT JOIN found f ON f.external_id = s.external_id;
$$;
REVOKE ALL ON FUNCTION private.refresh_investment_moves(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bank_sync_refresh_assets(p_user uuid, p_space uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.refresh_bank_assets(p_user, p_space);
  SELECT private.refresh_investment_moves(p_user, p_space);
$$;

-- What is already there.
DO $$
DECLARE
  s record;
BEGIN
  FOR s IN SELECT DISTINCT user_id, space_id FROM public.bank_investments LOOP
    PERFORM private.refresh_investment_moves(s.user_id, s.space_id);
  END LOOP;
END
$$;
