import { activeFilters, EMPTY_SEARCH_QUERY, type SearchQuery } from '@/features/ledger/core/search'
import { AppShell } from '@cbrl/design'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CalendarDays } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchFiltersMenu } from './search-filters-menu'
import { sampleData } from './test-fixtures'

const TODAY = '2026-12-15'

function renderMenu(query: Partial<SearchQuery> = {}, data = sampleData()) {
  const full = { ...EMPTY_SEARCH_QUERY, ...query }
  const onChange = vi.fn()
  const onClear = vi.fn()
  const onToggleSelecting = vi.fn()
  render(
    <AppShell
      sections={[
        {
          label: '',
          items: [{ href: '/t', label: 'Transações', icon: CalendarDays, match: 'exact' }],
        },
      ]}
      pathname="/t"
      renderNavLink={(item, { children }) => <a href={item.href}>{children}</a>}
    >
      <SearchFiltersMenu
        data={data}
        query={full}
        chips={activeFilters(full, data).filter((c) => c.key !== 'text')}
        today={TODAY}
        range={{ min: '2026-01-01', max: '2027-12-31' }}
        selecting={false}
        onToggleSelecting={onToggleSelecting}
        onChange={onChange}
        onClear={onClear}
      />
    </AppShell>,
  )
  return { onChange, onClear, onToggleSelecting }
}

async function drill(filter: string) {
  await userEvent.click(screen.getByRole('button', { name: /^Filtros/ }))
  await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${filter}`) }))
}

describe('SearchFiltersMenu on phones', () => {
  const width = window.innerWidth
  afterEach(() => {
    window.innerWidth = width
  })

  it('opens from the round app bar button, which counts the filters', async () => {
    window.innerWidth = 390
    const { onToggleSelecting } = renderMenu({ kind: 'expense', status: 'paid' })
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Filtros (2)' }),
    )
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Selecionar' }))
    expect(onToggleSelecting).toHaveBeenCalledOnce()
  })
})

describe('SearchFiltersMenu', () => {
  it('shows the preset in use and picks another', async () => {
    const { onChange } = renderMenu({ from: '2026-12-01', to: '2026-12-31' })
    await drill('Período')
    expect(screen.getByRole('menuitemradio', { name: 'Este mês' })).toHaveAttribute(
      'data-state',
      'checked',
    )
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Qualquer data' }))
    expect(onChange).toHaveBeenCalledWith({ from: '', to: '' })
  })

  it('marks a hand-typed range as custom and applies a new one', async () => {
    const { onChange } = renderMenu({ from: '2026-02-03' })
    await drill('Período')
    expect(screen.getByRole('menuitemradio', { name: 'Personalizado…' })).toHaveAttribute(
      'data-state',
      'checked',
    )
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Personalizado…' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Período' }))
    expect(dialog.getByLabelText('De')).toHaveValue('03/02/2026')
    await userEvent.click(dialog.getByRole('button', { name: 'Aplicar' }))
    expect(onChange).toHaveBeenCalledWith({ from: '2026-02-03', to: '' })
  })

  it('ignores values outside each list', async () => {
    const { onChange } = renderMenu()
    await drill('Status')
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Pagos' }))
    await drill('Dinheiro')
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Benefícios' }))
    expect(onChange.mock.calls).toEqual([[{ status: 'paid' }], [{ money: 'benefit' }]])
  })

  it('hides Tag without tags and clears only when something is set', async () => {
    const data = sampleData()
    const { onClear } = renderMenu(
      {},
      { ...data, entries: data.entries.map((e) => ({ ...e, tags: [] })) },
    )
    await userEvent.click(screen.getByRole('button', { name: /^Filtros/ }))
    expect(screen.queryByRole('menuitem', { name: /^Tag/ })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Limpar filtros' })).toHaveAttribute(
      'data-disabled',
    )
    expect(onClear).not.toHaveBeenCalled()
  })
})
