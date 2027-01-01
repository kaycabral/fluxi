-- Rename once, for every transaction of the same party.
--
-- A party is identified only by a document, never by a name: the sync keeps
-- `party_key`, an HMAC (`FLUXI_HOLDER_KEY_SECRET`) of
--   * `m:` the merchant's CNPJ of a card purchase (Pluggy's enrichment: the
--     same CNPJ can stand for many shops of a payment facilitator, so a
--     merchant party also needs the same normalized bank description), or
--   * `p:` the full CPF/CNPJ of the other side of a transfer (Pix, TED,
--     boleto), as the institution reports it. A masked document gives none.
-- The document itself never leaves the sync module. Existing rows get their
-- key on the next sync, which re-upserts the whole covered window.
--
-- What the user chose for a party, remembered only when they say so ("usar nas
-- próximas"): `party_names` (the name) and `party_categories` (category and
-- budget group, per direction: what you pay someone and what they pay you are
-- different things). A new bank entry of the party is born with them (trigger
-- on the bank link), never an existing one: changing one entry later changes
-- only that entry. `rename_entries` renames several entries at once.

ALTER TABLE public.bank_transactions ADD COLUMN party_key text
  CONSTRAINT bank_transactions_party_key CHECK (party_key ~ '^[mp]:[0-9a-f]{64}$');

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

-- The bank's own description and the party: what "same party" compares, and
-- what a bank entry goes back to when its name is cleared. Appended columns.
CREATE OR REPLACE VIEW public.entry_bank_info
WITH (security_invoker = true) AS
SELECT DISTINCT ON (l.entry_id)
  l.entry_id,
  l.space_id,
  nullif(btrim(t.merchant_name), '') AS merchant_name,
  nullif(btrim(t.counterparty_name), '') AS counterparty_name,
  t.description AS bank_description,
  t.party_key
FROM public.bank_entry_links l
LEFT JOIN public.bank_transactions t
  ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
WHERE l.entry_id IS NOT NULL
ORDER BY l.entry_id, nullif(btrim(t.merchant_name), '') IS NULL, t.amount_cents, t.id;

-- `description_key` ('' for a transfer party): `private.description_key` of the
-- bank description, which a merchant party (`m:`) also needs to match.
CREATE TABLE public.party_names (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  party_key text NOT NULL CHECK (party_key ~ '^[mp]:[0-9a-f]{64}$'),
  description_key text NOT NULL DEFAULT '' CHECK (char_length(description_key) <= 200),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT party_names_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE,
  CONSTRAINT party_names_key_shape CHECK ((party_key LIKE 'm:%') = (description_key <> '')),
  CONSTRAINT party_names_party_unique UNIQUE (space_id, party_key, description_key)
);

CREATE TABLE public.party_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  party_key text NOT NULL CHECK (party_key ~ '^[mp]:[0-9a-f]{64}$'),
  description_key text NOT NULL DEFAULT '' CHECK (char_length(description_key) <= 200),
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  category_id uuid,
  budget_group text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT party_categories_space_fk FOREIGN KEY (space_id, user_id)
    REFERENCES public.spaces (id, user_id) ON DELETE CASCADE,
  CONSTRAINT party_categories_category_fk FOREIGN KEY (category_id, space_id)
    REFERENCES public.categories (id, space_id) ON DELETE CASCADE,
  CONSTRAINT party_categories_budget_group_fk FOREIGN KEY (budget_group, space_id)
    REFERENCES public.budget_groups (key, space_id) ON DELETE CASCADE,
  CONSTRAINT party_categories_key_shape CHECK ((party_key LIKE 'm:%') = (description_key <> '')),
  CONSTRAINT party_categories_something CHECK (category_id IS NOT NULL OR budget_group IS NOT NULL),
  CONSTRAINT party_categories_income_no_group CHECK (kind = 'expense' OR budget_group IS NULL),
  CONSTRAINT party_categories_party_unique UNIQUE (space_id, party_key, description_key, kind)
);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['party_names', 'party_categories'] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t || '_updated_at', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
      'USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()))',
      t || '_owner', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END
