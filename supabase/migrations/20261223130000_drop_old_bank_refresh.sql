-- Contract of 20261223120000_bank_refresh_runs: the app no longer calls the
-- throttled refresh. The table only held the times of the last clicks.
DROP FUNCTION public.request_bank_refresh();
DROP FUNCTION public.bank_refresh_available_at();
DROP TABLE private.bank_refresh_requests;
ALTER TABLE public.bank_feed_items DROP COLUMN refresh_requested_at;
