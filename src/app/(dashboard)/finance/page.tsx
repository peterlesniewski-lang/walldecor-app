import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { CompanyHealthView } from '@/components/shared/company-health-view'
import { CompanyProgressView } from '@/components/shared/company-progress-view'
import { buildPeriodHealth, buildPeriodProgress, parseHealthPeriod, salesPace } from '@/lib/finance/health-periods'
import { getWarsawBusinessDate } from '@/lib/hr/business-date'
import { buildCompanyHealth, type FinanceCostCenterId } from '@/lib/finance/company-health'
import { buildCostWarningSummary } from '@/lib/finance/cost-reporting'
import { buildRealizedCostSummary, costEventYearDateRange } from '@/lib/finance/realized-costs'
import { employerCostMonthsInScope, loadEmployerCostsForYear, maskEmployerCostsForRole, missingPeopleInMonth } from '@/lib/finance/employer-costs'
import { loadContractCostsForMonths } from '@/lib/finance/cost-contracts-data'
import { summarizeInvoicePayments } from '@/lib/finance/invoice-money'
import { isActiveInvoiceMoneyRow } from '@/lib/finance/invoice-money-scope'

interface PageProps {
  searchParams: Promise<{ year?: string; period?: string }>
}

/** Monthly revenue and realized costs of one year. */
async function loadYearHealth(year: number, currentMonth: number, role: string) {
  const [revenueActuals, actualCosts, costEvents, employerCosts, contractCosts] = await Promise.all([
    prisma.revenue.findMany({ where: { year } }),
    prisma.actualEntry.findMany({
      where: { year },
      include: { subCategory: { select: { isFixed: true } } },
    }),
    // Confidential costs count for every role: non-admins only ever receive percentages.
    prisma.costEvent.findMany({
      where: { status: 'APPROVED', eventDate: costEventYearDateRange(year) },
      include: {
        parts: {
          include: {
            tags: { include: { tag: true } },
            allocations: true,
          },
        },
      },
    }),
    loadEmployerCostsForYear(prisma, year),
    loadContractCostsForMonths(prisma, year, employerCostMonthsInScope(year)),
  ])

  const realizedCosts = buildRealizedCostSummary({
    year,
    actualEntries: actualCosts,
    costEvents,
    employerCosts: maskEmployerCostsForRole(employerCosts.rows, role),
    contractCosts,
  })

  const health = buildCompanyHealth({
    year,
    currentMonth,
    revenue: revenueActuals.map((entry) => ({
      costCenterId: entry.costCenterId as FinanceCostCenterId,
      month: entry.month,
      amount: entry.amount,
    })),
    expenses: realizedCosts.monthlyRows,
  })

  return { health, realizedCosts, employerCosts }
}

export default async function FinancePage({ searchParams }: PageProps) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')

  const role = session.user.role ?? 'EMPLOYEE'
  const isAdmin = role === 'ADMIN'
  const { year: yearParam, period: periodParam } = await searchParams
  const today = getWarsawBusinessDate()
  const year = yearParam ? parseInt(yearParam, 10) : today.year
  const inProgress = year === today.year
  const currentMonth = inProgress ? today.month : 12
  const period = parseHealthPeriod(periodParam)

  const [current, previous] = await Promise.all([
    loadYearHealth(year, currentMonth, role),
    loadYearHealth(year - 1, 12, role),
  ])
  const { health, employerCosts } = current
  const periodInput = { period, endMonth: currentMonth, health, previous: previous.health }

  if (!isAdmin) {
    return (
      <CompanyProgressView
        year={year}
        progress={buildPeriodProgress({ ...periodInput, inProgress })}
        pace={inProgress && period === 'month' ? salesPace(today) : null}
        inProgress={inProgress}
      />
    )
  }

  const [cashAccounts, ksefInboxCount, unpaidInvoices, warningInvoices] = await Promise.all([
    prisma.cashAccount.findMany({ where: { isActive: true }, orderBy: { order: 'asc' } }),
    prisma.ksefInvoice.count({ where: {
      status: { in: ['NEW', 'MAPPED'] }, invoiceImportDraft: { is: null },
    } }),
    prisma.ksefInvoice.findMany({
      where: { paymentStatus: { not: 'PAID' }, status: { not: 'IGNORED' } },
      select: {
        currency: true,
        grossAmount: true,
        reportingGrossAmount: true,
        paymentStatus: true,
        settledAmount: true,
        status: true,
        dueDate: true,
        documentStatus: true,
        invoiceImportDraft: { select: { state: true } },
      },
    }),
    prisma.ksefInvoice.findMany({
      select: {
        status: true,
        documentStatus: true,
        currency: true,
        grossAmount: true,
        reportingGrossAmount: true,
        invoiceImportDraft: { select: { state: true } },
      },
    }),
  ])

  const periodHealth = period === 'month' ? undefined : buildPeriodHealth(periodInput)
  const shownMonths = periodHealth?.months ?? [{ year, month: currentMonth }]
  const summaryOf = (monthYear: number) => (monthYear === year ? current : previous).realizedCosts
  const employerStatuses = shownMonths.map((row) => summaryOf(row.year).employerCostStatusByMonth[row.month - 1] ?? 'NONE')

  const cashByCurrency = Object.values(
    cashAccounts.reduce<Record<string, { currency: string; amount: number }>>((acc, account) => {
      acc[account.currency] ??= { currency: account.currency, amount: 0 }
      acc[account.currency].amount += account.balance
      return acc
    }, {})
  )
  const unpaidSummary = summarizeInvoicePayments(unpaidInvoices.filter(isActiveInvoiceMoneyRow))
  const warningSummary = buildCostWarningSummary(warningInvoices.filter(isActiveInvoiceMoneyRow))

  return (
    <CompanyHealthView
      health={health}
      periodHealth={periodHealth}
      cashByCurrency={cashByCurrency}
      ksefInboxCount={ksefInboxCount}
      unpaidInvoiceAmount={unpaidSummary.unpaid.plnAmount}
      unpaidInvoiceSummary={unpaidSummary.unpaid}
      unpaidInvoiceCount={unpaidSummary.unpaidCount}
      uncertainPaymentCount={unpaidSummary.uncertainPaymentCount}
      unclassifiedWarningAmount={warningSummary.plnAmount}
      unclassifiedWarningSummary={warningSummary}
      employerCost={{
        amount: shownMonths.reduce((total, row) => total + (summaryOf(row.year).employerCostsByMonth[row.month - 1] ?? 0), 0),
        status: employerStatuses.includes('ESTIMATE') ? 'ESTIMATE' : employerStatuses.includes('APPROVED') ? 'APPROVED' : 'NONE',
        missingCount: employerCosts.missingByMonth[currentMonth - 1] ?? 0,
        missingPeople: missingPeopleInMonth(employerCosts, currentMonth),
      }}
    />
  )
}
