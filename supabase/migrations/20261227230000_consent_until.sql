-- Disconnecting a bank inside Meu Pluggy looks like an expired authorization:
-- the item answers USER_AUTHORIZATION_EXPIRED with `consent_expires_at` moved
-- to the moment the user disconnected. What tells it from a consent that ran
-- its course is the date it had been granted until, so keep that one.
ALTER TABLE public.bank_feed_items ADD COLUMN consent_until timestamptz;

CREATE OR REPLACE FUNCTION public.bank_sync_record_item(
  p_user uuid, p_item text, p_label text, p_status jsonb
)
RETURNS TABLE (space_id uuid, space_source text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.bank_feed_items AS i (
    user_id, item_id, label, item_status, execution_status, error_code, last_updated_at,
    next_sync_at, consent_expires_at, consent_until, institution_health, checked_at
  )
  VALUES (
    p_user, p_item, p_label,
    p_status ->> 'item_status',
    p_status ->> 'execution_status',
    p_status ->> 'error_code',
    (p_status ->> 'last_updated_at')::timestamptz,
    (p_status ->> 'next_sync_at')::timestamptz,
    (p_status ->> 'consent_expires_at')::timestamptz,
    (p_status ->> 'consent_expires_at')::timestamptz,
    p_status ->> 'institution_health',
    now()
  )
  ON CONFLICT (user_id, item_id) DO UPDATE SET
    label = excluded.label,
    item_status = excluded.item_status,
    execution_status = excluded.execution_status,
    error_code = excluded.error_code,
    last_updated_at = excluded.last_updated_at,
    next_sync_at = excluded.next_sync_at,
    consent_expires_at = excluded.consent_expires_at,
    -- Only a consent in force says until when it was granted. Items recorded
    -- before this column that ended meanwhile: a consent lasts one year.
    consent_until = CASE
      WHEN excluded.consent_expires_at > now() THEN excluded.consent_expires_at
      WHEN excluded.consent_expires_at IS NULL THEN i.consent_until
      ELSE coalesce(i.consent_until, i.created_at + interval '1 year')
    END,
    institution_health = excluded.institution_health,
    checked_at = excluded.checked_at,
    updated_at = now()
  RETURNING i.space_id, i.space_source;
$$;
