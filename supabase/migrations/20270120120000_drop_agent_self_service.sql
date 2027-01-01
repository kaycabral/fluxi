-- The app that let any user connect agents is gone (`*_agents_owner_only`).
DROP FUNCTION public.allow_agent(text, text, text);
DROP FUNCTION public.own_agents();
DROP FUNCTION public.revoke_agent(text);

-- What an agent may never call, whatever it may change; the three above left.
CREATE OR REPLACE FUNCTION public.guard_agent_request()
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
  IF current_setting('request.path', true) ~ '%|/(delete_own_account|remove_own_pluggy_access)/?$' THEN
    RAISE EXCEPTION 'not for an agent' USING ERRCODE = '42501';
  END IF;
  IF called = 'read' THEN
    PERFORM set_config('transaction_read_only', 'on', true);
  END IF;
END
$$;

-- Deleting the client in the panel disconnects the agent at once: the token it
-- already holds would otherwise last until it expires.
CREATE OR REPLACE FUNCTION public.agent_access(p_user uuid, p_client text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT g.access FROM private.agent_grants g
  JOIN auth.oauth_clients c ON c.id::text = g.client_id AND c.deleted_at IS NULL
  WHERE g.user_id = p_user AND g.client_id = p_client;
$$;
