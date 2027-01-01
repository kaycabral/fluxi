-- "BTG Investimentos" is not a bank: it is one of the accounts a BTG
-- connection brings. Accounts kept under a bank of that name move to the BTG
-- bank the same connection feeds, and the bank left empty goes away.
WITH fed AS (
  SELECT DISTINCT f.space_id, f.item_id, b.id AS bank_id,
    lower(btrim(b.name)) IN ('btg investimentos', 'btg pactual investimentos') AS investments,
    b.sort
  FROM public.bank_feed_accounts f
  JOIN public.accounts a ON a.id = f.account_id AND a.space_id = f.space_id
  JOIN public.banks b ON b.id = a.bank_id AND b.space_id = a.space_id
  WHERE lower(btrim(b.name)) LIKE 'btg%'
), target AS (
  SELECT DISTINCT ON (i.bank_id) i.bank_id AS from_id, m.bank_id AS into_id
  FROM fed i
  JOIN fed m ON m.space_id = i.space_id AND m.item_id = i.item_id AND NOT m.investments
  WHERE i.investments
  ORDER BY i.bank_id, m.sort, m.bank_id
), moved AS (
  UPDATE public.accounts a SET bank_id = t.into_id
  FROM target t WHERE a.bank_id = t.from_id
  RETURNING a.id
)
SELECT count(*) FROM moved;

DELETE FROM public.banks b
WHERE lower(btrim(b.name)) IN ('btg investimentos', 'btg pactual investimentos')
  AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.bank_id = b.id);

-- The account a new transaction starts in: the one with the most transactions
-- since `p_since` (the latest one wins a tie). Null = none lately.
CREATE FUNCTION public.usual_account(p_space_id uuid, p_since date)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT e.account_id
  FROM public.entries e
  JOIN public.accounts a ON a.id = e.account_id AND a.space_id = e.space_id
  WHERE e.space_id = p_space_id AND e.start_month >= p_since AND e.start_month <= current_date
    AND a.archived_at IS NULL
  GROUP BY e.account_id
  ORDER BY count(*) DESC, max(e.start_month) DESC, e.account_id
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.usual_account(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usual_account(uuid, date) TO authenticated;
