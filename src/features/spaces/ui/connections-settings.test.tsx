import { NEVER_CHECKED } from '@/features/bank-feed/core/health'
import type { ActionResult } from '@/features/ledger/core/action-result'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import type { Space } from '@/features/spaces/core/space'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectionName, feedAccountName, hasMovement, type FeedAccount } from './bank-connections'
import { ConnectionsSettings } from './connections-settings'

const assignFeedItemAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const linkFeedAccountAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const renameFeedAccountAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const mergeAccountsAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const previewMergeAction = vi.fn<(input: unknown) => Promise<unknown>>()
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  assignFeedItemAction: (i: unknown) => assignFeedItemAction(i),
  linkFeedAccountAction: (i: unknown) => linkFeedAccountAction(i),
  renameFeedAccountAction: (i: unknown) => renameFeedAccountAction(i),
  mergeAccountsAction: (i: unknown) => mergeAccountsAction(i),
  previewMergeAction: (i: unknown) => previewMergeAction(i),
}))
vi.mock('@/features/spaces/adapters/actions/connect-bank', () => ({}))
const renameAccountAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const deleteAccountAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const setAccountArchivedAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const addAccountAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/ledger/adapters/actions/accounts', () => ({
  addAccountAction: (i: unknown) => addAccountAction(i),
  deleteAccountAction: (i: unknown) => deleteAccountAction(i),
  renameAccountAction: (i: unknown) => renameAccountAction(i),
  setAccountArchivedAction: (i: unknown) => setAccountArchivedAction(i),
}))
const toast = { success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }
vi.mock('sonner', () => ({
  toast: { success: (m: string) => toast.success(m), error: (m: string) => toast.error(m) },
}))

const PERSONAL: Space = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Pessoal',
  kind: 'personal',
  icon: 'user',
  archived: false,
}
const SHOP: Space = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Loja',
  kind: 'business',
  icon: 'store',
  archived: false,
}

const feedAccount = (over: Partial<FeedAccount>): FeedAccount => ({
  id: 'f',
  name: 'BTG Banking',
  type: 'BANK',
  subtype: 'CHECKING_ACCOUNT',
  balanceCents: 0,
  accountId: null,
  mappingSource: null,
  entryCount: 0,
  transactionCount: 0,
  ...over,
})

/** Every space of these tests: a person's connection goes to any. */
const ALL_SPACES = [PERSONAL.id, SHOP.id]

const BTG = { id: 'b1', name: 'BTG', sort: 0, archived: false }
const managed = (over: Partial<ManagedAccount>): ManagedAccount => ({
  id: 'a1',
  bankId: BTG.id,
  bankName: BTG.name,
  name: 'Conta',
  type: 'checking',
  archived: false,
  balanceCents: 0,
  connected: false,
  numberHints: [],
  deletable: false,
  ...over,
})

type ScreenProps = ComponentProps<typeof ConnectionsSettings>
/** The screen of a space with only what the test is about. */
function Screen(props: Partial<ScreenProps>) {
  return (
    <ConnectionsSettings connections={[]} spaces={[PERSONAL]} banks={[]} accounts={[]} {...props} />
  )
}

/** Opens the "…" of an account and picks one of its actions. */
async function choose(account: string, action: string) {
  await userEvent.click(screen.getByRole('button', { name: `Opções de ${account}` }))
  await userEvent.click(await screen.findByRole('menuitem', { name: action }))
}

/** The desktop button and the phone's "+" are both in the tree. */
async function newAccount() {
  await userEvent.click(screen.getAllByRole('button', { name: 'Nova conta' })[0]!)
}

afterEach(() => vi.resetAllMocks())

