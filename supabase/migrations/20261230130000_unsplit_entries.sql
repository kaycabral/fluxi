-- "Dividir em mais de uma data" is gone: a salary paid on two dates is two
-- monthly entries, each with its own day. Every split entry becomes one entry
-- per part: the original keeps its first part, each other part gets a copy,
-- and overrides and payments follow their part. What lands on each day is the
-- same before and after:
-- * a part is worth its share of the amount, floored; the last one takes the
--   leftover cents;
-- * a "mês seguinte" part landed one month after its occurrence, so its entry
--   starts, ends and carries its overrides and payments one month later.
--
-- `entry_parts` and `occurrence_payments.part_id` stay, empty, while the app
-- that reads them may still be live; a later migration drops them.

CREATE TEMP TABLE split_plan ON COMMIT DROP AS
SELECT p.id AS part_id, p.entry_id, p.label, p.day, p.bps,
  row_number() OVER w = 1 AS is_first,
  CASE WHEN row_number() OVER w = 1 THEN p.entry_id ELSE gen_random_uuid() END AS target_id,
  CASE WHEN p.next_month THEN interval '1 month' ELSE interval '0' END AS moves,
  -- The last part of a whole split is what the others leave.
  CASE WHEN row_number() OVER w = count(*) OVER t AND sum(p.bps) OVER t = 10000 THEN
    ARRAY(SELECT o.bps FROM public.entry_parts o WHERE o.entry_id = p.entry_id AND o.id <> p.id)
  END AS others
FROM public.entry_parts p
WINDOW t AS (PARTITION BY p.entry_id), w AS (PARTITION BY p.entry_id ORDER BY p.sort, p.id);

CREATE FUNCTION pg_temp.share_of(p_cents bigint, p_bps integer, p_others integer[]) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
  -- Never zero: an amount cannot be.
  SELECT sign(p_cents)::bigint * greatest(1, CASE
    WHEN p_others IS NULL THEN abs(p_cents) * p_bps / 10000
    ELSE abs(p_cents) - (SELECT coalesce(sum(abs(p_cents) * o / 10000), 0) FROM unnest(p_others) o)
  END)::bigint
$$;

-- An undo taken before this would bring a split entry back.
DELETE FROM public.undo_snapshots s
WHERE EXISTS (SELECT 1 FROM split_plan p WHERE p.entry_id = ANY (s.entry_ids));

CREATE TEMP TABLE split_overrides ON COMMIT DROP AS
SELECT o.* FROM public.entry_overrides o
WHERE o.entry_id IN (SELECT entry_id FROM split_plan);

DELETE FROM public.entry_overrides WHERE entry_id IN (SELECT entry_id FROM split_plan);

-- The copies first: they read the original as it was.
INSERT INTO public.entries
SELECT r.* FROM split_plan p
JOIN public.entries e ON e.id = p.entry_id
CROSS JOIN LATERAL jsonb_populate_record(null::public.entries, to_jsonb(e) || jsonb_build_object(
  'id', p.target_id,
  'description', left(e.description || ' (' || p.label || ')', 120),
  'amount_cents', pg_temp.share_of(e.amount_cents, p.bps, p.others),
  'day', p.day,
  'month_by', 'day',
  'start_month', (e.start_month + p.moves)::date,
  'end_month', (e.end_month + p.moves)::date
)) r
WHERE NOT p.is_first;

UPDATE public.entries e SET
  description = left(e.description || ' (' || p.label || ')', 120),
  amount_cents = pg_temp.share_of(e.amount_cents, p.bps, p.others),
  day = p.day,
  month_by = 'day',
  start_month = (e.start_month + p.moves)::date,
  end_month = (e.end_month + p.moves)::date
FROM split_plan p
WHERE p.is_first AND p.entry_id = e.id;

-- The day of an override never applied to a split entry: its parts had theirs.
INSERT INTO public.entry_overrides (entry_id, user_id, space_id, month, amount_cents, skipped, deleted)
SELECT p.target_id, o.user_id, o.space_id, (o.month + p.moves)::date,
  pg_temp.share_of(o.amount_cents, p.bps, p.others), o.skipped, o.deleted
FROM split_overrides o JOIN split_plan p ON p.entry_id = o.entry_id
WHERE o.amount_cents IS NOT NULL OR o.skipped;

-- A payment of the whole never matched a split entry (each part is paid on its own).
DELETE FROM public.occurrence_payments
WHERE part_id IS NULL AND entry_id IN (SELECT entry_id FROM split_plan);

UPDATE public.occurrence_payments y SET
  entry_id = p.target_id, part_id = NULL, month = (y.month + p.moves)::date
FROM split_plan p
WHERE p.part_id = y.part_id;

DELETE FROM public.entry_parts;

DROP FUNCTION pg_temp.share_of(bigint, integer, integer[]);
