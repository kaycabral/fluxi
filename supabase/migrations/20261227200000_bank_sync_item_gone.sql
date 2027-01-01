-- A connection the user ended may no longer exist at Pluggy (`GET /items/{id}`
-- answers 404). Record that on the item the sync already knew, keeping its
-- label and when the bank last updated it; everything synced from it stays.
-- If the item answers again, `bank_sync_record_item` overwrites the status.
CREATE FUNCTION public.bank_sync_item_gone(p_user uuid, p_item text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.bank_feed_items
  SET item_status = 'DELETED', execution_status = NULL, error_code = NULL, next_sync_at = NULL,
      checked_at = now(), updated_at = now()
  WHERE user_id = p_user AND item_id = p_item;
$$;

REVOKE ALL ON FUNCTION public.bank_sync_item_gone(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_item_gone(uuid, text) TO service_role;
