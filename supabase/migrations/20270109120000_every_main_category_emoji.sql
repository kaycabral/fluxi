-- Every main category has an emoji: the three left without one, and a tag for
-- any name the function does not know.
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
    WHEN 'Doações' THEN '🎁'
    WHEN 'Tarifas financeiras' THEN '🧾'
    WHEN 'Transferências' THEN '🔁'
    ELSE '🏷️'
  END
$$;

UPDATE public.categories AS c
SET emoji = coalesce(
  (
    SELECT o.emoji FROM public.categories AS o
    WHERE o.space_id = c.space_id AND o.group_name = c.group_name AND o.emoji IS NOT NULL
    LIMIT 1
  ),
  public.default_category_emoji(c.group_name)
)
WHERE c.emoji IS NULL;
