-- Where an account came from (*_signup_origin): written once, by the person,
-- while the account is new; read only by who runs Fluxi.
BEGIN;
SELECT plan(10);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('b9000000-0000-4000-8000-000000000001', 'new-origin@test.local', '{}'),
  ('b9000000-0000-4000-8000-000000000002', 'old-origin@test.local', '{}');
UPDATE public.profiles SET created_at = now() - interval '2 hours' WHERE id = 'b9000000-0000-4000-8000-000000000002';

CREATE FUNCTION pg_temp.as_person(person text, client text DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', person, 'role', 'authenticated', 'client_id', client))::text, true);
$$;

SELECT ok(
  has_function_privilege('authenticated', 'public.record_signup_origin(text, text, text, text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.record_signup_origin(text, text, text, text)', 'EXECUTE'),
  'only who is signed in records an origin');
SELECT ok(
  has_function_privilege('service_role', 'public.operator_signup_origins()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.operator_signup_origins()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.operator_signup_origins()', 'EXECUTE'),
  'only the server reads them');
SELECT is(
  (SELECT count(*)::int FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r
   WHERE has_table_privilege(r, 'private.signup_origins', 'SELECT')), 0, 'no API role reads the table');

SELECT pg_temp.as_person('b9000000-0000-4000-8000-000000000001', 'an-agent');
SELECT throws_ok($$SELECT public.record_signup_origin('ai', 'claude')$$, '42501', NULL, 'an agent does not');

SELECT pg_temp.as_person('b9000000-0000-4000-8000-000000000001');
SELECT throws_ok($$SELECT public.record_signup_origin('ai', 'jane@example.com')$$, '23514', NULL, 'an e-mail is not a source');
SELECT ok(public.record_signup_origin('social', 'linkedin', 'profile'), 'a new account records where it came from');
SELECT ok(NOT public.record_signup_origin('ai', 'claude'), 'once');

SELECT pg_temp.as_person('b9000000-0000-4000-8000-000000000002');
SELECT ok(NOT public.record_signup_origin('ai', 'claude'), 'an old account does not');

SELECT results_eq(
  $$SELECT channel, source, medium, campaign FROM public.operator_signup_origins()
    WHERE person IN ('b9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000002')$$,
  $$VALUES ('social', 'linkedin', 'profile', NULL::text)$$, 'the operation sees the first answer');
DELETE FROM auth.users WHERE id = 'b9000000-0000-4000-8000-000000000001';
SELECT is(
  (SELECT count(*)::int FROM private.signup_origins WHERE user_id = 'b9000000-0000-4000-8000-000000000001'), 0,
  'and it goes with the account');

SELECT * FROM finish();
ROLLBACK;
