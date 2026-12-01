-- Contract of 20261202120000_bank_sync_rpc: the `pluggy-sync` Edge Function
-- now reaches the database only through the `bank_sync_*` functions with the
-- runtime's secret key (ADR 0001, item 8), so the direct-connection role
-- `fluxi_sync` (0014), its permissive `*_sync` policies and its grants go
-- away. Nothing else used them. The function secret `FLUXI_SYNC_DB_URL` is
-- unset out-of-band (docs/production.md).

DROP POLICY IF EXISTS bank_feed_accounts_sync ON public.bank_feed_accounts;
DROP POLICY IF EXISTS bank_transactions_sync ON public.bank_transactions;
DROP POLICY IF EXISTS bank_feed_items_sync ON public.bank_feed_items;

-- Any other policy still naming the role (none expected).
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE 'fluxi_sync' = ANY (roles)
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
END
$$;

-- Roles are cluster-wide, privileges are per database: DROP OWNED clears this
-- database (production has only this one). A local `fluxi_test` database of
-- the old Postgres suite still holds grants to the role; drop it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fluxi_sync') THEN
    EXECUTE 'GRANT fluxi_sync TO postgres';
    EXECUTE 'DROP OWNED BY fluxi_sync';
    BEGIN
      EXECUTE 'DROP ROLE fluxi_sync';
    EXCEPTION WHEN dependent_objects_still_exist THEN
      RAISE EXCEPTION 'fluxi_sync still has privileges in another database: %', SQLERRM
        USING HINT = 'Local stack only: drop database fluxi_test (the old sync suite) and retry.';
    END;
  END IF;
END
$$;
