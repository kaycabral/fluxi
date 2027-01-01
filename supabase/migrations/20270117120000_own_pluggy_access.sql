-- Each person may bring their own Pluggy access (Pluggy Passport): the banks of
-- who has one are read with it, never with the app's. The credentials come
-- here already sealed by the `pluggy-sync` function (AES-256-GCM under
-- `FLUXI_ACCESS_KEY`, which the database never sees): reading this table gives
-- nobody anything to use.
CREATE TABLE private.pluggy_access (
  user_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  -- Null = the user removed it; the row stays to tell them from the feed's owner.
  sealed text CHECK (sealed LIKE 'v1.%' AND length(sealed) <= 2000),
  saved_at timestamptz NOT NULL DEFAULT now(),
  -- Pluggy refused it (revoked, replaced or expired): not tried again until another comes.
  refused_at timestamptz
);
ALTER TABLE private.pluggy_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.pluggy_access FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.bank_sync_save_access(p_user uuid, p_sealed text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.pluggy_access (user_id, sealed) VALUES (p_user, p_sealed)
  ON CONFLICT (user_id) DO UPDATE SET sealed = excluded.sealed, saved_at = now(), refused_at = NULL;
$$;

-- The sealed access of a user; null = none, removed or refused.
CREATE FUNCTION public.bank_sync_access(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT sealed FROM private.pluggy_access WHERE user_id = p_user AND refused_at IS NULL;
$$;

-- `p_sealed` = the one that was refused: another saved meanwhile is left alone.
CREATE FUNCTION public.bank_sync_access_refused(p_user uuid, p_sealed text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.pluggy_access SET refused_at = now()
  WHERE user_id = p_user AND sealed = p_sealed AND refused_at IS NULL;
$$;

-- What the app may know of the user's own access: never the access itself.
CREATE FUNCTION public.own_pluggy_access()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN sealed IS NULL THEN 'removed' WHEN refused_at IS NOT NULL THEN 'refused' ELSE 'active' END
  FROM private.pluggy_access WHERE user_id = auth.uid();
$$;

CREATE FUNCTION public.remove_own_pluggy_access()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.pluggy_access SET sealed = NULL, refused_at = NULL WHERE user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.bank_sync_save_access(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_access(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bank_sync_access_refused(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_save_access(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_access(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bank_sync_access_refused(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.own_pluggy_access() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_own_pluggy_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.own_pluggy_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_own_pluggy_access() TO authenticated;

-- One call of the function per person: what fails or takes long in one never
-- reaches another. The two jobs that were there go on reading the app's own.
DO $migration$
DECLARE
  job record;
BEGIN
  IF current_setting('cron.database_name', true) IS DISTINCT FROM current_database() THEN
    RAISE NOTICE 'pg_cron is not available in database %, skipping', current_database();
    RETURN;
  END IF;
  FOR job IN
    SELECT * FROM (VALUES
      ('pluggy-sync-people-hourly', '5 0-2,4-23 * * *', 'false'),
      ('pluggy-sync-people-weekly', '40 9 * * 0', 'true')
    ) AS j (name, schedule, whole)
  LOOP
    PERFORM cron.schedule(job.name, job.schedule, format($job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-fluxi-sync-token', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_token')
      ),
      body := jsonb_build_object('user', a.user_id, 'full', %s),
      timeout_milliseconds := 150000
    )
    FROM private.pluggy_access a WHERE a.sealed IS NOT NULL AND a.refused_at IS NULL;
    $job$, job.whole));
  END LOOP;
END
$migration$;
