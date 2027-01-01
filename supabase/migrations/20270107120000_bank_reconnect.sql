-- A bank connected again comes as another connection, whose account and
-- transactions have other ids. The sync tells it is the same account and
-- carries on the one there was: its rows only get the new ids, so what the
-- user did to them (names, categories, what they deleted) stays.

-- The connection that took over this one, which is no longer read nor shown.
ALTER TABLE public.bank_feed_items ADD COLUMN replaced_by text;

-- Which account it is, whatever the connection: a keyed hash of its full
-- number and holder's document, neither of which is stored. No key = the bank
-- did not send both (a card has no number but its last digits).
CREATE TABLE private.bank_account_keys (
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  source text NOT NULL,
  external_id text NOT NULL,
  key text NOT NULL,
  PRIMARY KEY (user_id, source, external_id)
);
ALTER TABLE private.bank_account_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.bank_account_keys FROM PUBLIC, anon, authenticated, service_role;

-- `p_keys`: account id to key.
CREATE FUNCTION public.bank_sync_account_keys(p_user uuid, p_source text, p_keys jsonb)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.bank_account_keys AS k (user_id, source, external_id, key)
  SELECT p_user, p_source, e.key, e.value FROM jsonb_each_text(p_keys) e
  ON CONFLICT (user_id, source, external_id) DO UPDATE SET key = excluded.key
  WHERE k.key <> excluded.key;
$$;

