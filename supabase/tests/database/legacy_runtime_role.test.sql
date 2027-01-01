-- Contract of the Data API migration (20261201180000_drop_legacy_runtime_role):
-- the direct-connection runtime role, its policies, the id-taking erasure
-- function and the Drizzle ledger are gone; so is the bank sync role
-- (20261202130000_drop_sync_role), replaced by the `bank_sync_*` functions.
BEGIN;
SELECT plan(7);

SELECT hasnt_role('fluxi_app', 'fluxi_app is gone');
SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE policyname LIKE '%\_app'),
  0,
  'no *_app policy is left'
);
SELECT hasnt_function('private', 'delete_account', ARRAY['uuid'], 'private.delete_account(uuid) is gone');
SELECT hasnt_schema('drizzle', 'the drizzle schema is gone');
SELECT has_function('public', 'delete_own_account', '{}'::name[], 'delete_own_account() replaces it');
SELECT hasnt_role('fluxi_sync', 'fluxi_sync is gone');
SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE policyname LIKE '%\_sync'),
  0,
  'no *_sync policy is left'
);

SELECT * FROM finish();
ROLLBACK;
