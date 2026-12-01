-- Account deletion (LGPD). The app role (`fluxi_app`, 0034) has no access to
-- `auth`, so deleting the auth user goes through this SECURITY DEFINER
-- function, owned by the migration owner, with a pinned search_path.
--
-- Every app table references `profiles` (ON DELETE CASCADE) and `profiles`
-- references `auth.users` (ON DELETE CASCADE), so one delete of the auth user
-- removes the profile, every space and every row of the user (ledger, bank
-- feed items/accounts/transactions, rules, undo snapshots, goals, settings).
-- The NO ACTION foreign keys between the user's own rows are checked at the
-- end of the statement, when all of them are gone.
--
-- The app connects through a pooled role, so there is no `auth.uid()` here:
-- the caller passes the user id, and the only caller (`deleteAccountAction`)
-- takes it from the verified session JWT, never from input. EXECUTE is
-- revoked from everyone and granted to `fluxi_app` only.
CREATE FUNCTION private.delete_account(p_user uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  deleted integer;
BEGIN
  IF p_user IS NULL THEN
    RAISE EXCEPTION 'delete_account: user id is required';
  END IF;
  DELETE FROM auth.users WHERE id = p_user;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted = 1;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION private.delete_account(uuid) FROM PUBLIC;--> statement-breakpoint
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION private.delete_account(uuid) FROM %I', r);
    END IF;
  END LOOP;
END
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.delete_account(uuid) TO fluxi_app;
