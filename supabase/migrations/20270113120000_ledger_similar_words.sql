-- A search that finds nothing tries the nearest words the ledger has ("venesa"
-- finds what was saved as "veneza"): `ledger_similar_words` says which.

CREATE EXTENSION IF NOT EXISTS fuzzystrmatch WITH SCHEMA extensions;

CREATE FUNCTION public.ledger_similar_words(p_space_id uuid, p_words text[])
RETURNS text[]
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH said AS MATERIALIZED (
    -- The same texts, compared the same way, as `ledger_search`.
    SELECT lower(regexp_replace(
      normalize(concat_ws(' ', e.description, i.merchant_name, i.counterparty_name,
        i.bank_description, c.name, array_to_string(e.tags, ' ')), NFD),
      '[\u0300-\u036f\u005e\u0060\u00a8\u00af\u00b4\u00b7\u00b8]', '', 'g'
    )) AS key
    FROM public.entries e
    LEFT JOIN public.entry_bank_info i ON i.entry_id = e.id AND i.space_id = p_space_id
    LEFT JOIN public.categories c ON c.id = e.category_id AND c.space_id = p_space_id
    WHERE e.space_id = p_space_id
  ),
  vocabulary AS MATERIALIZED (
    SELECT t.word, char_length(t.word) AS size, count(*) AS uses
    FROM said, regexp_split_to_table(said.key, '[^[:alnum:]]+') AS t (word)
    WHERE char_length(t.word) BETWEEN 4 AND 40
    GROUP BY t.word
  )
  SELECT coalesce(array_agg(coalesce(near.word, w.word) ORDER BY w.position), '{}')
  FROM unnest(p_words) WITH ORDINALITY AS w (word, position)
  LEFT JOIN LATERAL (
    SELECT v.word
    FROM vocabulary v
    CROSS JOIN LATERAL (
      -- The whole word, or as much of it as was typed.
      SELECT least(
        extensions.levenshtein(w.word, v.word),
        extensions.levenshtein(w.word, left(v.word, char_length(w.word)))
      ) AS typos
    ) d
    WHERE char_length(w.word) BETWEEN 4 AND 40
      -- A number is a value or a document: the nearest one is another.
      AND w.word !~ '[0-9]'
      AND v.word !~ '[0-9]'
      AND v.size >= char_length(w.word) - 2
      AND d.typos <= CASE WHEN char_length(w.word) >= 8 THEN 2 ELSE 1 END
      AND NOT EXISTS (SELECT 1 FROM said WHERE strpos(said.key, w.word) > 0)
    ORDER BY d.typos, v.uses DESC, v.word
    LIMIT 1
  ) near ON true
$$;

COMMENT ON FUNCTION public.ledger_similar_words(uuid, text[]) IS
  'For each word no entry of the space says, the nearest one some entry does (1 typo, 2 from 8 letters on); the others come back as they are.';

REVOKE ALL ON FUNCTION public.ledger_similar_words(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ledger_similar_words(uuid, text[]) TO authenticated;
