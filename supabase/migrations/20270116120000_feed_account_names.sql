-- "Conexões e contas": a bank account can be named without being used in Fluxi,
-- says its branch (two accounts of one bank may end with the same digits), and
-- an account with nothing in it can be deleted.

ALTER TABLE public.bank_feed_accounts
  -- The name the user gave it; the bank's own stays in `name`.
  ADD COLUMN nickname text
    CONSTRAINT bank_feed_accounts_nickname CHECK (nickname = btrim(nickname) AND length(nickname) BETWEEN 1 AND 60),
  ADD COLUMN agency text
    CONSTRAINT bank_feed_accounts_agency CHECK (agency ~ '^[0-9]{1,6}$');
GRANT INSERT (nickname, agency), UPDATE (nickname) ON public.bank_feed_accounts TO authenticated;

-- The branch of a bank account as the bank last sent it ("bank/branch/number");
-- null for a card or when it does not come.
CREATE FUNCTION private.feed_account_agency(p_user uuid, p_source text, p_external_id text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT substring(r.payload -> 'bankData' ->> 'transferNumber' FROM '^[^/]*/([0-9]{1,6})/[^/]+$')
  FROM private.bank_raw_records r
  WHERE r.user_id = p_user AND r.source = p_source AND r.kind = 'account' AND r.external_id = p_external_id
$$;
REVOKE ALL ON FUNCTION private.feed_account_agency(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- Every sync writes the account, and so reads the branch again.
CREATE FUNCTION private.set_feed_account_agency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.agency := coalesce(private.feed_account_agency(NEW.user_id, NEW.source, NEW.external_id), NEW.agency);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.set_feed_account_agency() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER set_feed_account_agency
  BEFORE INSERT OR UPDATE ON public.bank_feed_accounts
  FOR EACH ROW EXECUTE FUNCTION private.set_feed_account_agency();

-- The account made for a bank account (by the user or by the sync, in this same
-- transaction) takes the name the user had given it.
CREATE FUNCTION private.name_account_after_feed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.accounts SET name = NEW.nickname
  WHERE id = NEW.account_id AND user_id = NEW.user_id AND created_at = now();
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.name_account_after_feed() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER name_account_after_feed
  AFTER UPDATE OF account_id ON public.bank_feed_accounts
  FOR EACH ROW
  WHEN (NEW.nickname IS NOT NULL AND NEW.account_id IS NOT NULL AND OLD.account_id IS DISTINCT FROM NEW.account_id)
  EXECUTE FUNCTION private.name_account_after_feed();

UPDATE public.bank_feed_accounts f
SET agency = private.feed_account_agency(f.user_id, f.source, f.external_id)
WHERE f.type = 'BANK';

-- Deletes an account nothing uses, and its bank when left empty: one kept by
-- hand, once archived; or one a bank account without movement feeds ("Não usar
-- no Fluxi"), which goes back to feeding none, under the name it had here.
-- Refusals: `not_found` (or by hand and not archived) and `account_in_use`
-- (entries, a goal or money in the bank).
CREATE FUNCTION public.delete_unused_account(p_space_id uuid, p_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_account public.accounts;
  v_connected boolean;
BEGIN
  -- Not while the sync materializes the space (same lock).
  PERFORM pg_advisory_xact_lock(hashtextextended('materialize_bank_feed:' || p_space_id::text, 0));
  SELECT * INTO v_account FROM public.accounts
  WHERE space_id = p_space_id AND id = p_account_id
  FOR UPDATE;
  v_connected := EXISTS (
    SELECT 1 FROM public.bank_feed_accounts WHERE space_id = p_space_id AND account_id = p_account_id
  );
  IF v_account.id IS NULL OR (v_account.archived_at IS NULL AND NOT v_connected) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entries WHERE space_id = p_space_id AND p_account_id IN (account_id, to_account_id))
    OR EXISTS (SELECT 1 FROM public.goals WHERE space_id = p_space_id AND account_id = p_account_id)
    OR EXISTS (SELECT 1 FROM public.bank_feed_accounts
      WHERE space_id = p_space_id AND account_id = p_account_id AND balance_cents <> 0)
  THEN
    RAISE EXCEPTION 'account_in_use' USING ERRCODE = 'P0001';
  END IF;
  -- The user's choice: the sync does not link it again.
  UPDATE public.bank_feed_accounts
  SET account_id = NULL, mapping_source = 'manual',
    nickname = coalesce(nullif(btrim(left(btrim(v_account.name), 60)), ''), nickname)
  WHERE space_id = p_space_id AND account_id = p_account_id;
  -- An undo would bring back entries of the account that is going.
  DELETE FROM public.undo_snapshots WHERE space_id = p_space_id;
  DELETE FROM public.accounts WHERE space_id = p_space_id AND id = p_account_id;
  DELETE FROM public.banks b
  WHERE b.space_id = p_space_id AND b.id = v_account.bank_id
    AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.bank_id = b.id);
END;
$$;
REVOKE ALL ON FUNCTION public.delete_unused_account(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_unused_account(uuid, uuid) TO authenticated;

-- As before, and the name the user gave goes along.
CREATE OR REPLACE FUNCTION public.assign_feed_item(p_item_id text, p_today date, p_space_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_viewer uuid := auth.uid();
  v_source public.bank_feed_accounts;
  v_target_id uuid;
BEGIN
  IF p_space_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.spaces WHERE id = p_space_id AND archived_at IS NULL
  ) THEN
    RETURN false;
  END IF;
  -- The user's choice (pausing included) wins over the sync's routing forever.
  UPDATE public.bank_feed_items
  SET space_id = p_space_id, space_source = 'manual', suggested_space_name = NULL
  WHERE item_id = p_item_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF p_space_id IS NULL THEN
    RETURN true;
  END IF;
  FOR v_source IN
    SELECT * FROM public.bank_feed_accounts
    WHERE item_id = p_item_id AND space_id <> p_space_id
    ORDER BY id
    FOR UPDATE
  LOOP
    SELECT id INTO v_target_id FROM public.bank_feed_accounts
    WHERE space_id = p_space_id AND source = v_source.source AND external_id = v_source.external_id
    FOR UPDATE;
    PERFORM private.unmaterialize_feed_account(v_source.id);
    IF v_target_id IS NULL THEN
      INSERT INTO public.bank_feed_accounts
        (user_id, space_id, source, external_id, item_id, institution, name, type, subtype,
         balance_cents, number_hint, card_status, holder_type, holder_key, account_id,
         mapping_source, synced_at, nickname, agency)
      VALUES
        (v_viewer, p_space_id, v_source.source, v_source.external_id, v_source.item_id,
         v_source.institution, v_source.name, v_source.type, v_source.subtype, v_source.balance_cents,
         v_source.number_hint, v_source.card_status, v_source.holder_type, v_source.holder_key, NULL,
         NULL, v_source.synced_at, v_source.nickname, v_source.agency)
      RETURNING id INTO v_target_id;
    END IF;
    UPDATE public.bank_transactions t SET feed_account_id = v_target_id, space_id = p_space_id
    WHERE t.feed_account_id = v_source.id
      AND NOT EXISTS (
        SELECT 1 FROM public.bank_transactions kept
        WHERE kept.feed_account_id = v_target_id AND kept.external_id = t.external_id
      );
    DELETE FROM public.bank_feed_accounts WHERE id = v_source.id;
    v_target_id := NULL;
  END LOOP;
  PERFORM private.materialize_own_space(p_space_id, p_today);
  RETURN true;
END;
$$;
