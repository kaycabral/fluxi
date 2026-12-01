-- Data access moves to the Supabase Data API (docs/adr/0001-native-data-api.md).
--
-- Before: the app connected to Postgres as `fluxi_app` (migration 0034) with a
-- long-lived password, scoped every statement by the session user in code and
-- ran multi-row writes in Drizzle transactions. Now every query goes through
-- the Data API as `authenticated` (the session user, read from the verified
-- JWT by `auth.uid()`), RLS decides the rows, and the multi-statement writes
-- are SQL functions called with `rpc()` (SECURITY INVOKER: they run as the
-- caller, under the same RLS). The app holds no database credential and no
-- secret key.
--
-- Least privilege: Supabase's default grants (ALL to anon/authenticated) are
-- revoked and replaced by what the app uses; `anon` gets nothing but the
-- health probe. Ids, owners, spaces and timestamps are never updatable.
-- `FORCE ROW LEVEL SECURITY` (0034) stays on.
--
-- Expand only: `fluxi_app`, its policies, `private.delete_account(uuid)` and
-- the `drizzle` schema keep working for the deploy still running; a later
-- migration removes them once this release is live. The bank sync keeps its
-- own role (`fluxi_sync`, 0014/0018) and policies, untouched.

-- 1. Nothing new in `public` is reachable through the Data API without an
--    explicit grant (mirrors `auto_expose_new_tables = false` locally).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

REVOKE ALL ON
  public.accounts, public.bank_entry_links, public.bank_feed_accounts, public.bank_feed_items,
  public.bank_transactions, public.banks, public.budget_group_targets, public.budget_groups,
  public.budget_versions, public.categories, public.categorization_rules, public.entries,
  public.entry_overrides, public.entry_parts, public.goals, public.occurrence_payments,
  public.profiles, public.spaces, public.undo_snapshots, public.user_settings
FROM anon, authenticated;

-- service_role (secret key, BYPASSRLS) is never used by the app; local seeds
-- and E2E fixtures use it. Explicit because new tables are not auto-exposed.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.accounts, public.bank_entry_links, public.bank_feed_accounts, public.bank_feed_items,
  public.bank_transactions, public.banks, public.budget_group_targets, public.budget_groups,
  public.budget_versions, public.categories, public.categorization_rules, public.entries,
  public.entry_overrides, public.entry_parts, public.goals, public.occurrence_payments,
  public.profiles, public.spaces, public.undo_snapshots, public.user_settings
TO service_role;

-- 2. `updated_at` is the database's job, never the client's.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'bank_entry_links', 'bank_feed_accounts', 'bank_feed_items',
    'bank_transactions', 'banks', 'budget_groups', 'budget_versions', 'categories',
    'entries', 'entry_overrides', 'entry_parts', 'goals', 'profiles', 'spaces',
    'user_settings'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t || '_set_updated_at', t
    );
  END LOOP;
END
$$;

-- 3. Row access: a user reaches only their own rows. Every financial table
--    carries `user_id`, and its `(space_id, user_id)` foreign key to `spaces`
--    already guarantees the space is the same user's; rows pointing at other
--    rows do it through composite `(id, space_id)` keys. So `user_id =
--    auth.uid()` is the whole rule, on reads and on writes (USING + WITH
--    CHECK), for every table but `profiles` (keyed by `id`).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'bank_entry_links', 'bank_feed_accounts', 'bank_feed_items',
    'bank_transactions', 'banks', 'budget_group_targets', 'budget_groups',
    'budget_versions', 'categories', 'categorization_rules', 'entries',
    'entry_overrides', 'entry_parts', 'goals', 'occurrence_payments', 'spaces',
    'undo_snapshots', 'user_settings'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
      'USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()))',
      t || '_owner', t
    );
  END LOOP;
END
$$;

CREATE POLICY profiles_owner ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

-- 4. Column grants: what the app reads and writes. Inserts carry their own id
--    (idempotent creates) and the owner/space the policy checks; updates never
--    touch id, owner, space or timestamps.
GRANT SELECT (id, display_name, avatar_url) ON public.profiles TO authenticated;

GRANT SELECT ON public.spaces TO authenticated;
GRANT INSERT (id, user_id, name, kind, icon, sort) ON public.spaces TO authenticated;
GRANT UPDATE (name, icon, sort, archived_at) ON public.spaces TO authenticated;

GRANT SELECT, DELETE ON public.banks TO authenticated;
GRANT INSERT (id, user_id, space_id, name, sort) ON public.banks TO authenticated;
GRANT UPDATE (name, sort, archived_at) ON public.banks TO authenticated;

