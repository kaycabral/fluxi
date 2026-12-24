'use client'

import type { Month } from '@/features/ledger/core/month'
import type { BudgetVersion } from '@/features/ledger/core/types'
import type { LedgerData } from '@/features/ledger/core/view'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Typography } from '@cbrl/design'
import { BudgetGroupsCard } from './budget/groups-card'
import { BUDGET_WINDOW, TrafficLight } from './budget/traffic-light'
import { HistoryStatus } from './history-status'
import { useMonthsHistory } from './use-ledger-history'

/**
 * "Orçamento": the monthly traffic light, full width with the dashboard
 * widget's presentation and adaptive window (previous and current months, then
 * as many future months as fit; walked with arrows; each cell explains itself
 * on hover), below the budget groups and their targets per budget version.
 */
export function BudgetView({
  data: opened,
  versions,
  today,
}: {
  data: LedgerData
  versions: readonly BudgetVersion[]
  /** Current month. */
  today: Month
}) {
  const { data, failed, retry, showMonth } = useMonthsHistory(opened, today)
  return (
    <>
      {/* Phones: the app bar shows the title. */}
      <Typography variant="pageTitle" as="h1" className="max-md:sr-only">
        Orçamento
      </Typography>
      <>
        <BudgetGroupsCard
          budgetGroups={data.budgetGroups}
          versions={versions}
          today={today}
          data={data}
          onShow={showMonth}
        />
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle asChild>
              <h2>Semáforo mensal</h2>
            </CardTitle>
            <CardDescription>
              Planejado ÷ renda do mês, contra a versão do orçamento em vigor naquele mês. Passe o
              mouse num valor para ver a meta e a situação.
            </CardDescription>
          </CardHeader>
          <CardContent className="min-w-0">
            {failed && <HistoryStatus failed onRetry={retry} />}
            <TrafficLight
              data={data}
              versions={versions}
              today={today}
              span={BUDGET_WINDOW.span}
              before={BUDGET_WINDOW.before}
              onShow={showMonth}
            />
          </CardContent>
        </Card>
      </>
    </>
  )
}
