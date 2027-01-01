-- Bank feed: keep the counterparty's name of a transfer (Pix, TED, boleto).
--
-- Pluggy reports who paid / who received a transfer in `paymentData.payer` /
-- `paymentData.receiver`. Until now the sync dropped the whole object, so a
-- Pix showed only the bank's generic text ("Pix enviado"). Only the NAME of
-- the other side is kept (outgoing → receiver, incoming → payer); documents,
-- account and branch numbers still never leave the sync module.
-- Additive: a nullable column, the sync RPC writing it, and the view the
-- ledger reads gaining it as its last column. Existing rows are filled by the
-- next sync, which re-upserts the whole covered window.

ALTER TABLE public.bank_transactions ADD COLUMN counterparty_name text;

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
    merchant_name, merchant_category, counterparty_name, synced_at
  )
  SELECT p_user, p_space, v_feed, t.external_id, t.date, t.amount_cents, t.description,
    t.status, t.category, t.operation_type, t.installment_number, t.total_installments,
    t.bill_month, t.merchant_name, t.merchant_category, t.counterparty_name, v_now
  FROM jsonb_populate_recordset(NULL::public.bank_transactions, p_transactions) t
  ON CONFLICT (user_id, feed_account_id, external_id) DO UPDATE SET
    date = excluded.date,
    amount_cents = excluded.amount_cents,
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

CREATE OR REPLACE VIEW public.entry_bank_info
WITH (security_invoker = true) AS
SELECT DISTINCT ON (l.entry_id)
  l.entry_id,
  l.space_id,
  nullif(btrim(t.merchant_name), '') AS merchant_name,
  nullif(btrim(t.counterparty_name), '') AS counterparty_name
FROM public.bank_entry_links l
LEFT JOIN public.bank_transactions t
  ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
WHERE l.entry_id IS NOT NULL
ORDER BY l.entry_id, nullif(btrim(t.merchant_name), '') IS NULL, t.amount_cents, t.id;
