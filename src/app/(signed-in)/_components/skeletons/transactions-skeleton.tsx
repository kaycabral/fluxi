'use client'

import {
  ButtonSkeleton,
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
} from '@/app/(signed-in)/_components/skeletons/parts'
import {
  AppBarActions,
  AppBarButton,
  List,
  ListItemMedia,
  Main,
  PageHeader,
  SearchInput,
  Skeleton,
} from '@cbrl/design'
import { ListFilter, Plus, Search } from 'lucide-react'

/** Rows shown while loading: a screenful, two per day (the real page lists 50 per page). */
const ROWS = Array.from({ length: 12 }, (_, i) => i)

/**
 * `/transacoes` loading: the real header (title, search, filters and the
 * create action, inert) over the list as it lands — day headings, the
 * category mark, description, value and the paid toggle blank.
 */
export function TransactionsSkeleton() {
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        {/* Phones: the filters button the real menu portals to the app bar. */}
        <AppBarActions>
          <AppBarButton aria-label="Filtros" disabled tabIndex={-1}>
            <ListFilter />
          </AppBarButton>
        </AppBarActions>
        <PageHeader
          title="Transações"
          primaryAction={{ label: 'Nova transação', icon: Plus, shortcut: 'N', disabled: true }}
          toolbar={
            <>
              {/* Phones: the search is a field; larger screens: its icon. */}
              <SearchInput
                readOnly
                tabIndex={-1}
                placeholder="Buscar por descrição"
                containerClassName="md:hidden"
              />
              <span className="max-md:hidden">
                <ButtonSkeleton variant="ghost" size="icon" icon={<Search />} label="" />
              </span>
              <div className="flex items-center gap-2 max-md:hidden">
                <ButtonSkeleton variant="ghost" size="icon" icon={<ListFilter />} label="" />
              </div>
            </>
          }
        />
        <List
          items={ROWS}
          getKey={(i) => String(i)}
          section={(i) => {
            const day = String(Math.floor(i / 2))
            return { key: day, label: <TextSkeleton sample="Quinta-feira, 00 de setembro" /> }
          }}
          renderItem={() => ({
            leading: (
              <ListItemMedia>
                <Skeleton className="size-5 rounded-md" />
              </ListItemMedia>
            ),
            title: <TextSkeleton sample="Descrição da transação" />,
            badge: (
              <span className="hidden gap-1 sm:flex">
                <Skeleton className="h-5 w-16 rounded-4xl" />
              </span>
            ),
            description: <TextSkeleton sample="Banco · Conta · Categoria" />,
            stackTrailing: true,
            trailing: <MoneySkeleton sample="-R$ 000,00" />,
            actions: <Skeleton className="m-1.5 size-5 rounded-full" />,
          })}
        />
      </Main>
    </>
  )
}
