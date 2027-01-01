import { describe, expect, it } from 'vitest'
import {
  assignFeedItemSchema,
  connectionsOfSpace,
  createSpaceSchema,
  destinationsOf,
  isSpaceIcon,
  pickActiveSpace,
  SPACE_ICON_LABELS,
  SPACE_ICONS,
  switcherSpaces,
  updateSpaceSchema,
  type Space,
} from './space'

const PERSONAL: Space = {
  id: 'p',
  name: 'Pessoal',
  kind: 'personal',
  icon: 'user',
  archived: false,
}
const SHOP: Space = { id: 's', name: 'Loja', kind: 'business', icon: 'store', archived: false }
const AGENCY: Space = { id: 'a', name: 'Agência', kind: 'business', icon: 'store', archived: false }
const OLD: Space = { id: 'o', name: 'Antiga', kind: 'business', icon: 'store', archived: true }
const ALL = [SHOP, OLD, PERSONAL, AGENCY]

describe('pickActiveSpace', () => {
  it('picks the requested space when it is one of the user’s active spaces', () => {
    expect(pickActiveSpace(ALL, 's')).toBe(SHOP)
  })

  it('falls back to the personal space for a missing, archived or foreign id', () => {
    expect(pickActiveSpace(ALL, undefined)).toBe(PERSONAL)
    expect(pickActiveSpace(ALL, 'o')).toBe(PERSONAL)
    expect(pickActiveSpace(ALL, 'someone-else')).toBe(PERSONAL)
  })

  it('returns null when the user has no personal space yet', () => {
    expect(pickActiveSpace([SHOP], 'x')).toBeNull()
  })
})

describe('switcherSpaces', () => {
  it('lists active spaces, personal first, then by name', () => {
    expect(switcherSpaces(ALL).map((s) => s.name)).toEqual(['Pessoal', 'Agência', 'Loja'])
  })
})

describe('schemas', () => {
  it('creates a space with any name and an optional icon, never choosing a kind', () => {
    expect(createSpaceSchema.safeParse({ name: ' Freela ' }).data).toEqual({
      name: 'Freela',
      icon: 'briefcase',
    })
    expect(createSpaceSchema.safeParse({ name: 'Casa', icon: 'house' }).data).toEqual({
      name: 'Casa',
      icon: 'house',
    })
    expect(createSpaceSchema.safeParse({ name: ' ' }).success).toBe(false)
    expect(createSpaceSchema.safeParse({ name: 'Casa', icon: 'rocket' }).success).toBe(false)
  })

  it('edits a space by id, name and a known icon', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    expect(updateSpaceSchema.safeParse({ id, name: ' Casa ', icon: 'house' }).data).toEqual({
      id,
      name: 'Casa',
      icon: 'house',
    })
    expect(updateSpaceSchema.safeParse({ id: 'x', name: 'Casa', icon: 'house' }).success).toBe(
      false,
    )
    expect(updateSpaceSchema.safeParse({ id, name: 'Casa' }).success).toBe(false)
  })

  it('offers ten icons, each with a label', () => {
    expect(SPACE_ICONS).toHaveLength(10)
    expect(SPACE_ICONS.every((icon) => isSpaceIcon(icon) && SPACE_ICON_LABELS[icon])).toBe(true)
    expect(isSpaceIcon('rocket')).toBe(false)
  })

  it('assigns a connection to a space id or to none', () => {
    expect(assignFeedItemSchema.safeParse({ itemId: 'i', spaceId: null }).success).toBe(true)
    expect(assignFeedItemSchema.safeParse({ itemId: 'i', spaceId: 'nope' }).success).toBe(false)
  })
})

describe('connectionsOfSpace', () => {
  const space = (id: string, over: Partial<Space> = {}): Space => ({
    id,
    name: id,
    kind: 'business',
    icon: 'store',
    archived: false,
    ...over,
  })
  const spaces = [
    space('me', { kind: 'personal' }),
    space('shop'),
    space('old', { archived: true }),
  ]
  const all = [
    { id: 'mine', spaceId: 'me', dataSpaceId: 'me' },
    { id: 'company', spaceId: 'shop', dataSpaceId: 'shop' },
    { id: 'paused-company', spaceId: null, dataSpaceId: 'shop' },
    { id: 'never-routed', spaceId: null, dataSpaceId: null },
    { id: 'of-archived', spaceId: 'old', dataSpaceId: 'old' },
  ]
  const shown = (id: string) => connectionsOfSpace(all, spaces, id).map((c) => c.id)

  it('shows each connection in one space only', () => {
    expect(shown('shop')).toEqual(['company', 'paused-company'])
    expect(shown('me')).toEqual(['mine', 'never-routed', 'of-archived'])
  })
})

describe('destinationsOf', () => {
  const space = (id: string, over: Partial<Space> = {}): Space => ({
    id,
    name: id,
    kind: 'business',
    icon: 'house',
    archived: false,
    ...over,
  })
  const spaces = [
    space('personal', { kind: 'personal' }),
    space('trip'),
    space('acme'),
    space('old', { archived: true }),
  ]
  const connection = (
    spaceId: string | null,
    holderType: string,
    dataSpaceId: string | null = null,
  ) => ({ spaceId, dataSpaceId, feedAccounts: [{ holderType }] })
  const mine = connection('personal', 'person')
  const company = connection('acme', 'company')
  const all = [mine, company]
  const ids = (c: typeof mine, list = all) => destinationsOf(c, list, spaces).map((s) => s.id)

  it("moves a person's connection among the spaces that are not a company's", () => {
    expect(ids(mine)).toEqual(['personal', 'trip'])
    // Paused: it can come back to any of them.
    expect(ids(connection(null, 'person'))).toEqual(['personal', 'trip'])
    expect(ids(mine, [mine])).toEqual(['personal', 'acme', 'trip'])
  })

  it("keeps a company's in its own space, also while paused", () => {
    expect(ids(company)).toEqual(['acme'])
    expect(ids(connection(null, 'company', 'acme'))).toEqual(['acme'])
  })
})
