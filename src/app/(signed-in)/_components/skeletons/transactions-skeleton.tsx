'use client'

import {
  ButtonSkeleton,
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import { InputGroup, InputGroupAddon, List, Main, Skeleton, Typography } from '@cbrl/design'
import { ListFilter, Search } from 'lucide-react'

/** Rows shown while loading: a screenful (the real page lists 50 per page). */
const ROWS = Array.from({ length: 12 }, (_, i) => i)

/** `/transacoes` loading: the header, the search bar and the list rows blank. */
export function TransactionsSkeleton() {
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        <div className="grid grid-cols-1 gap-4">
          {/* Phones: the app bar shows the title and the create action floats. */}
          <div className="flex items-start justify-between gap-3 max-md:sr-only">
            <div className="grid min-w-0 gap-1">
              <Typography variant="pageTitle" as="h1">
                <VisualText text="Transações" />
              </Typography>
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
            </div>
            <ButtonSkeleton label="Nova transação" />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <InputGroup className="sm:max-w-xs">
              <InputGroupAddon align="inline-start">
                <Search />
              </InputGroupAddon>
              {/* The input's box (h-8) with its placeholder, only visual. */}
              <span className="text-muted-foreground flex h-8 flex-1 items-center text-sm">
                <VisualText text="Buscar por descrição" />
              </span>
            </InputGroup>
            {/* Phones filter (and select) from the app bar menu. */}
            <div className="flex items-center gap-2 self-end max-md:hidden sm:self-auto">
              <ButtonSkeleton variant="outline" size="sm" icon={<ListFilter />} label="Filtros" />
            </div>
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
        </div>
      </Main>
    </>
  )
}
