-- The default emoji of the main categories are the ones the user had in
-- Notion (the ledger's origin), not invented ones; categories without one
-- there get none. The emoji is not user-editable: the column grant goes.
CREATE OR REPLACE FUNCTION public.default_category_emoji(p_group_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_group_name
    WHEN 'Renda' THEN '💵'
    WHEN 'Moradia' THEN '🏠'
    WHEN 'Empréstimos' THEN '🏦'
    WHEN 'Mercado' THEN '🛒'
    WHEN 'Contas' THEN '📩'
    WHEN 'Saúde' THEN '💊'
    WHEN 'Seguros' THEN '🛡'
    WHEN 'Transporte' THEN '🚐'
    WHEN 'Impostos' THEN '📓'
    WHEN 'Comida e bebida' THEN '🍽'
    WHEN 'Compras' THEN '🛍'
    WHEN 'Cuidados pessoais' THEN '💆'
    WHEN 'Investimentos' THEN '💰'
    WHEN 'Gastos diversos' THEN '📅'
    WHEN 'Serviços' THEN '🛠'
  END
$$;

REVOKE UPDATE (emoji) ON public.categories FROM authenticated;
