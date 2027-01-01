'use client'

import {
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import { List, ListItemMedia, Main, PageHeader, Skeleton, StatCard } from '@cbrl/design'

const ROWS = Array.from({ length: 6 }, (_, i) => i)

/** `/patrimonio` loading: the real header over blank totals and rows. */
export function AssetsSkeleton() {
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        <PageHeader title="Patrimônio" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {['Patrimônio', 'Contas', 'Investimentos', 'Dívidas'].map((label) => (
            <StatCard
              key={label}
              label={<VisualText text={label} />}
              info="…"
              value={<MoneySkeleton sample="R$ 00.000,00" />}
            />
          ))}
        </div>
        <List
          items={ROWS}
          getKey={(i) => String(i)}
          section={() => ({ key: 'accounts', label: <VisualText text="Contas" /> })}
          renderItem={() => ({
            leading: (
              <ListItemMedia>
                <Skeleton className="size-5 rounded-md" />
              </ListItemMedia>
            ),
            title: <TextSkeleton sample="Nome da conta" />,
            description: <TextSkeleton sample="Banco" />,
            trailing: <MoneySkeleton sample="R$ 0.000,00" />,
          })}
        />
      </Main>
    </>
  )
}