GRANT SELECT ON public.accounts TO authenticated;
GRANT INSERT (id, user_id, space_id, bank_id, name, type, opening_balance_cents)
  ON public.accounts TO authenticated;
GRANT UPDATE (name, type, opening_balance_cents, archived_at) ON public.accounts TO authenticated;

GRANT SELECT, DELETE ON public.budget_groups TO authenticated;
GRANT INSERT (user_id, space_id, key, name, color, goal, sort) ON public.budget_groups
  TO authenticated;
GRANT UPDATE (name, color, goal, sort, archived_at) ON public.budget_groups TO authenticated;

GRANT SELECT, DELETE ON public.budget_versions TO authenticated;
GRANT INSERT (id, user_id, space_id, starts_month) ON public.budget_versions TO authenticated;
GRANT UPDATE (starts_month) ON public.budget_versions TO authenticated;

GRANT SELECT, DELETE ON public.budget_group_targets TO authenticated;
GRANT INSERT (version_id, user_id, space_id, budget_group, target_bps)
  ON public.budget_group_targets TO authenticated;

GRANT SELECT ON public.categories TO authenticated;

-- The ledger tables are restored whole by an undo (`undo_last_action`: every
-- column of the recorded rows, timestamps included), hence table-level INSERT.
GRANT SELECT, INSERT, DELETE ON public.entries TO authenticated;
GRANT UPDATE (
  kind, description, amount_cents, account_id, to_account_id, category_id, budget_group, tags,
  start_month, day, recurrence, repeat_every, month_by, installments, end_month
) ON public.entries TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.entry_parts TO authenticated;
GRANT UPDATE (label, bps, day, next_month, sort) ON public.entry_parts TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.entry_overrides TO authenticated;
GRANT UPDATE (amount_cents, day, skipped, deleted) ON public.entry_overrides TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.occurrence_payments TO authenticated;
GRANT UPDATE (entry_id, part_id, paid_on) ON public.occurrence_payments TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.undo_snapshots TO authenticated;
GRANT UPDATE (
  token, entry_ids, entries, entry_parts, entry_overrides, occurrence_payments,
  bank_entry_links, created_at
) ON public.undo_snapshots TO authenticated;

GRANT SELECT, DELETE ON public.categorization_rules TO authenticated;
GRANT INSERT (
  user_id, space_id, pattern, merchant_key, min_cents, max_cents, category_id, budget_group
) ON public.categorization_rules TO authenticated;

GRANT SELECT, DELETE ON public.goals TO authenticated;
GRANT INSERT (
  user_id, space_id, name, kind, budget_group, target_cents, target_month, monthly_cents,
  initial_cents, withdrawal_bps, account_id, start_month, sort
) ON public.goals TO authenticated;
GRANT UPDATE (
  name, kind, budget_group, target_cents, target_month, monthly_cents, initial_cents,
  withdrawal_bps, account_id, sort
) ON public.goals TO authenticated;

-- Bank feed: written by the sync (`fluxi_sync`); the user routes connections,
-- maps feed accounts and, moving a connection, re-homes what it synced.
GRANT SELECT ON public.bank_feed_items TO authenticated;
GRANT UPDATE (space_id, space_source, suggested_space_name) ON public.bank_feed_items
  TO authenticated;

GRANT SELECT, DELETE ON public.bank_feed_accounts TO authenticated;
GRANT INSERT (
  user_id, space_id, source, external_id, item_id, institution, name, type, subtype,
  balance_cents, number_hint, card_status, holder_type, holder_key, account_id, mapping_source,
  synced_at
) ON public.bank_feed_accounts TO authenticated;
GRANT UPDATE (account_id, mapping_source) ON public.bank_feed_accounts TO authenticated;

GRANT SELECT ON public.bank_transactions TO authenticated;
GRANT UPDATE (feed_account_id, space_id) ON public.bank_transactions TO authenticated;

GRANT SELECT, DELETE ON public.bank_entry_links TO authenticated;
GRANT UPDATE (entry_id) ON public.bank_entry_links TO authenticated;

-- 5. Read models. `security_invoker`: the caller's grants and RLS apply.

-- What the bank adds to the ledger entries it materialized: one row per
-- linked entry (so "from the bank" = has a row) with the merchant Pluggy
-- identified for it (a transfer's outgoing side first; null when the bank gave
-- none). Extra information only: the description stays the bank's.
CREATE VIEW public.entry_bank_info
WITH (security_invoker = true) AS
SELECT DISTINCT ON (l.entry_id)
  l.entry_id,
  l.space_id,
  nullif(btrim(t.merchant_name), '') AS merchant_name
