-- Agents (*_agents): an agent's token only works inside a call of the MCP
-- server, and only as far as the person allowed.
BEGIN;
SELECT plan(33);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a9000000-0000-4000-8000-000000000001', 'ana-agents@test.local', '{}'),
  ('a9000000-0000-4000-8000-000000000002', 'bia-agents@test.local', '{}');

INSERT INTO auth.oauth_clients (id, client_name, registration_type, redirect_uris, grant_types, client_type, token_endpoint_auth_method) VALUES
  ('ad000000-0000-4000-8000-000000000001', 'Fluxi Admin', 'manual', 'http://localhost/cb', 'authorization_code', 'public', 'none'),
  ('ad000000-0000-4000-8000-000000000002', 'Fluxi Admin', 'dynamic', 'http://localhost/cb', 'authorization_code', 'public', 'none'),
  ('ad000000-0000-4000-8000-000000000003', 'Fluxi', 'manual', 'http://localhost/cb', 'authorization_code', 'public', 'none');

CREATE FUNCTION pg_temp.as_session(client text, nonce text DEFAULT '', path text DEFAULT '/entries') RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
      'sub', 'a9000000-0000-4000-8000-000000000001', 'role', 'authenticated', 'client_id', client))::text, true),
    set_config('request.headers', jsonb_build_object('x-fluxi-call', nonce)::text, true),
    set_config('request.path', path, true);
$$;
CREATE FUNCTION pg_temp.start(client text, access text) RETURNS text
LANGUAGE sql AS $$ SELECT public.agent_call_start('a9000000-0000-4000-8000-000000000001', client, 'a_tool', access) $$;

SELECT is(
  (SELECT count(*)::int FROM unnest(ARRAY[
    'public.agent_access(uuid, text)', 'public.agent_allow(uuid, text, text, text)', 'public.agent_call_start(uuid, text, text, text)', 'public.agent_call_end(text, text)',
    'public.operator_health()', 'public.operator_people()', 'public.operator_agent_calls(integer)', 'public.operator_agents()',
    'public.operator_quality(integer, integer, text[], text)']) f
   WHERE has_function_privilege('service_role', f, 'EXECUTE')
     AND NOT has_function_privilege('anon', f, 'EXECUTE') AND NOT has_function_privilege('authenticated', f, 'EXECUTE')),
  9, 'only the server allows agents, opens calls and sees the operation');
SELECT is(
  (SELECT count(*)::int FROM unnest(ARRAY['public.own_agents()', 'public.disconnect_agent(text)']) f
   WHERE has_function_privilege('authenticated', f, 'EXECUTE')
     AND NOT has_function_privilege('anon', f, 'EXECUTE') AND NOT has_function_privilege('service_role', f, 'EXECUTE')),
  2, 'each person sees and disconnects their own agents');
SELECT is(
  (SELECT count(*)::int FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
    unnest(ARRAY['private.agent_grants', 'private.agent_calls', 'private.automatic_choices']) t WHERE has_table_privilege(r, t, 'SELECT')),
  0, 'no API role reads the grants or the trail');
SELECT ok(
  (SELECT 'pgrst.db_pre_request=public.guard_agent_request' = ANY (rolconfig) FROM pg_roles WHERE rolname = 'authenticator'),
  'the guard runs before every request');

SELECT pg_temp.as_session(NULL);
SELECT lives_ok('SELECT public.guard_agent_request()', 'the app goes straight through');
SELECT lives_ok($$
  SELECT public.agent_allow('a9000000-0000-4000-8000-000000000001', 'reader', 'Reader', 'read'),
    public.agent_allow('a9000000-0000-4000-8000-000000000001', 'writer', 'Writer', 'write'),
    public.agent_allow('a9000000-0000-4000-8000-000000000001', 'ad000000-0000-4000-8000-000000000001', 'Admin', 'operate')$$, 'the server allows agents');

SELECT throws_ok($$SELECT public.agent_allow('a9000000-0000-4000-8000-000000000001', 'ad000000-0000-4000-8000-000000000003', 'A', 'operate')$$,
  'P0001', 'agent_other_server', 'the client of the money is never allowed the system');
SELECT throws_ok($$SELECT public.agent_allow('a9000000-0000-4000-8000-000000000001', 'ad000000-0000-4000-8000-000000000002', 'A', 'operate')$$,
  'P0001', 'agent_other_server', 'nor one that named itself so');
SELECT throws_ok($$SELECT public.agent_allow('a9000000-0000-4000-8000-000000000001', 'ad000000-0000-4000-8000-000000000001', 'A', 'read')$$,
  'P0001', 'agent_other_server', 'and that of the system is never allowed the money');
INSERT INTO private.agent_grants (user_id, client_id, name, access, expires_at)
  VALUES ('a9000000-0000-4000-8000-000000000002', 'ad000000-0000-4000-8000-000000000003', 'A', 'operate', now() + interval '1 day');
SELECT is(public.agent_access('a9000000-0000-4000-8000-000000000002', 'ad000000-0000-4000-8000-000000000003'), NULL, 'one allowed by mistake is not in');

