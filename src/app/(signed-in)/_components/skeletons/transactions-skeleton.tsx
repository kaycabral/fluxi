'use client'

import {
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
} from '@/app/(signed-in)/_components/skeletons/parts'
import {
  FilterMenu,
  List,
  ListItemMedia,
  Main,
  PageHeader,
  Skeleton,
  ToolbarSearch,
} from '@cbrl/design'
import { Plus } from 'lucide-react'

/** Rows shown while loading: a screenful, two per day (the real page lists 50 per page). */
const ROWS = Array.from({ length: 12 }, (_, i) => i)

const noop = () => {}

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
        <PageHeader
          title="Transações"
          primaryAction={{ label: 'Nova transação', icon: Plus, shortcut: 'N', disabled: true }}
          toolbar={
            <>
              <ToolbarSearch
                value=""
                onSearch={noop}
                placeholder="Buscar por descrição"
                label="Buscar transações"
              />
              <div className="flex items-center gap-2 max-md:hidden">
                <FilterMenu filters={[]} activeCount={0} onClear={noop} />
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
