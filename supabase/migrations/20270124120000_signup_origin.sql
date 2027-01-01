-- Where an account came from (search, social, an AI assistant, a tagged link):
-- one row per person, written once, right after the account is born. Short slugs
-- only; no address, device or browsing. Only who runs Fluxi reads it.
CREATE TABLE private.signup_origins (
  user_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('ai', 'search', 'social', 'referral', 'campaign', 'direct')),
  source text NOT NULL CHECK (source ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  medium text CHECK (medium ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  campaign text CHECK (campaign ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.signup_origins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.signup_origins FROM PUBLIC, anon, authenticated, service_role;

-- True when this call is the one that recorded it: an account older than an
-- hour, or already with an origin, is left as it is.
CREATE FUNCTION public.record_signup_origin(p_channel text, p_source text, p_medium text DEFAULT NULL, p_campaign text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.jwt() ->> 'client_id' IS NOT NULL THEN
    RAISE EXCEPTION 'only the person records where they came from' USING ERRCODE = '42501';
  END IF;
  INSERT INTO private.signup_origins (user_id, channel, source, medium, campaign)
  SELECT p.id, p_channel, p_source, p_medium, p_campaign
  FROM public.profiles p
  WHERE p.id = auth.uid() AND p.created_at > now() - interval '1 hour'
  ON CONFLICT (user_id) DO NOTHING;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION public.record_signup_origin(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_signup_origin(text, text, text, text) TO authenticated;

CREATE FUNCTION public.operator_signup_origins()
RETURNS TABLE (person uuid, channel text, source text, medium text, campaign text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT user_id, channel, source, medium, campaign FROM private.signup_origins;
$$;
REVOKE ALL ON FUNCTION public.operator_signup_origins() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operator_signup_origins() TO service_role;
