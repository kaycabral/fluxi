-- A color says one thing: green is money in, blue is a transfer, gray has no
-- budget group. No group wears those (nor what looks like them), and no two
-- groups of a space, archived ones included, share a color.

-- 1. The groups that exist: whoever has an allowed color first keeps it; the
-- others get the closest free one.
DO $$
DECLARE
  v_palette constant text[] := ARRAY['violet', 'orange', 'pink', 'yellow', 'teal', 'brown', 'plum', 'wine', 'rose', 'indigo'];
  v_group record;
  v_color text;
BEGIN
  -- Out of the way first, so the order of the updates does not matter.
  CREATE TEMP TABLE group_colors ON COMMIT DROP AS
  SELECT g.space_id, g.key, g.sort, g.archived_at,
    -- `sky`, `amber` and `fuchsia` were drawn as `blue`, `yellow` and `pink`.
    CASE g.color
      WHEN 'amber' THEN 'yellow'
      WHEN 'fuchsia' THEN 'pink'
      WHEN 'emerald' THEN 'teal'
      WHEN 'lime' THEN 'teal'
      WHEN 'blue' THEN 'brown'
      WHEN 'sky' THEN 'brown'
      ELSE g.color
    END AS wanted,
    g.color = ANY (v_palette) AS own,
    NULL::text AS color
  FROM public.budget_groups g;

  FOR v_group IN
    SELECT * FROM group_colors
    ORDER BY space_id, own DESC, (archived_at IS NOT NULL), sort, key
  LOOP
    SELECT c.color INTO v_color
    FROM unnest(v_palette) WITH ORDINALITY AS c (color, position)
    WHERE NOT EXISTS (
      SELECT 1 FROM group_colors t WHERE t.space_id = v_group.space_id AND t.color = c.color
    )
    ORDER BY c.color = v_group.wanted DESC, c.position
    LIMIT 1;
    IF v_color IS NULL THEN
      RAISE EXCEPTION 'space % has more budget groups than colors', v_group.space_id;
    END IF;
    UPDATE group_colors SET color = v_color
    WHERE space_id = v_group.space_id AND key = v_group.key;
  END LOOP;

  UPDATE public.budget_groups g SET color = t.color
  FROM group_colors t
  WHERE t.space_id = g.space_id AND t.key = g.key AND t.color <> g.color;
END;
$$;

-- 2. From now on (mirrors `GROUP_COLORS`).
ALTER TABLE public.budget_groups
  ADD CONSTRAINT budget_groups_color_check CHECK (color IN ('violet', 'orange', 'pink', 'yellow', 'teal', 'brown', 'plum', 'wine', 'rose', 'indigo')),
  ADD CONSTRAINT budget_groups_space_color_key UNIQUE (space_id, color);

