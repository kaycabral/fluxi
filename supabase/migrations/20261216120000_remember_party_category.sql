-- Remembering a party's category through the Data API upserted every column,
-- but `authenticated` may only update `category_id` and `budget_group`: the
-- second choice for the same party and direction failed with 42501. This
-- function updates only those two on conflict.
CREATE FUNCTION public.remember_party_category(
  p_space_id uuid,
  p_party_key text,
  p_description_key text,
  p_kind text,
  p_category_id uuid DEFAULT NULL,
  p_budget_group text DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.party_categories
    (user_id, space_id, party_key, description_key, kind, category_id, budget_group)
  VALUES (
    auth.uid(), p_space_id, p_party_key, coalesce(p_description_key, ''), p_kind,
    p_category_id, p_budget_group
  )
  ON CONFLICT (space_id, party_key, description_key, kind) DO UPDATE
  SET category_id = excluded.category_id, budget_group = excluded.budget_group;
$$;
REVOKE EXECUTE ON FUNCTION public.remember_party_category(uuid, text, text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remember_party_category(uuid, text, text, text, uuid, text)
  TO authenticated;
