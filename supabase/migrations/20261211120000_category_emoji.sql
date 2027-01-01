-- Emoji of a main category (`group_name`): every category of a group carries
-- the same one, so the lists can show what is categorized at a glance. Edited
-- by the user (column grant below); null = none chosen.
ALTER TABLE public.categories
  ADD COLUMN emoji text
  CONSTRAINT categories_emoji_length CHECK (emoji IS NULL OR char_length(emoji) BETWEEN 1 AND 16);

GRANT UPDATE (emoji) ON public.categories TO authenticated;

-- Default emoji of the main categories the app seeds; null for any other name.
CREATE FUNCTION public.default_category_emoji(p_group_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_group_name
    WHEN 'Renda' THEN '💰'
    WHEN 'Moradia' THEN '🏠'
    WHEN 'Empréstimos' THEN '🏦'
    WHEN 'Mercado' THEN '🛒'
    WHEN 'Contas' THEN '🧾'
    WHEN 'Saúde' THEN '🩺'
    WHEN 'Seguros' THEN '🛡️'
    WHEN 'Transporte' THEN '🚗'
    WHEN 'Impostos' THEN '🏛️'
    WHEN 'Comida e bebida' THEN '🍽️'
    WHEN 'Entretenimento' THEN '🎬'
    WHEN 'Viagem' THEN '✈️'
    WHEN 'Compras' THEN '🛍️'
    WHEN 'Esportes' THEN '⚽'
    WHEN 'Cuidados pessoais' THEN '💅'
    WHEN 'Educação' THEN '🎓'
    WHEN 'Investimentos' THEN '📈'
    WHEN 'Gastos diversos' THEN '📦'
    WHEN 'Animais de estimação' THEN '🐾'
  END
$$;

REVOKE EXECUTE ON FUNCTION public.default_category_emoji(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.default_category_emoji(text) TO authenticated, service_role;

-- A new category takes its group's emoji (or the default one for the name).
CREATE FUNCTION public.categories_fill_emoji()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.emoji IS NULL THEN
    NEW.emoji := coalesce(
      (
        SELECT c.emoji FROM public.categories c
        WHERE c.space_id = NEW.space_id AND c.group_name = NEW.group_name AND c.emoji IS NOT NULL
        LIMIT 1
      ),
      public.default_category_emoji(NEW.group_name)
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.categories_fill_emoji() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER categories_fill_emoji
  BEFORE INSERT ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.categories_fill_emoji();
