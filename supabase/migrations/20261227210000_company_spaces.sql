-- Each company in a space of its own, and every connection visible in its space.
--
-- Routing of a connection nobody decided yet, from its accounts' holders:
--   * every account held by a person → the personal space;
--   * a company → the active space (never the personal one) already holding the
--     same company, else a new space named after it (`p_suggested`);
--   * unknown holders → stays unassigned.
-- The user's own choice (`manual`) is still never touched.
-- `bank_feed_items.suggested_space_name` is no longer written: it only named
-- the space the user had to create by hand.
CREATE OR REPLACE FUNCTION private.route_bank_feed_item(
  p_user uuid, p_item text, p_holder_types text[], p_holder_keys text[], p_suggested text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_source text;
  v_current uuid;
  v_space uuid;
  v_types text[] := coalesce(p_holder_types, '{}'::text[]);
  v_company boolean;
  v_name text;
BEGIN
  IF p_user IS NULL OR p_item IS NULL THEN
    RAISE EXCEPTION 'route_bank_feed_item: missing argument';
  END IF;
  SELECT i.space_source, i.space_id INTO v_source, v_current
  FROM public.bank_feed_items i
  WHERE i.user_id = p_user AND i.item_id = p_item
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'route_bank_feed_item: unknown connection for this user';
  END IF;
  IF v_source IS NOT NULL THEN
    RETURN v_current;
  END IF;
  v_company := 'company' = ANY (v_types);
  IF pg_catalog.cardinality(v_types) > 0
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(v_types) h WHERE h IS DISTINCT FROM 'person') THEN
    SELECT s.id INTO v_space
    FROM public.spaces s
    WHERE s.user_id = p_user AND s.kind = 'personal' AND s.archived_at IS NULL;
  ELSIF v_company THEN
    SELECT s.id INTO v_space
    FROM public.spaces s
    JOIN public.bank_feed_items o ON o.user_id = p_user AND o.space_id = s.id AND o.item_id <> p_item
    JOIN public.bank_feed_accounts fa
      ON fa.user_id = p_user AND fa.space_id = s.id AND fa.item_id = o.item_id
    WHERE s.user_id = p_user AND s.archived_at IS NULL AND s.kind <> 'personal'
      AND fa.holder_key = ANY (coalesce(p_holder_keys, '{}'::text[]))
    GROUP BY s.id
    ORDER BY pg_catalog.count(*) DESC, s.id
    LIMIT 1;
    v_name := coalesce(
      NULLIF(pg_catalog.btrim(pg_catalog.left(pg_catalog.btrim(p_suggested), 40)), ''), 'Empresa');
    -- Another connection of the company may have opened its space before any
    -- account was stored (no key to match yet): the same name, holding no
    -- other company, is that space.
    IF v_space IS NULL THEN
      SELECT s.id INTO v_space
      FROM public.spaces s
      WHERE s.user_id = p_user AND s.archived_at IS NULL AND s.kind <> 'personal'
        AND pg_catalog.lower(s.name) = pg_catalog.lower(v_name)
        AND NOT EXISTS (
          SELECT 1 FROM public.bank_feed_accounts fa
          WHERE fa.user_id = p_user AND fa.space_id = s.id AND fa.holder_key IS NOT NULL
            AND fa.holder_key <> ALL (coalesce(p_holder_keys, '{}'::text[]))
        )
      ORDER BY s.sort, s.id
      LIMIT 1;
    END IF;
    IF v_space IS NULL THEN
      INSERT INTO public.spaces (user_id, name, kind, icon, sort)
      SELECT p_user, v_name, 'business', 'building-2', coalesce(pg_catalog.max(s.sort) + 1, 1)
      FROM public.spaces s WHERE s.user_id = p_user
      RETURNING id INTO v_space;
      PERFORM public.seed_space_defaults(v_space);
    END IF;
  END IF;
  IF v_space IS NOT NULL THEN
    UPDATE public.bank_feed_items i
    SET space_id = v_space, space_source = 'auto', suggested_space_name = NULL, updated_at = now()
    WHERE i.user_id = p_user AND i.item_id = p_item;
    RETURN v_space;
  END IF;
  RETURN NULL;
END;
$$;

