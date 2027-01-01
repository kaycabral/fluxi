'use client'

import {
  EntryMarkSkeleton,
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import { List, Main, PageHeader, Skeleton } from '@cbrl/design'
import { Plus } from 'lucide-react'

const ROWS = Array.from({ length: 8 }, (_, i) => i)

/** `/assinaturas` loading: the real header, inert, over blank rows. */
export function SubscriptionsSkeleton() {
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        <PageHeader
          title="Assinaturas"
          primaryAction={{ label: 'Nova assinatura', icon: Plus, disabled: true }}
        />
        <List
          items={ROWS}
          getKey={(i) => String(i)}
          section={() => ({
            key: 'running',
            label: (
              <span className="flex items-baseline justify-between gap-3">
                <VisualText text="Ativas" />
                <TextSkeleton sample="R$ 000,00 por mês" />
              </span>
            ),
          })}
          renderItem={() => ({
            leading: <EntryMarkSkeleton />,
            title: <TextSkeleton sample="Nome da conta" />,
            description: (
              <span className="flex min-w-0 flex-col gap-x-3 sm:flex-row">
                <span>
                  <TextSkeleton sample="Próxima em 00/00/00" />
                </span>
                <span>
                  <TextSkeleton sample="Cadastrada por você" />
                </span>
              </span>
            ),
            meta: <Skeleton className="size-5 rounded-full" />,
            trailing: <MoneySkeleton sample="-R$ 000,00" />,
          })}
        />
      </Main>
    </>
  )
}
