-- Manual sign correction of a bank feed transaction ("Inverter entrada/saída").
-- Workaround for an institution/aggregator that reports an outflow as an
-- inflow (BTG "devolução de Pix enviada" arrives as CREDIT through Pluggy).
-- `sign_flipped` survives every sync: the upsert below stores the source's
-- amount negated while it is set. Remove once the source is fixed (issue
-- linked in the PR).

ALTER TABLE public.bank_transactions
  ADD COLUMN sign_flipped boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.bank_sync_feed_account(
  p_user uuid, p_space uuid, p_source text, p_account jsonb, p_transactions jsonb,
  p_covered_from date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
    merchant_name, merchant_category, counterparty_name, party_key, synced_at
  )
  SELECT p_user, p_space, v_feed, t.external_id, t.date, t.amount_cents, t.description,
    t.status, t.category, t.operation_type, t.installment_number, t.total_installments,
    t.bill_month, t.merchant_name, t.merchant_category, t.counterparty_name, t.party_key, v_now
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
    counterparty_name = excluded.counterparty_name,
    party_key = excluded.party_key,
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

  RETURN jsonb_build_object('upserted', v_upserted, 'removed', v_removed);
END;
$$;

-- Flips the direction of a bank-owned single entry and of its feed
-- transaction (toggle: calling it again undoes it). Only the space owner.
CREATE FUNCTION public.flip_bank_entry_sign(p_entry_id uuid, p_today date)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_viewer uuid := auth.uid();
  v_entry public.entries;
  v_tx uuid;
  v_links integer;
BEGIN
  SELECT e.* INTO v_entry
  FROM public.entries e
  JOIN public.spaces s ON s.id = e.space_id AND s.user_id = v_viewer
  WHERE e.id = p_entry_id
  FOR UPDATE OF e;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_entry.kind = 'transfer' THEN
    RETURN 'transfer';
  END IF;

  SELECT count(*), (array_agg(l.bank_transaction_id))[1] INTO v_links, v_tx
  FROM public.bank_entry_links l
  WHERE l.entry_id = p_entry_id AND l.space_id = v_entry.space_id
    AND l.bank_transaction_id IS NOT NULL;
  IF v_links <> 1 THEN
    RETURN 'not_bank';
  END IF;

  UPDATE public.bank_transactions SET
    sign_flipped = NOT sign_flipped,
    amount_cents = -amount_cents,
    updated_at = now()
  WHERE id = v_tx AND space_id = v_entry.space_id;

  UPDATE public.entries SET
    kind = (CASE kind WHEN 'expense' THEN 'income' ELSE 'expense' END)::public.entry_kind,
    amount_cents = -amount_cents,
    budget_group = CASE WHEN kind = 'expense' THEN NULL ELSE budget_group END,
    updated_at = now()
  WHERE id = p_entry_id;

  PERFORM private.materialize_own_space(v_entry.space_id, p_today);
  RETURN 'ok';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.flip_bank_entry_sign(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.flip_bank_entry_sign(uuid, date) TO authenticated;
