-- Contract of 20261201120000_data_api: the app reads and writes through the
-- Data API only (ADR 0001), so the direct-connection runtime role `fluxi_app`
-- (0034), its permissive `*_app` policies, the id-taking erasure function
-- `private.delete_account(uuid)` (replaced by `public.delete_own_account()`)
-- and the Drizzle migration ledger go away.
--
-- `fluxi_sync` (0014) and everything the bank sync uses stay untouched: its
-- policies target `fluxi_sync` only, and `private` (schema) and
-- `private.materialize_bank_feed` keep its USAGE/EXECUTE grants; DROP OWNED
-- below only revokes what was granted to `fluxi_app`.

-- Every policy that names `fluxi_app` (the 0034 loop created `<table>_app`).
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE 'fluxi_app' = ANY (roles)
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
END
$$;

DROP FUNCTION IF EXISTS private.delete_account(uuid);

-- Roles are cluster-wide, privileges are per database: DROP OWNED clears this
-- database (production has only this one). Locally, a `fluxi_test` database
-- migrated before this contract still holds grants to the role; recreate it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fluxi_app') THEN
    EXECUTE 'GRANT fluxi_app TO postgres';
    EXECUTE 'DROP OWNED BY fluxi_app';
    BEGIN
      EXECUTE 'DROP ROLE fluxi_app';
    EXCEPTION WHEN dependent_objects_still_exist THEN
      RAISE EXCEPTION 'fluxi_app still has privileges in another database: %', SQLERRM
        USING HINT = 'Local stack only: drop database fluxi_test (the sync suite recreates it) and retry.';
    END;
  END IF;
END
$$;

DROP SCHEMA IF EXISTS drizzle CASCADE;
