-- "Atualizar saldo de hoje": the user asks for a bank sync now instead of
-- waiting for the daily cron. The app calls `request_bank_refresh()`, which
-- throttles on the server and then calls the `pluggy-sync` Edge Function the
-- same way the cron does (pg_net, URL and token from Vault), with
-- `{"refresh": true}` so the function first asks Pluggy to fetch each item
-- (`PATCH /items/{id}`) before syncing.
--
-- Throttle (enforced here, never only in the client):
--   * per connection (item): one request per hour. Pluggy rejects an API
--     update of an item sooner than 1 h after its last one
--     (CLIENT_IS_UPDATING_BEFORE_ALLOWED_FREQUENCY, docs "Atualizando um Item").
--   * per user: at most 4 requests in 24 h. Open Finance caps executions per
--     CPF/institution/product per month (recent transactions: 240/month);
--     4/day plus the automatic syncs stays well inside it.
-- A refusal is SQLSTATE P0001 with the reason in the message (`refusalOf`).
-- Additive only: one column, one private table, two functions.

ALTER TABLE public.bank_feed_items ADD COLUMN refresh_requested_at timestamptz;

CREATE TABLE private.bank_refresh_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_refresh_requests_user_time
  ON private.bank_refresh_requests (user_id, requested_at DESC);
ALTER TABLE private.bank_refresh_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bank_refresh_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON private.bank_refresh_requests FROM PUBLIC, anon, authenticated;

-- When the caller may ask again: null = now. Per item: 1 h after its last
-- request; per user: 24 h after the oldest of the last 4 requests.
CREATE FUNCTION public.bank_refresh_available_at()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH item AS (
    SELECT max(refresh_requested_at) + interval '1 hour' AS at
    FROM public.bank_feed_items
    WHERE user_id = auth.uid()
  ), recent AS (
    SELECT requested_at FROM private.bank_refresh_requests
    WHERE user_id = auth.uid() AND requested_at > now() - interval '24 hours'
    ORDER BY requested_at DESC
    OFFSET 3 LIMIT 1
  ), daily AS (
    SELECT (SELECT requested_at FROM recent) + interval '24 hours' AS at
  )
  SELECT CASE WHEN next_at > now() THEN next_at END
  FROM (SELECT greatest((SELECT at FROM item), (SELECT at FROM daily)) AS next_at) t;
$$;

-- Records the request and starts the sync; returns when the next one is allowed.
CREATE FUNCTION public.request_bank_refresh()
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_url text;
  v_token text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = 'P0001';
  END IF;
  -- Serializes concurrent requests of the same user (double click, two tabs).
  PERFORM pg_advisory_xact_lock(hashtextextended('bank_refresh:' || v_user::text, 0));
  IF NOT EXISTS (
    SELECT 1 FROM public.bank_feed_items WHERE user_id = v_user AND space_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'no bank connection' USING ERRCODE = 'P0001';
  END IF;
  IF public.bank_refresh_available_at() IS NOT NULL THEN
    RAISE EXCEPTION 'refresh not available yet' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO private.bank_refresh_requests (user_id) VALUES (v_user);
  UPDATE public.bank_feed_items SET refresh_requested_at = now() WHERE user_id = v_user;

  -- Same call as the daily cron; skipped where Vault/pg_net are not set up
  -- (local stack, test database).
  IF to_regclass('vault.decrypted_secrets') IS NOT NULL
     AND to_regnamespace('net') IS NOT NULL THEN
    EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_url'$q$
      INTO v_url;
    EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pluggy_sync_token'$q$
      INTO v_token;
    IF v_url IS NOT NULL AND v_token IS NOT NULL THEN
      EXECUTE $q$SELECT net.http_post(
          url := $1,
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-fluxi-sync-token', $2),
          body := '{"refresh": true}'::jsonb,
          timeout_milliseconds := 150000
        )$q$ USING v_url, v_token;
    END IF;
  END IF;

  RETURN public.bank_refresh_available_at();
END;
$$;

REVOKE ALL ON FUNCTION public.bank_refresh_available_at() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_bank_refresh() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_refresh_available_at() TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_bank_refresh() TO authenticated;
