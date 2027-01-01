-- Category emoji (migration 20261211120000_category_emoji): default on seed,
-- group inheritance on insert, owner-only column update.
BEGIN;
SELECT plan(10);

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-0000000000e1', 'emoji-a@test.local', '{"full_name":"A"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'emoji-b@test.local', '{"full_name":"B"}');

SELECT is(
  (SELECT emoji FROM public.categories
   WHERE user_id = '00000000-0000-0000-0000-0000000000e1' AND name = 'Padaria'),
  '🛒', 'seeded categories take their main category default emoji');

UPDATE public.categories SET emoji = '🥖'
WHERE user_id = '00000000-0000-0000-0000-0000000000e1' AND group_name = 'Mercado';
INSERT INTO public.categories (user_id, space_id, group_name, name)
SELECT user_id, space_id, 'Mercado', 'Açougue' FROM public.categories
WHERE user_id = '00000000-0000-0000-0000-0000000000e1' AND name = 'Padaria';
SELECT is(
  (SELECT emoji FROM public.categories
   WHERE user_id = '00000000-0000-0000-0000-0000000000e1' AND name = 'Açougue'),
  '🥖', 'a new category inherits its group emoji');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);
SELECT throws_ok(
  $$UPDATE public.categories SET emoji = '💥' WHERE group_name = 'Mercado'$$,
  '42501', NULL, 'the emoji is not user-editable');
RESET ROLE;
SELECT is(
  (SELECT emoji FROM public.categories
   WHERE user_id = '00000000-0000-0000-0000-0000000000e1' AND name = 'Padaria'),
  '🥖', 'another user never reaches them');
SELECT throws_ok(
  $$UPDATE public.categories SET emoji = repeat('x', 17) WHERE name = 'Padaria'$$,
  '23514', NULL, 'the emoji length is checked');

SELECT is(public.default_category_emoji('Renda'), '💵', 'defaults are the Notion emoji');
SELECT is(public.default_category_emoji('Esportes'), '⚽', 'picked emoji for a group without one in Notion');
SELECT is(public.default_category_emoji('Transferências'), '🔁', 'bank-only groups have one too');
SELECT is(public.default_category_emoji('Doações'), '🤲', 'donations are two open hands');
SELECT is(public.default_category_emoji('Livre'), '🏷️', 'unknown group, a tag');

SELECT * FROM finish();
ROLLBACK;