-- 3. The spaces to come.
CREATE OR REPLACE FUNCTION public.seed_space_defaults(sid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  uid uuid;
  v_version uuid;
BEGIN
  SELECT s.user_id INTO uid FROM public.spaces s WHERE s.id = sid;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'unknown space %', sid;
  END IF;

  INSERT INTO public.budget_groups (user_id, space_id, key, name, color, goal, sort)
  VALUES
    (uid, sid, 'essential', 'Essencial', 'violet', 'limit', 0),
    (uid, sid, 'comfort', 'Conforto', 'orange', 'limit', 1),
    (uid, sid, 'guilt_free', 'Livre', 'pink', 'limit', 2),
    (uid, sid, 'education', 'Educação', 'teal', 'limit', 3),
    (uid, sid, 'investment', 'Investimento', 'brown', 'minimum', 4),
    (uid, sid, 'goals', 'Metas', 'yellow', 'minimum', 5)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.categories (user_id, space_id, group_name, name, default_budget_group, sort)
  VALUES
    (uid, sid, 'Renda', 'Salário', NULL, 0),
    (uid, sid, 'Renda', 'Décimo terceiro', NULL, 1),
    (uid, sid, 'Renda', 'Férias', NULL, 2),
    (uid, sid, 'Renda', 'Bônus', NULL, 3),
    (uid, sid, 'Renda', 'PPR', NULL, 4),
    (uid, sid, 'Renda', 'Benefícios', NULL, 5),
    (uid, sid, 'Renda', 'Dividendos', NULL, 6),
    (uid, sid, 'Renda', 'Juros recebidos', NULL, 7),
    (uid, sid, 'Renda', 'Outras receitas', NULL, 8),
    (uid, sid, 'Moradia', 'Pagamento de aluguel', 'essential', 9),
    (uid, sid, 'Moradia', 'Condomínio', 'essential', 10),
    (uid, sid, 'Moradia', 'IPTU', 'essential', 11),
    (uid, sid, 'Moradia', 'Manutenção e construção', 'essential', 12),
    (uid, sid, 'Moradia', 'Outros gastos com moradia', 'essential', 13),
    (uid, sid, 'Empréstimos', 'Financiamento de imóvel', 'essential', 14),
    (uid, sid, 'Empréstimos', 'Financiamento de veículo', 'essential', 15),
    (uid, sid, 'Empréstimos', 'Outros empréstimos', 'essential', 16),
    (uid, sid, 'Mercado', 'Supermercado e mercearia', 'essential', 17),
    (uid, sid, 'Mercado', 'Padaria', 'essential', 18),
    (uid, sid, 'Mercado', 'Feira livre', 'essential', 19),
    (uid, sid, 'Mercado', 'Outros gastos com mercado', 'essential', 20),
    (uid, sid, 'Contas', 'Energia elétrica', 'essential', 21),
    (uid, sid, 'Contas', 'Água e esgoto', 'essential', 22),
    (uid, sid, 'Contas', 'Internet', 'essential', 23),
    (uid, sid, 'Contas', 'Celular', 'essential', 24),
    (uid, sid, 'Contas', 'Gás', 'essential', 25),
    (uid, sid, 'Contas', 'Assinatura de serviços', 'essential', 26),
    (uid, sid, 'Contas', 'Outras contas', 'essential', 27),
    (uid, sid, 'Saúde', 'Farmácia', 'essential', 28),
    (uid, sid, 'Saúde', 'Médico', 'essential', 29),
    (uid, sid, 'Saúde', 'Dentista', 'essential', 30),
    (uid, sid, 'Saúde', 'Psicólogo', 'essential', 31),
    (uid, sid, 'Seguros', 'Plano de saúde', 'essential', 32),
    (uid, sid, 'Seguros', 'Seguro de automóvel', 'essential', 33),
    (uid, sid, 'Seguros', 'Seguro de vida', 'essential', 34),
    (uid, sid, 'Transporte', 'Combustível', 'essential', 35),
    (uid, sid, 'Transporte', 'Transporte por aplicativo', 'essential', 36),
    (uid, sid, 'Transporte', 'Estacionamento', 'essential', 37),
    (uid, sid, 'Transporte', 'Manutenção e reparo', 'essential', 38),
    (uid, sid, 'Transporte', 'IPVA e licenciamento', 'essential', 39),
    (uid, sid, 'Impostos', 'Imposto de renda', 'essential', 40),
    (uid, sid, 'Impostos', 'Outros impostos', 'essential', 41),
    (uid, sid, 'Comida e bebida', 'Restaurantes', 'guilt_free', 42),
    (uid, sid, 'Comida e bebida', 'Entrega', 'guilt_free', 43),
    (uid, sid, 'Comida e bebida', 'Cafeteria', 'guilt_free', 44),
    (uid, sid, 'Comida e bebida', 'Bares e álcool', 'guilt_free', 45),
    (uid, sid, 'Entretenimento', 'Cinema', 'guilt_free', 46),
    (uid, sid, 'Entretenimento', 'Ingressos e shows', 'guilt_free', 47),
    (uid, sid, 'Entretenimento', 'Associações e clubes', 'guilt_free', 48),
    (uid, sid, 'Entretenimento', 'Outros entretenimentos', 'guilt_free', 49),
    (uid, sid, 'Viagem', 'Hospedagem', 'guilt_free', 50),
    (uid, sid, 'Viagem', 'Passagem aérea e taxas', 'guilt_free', 51),
    (uid, sid, 'Viagem', 'Outros gastos com viagem', 'guilt_free', 52),
    (uid, sid, 'Compras', 'Vestuário e acessórios', 'comfort', 53),
    (uid, sid, 'Compras', 'Eletrônicos', 'comfort', 54),
    (uid, sid, 'Compras', 'Presentes', 'comfort', 55),
    (uid, sid, 'Compras', 'Apps de música e vídeo', 'comfort', 56),
    (uid, sid, 'Compras', 'Outras compras', 'comfort', 57),
    (uid, sid, 'Esportes', 'Academia', 'comfort', 58),
    (uid, sid, 'Esportes', 'Outros esportes', 'comfort', 59),
    (uid, sid, 'Cuidados pessoais', 'Salão ou barbearia', 'comfort', 60),
    (uid, sid, 'Cuidados pessoais', 'Outros cuidados pessoais', 'comfort', 61),
    (uid, sid, 'Educação', 'Cursos de idiomas', 'education', 62),
    (uid, sid, 'Educação', 'Mensalidade escolar', 'education', 63),
    (uid, sid, 'Educação', 'Outros gastos com educação', 'education', 64),
    (uid, sid, 'Investimentos', 'Renda fixa', 'investment', 65),
    (uid, sid, 'Investimentos', 'Renda variável', 'investment', 66),
    (uid, sid, 'Investimentos', 'Previdência privada', 'investment', 67),
    (uid, sid, 'Investimentos', 'Tesouro direto', 'investment', 68),
    (uid, sid, 'Gastos diversos', 'Cartão de crédito', 'essential', 69),
    (uid, sid, 'Gastos diversos', 'Boleto', 'essential', 70),
    (uid, sid, 'Gastos diversos', 'Outros gastos', 'essential', 71),
    (uid, sid, 'Gastos diversos', 'Reembolso', NULL, 72),
    (uid, sid, 'Animais de estimação', 'Petshop', 'essential', 73),
    (uid, sid, 'Animais de estimação', 'Veterinário', 'essential', 74)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.user_settings (space_id, user_id)
  VALUES (sid, uid)
  ON CONFLICT DO NOTHING;

  IF EXISTS (SELECT 1 FROM public.budget_versions WHERE space_id = sid) THEN
    RETURN;
  END IF;

  INSERT INTO public.budget_versions (user_id, space_id, starts_month)
  SELECT uid, sid, date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date
  RETURNING id INTO v_version;

  INSERT INTO public.budget_group_targets (version_id, user_id, space_id, budget_group, target_bps)
  SELECT v_version, uid, sid, d.key, d.target_bps
  FROM (
    VALUES
      ('essential', 5000),
      ('comfort', 1000),
      ('guilt_free', 1000),
      ('education', 500),
      ('investment', 2500)
  ) AS d (key, target_bps);
END;
$function$;
