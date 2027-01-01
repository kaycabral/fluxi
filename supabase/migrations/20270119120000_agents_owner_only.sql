-- Agents are a tool of who runs Fluxi, not of everyone: only the server says
-- who is allowed (the `mcp` function, after checking it is the owner).
-- `allow_agent`, `own_agents` and `revoke_agent` leave once the app that calls
-- them is gone.
CREATE FUNCTION public.agent_allow(p_user uuid, p_client text, p_name text, p_access text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.agent_grants (user_id, client_id, name, access)
  VALUES (p_user, p_client, p_name, p_access)
  ON CONFLICT (user_id, client_id) DO UPDATE SET name = excluded.name, access = excluded.access, created_at = now();
$$;
REVOKE ALL ON FUNCTION public.agent_allow(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_allow(uuid, text, text, text) TO service_role;
