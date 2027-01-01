-- Running Fluxi is an authorization of its own: an agent that reads or changes
-- the owner's money never operates the system, and one that operates it never
-- reaches anyone's money, the owner's included.
ALTER TABLE private.agent_grants DROP CONSTRAINT agent_grants_access_check;
ALTER TABLE private.agent_grants ADD CONSTRAINT agent_grants_access_check
  CHECK (access IN ('read', 'write', 'operate'));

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
  WHERE user_id = p_user AND client_id = p_client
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
