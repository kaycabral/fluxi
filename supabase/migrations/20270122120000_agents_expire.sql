-- What an agent may do runs out: one forgotten, or taken, stops by itself.
-- Running the system lasts less than one's own money, and asks for a second factor.
ALTER TABLE private.agent_grants ADD COLUMN expires_at timestamptz;
-- Those already in: who runs the system comes back soon, now with the second factor.
UPDATE private.agent_grants
SET expires_at = now() + CASE WHEN access = 'operate' THEN interval '7 days' ELSE interval '90 days' END;
ALTER TABLE private.agent_grants ALTER COLUMN expires_at SET NOT NULL;

CREATE OR REPLACE FUNCTION public.agent_allow(p_user uuid, p_client text, p_name text, p_access text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.agent_grants (user_id, client_id, name, access, expires_at)
  VALUES (p_user, p_client, p_name, p_access,
    now() + CASE WHEN p_access = 'operate' THEN interval '30 days' ELSE interval '90 days' END)
  ON CONFLICT (user_id, client_id) DO UPDATE SET name = excluded.name, access = excluded.access,
    created_at = now(), expires_at = excluded.expires_at;
$$;

-- What the person lets an agent do; null = not connected, or no longer. One that
-- ran out leaves Auth too (as its own "revoke grant" does): remembered there, it
-- would be let back in without asking anyone.
CREATE OR REPLACE FUNCTION public.agent_access(p_user uuid, p_client text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.agent_grants
  WHERE user_id = p_user AND client_id = p_client AND expires_at <= now();
  IF FOUND THEN
    UPDATE auth.oauth_consents SET revoked_at = now()
    WHERE user_id = p_user AND client_id::text = p_client AND revoked_at IS NULL;
    DELETE FROM auth.sessions WHERE user_id = p_user AND oauth_client_id::text = p_client;
  END IF;
  RETURN (
    SELECT g.access FROM private.agent_grants g
    JOIN auth.oauth_clients c ON c.id::text = g.client_id AND c.deleted_at IS NULL
    WHERE g.user_id = p_user AND g.client_id = p_client
  );
END
$$;

CREATE OR REPLACE FUNCTION public.agent_call_start(p_user uuid, p_client text, p_tool text, p_access text)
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
  WHERE user_id = p_user AND client_id = p_client AND expires_at > now()
  FOR UPDATE;
  IF granted IS NULL THEN
    RAISE EXCEPTION 'agent_not_allowed' USING ERRCODE = 'P0001';
  END IF;
  IF (p_access = 'operate') <> (granted = 'operate') THEN
    RAISE EXCEPTION 'agent_other_server' USING ERRCODE = 'P0001';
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

-- The agents that are in right now, for whoever runs Fluxi to notice one they
-- do not know. Only the server asks.
CREATE FUNCTION public.operator_agents()
RETURNS TABLE (agent text, access text, allowed_at timestamptz, expires_at timestamptz, last_used_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT g.name, g.access, g.created_at, g.expires_at,
    (SELECT max(c.started_at) FROM private.agent_calls c WHERE c.user_id = g.user_id AND c.client_id = g.client_id)
  FROM private.agent_grants g
  JOIN auth.oauth_clients c ON c.id::text = g.client_id AND c.deleted_at IS NULL
  WHERE g.expires_at > now()
  ORDER BY g.created_at;
$$;
REVOKE ALL ON FUNCTION public.operator_agents() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operator_agents() TO service_role;
