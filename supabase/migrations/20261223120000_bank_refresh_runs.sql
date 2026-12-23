-- "Buscar novidades dos bancos": every manual sync is a run the app can follow,
-- so the button says how it ended instead of guessing from `checked_at`.
--
-- It replaces the throttled refresh of 20261212150000. That one asked Pluggy
-- to fetch each item from the bank (`PATCH /items/{id}`), which Meu Pluggy
-- items always refuse (MEU_PLUGGY_ITEM_UPDATE_NOT_ALLOWED): they follow Meu
-- Pluggy's own 24 h cycle. The sync only reads what Pluggy already holds,
-- which does not count towards the Open Finance monthly limits, so there is no
-- hourly/daily throttle: only one run per user at a time.
--
-- Expand only: the old functions stay until the app that calls them is gone.

CREATE TABLE private.bank_refresh_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  -- pg_net request that called the function; its response tells a call that never ran.
  request_id bigint,
  finished_at timestamptz,
  ok boolean,
  created integer NOT NULL DEFAULT 0
);
CREATE INDEX bank_refresh_runs_user_time ON private.bank_refresh_runs (user_id, started_at DESC);
ALTER TABLE private.bank_refresh_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bank_refresh_runs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON private.bank_refresh_runs FROM PUBLIC, anon, authenticated;

-- Starts a sync for the caller and returns its run; a run still going is
-- returned as is (double click, two tabs). 170 s = the call's 150 s timeout
-- plus slack: past that a run is dead.
CREATE FUNCTION public.start_bank_refresh()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_run uuid;
  v_request bigint;
  v_url text;
  v_token text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('bank_refresh:' || v_user::text, 0));
  IF NOT EXISTS (
    SELECT 1 FROM public.bank_feed_items WHERE user_id = v_user AND space_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'no bank connection' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_run FROM private.bank_refresh_runs
  WHERE user_id = v_user AND finished_at IS NULL AND started_at > now() - interval '170 seconds'
  ORDER BY started_at DESC LIMIT 1;
  IF v_run IS NOT NULL THEN
    RETURN v_run;
  END IF;

  -- Vault and pg_net are missing where the sync is not set up (local stack).
  IF to_regclass('vault.decrypted_secrets') IS NOT NULL AND to_regnamespace('net') IS NOT NULL THEN
    EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_url'$q$
      INTO v_url;
    EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_token'$q$
      INTO v_token;
  END IF;
  IF v_url IS NULL OR v_token IS NULL THEN
    RAISE EXCEPTION 'bank sync not configured' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM private.bank_refresh_runs
  WHERE user_id = v_user AND started_at < now() - interval '7 days';
  INSERT INTO private.bank_refresh_runs (user_id) VALUES (v_user) RETURNING id INTO v_run;
  EXECUTE $q$SELECT net.http_post(
      url := $1,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-fluxi-sync-token', $2),
      body := jsonb_build_object('run_id', $3),
      timeout_milliseconds := 150000
    )$q$ INTO v_request USING v_url, v_token, v_run;
  UPDATE private.bank_refresh_runs SET request_id = v_request WHERE id = v_run;
  RETURN v_run;
END;
$$;

-- How the caller's run stands. The sync closes its own run before it answers,
-- so a run still open once the call was answered (401, 500, timeout) or past
-- 170 s failed: closed here, and the next click starts another.
CREATE FUNCTION public.bank_refresh_result(p_run uuid)
RETURNS TABLE (done boolean, ok boolean, created integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run private.bank_refresh_runs;
  v_dead boolean;
BEGIN
  SELECT * INTO v_run FROM private.bank_refresh_runs r
  WHERE r.id = p_run AND r.user_id = auth.uid();
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF v_run.finished_at IS NULL THEN
    v_dead := v_run.started_at <= now() - interval '170 seconds';
    IF NOT v_dead AND v_run.request_id IS NOT NULL
       AND to_regclass('net._http_response') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM net._http_response WHERE id = $1)'
        INTO v_dead USING v_run.request_id;
    END IF;
    IF v_dead THEN
      UPDATE private.bank_refresh_runs r SET finished_at = now(), ok = false
      WHERE r.id = p_run AND r.finished_at IS NULL;
    END IF;
  END IF;
  RETURN QUERY
    SELECT r.finished_at IS NOT NULL, coalesce(r.ok, false), r.created
    FROM private.bank_refresh_runs r WHERE r.id = p_run;
END;
$$;

-- The sync closes the run it was called for.
CREATE FUNCTION public.bank_sync_finish_run(p_user uuid, p_run uuid, p_ok boolean, p_created integer)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.bank_refresh_runs
  SET finished_at = now(), ok = p_ok, created = p_created
  WHERE id = p_run AND user_id = p_user AND finished_at IS NULL;
$$;

REVOKE ALL ON FUNCTION
  public.start_bank_refresh(),
  public.bank_refresh_result(uuid),
  public.bank_sync_finish_run(uuid, uuid, boolean, integer)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_bank_refresh(), public.bank_refresh_result(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_finish_run(uuid, uuid, boolean, integer) TO service_role;

-- Two syncs may now overlap (hourly and manual): the second waits, then sees
-- the entries the first created instead of creating them again.
CREATE OR REPLACE FUNCTION public.bank_sync_materialize(p_user uuid, p_space uuid, p_today date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('bank_materialize:' || p_space::text, 0));
  RETURN private.materialize_bank_feed(p_user, p_space, p_today);
END;
$$;

-- Hourly instead of daily: Meu Pluggy updates each bank at its own hour of the
-- day, and a daily read left what came in after it for the next morning.
-- 03:00 UTC is skipped: between 00:00 and 01:00 in São Paulo it is still the
-- day before in Manaus/Cuiabá, and the balances are anchored on "today".
-- Sundays also re-read the whole Open Finance window (`full`).
DO $migration$
DECLARE
  v_job record;
BEGIN
  IF current_setting('cron.database_name', true) IS DISTINCT FROM current_database() THEN
    RAISE NOTICE 'pg_cron is not available in database %, skipping the sync schedule', current_database();
    RETURN;
  END IF;

  PERFORM cron.unschedule(jobid) FROM cron.job
  WHERE jobname IN ('pluggy-sync-daily', 'pluggy-sync-hourly', 'pluggy-sync-weekly');

  FOR v_job IN
    SELECT * FROM (VALUES
      ('pluggy-sync-hourly', '0 0-2,4-23 * * *', '{}'),
      ('pluggy-sync-weekly', '30 9 * * 0', '{"full": true}')
    ) AS j (name, schedule, body)
  LOOP
    PERFORM cron.schedule(v_job.name, v_job.schedule, format($job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-fluxi-sync-token', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_token')
      ),
      body := %L::jsonb,
      timeout_milliseconds := 150000
    );
    $job$, v_job.body));
  END LOOP;
END
$migration$;