-- Same as before, plus the connection where nothing moved yet (`v_only`).
CREATE OR REPLACE FUNCTION private.auto_link_bank_feed(p_user uuid, p_space uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_linked integer := 0;
  v_institution text;
  v_aliases text[];
  v_type public.account_type;
  v_account uuid;
  v_bank uuid;
  v_count integer;
  v_only uuid;
  i record;
  f record;
BEGIN
  FOR i IN
    SELECT fa.item_id,
      pg_catalog.array_agg(fa.name ORDER BY fa.type, fa.name, fa.id) AS names,
      pg_catalog.array_agg(fa.holder_type ORDER BY fa.type, fa.name, fa.id) AS holders
    FROM public.bank_feed_accounts fa
    WHERE fa.user_id = p_user AND fa.space_id = p_space
    GROUP BY fa.item_id
    ORDER BY fa.item_id
  LOOP
    v_institution := private.feed_holder_institution(i.names, i.holders);
    v_aliases := private.feed_institution_aliases(v_institution);
    -- Nothing moved in the whole connection and nobody decided on it yet: its
    -- main account is linked anyway, so every connection shows in its space.
    v_only := NULL;
    IF NOT EXISTS (
      SELECT 1 FROM public.bank_feed_accounts fa
      WHERE fa.user_id = p_user AND fa.space_id = p_space AND fa.item_id = i.item_id
        AND (fa.mapping_source IS NOT NULL OR fa.account_id IS NOT NULL OR fa.balance_cents <> 0
          OR EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.feed_account_id = fa.id))
    ) THEN
      SELECT fa.id INTO v_only
      FROM public.bank_feed_accounts fa
      WHERE fa.user_id = p_user AND fa.space_id = p_space AND fa.item_id = i.item_id
      ORDER BY fa.type, fa.subtype <> 'CHECKING_ACCOUNT', fa.name, fa.id
      LIMIT 1;
    END IF;
    FOR f IN
      SELECT fa.id, fa.name, fa.type, fa.subtype
      FROM public.bank_feed_accounts fa
      WHERE fa.user_id = p_user AND fa.space_id = p_space AND fa.item_id = i.item_id
        AND fa.mapping_source IS NULL AND fa.account_id IS NULL
        AND (fa.id = v_only OR fa.balance_cents <> 0 OR EXISTS (
          SELECT 1 FROM public.bank_transactions t
          WHERE t.feed_account_id = fa.id AND t.user_id = p_user AND t.space_id = p_space
        ))
      ORDER BY fa.type, fa.name, fa.id
      FOR UPDATE
    LOOP
      v_type := CASE WHEN f.type = 'CREDIT' THEN 'credit' ELSE 'checking' END::public.account_type;
      v_bank := NULL;
      SELECT pg_catalog.count(*), pg_catalog.min(a.id::text)::uuid INTO v_count, v_account
      FROM public.accounts a
      JOIN public.banks b ON b.id = a.bank_id AND b.space_id = a.space_id
      WHERE a.user_id = p_user AND a.space_id = p_space AND a.archived_at IS NULL
        AND b.user_id = p_user AND b.space_id = p_space
        AND a.type = v_type
        AND private.feed_normalize(pg_catalog.btrim(b.name)) = ANY (v_aliases)
        AND NOT EXISTS (
          SELECT 1 FROM public.bank_feed_accounts o
          WHERE o.account_id = a.id AND o.space_id = p_space AND o.id <> f.id
        );
      IF v_count <> 1 THEN
        SELECT b.id INTO v_bank
        FROM public.banks b
        WHERE b.user_id = p_user AND b.space_id = p_space AND b.archived_at IS NULL
          AND private.feed_normalize(pg_catalog.btrim(b.name)) = ANY (v_aliases)
        ORDER BY b.sort, b.created_at, b.id
        LIMIT 1;
        IF v_bank IS NULL THEN
          INSERT INTO public.banks (user_id, space_id, name, sort)
          SELECT p_user, p_space, pg_catalog.left(v_institution, 80),
            coalesce(pg_catalog.max(b.sort), -1) + 1
          FROM public.banks b WHERE b.user_id = p_user AND b.space_id = p_space
          RETURNING id INTO v_bank;
        END IF;
        INSERT INTO public.accounts (user_id, space_id, bank_id, name, type, opening_balance_cents)
        VALUES (p_user, p_space, v_bank,
          pg_catalog.left(private.feed_account_short_label(v_institution, f.name, f.type, f.subtype), 80),
          v_type, 0)
        RETURNING id INTO v_account;
      END IF;
      UPDATE public.bank_feed_accounts fa
      SET account_id = v_account, mapping_source = 'auto', updated_at = now()
      WHERE fa.id = f.id AND fa.user_id = p_user AND fa.space_id = p_space;
      v_linked := v_linked + 1;
    END LOOP;
  END LOOP;
  RETURN v_linked;
END;
$$;
