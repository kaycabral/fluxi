-- When the bank sync runs (20261223120000_bank_refresh_runs), and that nothing
-- is left of the manual one (20261224100000_drop_bank_refresh_runs).
BEGIN;
SELECT plan(6);

SELECT is((SELECT schedule FROM cron.job WHERE jobname = 'pluggy-sync-hourly'), '0 0-2,4-23 * * *', 'hourly sync scheduled');
SELECT matches((SELECT command FROM cron.job WHERE jobname = 'pluggy-sync-weekly'), '"full": true', 'weekly full sync scheduled');
SELECT is((SELECT count(*)::int FROM cron.job WHERE jobname LIKE 'pluggy-sync-people-%' AND command LIKE '%private.pluggy_access%'), 2, 'one call per person with an access of their own');
SELECT is_empty($$SELECT 1 FROM cron.job WHERE jobname = 'pluggy-sync-daily'$$, 'the daily job is gone');
SELECT hasnt_function('public', 'start_bank_refresh', 'no manual sync');
SELECT hasnt_table('private', 'bank_refresh_runs', 'no manual runs');

SELECT * FROM finish();
ROLLBACK;
