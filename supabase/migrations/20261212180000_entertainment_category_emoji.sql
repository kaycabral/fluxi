-- Main categories with no emoji in Notion; the owner had them picked.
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
    WHEN 'Entretenimento' THEN '🎬'
    WHEN 'Viagem' THEN '✈️'
    WHEN 'Esportes' THEN '⚽'
    WHEN 'Educação' THEN '📚'
    WHEN 'Animais de estimação' THEN '🐾'
    WHEN 'Gastos diversos' THEN '📅'
    WHEN 'Serviços' THEN '🛠'
  END
$$;
