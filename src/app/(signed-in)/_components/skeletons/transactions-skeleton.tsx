'use client'

import {
  ButtonSkeleton,
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import { List, Main, Skeleton, Typography } from '@cbrl/design'
import { ListFilter, Search } from 'lucide-react'

/** Rows shown while loading: a screenful (the real page lists 50 per page). */
const ROWS = Array.from({ length: 12 }, (_, i) => i)

/** `/transacoes` loading: the header, the search bar and the list rows blank. */
export function TransactionsSkeleton() {
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        <>
          {/* Phones: the app bar shows the title and the create action floats. */}
          <div className="grid gap-3 max-md:sr-only">
            <Typography variant="pageTitle" as="h1">
              <VisualText text="Transações" />
            </Typography>
            <div className="flex items-center justify-end gap-2">
              <ButtonSkeleton variant="ghost" size="icon" icon={<Search />} label="" />
              <ButtonSkeleton variant="ghost" size="icon" icon={<ListFilter />} label="" />
              <ButtonSkeleton label="Nova transação" />
            </div>
          </div>
          <div className="text-muted-foreground flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
            <TextSkeleton sample="0000 transações" />
            <span className="flex gap-1.5 whitespace-nowrap">
              <VisualText text="Saldo" /> <MoneySkeleton sample="R$ 000.000,00" />
            </span>
            <span className="flex gap-1.5 whitespace-nowrap">
              <VisualText text="Entradas" /> <MoneySkeleton sample="R$ 0.000.000,00" />
            </span>
            <span className="flex gap-1.5 whitespace-nowrap">
              <VisualText text="Saídas" /> <MoneySkeleton sample="-R$ 000.000,00" />
            </span>
          </div>
          <List
            items={ROWS}
            getKey={(i) => String(i)}
            renderItem={() => ({
              leading: (
                <>
                  <Skeleton className="size-9 shrink-0 rounded-lg md:hidden" />
                  <Skeleton className="size-2.5 shrink-0 rounded-xs max-md:hidden" />
                </>
              ),
              title: <TextSkeleton sample="Descrição da transação" />,
              badge: (
                <span className="hidden gap-1 sm:flex">
                  <Skeleton className="h-5 w-16 rounded-4xl" />
                </span>
              ),
              description: <TextSkeleton sample="Banco · Conta · Categoria" />,
              meta: <TextSkeleton sample="00/00/00" />,
              trailing: <MoneySkeleton sample="-R$ 000,00" />,
            })}
          />
        </>
      </Main>
    </>
  )
}
