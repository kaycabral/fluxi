-- Only what is under "Renda" is income. "Reembolso" is money back, not
-- earned: it leaves that main category for "Gastos diversos", with no budget
-- group, and takes from the spending of its month.

-- 1. The spaces that exist: same category, same entries, new main category.
UPDATE public.categories c SET
  group_name = 'Gastos diversos',
  sort = coalesce((
    SELECT max(o.sort) FROM public.categories o
    WHERE o.space_id = c.space_id AND o.group_name = 'Gastos diversos'
  ), c.sort),
  emoji = coalesce((
    SELECT o.emoji FROM public.categories o
    WHERE o.space_id = c.space_id AND o.group_name = 'Gastos diversos' AND o.emoji IS NOT NULL
    LIMIT 1
  ), public.default_category_emoji('Gastos diversos'))
WHERE c.group_name = 'Renda' AND c.name = 'Reembolso'
  AND NOT EXISTS (
    SELECT 1 FROM public.categories o
    WHERE o.space_id = c.space_id AND o.group_name = 'Gastos diversos' AND o.name = 'Reembolso'
  );

-- 2. The spaces to come.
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
    (uid, sid, 'education', 'Educação', 'emerald', 'limit', 3),
    (uid, sid, 'investment', 'Investimento', 'blue', 'minimum', 4),
    (uid, sid, 'goals', 'Metas', 'amber', 'minimum', 5)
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

-- 3. `ledger_search`: an empty `p_category_group` keeps what has no category.
CREATE OR REPLACE FUNCTION public.ledger_search(
  p_space_id uuid,
  p_words text[] DEFAULT '{}',
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_kind public.entry_kind DEFAULT NULL,
  p_bank_ids uuid[] DEFAULT '{}',
  p_account_ids uuid[] DEFAULT '{}',
  p_benefit boolean DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_category_group text DEFAULT NULL,
  p_budget_group text DEFAULT NULL,
  p_tag text DEFAULT NULL,
  p_paid boolean DEFAULT NULL,
  p_cents_from bigint[] DEFAULT '{}',
  p_cents_to bigint[] DEFAULT '{}',
  p_from_bank boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH ruled AS MATERIALIZED (
    SELECT e.id FROM public.entries e WHERE e.space_id = p_space_id AND e.recurrence <> 'none'
    UNION SELECT p.entry_id FROM public.entry_parts p WHERE p.space_id = p_space_id
    UNION SELECT o.entry_id FROM public.entry_overrides o WHERE o.space_id = p_space_id
  ),
  chosen_accounts AS MATERIALIZED (
    SELECT a.id FROM public.accounts a
    WHERE a.space_id = p_space_id
      AND (cardinality(p_bank_ids) = 0 OR a.bank_id = ANY (p_bank_ids))
      AND (cardinality(p_account_ids) = 0 OR a.id = ANY (p_account_ids))
      AND (p_benefit IS NULL OR (a.type = 'benefit') = p_benefit)
  ),
  info AS MATERIALIZED (
    SELECT i.entry_id, i.merchant_name, i.counterparty_name, i.bank_description
    FROM public.entry_bank_info i WHERE i.space_id = p_space_id
  ),
  found AS MATERIALIZED (
    SELECT e.*, i.entry_id IS NOT NULL AS from_bank,
      i.merchant_name, i.counterparty_name, i.bank_description
    FROM public.entries e
    LEFT JOIN info i ON i.entry_id = e.id
    LEFT JOIN public.categories c ON c.id = e.category_id AND c.space_id = p_space_id
    LEFT JOIN ruled r ON r.id = e.id
    WHERE e.space_id = p_space_id
      AND (p_to IS NULL OR e.start_month <= p_to)
      AND (p_from IS NULL OR r.id IS NOT NULL OR e.start_month >= p_from)
      AND (p_kind IS NULL OR e.kind = p_kind)
      AND EXISTS (SELECT 1 FROM chosen_accounts a WHERE a.id IN (e.account_id, e.to_account_id))
      AND (p_category_id IS NULL OR e.category_id = p_category_id)
      AND (p_category_group IS NULL OR coalesce(c.group_name, '') = p_category_group)
      AND (p_budget_group IS NULL OR e.budget_group = p_budget_group)
      AND (p_from_bank IS NULL OR p_from_bank = (i.entry_id IS NOT NULL))
      AND (p_tag IS NULL OR p_tag = ANY (e.tags))
      AND (p_paid IS NULL OR r.id IS NOT NULL OR p_paid = EXISTS (
        SELECT 1 FROM public.occurrence_payments y WHERE y.entry_id = e.id AND y.month = e.start_month
      ))
      AND (cardinality(p_words) = 0 OR (
        -- As `searchKey` in the app: decomposed, without marks, lower case.
        SELECT bool_and(
          strpos(k.key, w.word) > 0
          -- A value: any occurrence of an entry with a rule may have it.
          OR (w.cents_from >= 0 AND (r.id IS NOT NULL OR abs(e.amount_cents) BETWEEN w.cents_from AND w.cents_to))
        )
        FROM (
          SELECT lower(regexp_replace(
            normalize(concat_ws(' ', e.description, i.merchant_name, i.counterparty_name,
              i.bank_description, c.name, array_to_string(e.tags, ' ')), NFD),
            '[\u0300-\u036f\u005e\u0060\u00a8\u00af\u00b4\u00b7\u00b8]', '', 'g'
          )) AS key
        ) k, unnest(p_words, p_cents_from, p_cents_to) AS w (word, cents_from, cents_to)
      ))
  )
  SELECT jsonb_build_object(
    'connected_account_ids', (
      SELECT coalesce(jsonb_agg(DISTINCT f.account_id), '[]') FROM public.bank_feed_accounts f
      WHERE f.space_id = p_space_id AND f.account_id IS NOT NULL
    ),
    'entries', (
      SELECT coalesce(jsonb_agg(
        to_jsonb(e) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY e.start_month, e.created_at, e.id), '[]') FROM found e
    ),
    'parts', (
      SELECT coalesce(jsonb_agg(to_jsonb(p) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY p.entry_id, p.sort, p.id), '[]')
      FROM public.entry_parts p JOIN found e ON e.id = p.entry_id WHERE p.space_id = p_space_id
    ),
    'overrides', (
      SELECT coalesce(jsonb_agg(to_jsonb(o) - ARRAY['user_id', 'space_id', 'created_at', 'updated_at']
        ORDER BY o.entry_id, o.month), '[]')
      FROM public.entry_overrides o JOIN found e ON e.id = o.entry_id WHERE o.space_id = p_space_id
    ),
    'payments', (
      SELECT coalesce(jsonb_agg(to_jsonb(y) - ARRAY['id', 'user_id', 'space_id', 'created_at']
        ORDER BY y.entry_id, y.month, y.id), '[]')
      FROM public.occurrence_payments y JOIN found e ON e.id = y.entry_id WHERE y.space_id = p_space_id
    )
  );
$$;
