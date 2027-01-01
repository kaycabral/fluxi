import { describe, expect, it } from 'vitest'
import { sortCategories } from './category-order'

const names = (list: { groupName: string; name: string }[]) =>
  sortCategories(list).map((c) => `${c.groupName}/${c.name}`)

describe('sortCategories', () => {
  it('sorts the main ones and what is in each, "Outros…" always last', () => {
    expect(
      names([
        { groupName: 'Saúde', name: 'Terapia' },
        { groupName: 'Moradia', name: 'Outros gastos com moradia' },
        { groupName: 'Moradia', name: 'Telefone' },
        { groupName: 'Moradia', name: 'Água' },
        { groupName: 'Contas', name: 'Outras contas' },
        { groupName: 'Contas', name: 'Seguro' },
        { groupName: 'Águas', name: 'Rio' },
      ]),
    ).toEqual([
      'Águas/Rio',
      'Contas/Seguro',
      'Contas/Outras contas',
      'Moradia/Água',
      'Moradia/Telefone',
      'Moradia/Outros gastos com moradia',
      'Saúde/Terapia',
    ])
  })
})