FROM public.bank_entry_links l
LEFT JOIN public.bank_transactions t
  ON t.id = l.bank_transaction_id AND t.space_id = l.space_id
WHERE l.entry_id IS NOT NULL
ORDER BY l.entry_id, nullif(btrim(t.merchant_name), '') IS NULL, t.amount_cents, t.id;

-- Per feed account: transactions stored, the latest one, and the ledger
-- entries materialized from them (what Conexões shows and an unmap deletes).
CREATE VIEW public.feed_account_stats
WITH (security_invoker = true) AS
SELECT
  fa.id AS feed_account_id,
  fa.user_id,
  (SELECT count(*)::int FROM public.bank_transactions t WHERE t.feed_account_id = fa.id)
    AS transaction_count,
  (SELECT max(t.date) FROM public.bank_transactions t WHERE t.feed_account_id = fa.id)
    AS last_movement,
  (
    SELECT count(DISTINCT l.entry_id)::int
    FROM public.bank_entry_links l
    JOIN public.bank_transactions t ON t.id = l.bank_transaction_id
    WHERE t.feed_account_id = fa.id
  ) AS entry_count
FROM public.bank_feed_accounts fa;

REVOKE ALL ON public.entry_bank_info, public.feed_account_stats FROM anon, authenticated;
GRANT SELECT ON public.entry_bank_info, public.feed_account_stats TO authenticated, service_role;

-- 6. Health probe for `/api/health`: proves the Data API reaches Postgres.
CREATE FUNCTION public.health_check()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$ SELECT true $$;

REVOKE EXECUTE ON FUNCTION public.health_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.health_check() TO anon, authenticated;

-- 7. Bridges to the existing definer functions. They take a user id, so they
--    stay out of the API roles' reach; these wrappers pass only the verified
--    JWT's user and refuse a space that is not theirs. Owned by the migration
--    owner, `search_path` pinned.

-- The session user's personal space (the auth trigger creates it; this only
-- heals a gap). Public: the app calls it when resolving the scope.
CREATE FUNCTION public.ensure_own_personal_space()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  viewer uuid := auth.uid();
BEGIN
  IF viewer IS NULL THEN
    RAISE EXCEPTION 'ensure_own_personal_space: no signed-in viewer' USING ERRCODE = '42501';
  END IF;
  RETURN public.ensure_personal_space(viewer);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ensure_own_personal_space() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_own_personal_space() TO authenticated;

-- Account erasure (LGPD): the session user deletes their own auth user; every
-- row cascades from `auth.users` → `profiles` → the rest (see 0035). The
-- identity comes from the verified JWT, never from an argument.
CREATE FUNCTION public.delete_own_account()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  viewer uuid := auth.uid();
BEGIN
  IF viewer IS NULL THEN
    RAISE EXCEPTION 'delete_own_account: no signed-in viewer' USING ERRCODE = '42501';
  END IF;
  DELETE FROM auth.users WHERE id = viewer;
  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_own_account() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

-- Helpers of the RPCs below (schema `private` is not exposed by the Data API).
GRANT USAGE ON SCHEMA private TO authenticated;