SELECT throws_ok($$SELECT pg_temp.start('stranger', 'read')$$, 'P0001', 'agent_not_allowed', 'not one they did not allow');
SELECT throws_ok($$SELECT pg_temp.start('reader', 'write')$$, 'P0001', 'agent_read_only', 'one that reads does not change');
SELECT throws_ok($$SELECT pg_temp.start('writer', 'operate')$$, 'P0001', 'agent_other_server', 'one of the money does not run the system');
SELECT throws_ok($$SELECT pg_temp.start('ad000000-0000-4000-8000-000000000001', 'read')$$, 'P0001', 'agent_other_server', 'nor does who runs it read any money');
SELECT throws_ok($$SELECT pg_temp.start('ad000000-0000-4000-8000-000000000001', 'write')$$, 'P0001', 'agent_other_server', 'or change it');

SELECT pg_temp.as_session('reader');
SELECT throws_ok('SELECT public.guard_agent_request()', '42501', NULL, 'a token alone reaches nothing');
SELECT throws_ok('SELECT * FROM public.own_agents()', '42501', 'not for an agent', 'an agent does not see the others');
SELECT throws_ok($$SELECT public.disconnect_agent('writer')$$, '42501', 'not for an agent', 'nor disconnects them');

CREATE TEMP TABLE calls AS SELECT pg_temp.start('reader', 'read') AS r, pg_temp.start('writer', 'write') AS w,
  pg_temp.start('ad000000-0000-4000-8000-000000000001', 'operate') AS o;
SELECT pg_temp.as_session('reader', (SELECT w FROM calls));
SELECT throws_ok('SELECT public.guard_agent_request()', '42501', NULL, 'nor with the call of another agent');
SELECT pg_temp.as_session('ad000000-0000-4000-8000-000000000001', (SELECT o FROM calls));
SELECT throws_ok('SELECT public.guard_agent_request()', '42501', NULL, 'an operation opens no data');

SELECT pg_temp.as_session('writer', (SELECT w FROM calls));
SELECT lives_ok('SELECT public.guard_agent_request()', 'inside its own call it works');
SELECT is(current_setting('transaction_read_only'), 'off', 'and a write call may change');
SELECT pg_temp.as_session('writer', (SELECT w FROM calls), '/rpc/delete_own_account');
SELECT throws_ok('SELECT public.guard_agent_request()', '42501', 'not for an agent', 'never the account itself');
SELECT pg_temp.as_session('writer', (SELECT w FROM calls), '/rpc/delete%5Fown_account');
SELECT throws_ok('SELECT public.guard_agent_request()', '42501', 'not for an agent', 'nor with its name encoded');

SELECT public.agent_call_end((SELECT w FROM calls), 'ok');
SELECT pg_temp.as_session('writer', (SELECT w FROM calls));
SELECT throws_ok('SELECT public.guard_agent_request()', '42501', NULL, 'a finished call opens nothing more');

SELECT pg_temp.as_session(NULL);
SELECT results_eq($$SELECT client_id, (expires_at - now())::text FROM private.agent_grants
    WHERE user_id = 'a9000000-0000-4000-8000-000000000001' ORDER BY client_id$$,
  $$VALUES ('ad000000-0000-4000-8000-000000000001', '30 days'), ('reader', '90 days'), ('writer', '90 days')$$, 'every authorization runs out, the system sooner');
UPDATE private.agent_grants SET expires_at = now() WHERE client_id = 'ad000000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.start('ad000000-0000-4000-8000-000000000001', 'operate')$$, 'P0001', 'agent_not_allowed', 'past its time: refused');
SELECT is(public.agent_access('a9000000-0000-4000-8000-000000000001', 'ad000000-0000-4000-8000-000000000001'), NULL, 'and no longer in');
DELETE FROM private.agent_grants WHERE client_id = 'writer';
SELECT throws_ok($$SELECT pg_temp.start('writer', 'read')$$, 'P0001', 'agent_not_allowed', 'disconnected: refused at once');

SELECT is(
  (SELECT count(*)::int FROM public.operator_people() WHERE person = 'a9000000-0000-4000-8000-000000000001' AND email = 'an***@test.local'), 1, 'the operation tells people apart by a masked e-mail');
SELECT ok(public.operator_health() ?& ARRAY['database_bytes', 'people', 'connections'], 'and whether it all works');

INSERT INTO private.agent_calls (user_id, client_id, tool, access, nonce_hash)
  SELECT 'a9000000-0000-4000-8000-000000000001', 'reader', 'a_tool', 'read', extensions.digest(n::text, 'sha256')
  FROM generate_series(1, 120) n;
SELECT throws_ok($$SELECT pg_temp.start('reader', 'read')$$, 'P0001', 'agent_too_many', 'no flood');

-- Last: the transaction cannot go back to writing.
SELECT pg_temp.as_session('reader', (SELECT r FROM calls));
SELECT lives_ok($last$DO $do$ BEGIN PERFORM public.guard_agent_request();
  IF current_setting('transaction_read_only') <> 'on' THEN RAISE EXCEPTION 'writable'; END IF; END $do$$last$, 'a read call cannot change anything');

SELECT * FROM finish();
ROLLBACK;
