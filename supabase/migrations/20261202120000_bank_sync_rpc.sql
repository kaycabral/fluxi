-- The bank sync moves to the Data API (docs/adr/0001-native-data-api.md).
--
-- Before: the `pluggy-sync` Edge Function connected to Postgres as
-- `fluxi_sync` (0014) through the pooler, with a role password kept in a
-- function secret (`FLUXI_SYNC_DB_URL`), and ran its statements with
-- postgres.js. Now it calls these four functions with `rpc()` using the
-- project's secret key, which the Edge runtime injects: no database password
-- exists anywhere.
--
-- They are the sync's whole write surface, each one atomic (a function call
-- is one transaction): record an item, route an undecided item, replace one
-- feed account's copy, materialize a space. SECURITY DEFINER with an empty
-- search_path, EXECUTE for `service_role` only: `anon` and `authenticated`
-- cannot call them (the Data API answers 404/permission denied).
--
-- Expand only: `fluxi_sync`, its grants and policies keep working for the
-- function version still deployed; a later migration drops them once this
-- release is live.

-- 1. Record an item (label = institution) with the health Pluggy reports,
--    whether or not it gets synced; returns its space and who chose it.
CREATE FUNCTION public.bank_sync_record_item(
  p_user uuid, p_item text, p_label text, p_status jsonb
)
RETURNS TABLE (space_id uuid, space_source text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.bank_feed_items AS i (
    user_id, item_id, label, item_status, execution_status, error_code, last_updated_at,
    next_sync_at, consent_expires_at, institution_health, checked_at
  )
  VALUES (
    p_user, p_item, p_label,
    p_status ->> 'item_status',
    p_status ->> 'execution_status',
    p_status ->> 'error_code',
    (p_status ->> 'last_updated_at')::timestamptz,
    (p_status ->> 'next_sync_at')::timestamptz,
    (p_status ->> 'consent_expires_at')::timestamptz,
    p_status ->> 'institution_health',
    now()
  )
  ON CONFLICT (user_id, item_id) DO UPDATE SET
    label = excluded.label,
    item_status = excluded.item_status,
    execution_status = excluded.execution_status,
    error_code = excluded.error_code,
    last_updated_at = excluded.last_updated_at,
    next_sync_at = excluded.next_sync_at,
    consent_expires_at = excluded.consent_expires_at,
    institution_health = excluded.institution_health,
    checked_at = excluded.checked_at,
    updated_at = now()
  RETURNING i.space_id, i.space_source;
$$;

-- 2. The space chosen for an undecided item, or null (`private.route_bank_feed_item`).
CREATE FUNCTION public.bank_sync_route_item(
  p_user uuid, p_item text, p_holder_types text[], p_holder_keys text[], p_suggested text
)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.route_bank_feed_item(p_user, p_item, p_holder_types, p_holder_keys, p_suggested);
$$;

-- 3. Replace, in one transaction, the stored copy of ONE external account
--    with what the source returned now: upsert of the account and of every
--    transaction by external id, then removal of the transactions the source
--    no longer returns, but only from `p_covered_from` on (Open Finance serves
--    a rolling 12-month window; older rows are history and are kept). The
--    user's mapping onto a fluxi account is never touched.
--    `p_account` / `p_transactions` carry the columns by name (snake_case).
CREATE FUNCTION public.bank_sync_feed_account(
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
    merchant_name, merchant_category, synced_at
  )
  SELECT p_user, p_space, v_feed, t.external_id, t.date, t.amount_cents, t.description,
    t.status, t.category, t.operation_type, t.installment_number, t.total_installments,
    t.bill_month, t.merchant_name, t.merchant_category, v_now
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

-- 4. Materialize a space's mapped feed into its ledger and anchor the mapped
--    accounts' balances (`private.materialize_bank_feed`).
CREATE FUNCTION public.bank_sync_materialize(p_user uuid, p_space uuid, p_today date)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.materialize_bank_feed(p_user, p_space, p_today);
$$;

REVOKE ALL ON FUNCTION
  public.bank_sync_record_item(uuid, text, text, jsonb),
  public.bank_sync_route_item(uuid, text, text[], text[], text),
  public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date),
  public.bank_sync_materialize(uuid, uuid, date)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.bank_sync_record_item(uuid, text, text, jsonb),
  public.bank_sync_route_item(uuid, text, text[], text[], text),
  public.bank_sync_feed_account(uuid, uuid, text, jsonb, jsonb, date),
  public.bank_sync_materialize(uuid, uuid, date)
TO service_role;