-- Seed a new space of the session user (`seed_space_defaults`, 0026).
CREATE FUNCTION private.seed_own_space(p_space_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.spaces WHERE id = p_space_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'seed_own_space: not a space of the viewer' USING ERRCODE = '42501';
  END IF;
  PERFORM public.seed_space_defaults(p_space_id);
END;
$$;

-- Materialize a space of the session user right away (`materialize_bank_feed`, 0021).
CREATE FUNCTION private.materialize_own_space(p_space_id uuid, p_today date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  viewer uuid := auth.uid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.spaces WHERE id = p_space_id AND user_id = viewer) THEN
    RAISE EXCEPTION 'materialize_own_space: not a space of the viewer' USING ERRCODE = '42501';
  END IF;
  PERFORM private.materialize_bank_feed(viewer, p_space_id, p_today);
END;
$$;

-- The ledger entries materialized from a feed account's transactions, with
-- their links (a transfer's other link too, so its transaction is
-- materialized again on its own). Invoker: RLS keeps it to the caller's rows.
CREATE FUNCTION private.unmaterialize_feed_account(p_feed_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  ids uuid[];
BEGIN
  WITH removed AS (
    DELETE FROM public.bank_entry_links l
    USING public.bank_transactions t
    WHERE t.id = l.bank_transaction_id AND t.feed_account_id = p_feed_account_id
    RETURNING l.entry_id
  )
  SELECT coalesce(array_agg(entry_id) FILTER (WHERE entry_id IS NOT NULL), '{}') INTO ids
  FROM removed;
  IF cardinality(ids) = 0 THEN
    RETURN;
  END IF;
  DELETE FROM public.bank_entry_links WHERE entry_id = ANY (ids);
  DELETE FROM public.entries WHERE id = ANY (ids);
END;
$$;

REVOKE EXECUTE ON FUNCTION
  private.seed_own_space(uuid),
  private.materialize_own_space(uuid, date),
  private.unmaterialize_feed_account(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  private.seed_own_space(uuid),
  private.materialize_own_space(uuid, date),
  private.unmaterialize_feed_account(uuid)
TO authenticated;

-- 8. RPCs: the multi-statement writes, each one transaction. SECURITY INVOKER
--    (RLS and the grants above apply), `search_path` pinned. A refusal the UI
--    explains raises SQLSTATE P0001 with the reason as the message
--    (`not_found`, `stale`, …); the app maps it back.

-- The ledger writes ("lançamentos"): the app computes the change from the
-- rows it read (`core/scoped-edit.ts`, `core/payments.ts`) and this applies it
-- atomically, in the order the foreign keys need:
--   expect            [{id, updated_at}]  the entries the change was computed
--                     from, locked; any of them changed or gone → `stale`
--   undo              {capture: [ids], add: [ids]}  record `capture` as it is
--                     now as the space's last undoable action (`add` = entries
--                     the change creates, which the undo only removes); the
--                     new token is returned
--   delete_entries    [ids]
--   insert_entries    [entry rows]
--   update_entries    [entry rows]
--   replace_parts     [{entry_id, parts: [part rows]}]  parts keep their ids
--                     where they persist (upsert), so their payments survive
--   replace_overrides [{entry_id, overrides: [override rows]}]
--   skip_occurrences  [{entry_id, month}]  "Só este mês" deletes
--   delete_overrides_from [{entry_id, month}]
--   delete_payments   [ids]
--   move_payments     [{id, entry_id, part_id}]
--   upsert_payments   [{entry_id, month, part_id, paid_on}]
-- Expired undo records of the caller are swept on every recorded action.
CREATE FUNCTION public.apply_entry_changes(p_space_id uuid, p_changes jsonb)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_viewer uuid := auth.uid();
  v_token uuid;
  v_expected int;
  v_locked int;
  v_capture uuid[];
  v_added uuid[];
  v_item jsonb;
BEGIN
  IF v_viewer IS NULL THEN
    RAISE EXCEPTION 'apply_entry_changes: no signed-in viewer' USING ERRCODE = '42501';
  END IF;

  v_expected := jsonb_array_length(coalesce(p_changes -> 'expect', '[]'));
  IF v_expected > 0 THEN
    SELECT count(*) INTO v_locked FROM (
      SELECT e.id
      FROM public.entries e
      JOIN jsonb_to_recordset(p_changes -> 'expect') AS x(id uuid, updated_at timestamptz)
        ON x.id = e.id AND x.updated_at = e.updated_at
      WHERE e.space_id = p_space_id
      FOR UPDATE OF e
    ) AS l;
    IF v_locked <> v_expected THEN
      RAISE EXCEPTION 'stale' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_changes ? 'undo' AND jsonb_typeof(p_changes -> 'undo') = 'object' THEN
    v_capture := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_changes -> 'undo' -> 'capture', '[]'))::uuid);
    v_added := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_changes -> 'undo' -> 'add', '[]'))::uuid);
    v_token := gen_random_uuid();
    DELETE FROM public.undo_snapshots WHERE created_at < now() - interval '2 minutes';
    INSERT INTO public.undo_snapshots AS u
      (user_id, space_id, token, entry_ids, entries, entry_parts, entry_overrides,
       occurrence_payments, bank_entry_links)
    VALUES (
      v_viewer, p_space_id, v_token,
      ARRAY(SELECT DISTINCT unnest(v_capture || v_added)),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.entries t
        WHERE t.space_id = p_space_id AND t.id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.entry_parts t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.entry_overrides t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.occurrence_payments t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]'),
      coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.bank_entry_links t
        WHERE t.space_id = p_space_id AND t.entry_id = ANY (v_capture)), '[]')
    )
    ON CONFLICT (space_id) DO UPDATE SET
      token = excluded.token,
      entry_ids = excluded.entry_ids,
      entries = excluded.entries,
      entry_parts = excluded.entry_parts,
      entry_overrides = excluded.entry_overrides,
      occurrence_payments = excluded.occurrence_payments,
      bank_entry_links = excluded.bank_entry_links,
      created_at = now();
  END IF;

  DELETE FROM public.entries
  WHERE space_id = p_space_id
    AND id IN (SELECT jsonb_array_elements_text(coalesce(p_changes -> 'delete_entries', '[]'))::uuid);

  INSERT INTO public.entries
    (id, user_id, space_id, kind, description, amount_cents, account_id, to_account_id,
     category_id, budget_group, tags, start_month, day, recurrence, repeat_every, month_by,
     installments, end_month)
  SELECT r.id, v_viewer, p_space_id, r.kind, r.description, r.amount_cents, r.account_id,
    r.to_account_id, r.category_id, r.budget_group, coalesce(r.tags, '{}'), r.start_month, r.day,
    r.recurrence, coalesce(r.repeat_every, 1), coalesce(r.month_by, 'day'), r.installments,
    r.end_month
  FROM jsonb_populate_recordset(null::public.entries, coalesce(p_changes -> 'insert_entries', '[]')) r;

  UPDATE public.entries e SET
    kind = r.kind,
    description = r.description,
    amount_cents = r.amount_cents,
    account_id = r.account_id,
    to_account_id = r.to_account_id,
    category_id = r.category_id,
    budget_group = r.budget_group,
    tags = coalesce(r.tags, '{}'),
    start_month = r.start_month,
    day = r.day,
    recurrence = r.recurrence,
    repeat_every = coalesce(r.repeat_every, 1),
    month_by = coalesce(r.month_by, 'day'),
    installments = r.installments,
    end_month = r.end_month
  FROM jsonb_populate_recordset(null::public.entries, coalesce(p_changes -> 'update_entries', '[]')) r
  WHERE e.id = r.id AND e.space_id = p_space_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_changes -> 'replace_parts', '[]')) LOOP
    DELETE FROM public.entry_parts p
    WHERE p.space_id = p_space_id
      AND p.entry_id = (v_item ->> 'entry_id')::uuid
      AND p.id NOT IN (
        SELECT (x ->> 'id')::uuid FROM jsonb_array_elements(v_item -> 'parts') x
      );
    INSERT INTO public.entry_parts AS p
      (id, entry_id, user_id, space_id, label, bps, day, next_month, sort)
    SELECT r.id, (v_item ->> 'entry_id')::uuid, v_viewer, p_space_id, r.label, r.bps, r.day,
      coalesce(r.next_month, false), coalesce(r.sort, 0)
    FROM jsonb_populate_recordset(null::public.entry_parts, v_item -> 'parts') r
    ON CONFLICT (id) DO UPDATE SET
      label = excluded.label,
      bps = excluded.bps,
      day = excluded.day,
      next_month = excluded.next_month,
      sort = excluded.sort
    WHERE p.entry_id = excluded.entry_id AND p.space_id = p_space_id;
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_changes -> 'replace_overrides', '[]')) LOOP
    DELETE FROM public.entry_overrides
    WHERE space_id = p_space_id AND entry_id = (v_item ->> 'entry_id')::uuid;
    INSERT INTO public.entry_overrides
      (entry_id, user_id, space_id, month, amount_cents, day, skipped, deleted)
    SELECT r.entry_id, v_viewer, p_space_id, r.month, r.amount_cents, r.day,
      coalesce(r.skipped, false), coalesce(r.deleted, false)
    FROM jsonb_populate_recordset(null::public.entry_overrides, v_item -> 'overrides') r;
  END LOOP;

  INSERT INTO public.entry_overrides AS o (entry_id, user_id, space_id, month, skipped, deleted)
  SELECT r.entry_id, v_viewer, p_space_id, r.month, true, true
  FROM jsonb_to_recordset(coalesce(p_changes -> 'skip_occurrences', '[]')) AS r(entry_id uuid, month date)
  ON CONFLICT (entry_id, month) DO UPDATE SET skipped = true, deleted = true
  WHERE o.space_id = p_space_id;

  DELETE FROM public.entry_overrides o
  USING jsonb_to_recordset(coalesce(p_changes -> 'delete_overrides_from', '[]')) AS r(entry_id uuid, month date)
  WHERE o.space_id = p_space_id AND o.entry_id = r.entry_id AND o.month >= r.month;

  DELETE FROM public.occurrence_payments
  WHERE space_id = p_space_id
    AND id IN (SELECT jsonb_array_elements_text(coalesce(p_changes -> 'delete_payments', '[]'))::uuid);

  UPDATE public.occurrence_payments op SET entry_id = r.entry_id, part_id = r.part_id
  FROM jsonb_to_recordset(coalesce(p_changes -> 'move_payments', '[]')) AS r(id uuid, entry_id uuid, part_id uuid)
  WHERE op.id = r.id AND op.space_id = p_space_id;

  INSERT INTO public.occurrence_payments AS op (user_id, space_id, entry_id, month, part_id, paid_on)
  SELECT v_viewer, p_space_id, r.entry_id, r.month, r.part_id, r.paid_on
  FROM jsonb_to_recordset(coalesce(p_changes -> 'upsert_payments', '[]'))
    AS r(entry_id uuid, month date, part_id uuid, paid_on date)
  ON CONFLICT ON CONSTRAINT occurrence_payments_occurrence_unique
  DO UPDATE SET paid_on = excluded.paid_on
  WHERE op.space_id = p_space_id;

  RETURN v_token;
