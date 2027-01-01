'use client'

import {
  ButtonSkeleton,
  EntryMarkSkeleton,
  GroupName,
  LoadingStatus,
  MoneySkeleton,
  SKELETON_ROOT,
  TextSkeleton,
  TrafficLightSkeleton,
  useSkeletonGroups,
  useSkeletonMonth,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import { monthLabel } from '@/features/ledger/core/format'
import { BILLS_COUNT_CLASS, BILLS_PREVIEW, BILLS_TABS_CLASS } from '@/features/ledger/core/payments'
import { Heading } from '@/features/ledger/ui/dashboard/heading'
import {
  AppBarActions,
  AppBarButton,
  Button,
  ButtonGroup,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  cn,
  Main,
  PageHeader,
  Skeleton,
  StatCard,
  Tabs,
  TabsCount,
  TabsList,
  TabsTrigger,
} from '@cbrl/design'
import { ArrowRight, Check, ChevronDown, Eye, ListFilter } from 'lucide-react'

/** Only its "i" is drawn while loading: nothing opens. */
const INFO = '…'

/** The dashboard's budget window (`BUDGET_WINDOW`). */
const WINDOW = { span: 5, before: 0 }

/** A card's link ("Orçamento →"): the box of the real ghost `sm` button. */
function CardLink({ label }: { label: string }) {
  return (
    <CardAction>
      <span className="inline-flex h-7 items-center gap-1 px-2.5 text-xs font-medium [&_svg]:size-3.5">
        <VisualText text={label} /> <ArrowRight />
      </span>
    </CardAction>
  )
}

function Stat({
  label,
  hint = '',
  twoLines = false,
}: {
  label: React.ReactNode
  /** Sample of the line under the amount. */
  hint?: string
  twoLines?: boolean
}) {
  // The real `StatCard`, with the amount and the line under it blank.
  return (
    <StatCard
      label={typeof label === 'string' ? <VisualText text={label} /> : label}
      value={<MoneySkeleton sample="R$ 000.000,00" />}
      info={INFO}
      action={
        twoLines && (
          <Button
            variant="ghost"
            size="icon-lg"
            className="text-muted-foreground [&_svg]:size-5!"
            tabIndex={-1}
          >
            <Eye />
          </Button>
        )
      }
      hint={
        twoLines ? (
          // "Saldo hoje": the bank avatars, then the update status.
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Skeleton className="h-6 w-22 rounded-full" />
            <span>
              <TextSkeleton sample="Aguardando a 1ª sincronização" />
            </span>
          </span>
        ) : (
          <TextSkeleton sample={hint} />
        )
      }
    />
  )
}

/** "Contas" (upcoming bills) loading: the tabs line and a column of rows. */
function BillsSkeleton() {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <Heading info={INFO}>
          <VisualText text="Contas" />
        </Heading>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3">
          {/* The real tabs primitives (line variant), so every tab keeps its width. */}
          <Tabs>
            <TabsList variant="line" className={BILLS_TABS_CLASS}>
              {['Atrasadas', '7 dias', 'Este mês', 'Próximo mês'].map((tab) => (
                <TabsTrigger key={tab} value={tab} disabled tabIndex={-1}>
                  <VisualText text={tab} />
                  <TabsCount>
                    <span className={BILLS_COUNT_CLASS}>
                      <TextSkeleton sample="0" />
                    </span>
                  </TabsCount>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex flex-col gap-2">
            <ul className="divide-border @container divide-y">
              {Array.from({ length: BILLS_PREVIEW }, (_, i) => (
                // Same boxes as the real row (`BillList`): name and amount, then
                // date, account and category, the pay button group.
                <li key={i} className="-mx-2 flex items-center gap-2 px-2 py-2">
                  <EntryMarkSkeleton size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">
                        <TextSkeleton sample="Descrição" />
                      </span>
                      <span className="shrink-0 text-xs tabular-nums">
                        <TextSkeleton sample="R$ 0.000,00" />
                      </span>
                    </span>
                    <span className="block truncate text-xs">
                      <TextSkeleton sample="00/00" />{' '}
                      <Skeleton className="inline-block size-4 rounded-full align-middle" />{' '}
                      <TextSkeleton sample="Categoria" />
                    </span>
                  </span>
                  {/* `PayButton`: the real outline group, disabled (icon only until @sm). */}
                  <ButtonGroup className="ml-auto shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-8 px-0 @sm:w-24 @sm:px-3"
                      disabled
                      tabIndex={-1}
                    >
                      <Check />
                      <span className="hidden @sm:inline">
                        <VisualText text="Pagar" />
                      </span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-7 pl-2!"
                      disabled
                      tabIndex={-1}
                    >
                      <ChevronDown />
                    </Button>
                  </ButtonGroup>
                </li>
              ))}
            </ul>
            {/* The pager: "1–6 de N" and the arrows (outline icon-sm). */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs">
                <TextSkeleton sample="1–6 de 00" />
              </span>
              <div className="flex items-center gap-1">
                <Skeleton className="size-7" />
                <Skeleton className="size-7" />
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

/** `/painel` loading: the dashboard's cards with their data blank. */
export function DashboardSkeleton() {
  const month = useSkeletonMonth()
  const groups = useSkeletonGroups()
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        <>
          <PageHeader
            title="Painel"
            actions={
              <div className="flex items-center gap-2 max-md:hidden">
                <ButtonSkeleton variant="ghost" size="icon" icon={<ListFilter />} label="" />
              </div>
            }
          />

          <AppBarActions>
            <AppBarButton disabled tabIndex={-1} aria-hidden>
              <ListFilter />
            </AppBarButton>
          </AppBarActions>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Saldo hoje" twoLines />
            <Stat
              label={
                month === null ? (
                  <TextSkeleton sample="Fim de nov/26" />
                ) : (
                  <VisualText text={`Fim de ${monthLabel(month)}`} />
                )
              }
              hint="R$ 0.000,00 até o fim do mês"
            />
            <Stat label="Resultado do mês" hint="Entradas R$ 0.000,00 · Saídas -R$ 0.000,00" />
            <Stat label="Patrimônio" hint="Investimentos R$ 00.000,00 · Dívidas -R$ 0.000,00" />
          </section>

          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <Card className="min-w-0">
              <CardHeader>
                <Heading info={INFO}>
                  <VisualText text="Orçamento" />
                </Heading>
                <CardDescription>
                  <TextSkeleton sample="Novembro: 0 dentro, 0 perto e 0 fora da meta." />
                </CardDescription>
                <CardLink label="Orçamento" />
              </CardHeader>
              <CardContent className="min-w-0">
                <TrafficLightSkeleton span={WINDOW.span} before={WINDOW.before} />
              </CardContent>
            </Card>
            <BillsSkeleton />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-3">
            <Card className="h-88 min-w-0 lg:col-span-2">
              <CardHeader>
                <Heading info={INFO}>
                  <VisualText text="Saldo projetado" />
                </Heading>
                <CardDescription>
                  <VisualText text="Saldo de todas as contas no fim de cada mês." />
                </CardDescription>
                <CardLink label="Transações" />
              </CardHeader>
              <CardContent className="flex min-h-0 flex-1 flex-col">
                <Skeleton className="min-h-0 flex-1" />
              </CardContent>
            </Card>

            <Card className="min-h-88 min-w-0">
              <CardHeader>
                <Heading info={INFO}>
                  <>
                    {month === null ? (
                      <TextSkeleton sample="Grupos em nov/26" />
                    ) : (
                      <VisualText text={`Grupos em ${monthLabel(month)}`} />
                    )}
                  </>
                </Heading>
                <CardDescription>
                  <VisualText text="Planejado ÷ meta · renda " />
                  <TextSkeleton sample="0.000,00" />
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-3">
                  {groups.map((row) => (
                    <li key={row.key} className={cn('grid gap-1', row.hintClass)}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <GroupName group={row.group} />
                        <span className="shrink-0 text-xs tabular-nums">
                          <TextSkeleton sample="0.000,00 / 0.000,00" />
                        </span>
                      </div>
                      <Skeleton className="h-1.5 rounded-full" />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </>
      </Main>
    </>
  )
}
