-- "Juntar" is one thing only: what the user kept by hand comes into the account
-- their bank feeds (`p_into_id`, connected and active). The account that goes
-- (`p_from_id`) is any one without a feed, archived or not: which one matches is
-- the user's choice, neither bank nor kind is checked. Its opening balance goes
-- with it, the bank says the other's.
-- Refusals: `not_found`, `invalid_reference` (same account, or the one that
-- stays is archived or has no feed), `account_connected` (the one that goes has).
CREATE OR REPLACE FUNCTION public.merge_accounts(p_space_id uuid, p_from_id uuid, p_into_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_from public.accounts;
  v_into public.accounts;
BEGIN
  -- Not while the sync materializes the space (same lock).
  PERFORM pg_advisory_xact_lock(hashtextextended('materialize_bank_feed:' || p_space_id::text, 0));
  PERFORM 1 FROM public.accounts
  WHERE space_id = p_space_id AND id IN (p_from_id, p_into_id) ORDER BY id FOR UPDATE;
  SELECT * INTO v_from FROM public.accounts WHERE space_id = p_space_id AND id = p_from_id;
  SELECT * INTO v_into FROM public.accounts WHERE space_id = p_space_id AND id = p_into_id;
  IF v_from.id IS NULL OR v_into.id IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_from.id = v_into.id OR v_into.archived_at IS NOT NULL
    OR NOT EXISTS (SELECT 1 FROM public.bank_feed_accounts WHERE space_id = p_space_id AND account_id = p_into_id)
  THEN
    RAISE EXCEPTION 'invalid_reference' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bank_feed_accounts WHERE space_id = p_space_id AND account_id = p_from_id) THEN
    RAISE EXCEPTION 'account_connected' USING ERRCODE = 'P0001';
  END IF;

  -- An undo would bring back entries of the account that is going.
  DELETE FROM public.undo_snapshots WHERE space_id = p_space_id;
  DELETE FROM public.entries
  WHERE space_id = p_space_id
    AND account_id IN (p_from_id, p_into_id) AND to_account_id IN (p_from_id, p_into_id);
  UPDATE public.entries SET
    account_id = CASE WHEN account_id = p_from_id THEN p_into_id ELSE account_id END,
    to_account_id = CASE WHEN to_account_id = p_from_id THEN p_into_id ELSE to_account_id END
  WHERE space_id = p_space_id AND p_from_id IN (account_id, to_account_id);
  UPDATE public.goals SET account_id = p_into_id WHERE space_id = p_space_id AND account_id = p_from_id;
  DELETE FROM public.accounts WHERE space_id = p_space_id AND id = p_from_id;
  DELETE FROM public.banks b
  WHERE b.space_id = p_space_id AND b.id = v_from.bank_id
    AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.bank_id = b.id);
END;
$$;