describe('ConnectionsSettings', () => {
  it('says when there is no account yet', () => {
    render(<Screen connections={[]} spaces={[PERSONAL]} />)
    expect(screen.getByText(/^Nenhuma conta neste espaço\./)).toBeInTheDocument()
  })

  it('connects a bank, and again one that ended or that the bank refuses', async () => {
    const connect = vi.fn()
    const connection = (itemId: string, label: string, itemStatus: string) => ({
      itemId,
      destinations: ALL_SPACES,
      label,
      spaceId: PERSONAL.id,
      accounts: [],
      transactionCount: 0,
      feedAccounts: [],
      status: { ...NEVER_CHECKED, itemStatus, checkedAt: new Date().toISOString() },
    })
    const connections = [
      connection('i1', 'Inter', 'LOGIN_ERROR'),
      connection('i2', 'Nubank', 'DELETED'),
      connection('i3', 'Itaú', 'UPDATING'),
    ]
    const { rerender } = render(
      <Screen
        connections={connections}
        spaces={[PERSONAL]}
        connectBank={{ connect, busy: false }}
      />,
    )
    await userEvent.click(screen.getAllByRole('button', { name: 'Adicionar' })[0]!)
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Conectar banco' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reconectar Inter' }))
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar encerradas (1)' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reconectar Nubank' }))
    expect(connect).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('button', { name: 'Reconectar Itaú' })).not.toBeInTheDocument()

    // Not offered: neither.
    rerender(<Screen connections={connections} spaces={[PERSONAL]} />)
    expect(screen.queryByRole('button', { name: /onectar|Adicionar/ })).not.toBeInTheDocument()
  })

  it('shows each connection health next to its name, with the reason on hover', async () => {
    const checked = new Date(Date.now() - 60_000).toISOString()
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'Inter',
            spaceId: PERSONAL.id,
            accounts: [],
            transactionCount: 0,
            feedAccounts: [],
            status: {
              ...NEVER_CHECKED,
              itemStatus: 'LOGIN_ERROR',
              checkedAt: checked,
            },
          },
          {
            itemId: 'i2',
            destinations: ALL_SPACES,
            label: 'Nubank',
            spaceId: PERSONAL.id,
            accounts: [],
            transactionCount: 0,
            feedAccounts: [],
          },
        ]}
        spaces={[PERSONAL]}
      />,
    )
    const reconnect = 'Conexão: O banco pediu nova autorização: reconecte no Meu Pluggy'
    const inter = screen.getByRole('button', { name: reconnect })
    expect(inter).toHaveAttribute('data-level', 'error')
    // Never checked by the sync: a muted dot.
    const nubank = screen.getByRole('button', {
      name: 'Conexão: Ainda não verificada pela sincronização',
    })
    expect(nubank).toHaveAttribute('data-level', 'unknown')
    await userEvent.hover(inter)
    expect(
      (await screen.findAllByText('O banco pediu nova autorização: reconecte no Meu Pluggy'))
        .length,
    ).toBeGreaterThan(0)
  })

  it('folds away the connections the user ended, without an alert', async () => {
    const ended = {
      itemId: 'i1',
      destinations: ALL_SPACES,
      label: 'Inter',
      spaceId: PERSONAL.id,
      accounts: [],
      transactionCount: 0,
      feedAccounts: [],
      status: { ...NEVER_CHECKED, itemStatus: 'DELETED', checkedAt: new Date().toISOString() },
    }
    render(<Screen connections={[ended]} spaces={[PERSONAL]} />)
    expect(screen.getByText(/^Nenhuma conta neste espaço\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Conexão:/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Inter')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar encerradas (1)' }))
    const list = screen.getByRole('list', { name: 'Conexões encerradas' })
    expect(list).toHaveTextContent('Inter')
    expect(list).toHaveTextContent('As transações continuam no Fluxi')
    await userEvent.click(screen.getByRole('button', { name: 'Esconder encerradas' }))
    expect(screen.queryByText('Inter')).not.toBeInTheDocument()
  })

  it('names a connection after its institution, never "MeuPluggy"', () => {
    const base = { itemId: 'i', destinations: ALL_SPACES, spaceId: null, transactionCount: 0 }
    expect(
      connectionName(
        {
          ...base,
          label: 'MeuPluggy',
          accounts: [],
          feedAccounts: [feedAccount({ name: 'itau' }), feedAccount({ name: 'Itaú Click' })],
        },
        0,
      ),
    ).toBe('Itaú')
    expect(
      connectionName({ ...base, label: 'MeuPluggy', accounts: ['BTG+'], feedAccounts: [] }, 0),
    ).toBe('BTG Pactual')
    expect(connectionName({ ...base, label: 'MeuPluggy', accounts: [], feedAccounts: [] }, 2)).toBe(
      'Conexão 3',
    )
    expect(connectionName({ ...base, label: 'Nubank', accounts: [], feedAccounts: [] }, 0)).toBe(
      'Nubank',
    )
    expect(hasMovement({ transactionCount: 0, balanceCents: 0 })).toBe(false)
    expect(hasMovement({ transactionCount: 0, balanceCents: -1 })).toBe(true)
    expect(hasMovement({ transactionCount: 2, balanceCents: 0 })).toBe(true)
  })

  it('says when a card is blocked, and nothing of the latest movement', () => {
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'Nubank',
            spaceId: PERSONAL.id,
            accounts: ['Conta', 'Cartão'],
            transactionCount: 1,
            feedAccounts: [
              feedAccount({
                id: 'f1',
                name: 'Conta',
                transactionCount: 1,
              }),
              feedAccount({
                id: 'f2',
                name: 'Cartão',
                type: 'CREDIT',
                subtype: 'CREDIT_CARD',
                balanceCents: 100,
                cardStatus: 'blocked',
              }),
            ],
          },
        ]}
        spaces={[PERSONAL]}
      />,
    )
    expect(screen.getByText(/ · Cartão bloqueado/)).toBeInTheDocument()
    expect(screen.queryByText(/movimento/i)).not.toBeInTheDocument()
  })

  it('lists each connection with its space', () => {
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'MeuPluggy',
            spaceId: PERSONAL.id,
            accounts: ['Nubank Conta', 'Nubank Cartão'],
            transactionCount: 3,
            feedAccounts: [],
          },
          {
            itemId: 'i2',
            destinations: ALL_SPACES,
            label: null,
            spaceId: null,
            accounts: [],
            transactionCount: 0,
            feedAccounts: [],
          },
        ]}
        spaces={[PERSONAL, SHOP]}
      />,
    )
    const list = screen.getByRole('list', { name: 'Bancos' })
    const [first, second] = within(list).getAllByRole('listitem')
    expect(first).toHaveTextContent('Nubank')
    expect(first).not.toHaveTextContent('MeuPluggy')
    expect(first).toHaveTextContent('Nenhuma conta ainda')
    const space = within(first!).getByRole('combobox', { name: 'Espaço de Nubank' })
    expect(space).toHaveTextContent('Pessoal')
    expect(second).toHaveTextContent('Conexão 2')
    expect(second).toHaveTextContent('Não sincroniza')
    expect(within(second!).getByRole('combobox')).toHaveTextContent('Sem espaço')
  })

  it('tells accounts apart by the last 4 digits', () => {
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'BTG',
            spaceId: PERSONAL.id,
            accounts: [],
            transactionCount: 2,
            feedAccounts: [feedAccount({ transactionCount: 2, numberHint: '1234' })],
          },
        ]}
        spaces={[PERSONAL]}
      />,
    )
    expect(screen.getByText('••1234', { exact: false })).toBeInTheDocument()
  })

  it('names an account as the user did, without the digits shown beside it', () => {
    const btg = feedAccount({ name: 'BTG Pactual Digital', numberHint: '1234' })
    expect(feedAccountName(btg, 'BTG Pactual', { name: 'Viagem' })).toBe('Viagem')
    expect(feedAccountName(btg, 'BTG Pactual', { name: 'Cartão 1234' })).toBe('Cartão')
    expect(feedAccountName(btg, 'BTG Pactual', { name: '1234' })).toBe('1234')
    // Not in Fluxi: the bank's own name, without the bank.
    expect(feedAccountName(btg, 'BTG Pactual', null)).toBe('Digital')
    expect(feedAccountName({ ...btg, numberHint: null }, 'BTG Pactual', null)).toBe('Digital')
  })

  it('names a company connection "… Empresas" and keeps in sight an account in use', () => {
    render(
      <Screen
        connections={[
          {
            itemId: 'pj-in',
            destinations: ALL_SPACES,
            label: 'MeuPluggy',
            spaceId: SHOP.id,
            spaceSource: 'auto',
            accounts: ['Nubank'],
            transactionCount: 0,
            // Nothing moved yet, but it feeds a Fluxi account.
            feedAccounts: [
              feedAccount({ name: 'Nubank', holderType: 'company', accountId: 'fluxi' }),
            ],
          },
        ]}
        spaces={[PERSONAL, SHOP]}
        accounts={[managed({ id: 'fluxi', connected: true })]}
      />,
    )
    expect(screen.getByText('Nubank Empresas')).toBeInTheDocument()
    expect(screen.getByText('1 conta')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Contas de Nubank Empresas' })).toBeInTheDocument()
    expect(screen.queryByText('Sem movimento')).not.toBeInTheDocument()
  })

  it('assigns a connection to another space', async () => {
    assignFeedItemAction.mockResolvedValue({ ok: true })
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'Nubank',
            spaceId: null,
            accounts: [],
            transactionCount: 0,
            feedAccounts: [],
          },
        ]}
        spaces={[PERSONAL, SHOP]}
      />,
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de Nubank' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Loja' }))
    await waitFor(() =>
      expect(assignFeedItemAction).toHaveBeenCalledWith({ itemId: 'i1', spaceId: SHOP.id }),
    )
    expect(toast.success).toHaveBeenCalledWith('Conexão em Loja.')
  })

  it('asks before moving a connection with data, saying how much moves', async () => {
    assignFeedItemAction.mockResolvedValue({ ok: true })
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'Nubank',
            spaceId: PERSONAL.id,
            accounts: ['Nubank Conta', 'Nubank Cartão'],
            transactionCount: 1,
            feedAccounts: [],
          },
        ]}
        spaces={[PERSONAL, SHOP]}
      />,
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de Nubank' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Loja' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Mover “Nubank” para Loja?' })
    expect(dialog).toHaveTextContent('2 contas e 1 transação vão para o espaço Loja, e a conexão')
    expect(assignFeedItemAction).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mover' }))
    await waitFor(() =>
      expect(assignFeedItemAction).toHaveBeenCalledWith({ itemId: 'i1', spaceId: SHOP.id }),
    )
  })

  it('cancels a move and pauses without asking', async () => {
    assignFeedItemAction.mockResolvedValue({ ok: true })
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'Nubank',
            spaceId: PERSONAL.id,
            accounts: ['Nubank'],
            transactionCount: 0,
            feedAccounts: [],
          },
        ]}
        spaces={[PERSONAL, SHOP]}
      />,
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de Nubank' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Loja' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(assignFeedItemAction).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de Nubank' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Sem espaço' }))
    await waitFor(() =>
      expect(assignFeedItemAction).toHaveBeenCalledWith({ itemId: 'i1', spaceId: null }),
    )
  })

  it('folds the accounts without movement away', async () => {
    render(
      <Screen
        connections={[
          {
            itemId: 'i1',
            destinations: ALL_SPACES,
            label: 'MeuPluggy',
            spaceId: PERSONAL.id,
            accounts: [],
            transactionCount: 863,
            feedAccounts: [
              feedAccount({
                id: 'a',
                name: 'BTG Banking',
                transactionCount: 863,
                balanceCents: 86,
              }),
              feedAccount({ id: 'b', name: 'BTG Investimentos' }),
              feedAccount({ id: 'c', name: 'BTG Pactual Digital' }),
              feedAccount({ id: 'd', name: 'BTG+' }),
            ],
          },
        ]}
        spaces={[PERSONAL]}
      />,
    )
    // The total of the bank's accounts; the bank name is the card's only.
    expect(screen.getByText('4 contas')).toBeInTheDocument()
    const active = screen.getByRole('list', { name: 'Contas de BTG Pactual' })
    expect(within(active).getAllByRole('listitem')).toHaveLength(1)
    expect(active).toHaveTextContent(/^Conta corrente/)
    expect(active).toHaveTextContent('Não aparece no Fluxi')
    expect(screen.queryByText('Investimentos')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar (3)' }))
    const quiet = screen.getByRole('list', { name: 'Contas sem movimento de BTG Pactual' })
    expect(within(quiet).getAllByRole('listitem')).toHaveLength(3)
    expect(quiet).toHaveTextContent('Investimentos')
    expect(quiet).not.toHaveTextContent('BTG Pactual ·')
    await userEvent.click(screen.getByRole('button', { name: 'Esconder' }))
    expect(screen.queryByRole('list', { name: /sem movimento/ })).toBeNull()
  })

  describe('Conta no Fluxi', () => {
    const FEED = '00000000-0000-4000-8000-0000000000f1'
    const CHECKING = '00000000-0000-4000-8000-0000000000a1'
    const LABEL = 'BTG Pactual · Cartão'
    const connection = (accountId: string | null, entryCount: number) => ({
      itemId: 'i1',
      destinations: ALL_SPACES,
      label: 'MeuPluggy',
      spaceId: PERSONAL.id,
      accounts: ['BTG Cartão'],
      transactionCount: 4,
      feedAccounts: [
        feedAccount({
          id: FEED,
          name: 'BTG Cartão',
          type: 'CREDIT',
          subtype: 'CREDIT_CARD',
          balanceCents: 30000,
          accountId,
          entryCount,
          transactionCount: 4,
        }),
      ],
    })
    const official = managed({ id: 'card', name: 'Cartão', type: 'credit', connected: true })
    const accounts = [
      official,
      // Any hand-made one may be chosen, whatever its bank, kind or state.
      managed({ id: CHECKING, bankId: 'b2', bankName: 'Meu banco', name: 'Antiga' }),
      managed({ id: 'old', name: 'Velho', type: 'credit', archived: true }),
      managed({ id: 'fed', bankId: 'b3', bankName: 'Inter', connected: true }),
    ]
    const show = (feedAccountId: string | null, list = accounts, onChanged?: () => void) =>
      render(
        <Screen
          connections={[connection(feedAccountId, 4)]}
          spaces={[PERSONAL, SHOP]}
          banks={[
            BTG,
            { ...BTG, id: 'b2', name: 'Meu banco' },
            { ...BTG, id: 'b3', name: 'Inter' },
          ]}
          accounts={list}
          onChanged={onChanged}
        />,
      )
    const openMerge = async () => {
      await choose(LABEL, 'Juntar')
      await screen.findByRole('dialog', { name: 'Juntar em “BTG · Cartão”' })
    }
    const pick = async (name: string) => {
      await userEvent.click(screen.getByLabelText('Conta manual'))
      await userEvent.click(await screen.findByRole('option', { name }))
    }
    const options = async () => {
      await userEvent.click(screen.getByRole('button', { name: `Opções de ${LABEL}` }))
      return (await screen.findAllByRole('menuitem')).map((o) => o.textContent.trim())
    }

    it('gives an account of its own to a bank account that feeds none', async () => {
      linkFeedAccountAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      show(null, accounts, onChanged)
      expect(screen.getByText(/^-R\$\s300,00$/)).toBeInTheDocument()
      expect(await options()).toEqual(['Renomear', 'Usar no Fluxi'])
      await userEvent.click(screen.getByRole('menuitem', { name: 'Usar no Fluxi' }))
      await waitFor(() =>
        expect(linkFeedAccountAction).toHaveBeenCalledWith({ feedAccountId: FEED }),
      )
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
    })

    it('brings a hand-made account into the bank’s, after saying what moves', async () => {
      previewMergeAction.mockResolvedValue({ ok: true, moved: 1200, dropped: 1 })
      mergeAccountsAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      show('card', accounts, onChanged)
      // Its name in Fluxi, without the bank's.
      expect(screen.getByText('Cartão')).toBeInTheDocument()
      await openMerge()
      expect(screen.getByRole('button', { name: 'Juntar' })).toBeDisabled()
      await userEvent.click(screen.getByLabelText('Conta manual'))
      expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
        'Escolha…',
        'Meu banco · Antiga · Conta corrente',
        'BTG · Velho · Cartão de crédito · arquivada',
      ])
      await userEvent.click(
        screen.getByRole('option', { name: 'Meu banco · Antiga · Conta corrente' }),
      )
      const input = { fromId: CHECKING, intoId: 'card' }
      expect(previewMergeAction).toHaveBeenCalledWith(input)
      await screen.findByText('Não dá para desfazer.')
      const says = screen.getByRole('dialog')
      expect(says).toHaveTextContent(
        '1.200 transações vão para BTG · Cartão, e Meu banco · Antiga deixa de existir.',
      )
      expect(says).toHaveTextContent('1 transferência entre as duas será excluída.')
      await userEvent.click(screen.getByRole('button', { name: 'Juntar' }))
      await waitFor(() => expect(mergeAccountsAction).toHaveBeenCalledWith(input))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('starts over when the account is unchosen, and closes without merging', async () => {
      previewMergeAction.mockResolvedValue({ ok: true, moved: 1, dropped: 2 })
      show('card')
      await openMerge()
      await pick('BTG · Velho · Cartão de crédito · arquivada')
      expect(await screen.findByText(/1 transação vai para/)).toBeInTheDocument()
      expect(screen.getByText(/2 transferências entre as duas serão excluídas/)).toBeInTheDocument()
      await pick('Escolha…')
      expect(screen.queryByText(/vai para/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Juntar' })).toBeDisabled()
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(mergeAccountsAction).not.toHaveBeenCalled()
    })

    it('does not merge while the preview is refused', async () => {
      previewMergeAction.mockResolvedValue({ ok: false, error: 'Sessão expirada.' })
      show('card')
      await openMerge()
      await pick('Meu banco · Antiga · Conta corrente')
      expect(await screen.findByText('Sessão expirada.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Juntar' })).toBeDisabled()
    })

    it('offers it only with a hand-made account to bring', async () => {
      show('card', [official])
      expect(await options()).toEqual(['Renomear', 'Arquivar'])
    })
  })

  describe('contas', () => {
    const fed = managed({ id: 'fed', name: 'Conta corrente', connected: true, balanceCents: -100 })
    const byHand = managed({ id: 'hand', name: 'Cofre', type: 'investment' })
    const other = managed({ id: 'other', bankId: 'b2', bankName: 'Flash', name: 'Vale' })
    const banks = [BTG, { ...BTG, id: 'b2', name: 'Flash' }]
    const btg = (over = {}) => ({
      itemId: 'i1',
      destinations: ALL_SPACES,
      label: 'BTG',
      spaceId: PERSONAL.id,
      accounts: ['BTG Banking'],
      transactionCount: 1,
      feedAccounts: [feedAccount({ accountId: 'fed', numberHint: '4821', transactionCount: 1 })],
      ...over,
    })

    it('puts each account under its bank, connected or kept by hand', () => {
      render(
        <Screen
          connections={[btg()]}
          spaces={[PERSONAL, SHOP]}
          banks={banks}
          accounts={[fed, byHand, other]}
        />,
      )
      expect(screen.getByText('2 contas')).toBeInTheDocument()
      const [first, second] = within(
        screen.getByRole('list', { name: 'Contas de BTG Pactual' }),
      ).getAllByRole('listitem')
      // The name already says the kind; the balance goes on a line of its own.
      expect(first).toHaveTextContent(/^Conta corrente••4821Saldo -R\$\s1,00$/)
      expect(second).toHaveTextContent(/^Cofre.* · Manual\s*Saldo/)
      // A bank with no connection has no space to choose.
      const flash = screen.getByRole('list', { name: 'Contas de Flash' })
      expect(flash).toHaveTextContent('Vale')
      expect(flash).not.toHaveTextContent('Manual')
      expect(screen.getAllByRole('combobox')).toHaveLength(1)
    })

    it('offers no space to choose when there is nowhere else to go', () => {
      render(
        <Screen
          connections={[{ ...btg(), destinations: [PERSONAL.id] }]}
          spaces={[PERSONAL, SHOP]}
          banks={banks}
          accounts={[fed]}
        />,
      )
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    })

    it('joins a hand-made bank to the connection of the same name', () => {
      const twin = { ...BTG, id: 'b9', name: 'BTG Pactual' }
      const saved = managed({ id: 'saved', bankId: twin.id, bankName: twin.name, name: 'Cofre' })
      render(<Screen connections={[btg()]} banks={[BTG, twin]} accounts={[fed, saved]} />)
      expect(screen.getAllByRole('list', { name: /^Contas de/ })).toHaveLength(1)
      expect(screen.getByRole('list', { name: /^Contas de/ })).toHaveTextContent('Cofre')
    })

    it('keeps the accounts of a paused or ended connection in sight', () => {
      const ended = { ...NEVER_CHECKED, itemStatus: 'DELETED', checkedAt: new Date().toISOString() }
      const { rerender } = render(
        <Screen connections={[btg({ spaceId: null })]} banks={banks} accounts={[fed]} />,
      )
      expect(screen.getByText('Não sincroniza')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Opções de/ })).toBeInTheDocument()
      rerender(<Screen connections={[btg({ status: ended })]} banks={banks} accounts={[fed]} />)
      expect(screen.getByText('Conexão encerrada')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Opções de/ })).toBeInTheDocument()
      // Archived, it only has a place in "Arquivadas".
      rerender(
        <Screen connections={[btg()]} banks={banks} accounts={[{ ...fed, archived: true }]} />,
      )
      expect(screen.getByText('Contas arquivadas')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Opções de/ })).not.toBeInTheDocument()
    })

    it('says which accounts stay when the connection moves', async () => {
      render(
        <Screen
          connections={[btg()]}
          spaces={[PERSONAL, SHOP]}
          banks={banks}
          accounts={[fed, byHand]}
        />,
      )
      await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de BTG Pactual' }))
      await userEvent.click(await screen.findByRole('option', { name: 'Loja' }))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(
        '1 conta manual continua neste espaço.',
      )
    })

    it('renames an account', async () => {
      renameAccountAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      render(<Screen banks={banks} accounts={[other]} onChanged={onChanged} />)
      await choose('Flash · Vale', 'Renomear')
      const name = await screen.findByLabelText('Nome da conta')
      expect(name).toHaveValue('Vale')
      expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
      await userEvent.clear(name)
      expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
      await userEvent.type(name, ' Alimentação ')
      await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(renameAccountAction).toHaveBeenCalledWith({ id: 'other', name: 'Alimentação' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('leaves the name on "Cancelar"', async () => {
      render(<Screen banks={banks} accounts={[other]} />)
      await choose('Flash · Vale', 'Renomear')
      await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(renameAccountAction).not.toHaveBeenCalled()
    })

    it('archives after saying what stops counting, and closes once it is done', async () => {
      setAccountArchivedAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      render(<Screen connections={[btg()]} banks={banks} accounts={[fed]} onChanged={onChanged} />)
      await choose('BTG Pactual · Conta corrente 4821', 'Arquivar')
      const dialog = await screen.findByRole('alertdialog', { name: 'Arquivar “Conta corrente”?' })
      expect(dialog).toHaveTextContent('deixam de contar em qualquer lugar')
      expect(dialog).toHaveTextContent('O banco continua conectado e sincronizando')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Arquivar' }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(setAccountArchivedAction).toHaveBeenCalledWith({ id: 'fed', archived: true })
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })

    it('reports a refused archive, and archives nothing on "Cancelar"', async () => {
      setAccountArchivedAction.mockResolvedValue({ ok: false, error: 'Não deu.' })
      render(<Screen banks={banks} accounts={[other]} />)
      await choose('Flash · Vale', 'Arquivar')
      const dialog = await screen.findByRole('alertdialog')
      expect(dialog).not.toHaveTextContent('O banco continua conectado')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Arquivar' }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não deu.'))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      expect(setAccountArchivedAction).toHaveBeenCalledTimes(1)
    })

    it('tells two accounts with the same digits apart by the branch, and names one not in use', async () => {
      renameFeedAccountAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      const twin = { numberHint: '1111', type: 'BANK' }
      render(
        <Screen
          connections={[
            {
              itemId: 'i1',
              destinations: [PERSONAL.id],
              label: 'BTG',
              spaceId: PERSONAL.id,
              accounts: ['BTG Banking'],
              transactionCount: 1,
              feedAccounts: [
                feedAccount({ ...twin, id: 'f1', agency: '0001', accountId: 'a1' }),
                feedAccount({ ...twin, id: 'f2', agency: '0020', nickname: 'Encerrada' }),
                feedAccount({ ...twin, id: 'f3', agency: '0030', accountId: 'gone' }),
                feedAccount({ id: 'f4', agency: '0040', numberHint: '2222', accountId: 'a4' }),
              ],
            },
          ]}
          banks={[BTG]}
          accounts={[
            managed({ id: 'a1', name: 'Reserva', connected: true, numberHints: ['1111'] }),
            managed({ id: 'a4', name: 'Única', connected: true, numberHints: ['2222'] }),
            managed({ id: 'gone', name: 'Antiga', connected: true, archived: true }),
            managed({ id: 'hand', name: 'Cofre', archived: true }),
          ]}
          onChanged={onChanged}
        />,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Mostrar (1)' }))
      await userEvent.click(screen.getByRole('button', { name: 'Mostrar arquivadas (2)' }))
      const row = (name: string) =>
        screen.getAllByRole('listitem').findLast((item) => within(item).queryByText(name))
      expect(row('Reserva')).toHaveTextContent('Ag. 0001')
      expect(row('Encerrada')).toHaveTextContent('Ag. 0020 · Não aparece no Fluxi')
      expect(row('Antiga')).toHaveTextContent('Ag. 0030')
      // Its digits are enough; a hand-made one has no branch.
      expect(row('Única')).not.toHaveTextContent('Ag.')
      expect(row('Cofre')).not.toHaveTextContent('Ag.')

      await choose('BTG Pactual · Encerrada 1111', 'Renomear')
      const dialog = await screen.findByRole('dialog', { name: 'Renomear conta' })
      const field = within(dialog).getByLabelText('Nome da conta')
      expect(field).toHaveValue('Encerrada')
      await userEvent.clear(field)
      await userEvent.type(field, 'Corrente encerrada')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(renameFeedAccountAction).toHaveBeenCalledWith({
        feedAccountId: 'f2',
        name: 'Corrente encerrada',
      })
    })

    it('deletes an archived account only when nothing is in it', async () => {
      deleteAccountAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      render(
        <Screen
          banks={banks}
          accounts={[
            { ...byHand, archived: true, deletable: true },
            managed({ id: 'used', name: 'Usada', archived: true }),
          ]}
          onChanged={onChanged}
        />,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Mostrar arquivadas (2)' }))
      expect(screen.queryByRole('button', { name: 'Excluir Usada' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Excluir Cofre' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
      expect(deleteAccountAction).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('button', { name: 'Excluir Cofre' }))
      const dialog = await screen.findByRole('alertdialog', { name: 'Excluir “Cofre”?' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(deleteAccountAction).toHaveBeenCalledWith({ id: 'hand' })
    })

    it('stops using a bank account without movement, in use or archived', async () => {
      deleteAccountAction.mockResolvedValue({ ok: true })
      const idle = { connected: true, deletable: true }
      render(
        <Screen
          connections={[
            {
              itemId: 'i1',
              destinations: [PERSONAL.id],
              label: 'BTG',
              spaceId: PERSONAL.id,
              accounts: ['BTG Banking'],
              transactionCount: 0,
              feedAccounts: [feedAccount({ accountId: 'idle' })],
            },
          ]}
          banks={[BTG]}
          accounts={[
            managed({ ...idle, id: 'idle', name: 'Parada' }),
            managed({ ...idle, id: 'off', name: 'Inativa', archived: true }),
          ]}
        />,
      )
      await choose('BTG Pactual · Parada', 'Não usar no Fluxi')
      let dialog = await screen.findByRole('alertdialog', { name: 'Não usar “Parada” no Fluxi?' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Não usar' }))
      await waitFor(() => expect(dialog).not.toBeInTheDocument())
      expect(deleteAccountAction).toHaveBeenLastCalledWith({ id: 'idle' })

      await userEvent.click(screen.getByRole('button', { name: 'Mostrar arquivadas (1)' }))
      await userEvent.click(screen.getByRole('button', { name: 'Não usar Inativa no Fluxi' }))
      dialog = await screen.findByRole('alertdialog', { name: 'Não usar “Inativa” no Fluxi?' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Não usar' }))
      await waitFor(() => expect(dialog).not.toBeInTheDocument())
      expect(deleteAccountAction).toHaveBeenLastCalledWith({ id: 'off' })
    })

    it('folds the archived ones away at the end and brings one back', async () => {
      setAccountArchivedAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      render(
        <Screen
          banks={banks}
          accounts={[other, { ...byHand, archived: true }]}
          onChanged={onChanged}
        />,
      )
      expect(screen.queryByText('Cofre')).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Mostrar arquivadas (1)' }))
      expect(screen.getByRole('list', { name: 'Contas arquivadas' })).toHaveTextContent(
        'Investimento',
      )
      await userEvent.click(screen.getByRole('button', { name: 'Desarquivar Cofre' }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(setAccountArchivedAction).toHaveBeenCalledWith({ id: 'hand', archived: false })
      await userEvent.click(screen.getByRole('button', { name: 'Esconder arquivadas' }))
      expect(screen.queryByText('Cofre')).not.toBeInTheDocument()
    })
  })

  describe('nova conta', () => {
    it('is one of the two choices of the "+" for who can connect a bank', async () => {
      render(<Screen connectBank={{ connect: vi.fn(), busy: false }} />)
      await userEvent.click(screen.getAllByRole('button', { name: 'Adicionar' })[0]!)
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Conta manual' }))
      // No bank yet: the bank is typed, not picked.
      const dialog = await screen.findByRole('dialog', { name: 'Nova conta' })
      expect(within(dialog).getByLabelText('Banco')).toHaveRole('textbox')
    })

    it('creates the first account in a new bank', async () => {
      addAccountAction.mockResolvedValue({ ok: true })
      const onChanged = vi.fn()
      render(<Screen onChanged={onChanged} />)
      await newAccount()
      await userEvent.type(screen.getByLabelText('Banco'), 'Nubank')
      await userEvent.type(screen.getByLabelText('Nome da conta'), 'Conta corrente')
      await userEvent.type(screen.getByLabelText('Saldo inicial'), '-12,50')
      await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      expect(addAccountAction).toHaveBeenCalledWith(
        expect.objectContaining({
          newBankName: 'Nubank',
          name: 'Conta corrente',
          type: 'checking',
          openingBalanceCents: -1250,
        }),
      )
    })

    it('adds one to an existing bank, refusing a bad opening balance', async () => {
      addAccountAction.mockResolvedValue({ ok: true })
      render(<Screen banks={[BTG]} accounts={[managed({})]} />)
      await newAccount()
      await userEvent.type(screen.getByLabelText('Nome da conta'), 'Poupança')
      await userEvent.type(screen.getByLabelText('Saldo inicial'), 'abc')
      await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
      expect(screen.getByText('Saldo inicial inválido.')).toBeInTheDocument()
      expect(addAccountAction).not.toHaveBeenCalled()
      await userEvent.clear(screen.getByLabelText('Saldo inicial'))
      await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
      await waitFor(() =>
        expect(addAccountAction).toHaveBeenCalledWith(
          expect.objectContaining({ bankId: 'b1', newBankName: null, openingBalanceCents: 0 }),
        ),
      )
      await newAccount()
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
      expect(screen.queryByRole('dialog', { name: 'Nova conta' })).not.toBeInTheDocument()
    })
  })
})
