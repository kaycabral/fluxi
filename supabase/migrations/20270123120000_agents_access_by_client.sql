-- Which server an agent is for is a fact of its client, made by hand in the
-- panel, never a choice of whoever authorizes it: the one of the owner's money
-- cannot be allowed to run the system, nor the other way around.
CREATE FUNCTION private.agent_client_runs_system(p_client text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT FROM auth.oauth_clients c
    WHERE c.id::text = p_client AND c.deleted_at IS NULL
      -- A client that registers itself picks its own name.
      AND c.registration_type = 'manual' AND c.client_name = 'Fluxi Admin'
  );
$$;
REVOKE ALL ON FUNCTION private.agent_client_runs_system(text) FROM PUBLIC, anon, authenticated, service_role;

DELETE FROM private.agent_grants
WHERE (access = 'operate') <> private.agent_client_runs_system(client_id);

CREATE OR REPLACE FUNCTION public.agent_allow(p_user uuid, p_client text, p_name text, p_access text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (p_access = 'operate') <> private.agent_client_runs_system(p_client) THEN
    RAISE EXCEPTION 'agent_other_server' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO private.agent_grants (user_id, client_id, name, access, expires_at)
  VALUES (p_user, p_client, p_name, p_access,
    now() + CASE WHEN p_access = 'operate' THEN interval '30 days' ELSE interval '90 days' END)
  ON CONFLICT (user_id, client_id) DO UPDATE SET name = excluded.name, access = excluded.access,
    created_at = now(), expires_at = excluded.expires_at;
END
$$;

-- Asked on every request, so a client renamed in the panel stops at once.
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
      AND (g.access = 'operate') = private.agent_client_runs_system(g.client_id)
  );
END
$$;