-- A connection Pluggy told us about. False = one already replaced.
CREATE FUNCTION public.bank_sync_add_item(p_user uuid, p_item text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.bank_feed_items (user_id, item_id) VALUES (p_user, p_item)
  ON CONFLICT (user_id, item_id) DO NOTHING;
  SELECT NOT EXISTS (
    SELECT 1 FROM public.bank_feed_items
    WHERE user_id = p_user AND item_id = p_item AND replaced_by IS NOT NULL
  );
$$;

-- Every connection known, and whether another one took it over.
CREATE FUNCTION public.bank_sync_items(p_user uuid)
RETURNS TABLE (item_id text, replaced boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT i.item_id, i.replaced_by IS NOT NULL FROM public.bank_feed_items i
  WHERE i.user_id = p_user ORDER BY i.created_at, i.item_id;
$$;

-- Every account stored, of whichever connection. `alive` = its connection
-- still works, so the account is not to be taken over by another one.
CREATE FUNCTION public.bank_sync_stored_accounts(p_user uuid, p_source text)
RETURNS TABLE (
  external_id text, item_id text, space_id uuid, name text, type text, subtype text,
  number_hint text, holder_type text, holder_key text, account_key text, alive boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT f.external_id, f.item_id, f.space_id, f.name, f.type, f.subtype, f.number_hint, f.holder_type, f.holder_key, k.key,
    coalesce(i.item_status IN ('UPDATED', 'UPDATING')
      AND (i.consent_expires_at IS NULL OR i.consent_expires_at > now()), false)
  FROM public.bank_feed_accounts f
  LEFT JOIN public.bank_feed_items i ON i.user_id = f.user_id AND i.item_id = f.item_id
  LEFT JOIN private.bank_account_keys k
    ON k.user_id = f.user_id AND k.source = f.source AND k.external_id = f.external_id
  WHERE f.user_id = p_user AND f.source = p_source;
$$;

-- What tells the transactions of one stored account apart, as the bank sent them.
CREATE FUNCTION public.bank_sync_account_rows(p_user uuid, p_source text, p_account text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', t.external_id, 'date', t.date, 'description', t.description,
    'cents', CASE WHEN t.sign_flipped THEN -t.amount_cents ELSE t.amount_cents END
  ) ORDER BY t.date, t.external_id), '[]')
  FROM public.bank_transactions t
  JOIN public.bank_feed_accounts f ON f.id = t.feed_account_id
  WHERE f.user_id = p_user AND f.source = p_source AND f.external_id = p_account;
$$;

-- Account `p_from` goes on as `p_to` of connection `p_item`; `p_ids` maps the
-- ids of its transactions, old to new. A connection left with no account is
-- replaced by the new one, which takes its space unless one was chosen.
CREATE FUNCTION public.bank_sync_take_over(
  p_user uuid, p_source text, p_from text, p_to text, p_item text, p_ids jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_feed public.bank_feed_accounts;
BEGIN
  SELECT * INTO v_feed FROM public.bank_feed_accounts f
  WHERE f.user_id = p_user AND f.source = p_source AND f.external_id = p_from AND f.item_id <> p_item
  FOR UPDATE;
  -- Another run was faster.
  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.bank_transactions t SET external_id = m.value
  FROM jsonb_each_text(p_ids) m
  WHERE t.user_id = p_user AND t.feed_account_id = v_feed.id AND t.external_id = m.key;
  UPDATE public.bank_feed_accounts SET external_id = p_to, item_id = p_item, updated_at = now()
  WHERE id = v_feed.id;
  DELETE FROM private.bank_account_keys k
  WHERE k.user_id = p_user AND k.source = p_source AND k.external_id = p_from;
  -- What the old connection sent is of ids nobody asks for any more; its
  -- investments stay until the new one lists its own (bank_sync_replace_assets).
  DELETE FROM private.bank_raw_records r
  WHERE r.user_id = p_user AND r.source = p_source AND r.item_id = v_feed.item_id
    AND (r.kind = 'account' AND r.external_id = p_from
      OR r.kind IN ('transaction', 'bill') AND r.parent_id = p_from);

  UPDATE public.bank_feed_items SET space_id = v_feed.space_id, space_source = 'auto', updated_at = now()
  WHERE user_id = p_user AND item_id = p_item AND space_source IS NULL;
  UPDATE public.bank_feed_items i SET replaced_by = p_item, updated_at = now()
  WHERE i.user_id = p_user AND i.item_id = v_feed.item_id AND NOT EXISTS (
    SELECT 1 FROM public.bank_feed_accounts f WHERE f.user_id = p_user AND f.item_id = i.item_id
  );
END;
$$;

-- The investments of the connections `p_item` replaced go on under the new ids
-- (the goal the user tied to one stays), and the old copies go away.
CREATE FUNCTION public.bank_sync_replace_assets(p_user uuid, p_item text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  WITH listed AS (
    SELECT r.source, r.external_id, r.item_id = p_item AS is_new,
      row_number() OVER (
        PARTITION BY r.source, r.item_id, k.name, k.kind, k.due
        ORDER BY r.payload ->> 'purchaseDate', r.payload ->> 'amountOriginal', r.external_id
      ) AS nth, k.name, k.kind, k.due
    FROM private.bank_raw_records r
    CROSS JOIN LATERAL (SELECT coalesce(r.payload ->> 'name', '') AS name,
      coalesce(r.payload ->> 'subtype', r.payload ->> 'type', '') AS kind,
      coalesce(left(r.payload ->> 'dueDate', 10), '') AS due) k
    WHERE r.user_id = p_user AND r.kind = 'investment' AND (r.item_id = p_item OR r.item_id IN (
      SELECT i.item_id FROM public.bank_feed_items i WHERE i.user_id = p_user AND i.replaced_by = p_item
    ))
  )
  UPDATE public.bank_investments b SET external_id = n.external_id
  FROM listed o JOIN listed n USING (source, name, kind, due, nth)
  WHERE NOT o.is_new AND n.is_new
    AND b.user_id = p_user AND b.source = o.source AND b.external_id = o.external_id
    AND NOT EXISTS (SELECT 1 FROM public.bank_investments x
      WHERE x.space_id = b.space_id AND x.source = b.source AND x.external_id = n.external_id);

  DELETE FROM private.bank_raw_records r USING public.bank_feed_items i
  WHERE i.user_id = p_user AND i.replaced_by = p_item AND r.user_id = p_user AND r.item_id = i.item_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bank_sync_account_keys(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_add_item(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_items(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_stored_accounts(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_account_rows(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_take_over(uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_replace_assets(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_account_keys(uuid, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_add_item(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_items(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_stored_accounts(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_account_rows(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_take_over(uuid, text, text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_replace_assets(uuid, text) TO service_role;