$$;
GRANT INSERT (user_id, space_id, party_key, description_key, kind, category_id, budget_group)
  ON public.party_categories TO authenticated;
GRANT UPDATE (category_id, budget_group) ON public.party_categories TO authenticated;
GRANT INSERT (user_id, space_id, party_key, description_key, name)
  ON public.party_names TO authenticated;
GRANT UPDATE (name) ON public.party_names TO authenticated;

-- Renames the space's `p_entry_ids` (transfers never: they carry both sides).
-- With `p_party_key`, also remembers the name for that party's next entries.
CREATE FUNCTION public.rename_entries(
  p_space_id uuid,
  p_entry_ids uuid[],
  p_name text,
  p_party_key text DEFAULT NULL,
  p_description_key text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  ids uuid[] := ARRAY(SELECT DISTINCT unnest(p_entry_ids));
  v_name text := btrim(p_name);
  found_count int;
BEGIN
  IF v_name = '' OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'invalid_reference' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO found_count FROM public.entries
  WHERE space_id = p_space_id AND id = ANY (ids) AND kind <> 'transfer';
  IF found_count <> cardinality(ids) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.entries SET description = v_name
  WHERE space_id = p_space_id AND id = ANY (ids);
  IF p_party_key IS NOT NULL THEN
    INSERT INTO public.party_names (user_id, space_id, party_key, description_key, name)
    VALUES (auth.uid(), p_space_id, p_party_key, coalesce(p_description_key, ''), v_name)
    ON CONFLICT (space_id, party_key, description_key) DO UPDATE SET name = excluded.name;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.rename_entries(uuid, uuid[], text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rename_entries(uuid, uuid[], text, text, text) TO authenticated;

-- A bank entry linked to a transaction of a remembered party is born with what
-- the user chose for it: the name, unless the entry was already renamed (its
-- description is no longer the bank's), and the category/budget group of its
-- direction, unless it already has one. Runs as the linker (materialization or
-- the sync). The categorization rules run after it and only fill what is empty.
CREATE FUNCTION private.apply_party_choices()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_party text;
  v_key text;
  v_bank text;
BEGIN
  IF NEW.entry_id IS NULL OR NEW.bank_transaction_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT t.party_key, t.description INTO v_party, v_bank
  FROM public.bank_transactions t
  WHERE t.id = NEW.bank_transaction_id AND t.space_id = NEW.space_id;
  IF v_party IS NULL THEN
    RETURN NEW;
  END IF;
  v_key := CASE WHEN v_party LIKE 'm:%'
    THEN pg_catalog.left(private.description_key(v_bank), 200) ELSE '' END;

  UPDATE public.entries e SET description = n.name
  FROM public.party_names n
  WHERE n.space_id = NEW.space_id AND n.party_key = v_party AND n.description_key = v_key
    AND e.id = NEW.entry_id AND e.space_id = NEW.space_id
    AND e.kind <> 'transfer' AND e.description = v_bank;

  UPDATE public.entries e SET
    category_id = c.category_id,
    budget_group = CASE WHEN e.kind = 'expense' THEN c.budget_group END
  FROM public.party_categories c
  WHERE c.space_id = NEW.space_id AND c.party_key = v_party AND c.description_key = v_key
    AND c.kind = e.kind::text
    AND e.id = NEW.entry_id AND e.space_id = NEW.space_id
    AND e.category_id IS NULL AND e.budget_group IS NULL;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.apply_party_choices() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bank_entry_links_party_choices
  AFTER INSERT OR UPDATE OF entry_id, bank_transaction_id ON public.bank_entry_links
  FOR EACH ROW EXECUTE FUNCTION private.apply_party_choices();
