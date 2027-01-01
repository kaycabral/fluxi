import { activeFilters, EMPTY_SEARCH_QUERY, type SearchQuery } from '@/features/ledger/core/search'
import { AppShell } from '@cbrl/design'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CalendarDays } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchFiltersMenu } from './search-filters-menu'
import { IDS, sampleData } from './test-fixtures'

function renderMenu(query: Partial<SearchQuery> = {}, data = sampleData()) {
  const full = { ...EMPTY_SEARCH_QUERY, ...query }
  const onChange = vi.fn<(patch: Partial<SearchQuery>) => void>()
  const onClear = vi.fn()
  const { unmount } = render(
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
        screen="calendar"
        onChange={onChange}
        onClear={onClear}
      />
    </AppShell>,
  )
  return { onChange, onClear, unmount }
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
    renderMenu({ kind: 'expense', status: 'paid' })
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Filtros (2)' }),
    )
    expect(await screen.findByRole('menuitem', { name: /^Tipo/ })).toBeInTheDocument()
  })
})

describe('SearchFiltersMenu', () => {
  it('ignores values outside each list', async () => {
    const { onChange } = renderMenu()
    await drill('Status')
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Pagos' }))
    await drill('Origem')
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Manuais' }))
    expect(onChange.mock.calls).toEqual([[{ status: 'paid' }], [{ origin: 'manual' }]])
  })

  it('picks accounts and categories by group, and the other lists', async () => {
    const { onChange } = renderMenu()
    await drill('Categoria')
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Contas (todas)' }))
    await drill('Tipo')
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Saídas' }))
    await drill('Grupo')
    await userEvent.click(screen.getAllByRole('menuitemradio')[1]!)
    await drill('Tag')
    await userEvent.click(screen.getByRole('menuitemradio', { name: '#casa' }))
    await drill('Conta')
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Antiga' })).not.toBeInTheDocument()
    // Unchecking "all", then picking one, keeps only that one.
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Todas as contas' }))
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Conta Nu' }))
    expect(onChange).toHaveBeenLastCalledWith({ accounts: [IDS.nucc] })
    const keys = onChange.mock.calls.map(([patch]) => Object.keys(patch)[0])
    expect(keys).toEqual(['category', 'kind', 'budgetGroup', 'tag', 'accounts'])
    expect(onChange).toHaveBeenCalledWith({ category: 'g:Contas' })
    expect(onChange).toHaveBeenCalledWith({ kind: 'expense' })
    expect(onChange).toHaveBeenCalledWith({ tag: 'casa' })
  })

  it('starts the accounts over when the banks change', async () => {
    const { onChange } = renderMenu({ accounts: [IDS.cc] })
    await drill('Banco')
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Nubank' }))
    expect(onChange).toHaveBeenLastCalledWith({ banks: [IDS.btg], accounts: [] })
  })

  it('leaves out a bank whose accounts are all archived, unless it is chosen', async () => {
    const data = sampleData()
    const archived = {
      ...data,
      accounts: data.accounts.map((a) => (a.bankId === IDS.nu ? { ...a, archived: true } : a)),
    }
    const { unmount } = renderMenu({}, archived)
    await drill('Banco')
    expect(screen.getByRole('menuitemcheckbox', { name: 'BTG' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Nubank' })).not.toBeInTheDocument()
    unmount()
    renderMenu({ banks: [IDS.nu] }, archived)
    await drill('Banco')
    expect(screen.getByRole('menuitemcheckbox', { name: 'Nubank' })).toBeInTheDocument()
  })

  it('hides Tag without tags and offers clearing only when something is set', async () => {
    const data = sampleData()
    const { onClear } = renderMenu(
      {},
      { ...data, entries: data.entries.map((e) => ({ ...e, tags: [] })) },
    )
    await userEvent.click(screen.getByRole('button', { name: /^Filtros/ }))
    expect(screen.queryByRole('menuitem', { name: /^Tag/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Limpar filtros' })).not.toBeInTheDocument()
    expect(onClear).not.toHaveBeenCalled()
  })
})