END;
$$;

-- "Desfazer": put back the entries the space's last action recorded, if
-- `p_token` is still it and within the 2-minute window. Deleting the entries
-- cascades their parts, overrides and payments (and nulls their bank links);
-- the recorded rows come back as they were, parents first, and the recorded
-- links are re-pointed at them. The record is consumed. False = expired.
CREATE FUNCTION public.undo_last_action(p_space_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  snap public.undo_snapshots;
BEGIN
  SELECT * INTO snap FROM public.undo_snapshots
  WHERE space_id = p_space_id AND token = p_token
    AND created_at >= now() - interval '2 minutes'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  DELETE FROM public.entries WHERE space_id = p_space_id AND id = ANY (snap.entry_ids);
  INSERT INTO public.entries
  SELECT * FROM jsonb_populate_recordset(null::public.entries, snap.entries)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  INSERT INTO public.entry_parts
  SELECT * FROM jsonb_populate_recordset(null::public.entry_parts, snap.entry_parts)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  INSERT INTO public.entry_overrides
  SELECT * FROM jsonb_populate_recordset(null::public.entry_overrides, snap.entry_overrides)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  INSERT INTO public.occurrence_payments
  SELECT * FROM jsonb_populate_recordset(null::public.occurrence_payments, snap.occurrence_payments)
  WHERE space_id = p_space_id AND user_id = snap.user_id;
  UPDATE public.bank_entry_links l SET entry_id = s.entry_id
  FROM jsonb_populate_recordset(null::public.bank_entry_links, snap.bank_entry_links) s
  WHERE l.id = s.id AND l.space_id = p_space_id AND s.space_id = p_space_id;
  DELETE FROM public.undo_snapshots WHERE space_id = p_space_id;
  RETURN true;
END;
$$;

-- "Categorize once, replicate": category and/or budget group on several
-- entries at once (transfers never get either, incomes never a budget group),
-- and optionally the rule the materialization applies to new bank entries
-- (`p_rule`: {merchant_key | pattern, min_cents, max_cents}, computed by the
-- app; category and budget group are the ones set here). `p_set_*` false =
-- keep the column. Refusals: `invalid_reference` (an archived or unknown
-- category/budget group), `not_found` (an entry that is not the space's).
CREATE FUNCTION public.categorize_entries(
  p_space_id uuid,
  p_entry_ids uuid[],
  p_set_category boolean,
  p_set_budget_group boolean,
  p_category_id uuid DEFAULT NULL,
  p_budget_group text DEFAULT NULL,
  p_rule jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  ids uuid[] := ARRAY(SELECT DISTINCT unnest(p_entry_ids));
  found_count int;
BEGIN
  IF p_set_category AND p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories
    WHERE id = p_category_id AND space_id = p_space_id AND archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'invalid_reference' USING ERRCODE = 'P0001';
  END IF;
  IF p_set_budget_group AND p_budget_group IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.budget_groups
    WHERE key = p_budget_group AND space_id = p_space_id AND archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'invalid_reference' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO found_count FROM public.entries
  WHERE space_id = p_space_id AND id = ANY (ids);
  IF found_count <> cardinality(ids) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_set_category THEN
    UPDATE public.entries SET category_id = p_category_id
    WHERE space_id = p_space_id AND id = ANY (ids) AND kind <> 'transfer';
  END IF;
  IF p_set_budget_group THEN
    UPDATE public.entries SET budget_group = p_budget_group
    WHERE space_id = p_space_id AND id = ANY (ids) AND kind = 'expense';
  END IF;
  IF p_rule IS NOT NULL AND jsonb_typeof(p_rule) = 'object' THEN
    INSERT INTO public.categorization_rules
      (user_id, space_id, merchant_key, pattern, min_cents, max_cents, category_id, budget_group)
    VALUES (
      auth.uid(), p_space_id, p_rule ->> 'merchant_key', p_rule ->> 'pattern',
      (p_rule ->> 'min_cents')::bigint, (p_rule ->> 'max_cents')::bigint,
      CASE WHEN p_set_category THEN p_category_id END,
      CASE WHEN p_set_budget_group THEN p_budget_group END
    );
  END IF;
END;
$$;

-- Remove a budget group: archived while entries or categories point at it
-- (keeps its history and targets), deleted with its targets otherwise.
-- Returns 'archived', 'deleted' or 'not_found'.
CREATE FUNCTION public.remove_budget_group(p_space_id uuid, p_key text)
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.budget_groups WHERE space_id = p_space_id AND key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entries WHERE space_id = p_space_id AND budget_group = p_key)
    OR EXISTS (
      SELECT 1 FROM public.categories WHERE space_id = p_space_id AND default_budget_group = p_key
    )
  THEN
    UPDATE public.budget_groups SET archived_at = coalesce(archived_at, now())
    WHERE space_id = p_space_id AND key = p_key;
    RETURN 'archived';
  END IF;
  DELETE FROM public.budget_groups WHERE space_id = p_space_id AND key = p_key;
  RETURN 'deleted';
END;
$$;

-- Create (`p_version_id` null) or edit a budget version: its start month and
-- the whole set of targets (`p_targets`: {budget_group: bps}; zero or missing
-- = 0%). Returns the version id. Refusals: `not_found`, `over_budget` (over
-- 100%); a second version starting in the same month raises the unique
-- violation (23505).
CREATE FUNCTION public.save_budget_version(
  p_space_id uuid,
  p_starts_month date,
  p_targets jsonb,
  p_version_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_version_id uuid := p_version_id;
BEGIN
  IF (SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(p_targets)) > 10000 THEN
    RAISE EXCEPTION 'over_budget' USING ERRCODE = 'P0001';
  END IF;
  IF v_version_id IS NULL THEN
    INSERT INTO public.budget_versions (user_id, space_id, starts_month)
    VALUES (auth.uid(), p_space_id, p_starts_month)
    RETURNING id INTO v_version_id;
  ELSE
    UPDATE public.budget_versions SET starts_month = p_starts_month
    WHERE space_id = p_space_id AND id = v_version_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    DELETE FROM public.budget_group_targets WHERE space_id = p_space_id AND version_id = v_version_id;
  END IF;
  INSERT INTO public.budget_group_targets (version_id, user_id, space_id, budget_group, target_bps)
  SELECT v_version_id, auth.uid(), p_space_id, t.key, t.value::int
  FROM jsonb_each_text(p_targets) t
  WHERE t.value::int > 0;
  RETURN v_version_id;
END;
$$;

-- Delete a budget version; the last one stays (the budget always has one).
-- Returns 'ok', 'not_found' or 'last_version'.
CREATE FUNCTION public.delete_budget_version(p_space_id uuid, p_version_id uuid)
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  ids uuid[];
BEGIN
  ids := ARRAY(
    SELECT id FROM public.budget_versions WHERE space_id = p_space_id ORDER BY id FOR UPDATE
  );
  IF NOT p_version_id = ANY (ids) THEN
    RETURN 'not_found';
  END IF;
  IF cardinality(ids) <= 1 THEN
    RETURN 'last_version';
  END IF;
  DELETE FROM public.budget_versions WHERE space_id = p_space_id AND id = p_version_id;
  RETURN 'ok';
END;
$$;

-- Create a (non-personal) space of the session user at the end of the list
-- and seed its defaults (budget groups, budget version, categories, settings)
-- in the same transaction. Idempotent on `p_id`: false on a replay.
CREATE FUNCTION public.create_space(p_id uuid, p_name text, p_icon text)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  viewer uuid := auth.uid();
BEGIN
  INSERT INTO public.spaces (id, user_id, name, kind, icon, sort)
  VALUES (
    p_id, viewer, p_name, 'business', p_icon,
    (SELECT coalesce(max(sort) + 1, 1) FROM public.spaces WHERE user_id = viewer)
  )
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM private.seed_own_space(p_id);
  RETURN true;
END;
$$;

-- Route one of the session user's bank connections to one of their active
-- spaces (or pause it with null) and, with a space, move what was synced
-- from it there and materialize the space right away. The transactions' FK is
-- `(feed_account_id, space_id)`, so each feed account is re-created in the
-- destination (or merged into its twin there, by external id, without
-- duplicating transactions) and the emptied source is deleted; its mapping
-- (`account_id`) is lost, since an account of the old space cannot be
-- referenced from the new one. Ledger entries never move: the ones
-- materialized from the moved transactions are deleted. False when the
-- connection or the space is not the user's (or the space is archived).
CREATE FUNCTION public.assign_feed_item(p_item_id text, p_today date, p_space_id uuid DEFAULT NULL)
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
         mapping_source, synced_at)
      VALUES
        (v_viewer, p_space_id, v_source.source, v_source.external_id, v_source.item_id,
         v_source.institution, v_source.name, v_source.type, v_source.subtype, v_source.balance_cents,
         v_source.number_hint, v_source.card_status, v_source.holder_type, v_source.holder_key, NULL,
         NULL, v_source.synced_at)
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

-- "Conta no Fluxi" of a feed account whose connection is routed to its
-- space. `p_target`:
--   {kind: 'none'}
--   {kind: 'account', account_id, allowed_types: [...]}  an active account of
--     the feed account's space, of a compatible type
--   {kind: 'create', account_id, account_name, account_type, bank_id,
--    bank_name}  a new account, in the existing bank `bank_id` or, with
--    `bank_name`, in a new bank with that id (names resolved by the app)
-- When the mapping changes, what the feed account materialized is deleted;
-- the choice is saved as the user's (`manual`, never auto-linked again) and
-- the space is materialized right away. Returns 'ok', 'not_found' or
-- 'invalid_account'.
CREATE FUNCTION public.map_feed_account(p_feed_account_id uuid, p_target jsonb, p_today date)
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_viewer uuid := auth.uid();
  v_feed public.bank_feed_accounts;
  v_account_id uuid;
  v_bank_id uuid;
BEGIN
  SELECT fa.* INTO v_feed
  FROM public.bank_feed_accounts fa
  JOIN public.bank_feed_items i
    ON i.user_id = fa.user_id AND i.item_id = fa.item_id AND i.space_id = fa.space_id
  WHERE fa.id = p_feed_account_id
  FOR UPDATE OF fa;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  CASE p_target ->> 'kind'
    WHEN 'none' THEN
      v_account_id := NULL;
    WHEN 'account' THEN
      SELECT a.id INTO v_account_id FROM public.accounts a
      WHERE a.id = (p_target ->> 'account_id')::uuid
        AND a.space_id = v_feed.space_id
        AND a.archived_at IS NULL
        AND a.type::text IN (SELECT jsonb_array_elements_text(p_target -> 'allowed_types'));
      IF v_account_id IS NULL THEN
        RETURN 'invalid_account';
      END IF;
    WHEN 'create' THEN
      v_bank_id := (p_target ->> 'bank_id')::uuid;
      IF p_target ->> 'bank_name' IS NOT NULL THEN
        INSERT INTO public.banks (id, user_id, space_id, name, sort)
        VALUES (
          v_bank_id, v_viewer, v_feed.space_id, p_target ->> 'bank_name',
          (SELECT coalesce(max(sort), -1) + 1 FROM public.banks WHERE space_id = v_feed.space_id)
        );
      END IF;
      INSERT INTO public.accounts (id, user_id, space_id, bank_id, name, type, opening_balance_cents)
      VALUES (
        (p_target ->> 'account_id')::uuid, v_viewer, v_feed.space_id, v_bank_id,
        p_target ->> 'account_name', (p_target ->> 'account_type')::public.account_type, 0
      )
      RETURNING id INTO v_account_id;
    ELSE
      RETURN 'invalid_account';
  END CASE;
  IF v_account_id IS DISTINCT FROM v_feed.account_id THEN
    PERFORM private.unmaterialize_feed_account(v_feed.id);
  END IF;
  UPDATE public.bank_feed_accounts SET account_id = v_account_id, mapping_source = 'manual'
  WHERE id = v_feed.id;
  PERFORM private.materialize_own_space(v_feed.space_id, p_today);
  RETURN 'ok';
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.apply_entry_changes(uuid, jsonb),
  public.undo_last_action(uuid, uuid),
  public.categorize_entries(uuid, uuid[], boolean, boolean, uuid, text, jsonb),
  public.remove_budget_group(uuid, text),
  public.save_budget_version(uuid, date, jsonb, uuid),
  public.delete_budget_version(uuid, uuid),
  public.create_space(uuid, text, text),
  public.assign_feed_item(text, date, uuid),
  public.map_feed_account(uuid, jsonb, date)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.apply_entry_changes(uuid, jsonb),
  public.undo_last_action(uuid, uuid),
  public.categorize_entries(uuid, uuid[], boolean, boolean, uuid, text, jsonb),
  public.remove_budget_group(uuid, text),
  public.save_budget_version(uuid, date, jsonb, uuid),
  public.delete_budget_version(uuid, uuid),
  public.create_space(uuid, text, text),
  public.assign_feed_item(text, date, uuid),
  public.map_feed_account(uuid, jsonb, date)
TO authenticated;
