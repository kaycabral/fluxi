-- The Notion import (its categories have sort 1000) left near copies of the
-- seeded ones. Each pair becomes one category: the seeded row stays, with its
-- rules and budget group, takes the entries of the imported one and the name
-- that was picked. Only where a space has both, so no other space changes.
DO $$
DECLARE
  v_pair record;
BEGIN
  FOR v_pair IN
    SELECT seeded.id AS keep_id, imported.id AS drop_id, seeded.space_id, p.final_name
    FROM (VALUES
      ('Contas', 'Água e esgosto', 'Água e esgoto', 'Água e esgoto'),
      ('Contas', 'Energia Elétrica', 'Energia elétrica', 'Energia elétrica'),
      ('Compras', 'Apps música e vídeo', 'Apps de música e vídeo', 'Apps de música e vídeo'),
      ('Cuidados pessoais', 'Salão de beleza ou barbearia', 'Salão ou barbearia', 'Salão ou barbearia'),
      ('Cuidados pessoais', 'Outros gastos com cuidados pessoais', 'Outros cuidados pessoais', 'Outros gastos com cuidados pessoais'),
      ('Impostos', 'Outros gastos com impostos', 'Outros impostos', 'Outros gastos com impostos'),
      ('Transporte', 'Licenciamento IPVA e DPVAT', 'IPVA e licenciamento', 'IPVA e licenciamento'),
      ('Transporte', 'Táxi e transporte por aplicativo', 'Transporte por aplicativo', 'Táxi e transporte por aplicativo')
    ) AS p (group_name, imported_name, seeded_name, final_name)
    JOIN public.categories imported
      ON imported.group_name = p.group_name AND imported.name = p.imported_name AND imported.sort = 1000
    JOIN public.categories seeded
      ON seeded.space_id = imported.space_id AND seeded.group_name = p.group_name
      AND seeded.name = p.seeded_name AND seeded.sort < 1000
  LOOP
    UPDATE public.entries SET category_id = v_pair.keep_id
    WHERE space_id = v_pair.space_id AND category_id = v_pair.drop_id;
    UPDATE public.categorization_rules SET category_id = v_pair.keep_id
    WHERE space_id = v_pair.space_id AND category_id = v_pair.drop_id;
    UPDATE public.party_categories SET category_id = v_pair.keep_id
    WHERE space_id = v_pair.space_id AND category_id = v_pair.drop_id;
    DELETE FROM public.categories WHERE id = v_pair.drop_id;
    UPDATE public.categories SET name = v_pair.final_name
    WHERE id = v_pair.keep_id AND name <> v_pair.final_name;
  END LOOP;
END;
$$;
