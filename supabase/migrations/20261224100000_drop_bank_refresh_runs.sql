-- Contract of 20261223120000_bank_refresh_runs: the app has no manual sync any
-- more (Meu Pluggy fetches each bank once a day, so it brought nothing the
-- hourly sync did not). The table only held when each click happened and how
-- it ended. The hourly and weekly jobs and `bank_sync_materialize` stay.
DROP FUNCTION public.start_bank_refresh();
DROP FUNCTION public.bank_refresh_result(uuid);
DROP FUNCTION public.bank_sync_finish_run(uuid, uuid, boolean, integer);
DROP TABLE private.bank_refresh_runs;
