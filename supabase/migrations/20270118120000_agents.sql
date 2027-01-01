-- Agents (docs/adr/0002-agents-mcp.md): an AI client the user connects through
-- OAuth and the `mcp` Edge Function. Its token is a Supabase JWT of that user,
-- good for the whole Data API by itself, so the database confines it: a token
-- with a `client_id` only works inside a call the MCP server opened (a nonce
-- only the server knows), and a read call runs in a read-only transaction.

CREATE TABLE private.agent_grants (
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  client_id text NOT NULL CHECK (length(client_id) BETWEEN 1 AND 200),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  access text NOT NULL CHECK (access IN ('read', 'write')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, client_id)
);

-- The audit trail: who, which tool and how it went. Never what was asked or answered.
CREATE TABLE private.agent_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  client_id text NOT NULL,
  tool text NOT NULL CHECK (tool ~ '^[a-z_]{1,60}$'),
  access text NOT NULL CHECK (access IN ('read', 'write', 'operate')),
  nonce_hash bytea NOT NULL UNIQUE,
  outcome text CHECK (outcome IN ('ok', 'refused', 'failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX agent_calls_user_idx ON private.agent_calls (user_id, started_at DESC);
CREATE INDEX agent_calls_started_idx ON private.agent_calls (started_at);

ALTER TABLE private.agent_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.agent_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.agent_grants, private.agent_calls FROM PUBLIC, anon, authenticated, service_role;

-- What the person lets an agent do; null = they did not connect it.
CREATE FUNCTION public.agent_access(p_user uuid, p_client text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT access FROM private.agent_grants WHERE user_id = p_user AND client_id = p_client;
$$;

-- Opens a call; the answer is its nonce. Refuses an agent the user did not
-- allow (or no longer does), a change by one that may only read, and a flood.
CREATE FUNCTION public.agent_call_start(p_user uuid, p_client text, p_tool text, p_access text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  granted text;
  nonce text := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  SELECT access INTO granted FROM private.agent_grants
  WHERE user_id = p_user AND client_id = p_client
  FOR UPDATE;
  IF granted IS NULL THEN
    RAISE EXCEPTION 'agent_not_allowed' USING ERRCODE = 'P0001';
  END IF;
  IF p_access = 'write' AND granted <> 'write' THEN
    RAISE EXCEPTION 'agent_read_only' USING ERRCODE = 'P0001';
  END IF;
  IF (
    SELECT count(*) FROM private.agent_calls
    WHERE user_id = p_user AND started_at > now() - interval '1 minute'
  ) >= 120 THEN
    RAISE EXCEPTION 'agent_too_many' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO private.agent_calls (user_id, client_id, tool, access, nonce_hash)
  VALUES (p_user, p_client, p_tool, p_access, extensions.digest(nonce, 'sha256'));
  RETURN nonce;
END
$$;

CREATE FUNCTION public.agent_call_end(p_nonce text, p_outcome text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.agent_calls SET outcome = p_outcome, finished_at = now()
  WHERE nonce_hash = extensions.digest(p_nonce, 'sha256') AND finished_at IS NULL;
$$;

-- Runs before every Data API request (`pgrst.db_pre_request`). The app's own
-- sessions have no `client_id` and go straight through.
CREATE FUNCTION public.guard_agent_request()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  client text := claims ->> 'client_id';
  called text;
BEGIN
  IF client IS NULL THEN
    RETURN;
  END IF;
  SELECT c.access INTO called
  FROM private.agent_calls c
  JOIN private.agent_grants g ON g.user_id = c.user_id AND g.client_id = c.client_id
  WHERE c.nonce_hash = extensions.digest(
      coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-fluxi-call', ''), 'sha256')
    AND c.user_id = (claims ->> 'sub')::uuid
    AND c.client_id = client
    AND c.access IN ('read', 'write')
    AND (c.access = 'read' OR g.access = 'write')
    AND c.finished_at IS NULL
    AND c.started_at > now() - interval '1 minute';
  IF called IS NULL THEN
    RAISE EXCEPTION 'agents only reach the data through the MCP server' USING ERRCODE = '42501';
  END IF;
  -- What decides who may do what stays with the person, whatever the agent may change.
  -- An encoded path is not one the server sends, and would hide the name.
  IF current_setting('request.path', true) ~ '%|/(delete_own_account|remove_own_pluggy_access|allow_agent|revoke_agent)/?$' THEN
    RAISE EXCEPTION 'not for an agent' USING ERRCODE = '42501';
  END IF;
  IF called = 'read' THEN
    PERFORM set_config('transaction_read_only', 'on', true);
  END IF;
END
$$;

-- The agents of who is signed in: connected on the consent page, listed and
-- disconnected in the settings.
CREATE FUNCTION public.allow_agent(p_client text, p_name text, p_access text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.jwt() ->> 'client_id' IS NOT NULL THEN
    RAISE EXCEPTION 'only the person allows an agent' USING ERRCODE = '42501';
  END IF;
  INSERT INTO private.agent_grants (user_id, client_id, name, access)
  VALUES (auth.uid(), p_client, p_name, p_access)
  ON CONFLICT (user_id, client_id) DO UPDATE SET name = excluded.name, access = excluded.access, created_at = now();
END
$$;

CREATE FUNCTION public.revoke_agent(p_client text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM private.agent_grants WHERE user_id = auth.uid() AND client_id = p_client;
$$;

CREATE FUNCTION public.own_agents()
RETURNS TABLE (client_id text, name text, access text, created_at timestamptz, last_used_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT g.client_id, g.name, g.access, g.created_at,
    (SELECT max(c.started_at) FROM private.agent_calls c WHERE c.user_id = g.user_id AND c.client_id = g.client_id)
  FROM private.agent_grants g WHERE g.user_id = auth.uid()
  ORDER BY g.created_at;
$$;

-- What who runs Fluxi may see: whether it works, for whom it does not. Counts,
-- states and sizes; no amount, description, account or document.
CREATE FUNCTION public.operator_health()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'database_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'raw_records_bytes', pg_catalog.pg_total_relation_size('private.bank_raw_records'),
    'people', (SELECT count(*) FROM public.profiles),
    'connections', (SELECT count(*) FROM public.bank_feed_items WHERE replaced_by IS NULL),
    'last_checked_at', (SELECT max(checked_at) FROM public.bank_feed_items),
    'agent_calls_24h', (
      SELECT coalesce(jsonb_object_agg(o.outcome, o.calls), '{}') FROM (
        SELECT coalesce(outcome, 'unfinished') AS outcome, count(*) AS calls
        FROM private.agent_calls WHERE started_at > now() - interval '1 day' GROUP BY 1
      ) o
    )
  );
$$;

CREATE FUNCTION public.operator_people()
RETURNS TABLE (
  person uuid, email text, created_at timestamptz, pluggy_access text,
  institution text, paused boolean, item_status text, execution_status text, error_code text,
  last_updated_at timestamptz, next_sync_at timestamptz, consent_expires_at timestamptz,
  institution_health text, checked_at timestamptz, consent_until timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id,
    -- Enough to tell one from another.
    regexp_replace(u.email, '^(.{2})[^@]*', '\1***'),
    p.created_at,
    CASE WHEN a.user_id IS NULL THEN NULL WHEN a.sealed IS NULL THEN 'removed'
      WHEN a.refused_at IS NOT NULL THEN 'refused' ELSE 'active' END,
    i.label, i.item_id IS NOT NULL AND i.space_id IS NULL, i.item_status, i.execution_status, i.error_code,
    i.last_updated_at, i.next_sync_at, i.consent_expires_at, i.institution_health, i.checked_at, i.consent_until
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  LEFT JOIN private.pluggy_access a ON a.user_id = p.id
  LEFT JOIN public.bank_feed_items i ON i.user_id = p.id AND i.replaced_by IS NULL
  ORDER BY p.created_at, p.id, i.created_at;
$$;

CREATE FUNCTION public.operator_agent_calls(p_days integer DEFAULT 7)
RETURNS TABLE (person uuid, agent text, tool text, access text, outcome text, calls bigint, last_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.user_id, coalesce(max(g.name), 'desconectado'), c.tool, c.access, coalesce(c.outcome, 'unfinished'),
    count(*), max(c.started_at)
  FROM private.agent_calls c
  LEFT JOIN private.agent_grants g ON g.user_id = c.user_id AND g.client_id = c.client_id
  WHERE c.started_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  GROUP BY c.user_id, c.client_id, c.tool, c.access, coalesce(c.outcome, 'unfinished')
  ORDER BY max(c.started_at) DESC
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.agent_access(uuid, text), public.agent_call_start(uuid, text, text, text), public.agent_call_end(text, text),
  public.operator_health(), public.operator_people(), public.operator_agent_calls(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_access(uuid, text), public.agent_call_start(uuid, text, text, text), public.agent_call_end(text, text),
  public.operator_health(), public.operator_people(), public.operator_agent_calls(integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.allow_agent(text, text, text), public.revoke_agent(text), public.own_agents()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allow_agent(text, text, text), public.revoke_agent(text), public.own_agents()
  TO authenticated;
-- Called as whoever the request is from.
REVOKE ALL ON FUNCTION public.guard_agent_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_agent_request() TO anon, authenticated, service_role;

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.guard_agent_request';
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';

-- The trail is kept for 180 days.
DO $migration$
BEGIN
  IF current_setting('cron.database_name', true) IS DISTINCT FROM current_database() THEN
    RAISE NOTICE 'pg_cron is not available in database %, skipping', current_database();
    RETURN;
  END IF;
  PERFORM cron.schedule('agent-calls-purge', '20 5 * * *',
    $job$DELETE FROM private.agent_calls WHERE started_at < now() - interval '180 days'$job$);
END
$migration$;
