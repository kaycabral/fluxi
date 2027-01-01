-- The server of one's own money is for everyone again, each to their own data;
-- the one of the system stays with who runs Fluxi (the `mcp` function checks).
-- So everyone needs to see what they let in, and to take it back.

-- Never for an agent: what it may do is not its business.
CREATE FUNCTION public.own_agents()
RETURNS TABLE (client_id text, name text, access text, expires_at timestamptz, last_used_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.jwt() ->> 'client_id' IS NOT NULL THEN
    RAISE EXCEPTION 'not for an agent' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT g.client_id, g.name, g.access, g.expires_at,
      (SELECT max(c.started_at) FROM private.agent_calls c WHERE c.user_id = g.user_id AND c.client_id = g.client_id)
    FROM private.agent_grants g
    JOIN auth.oauth_clients o ON o.id::text = g.client_id AND o.deleted_at IS NULL
    WHERE g.user_id = auth.uid() AND g.expires_at > now()
    ORDER BY g.created_at;
END
$$;

-- Leaves Auth too, as one that ran out does (`agent_access`): remembered there,
-- it would be let back in without asking what it may do.
CREATE FUNCTION public.disconnect_agent(p_client text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.jwt() ->> 'client_id' IS NOT NULL THEN
    RAISE EXCEPTION 'not for an agent' USING ERRCODE = '42501';
  END IF;
  DELETE FROM private.agent_grants WHERE user_id = auth.uid() AND client_id = p_client;
  UPDATE auth.oauth_consents SET revoked_at = now()
  WHERE user_id = auth.uid() AND client_id::text = p_client AND revoked_at IS NULL;
  DELETE FROM auth.sessions WHERE user_id = auth.uid() AND oauth_client_id::text = p_client;
END
$$;

REVOKE ALL ON FUNCTION public.own_agents(), public.disconnect_agent(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.own_agents(), public.disconnect_agent(text) TO authenticated;
