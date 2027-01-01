/** Normalize a typed tag (`#Viagem 2027 ` → `viagem-2027`); empty when nothing is left. */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, '-').slice(0, 40)
}

/** A tag compared loosely: normalized and without accents (`#Viagem 2027` ~ `viagem-2027`). */
const tagKey = (tag: string) =>
  normalizeTag(tag)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')

const hasTag = (tags: readonly string[], tag: string) =>
  tags.some((other) => tagKey(other) === tagKey(tag))

/** Each tag once, compared loosely: the first spelling stays. */
export const uniqueTags = (tags: readonly string[]): string[] =>
  tags.filter((tag, i) => !hasTag(tags.slice(0, i), tag))

/** Add a tag once: one that differs only in accents or case is the same. */
export function addTag(tags: readonly string[], raw: string): string[] {
  const tag = normalizeTag(raw)
  if (tag === '' || hasTag(tags, tag) || tags.length >= 20) return [...tags]
  return [...tags, tag]
}

/** At most this many suggestions under the tags input. */
const TAG_SUGGESTIONS = 8

/**
 * The tags already in use that match what is being typed (loosely, see
 * {@link tagKey}) and are not on the entry yet, for the tags autocomplete.
 */
export function tagSuggestions(
  known: readonly string[],
  chosen: readonly string[],
  draft: string,
): string[] {
  const query = tagKey(draft)
  return known
    .filter((tag) => !hasTag(chosen, tag) && tagKey(tag).includes(query))
    .slice(0, TAG_SUGGESTIONS)
}

/**
 * Add what was typed or picked, reusing a tag already in use when it is the
 * same tag loosely: tags imported with their own spelling (`Cabral
 * Tecnologia`) are kept as they are instead of forking a `cabral-tecnologia`.
 */
export function addKnownTag(
  tags: readonly string[],
  known: readonly string[],
  raw: string,
): string[] {
  const key = tagKey(raw)
  const existing = key === '' ? undefined : known.find((tag) => tagKey(tag) === key)
  if (existing === undefined) return addTag(tags, raw)
  if (hasTag(tags, existing) || tags.length >= 20) return [...tags]
  return [...tags, existing]
}
