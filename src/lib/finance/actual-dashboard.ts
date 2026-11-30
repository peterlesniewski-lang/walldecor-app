import { COST_CENTER_CHANNELS, CHANNEL_LABELS, type RevenueChannel } from '@/lib/validations/revenue'
import { buildMonthNet, type DashboardCostEvent, type DashboardRevenueBasis, type MonthNet } from '@/lib/finance/ceo-net'
import { FINANCE_COST_CENTERS, type FinanceCostCenterId } from '@/lib/finance/company-health'
import { buildRealizedCostSummary, isActualEntryInRealizedCostScope, isCostEventInRealizedCostScope, type RealizedActualEntryInput, type RealizedEmployerCostInput } from '@/lib/finance/realized-costs'
import { roundMoney } from '@/lib/finance/ksef-inbox'
import type { SubiektRevenueNetCell } from '@/lib/finance/revenue-net'

export interface DashboardPeriod { year: number; month: number }
export type DashboardSearchParams = { year?: string | string[]; month?: string | string[] }
export interface DashboardRevenue extends DashboardPeriod {
  costCenterId: string
  channel: string
  amount: number
  asOfDate?: string | null
}
export interface DashboardChannel {
  costCenterId: string
  channel: string
  label: string
  amount: number | null
  asOfDate: string | null
  status: 'missing' | 'unknown' | 'partial' | 'complete'
}
export interface DashboardMonth {
  month: number
  revenue: number | null
  costs: number
  result: number | null
  hasCosts: boolean
  periodClosed: boolean
  pendingDocumentCount: number
  costsConfirmed: boolean
  complete: boolean
  partialMonth: boolean
  futureMonth: boolean
  channels: DashboardChannel[]
  net: MonthNet
}
export interface DashboardInput {
  period: DashboardPeriod
  today: string
  revenue: DashboardRevenue[]
  previousRevenue: DashboardRevenue[]
  revenueBases?: DashboardRevenueBasis[]
  previousRevenueBases?: DashboardRevenueBasis[]
  /** Subiekt GT readings (mapped cells) of the selected year and of the compared month a year earlier. */
  subiektCells?: SubiektRevenueNetCell[]
  previousSubiektCells?: SubiektRevenueNetCell[]
  actualEntries: RealizedActualEntryInput[]
  costEvents: DashboardCostEvent[]
  previousActualEntries: RealizedActualEntryInput[]
  previousCostEvents: DashboardCostEvent[]
  /** Payroll employer cost per salon (ADMIN view, unmasked). */
  employerCosts?: RealizedEmployerCostInput[]
  previousEmployerCosts?: RealizedEmployerCostInput[]
  /** People in payroll whose employer cost is unknown, per month of the selected year. */
  employerCostMissingByMonth?: number[]
  /** Named people without employer cost, with the reason, per month of the selected year. */
  employerCostMissingPeople?: Array<{ month: number; label: string }>
  /** Cost contracts (fixed costs without invoice) per salon (ADMIN view). */
  contractCosts?: Array<{ month: number; costCenterId: string; amount: number }>
  previousContractCosts?: Array<{ month: number; costCenterId: string; amount: number }>
  waitingInvoices: Array<{ currency: string; grossAmount: number; reportingGrossAmount?: number | null }>
  /** Explicit company-level confirmation; never inferred from the existence of a cost row. */
  closedPeriods?: DashboardPeriod[]
  /** Active invoices/cost documents awaiting a decision, for both compared years. */
  pendingCostPeriods?: Array<DashboardPeriod & { count: number }>
}

export function dashboardToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Both routes use the same strict period contract; an invalid query never broadens the report. */
export function resolveDashboardPeriod(query: DashboardSearchParams, now = new Date()): { ok: true; period: DashboardPeriod } | { ok: false; error: string } {
  const today = dashboardToday(now)
  const currentYear = Number(today.slice(0, 4))
  const currentMonth = Number(today.slice(5, 7))
  const validYear = query.year === undefined || (typeof query.year === 'string' && /^\d{4}$/.test(query.year) && Number(query.year) >= 2020 && Number(query.year) <= 2100)
  const validMonth = query.month === undefined || (typeof query.month === 'string' && /^(0?[1-9]|1[0-2])$/.test(query.month))
  if (!validYear || !validMonth) return { ok: false, error: 'Wybierz rok od 2020 do 2100 i miesiąc od 1 do 12.' }
  const year = query.year === undefined ? currentYear : Number(query.year)
  const month = query.month === undefined ? (year === currentYear ? currentMonth : year < currentYear ? 12 : 1) : Number(query.month)
  return { ok: true, period: { year, month } }
}

function monthKey(year: number, month: number) { return `${year}-${String(month).padStart(2, '0')}` }
function sum(values: number[]) { return roundMoney(values.reduce((total, amount) => total + amount, 0)) }

function channelRows(rows: DashboardRevenue[], year: number, month: number, today: string): DashboardChannel[] {
  const expected = Object.entries(COST_CENTER_CHANNELS).flatMap(([costCenterId, channels]) => channels.map((channel) => ({ costCenterId, channel })))
  const extras = rows.filter((row) => !expected.some((item) => item.costCenterId === row.costCenterId && item.channel === row.channel))
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
  return [...expected, ...extras].map(({ costCenterId, channel }) => {
    const row = rows.find((item) => item.costCenterId === costCenterId && item.channel === channel)
    const asOfDate = row?.asOfDate ?? null
    const validDate = asOfDate != null && /^\d{4}-\d{2}-\d{2}$/.test(asOfDate)
      && asOfDate >= `${monthKey(year, month)}-01` && asOfDate <= lastDay && asOfDate <= today
    return {
      costCenterId, channel, label: CHANNEL_LABELS[channel as RevenueChannel] ?? channel,
      amount: row?.amount ?? null, asOfDate: validDate ? asOfDate : null,
      status: !row ? 'missing' : !validDate ? 'unknown' : asOfDate === lastDay ? 'complete' : 'partial',
    }
  })
}

/** Report values are actuals only. Presence and freshness are independent of the amount (including zero). */
export function buildActualDashboard(input: DashboardInput) {
  const { year, month } = input.period
  const realized = buildRealizedCostSummary({ year, actualEntries: input.actualEntries, costEvents: input.costEvents, employerCosts: input.employerCosts, contractCosts: input.contractCosts })
  const previousRealized = buildRealizedCostSummary({ year: year - 1, actualEntries: input.previousActualEntries, costEvents: input.previousCostEvents, employerCosts: input.previousEmployerCosts, contractCosts: input.previousContractCosts })
  const makeMonth = (reportYear: number, reportMonth: number, revenues: DashboardRevenue[], costs: typeof realized): DashboardMonth => {
    const rows = revenues.filter((row) => row.year === reportYear && row.month === reportMonth)
    const channels = channelRows(rows, reportYear, reportMonth, input.today)
    const revenue = rows.length ? sum(rows.map((row) => row.amount)) : null
    const amount = costs.totalCostsByMonth[reportMonth - 1]
    const hasCosts = costs.monthlyRows.some((row) => row.month === reportMonth)
    const partialMonth = monthKey(reportYear, reportMonth) === input.today.slice(0, 7)
    const futureMonth = monthKey(reportYear, reportMonth) > input.today.slice(0, 7)
    const periodClosed = (input.closedPeriods ?? []).some((period) => period.year === reportYear && period.month === reportMonth)
    const pendingDocumentCount = input.pendingCostPeriods === undefined
      ? (reportYear === year && reportMonth === month ? input.waitingInvoices.length : 0)
      : input.pendingCostPeriods.filter((period) => period.year === reportYear && period.month === reportMonth).reduce((total, period) => total + period.count, 0)
    const costsConfirmed = periodClosed && pendingDocumentCount === 0
    return {
      month: reportMonth, revenue, costs: amount, result: revenue === null ? null : roundMoney(revenue - amount), hasCosts,
      periodClosed, pendingDocumentCount, costsConfirmed,
      complete: channels.every((channel) => channel.status === 'complete') && costsConfirmed && !partialMonth && !futureMonth,
      partialMonth, futureMonth, channels,
      net: buildMonthNet({
        year: reportYear,
        month: reportMonth,
        revenueRows: rows.map((row) => ({ costCenterId: row.costCenterId, channel: row.channel, amount: row.amount })),
        bases: reportYear === year ? input.revenueBases ?? [] : input.previousRevenueBases ?? [],
        subiektCells: reportYear === year ? input.subiektCells ?? [] : input.previousSubiektCells ?? [],
        costEvents: (reportYear === year ? input.costEvents : input.previousCostEvents).filter((event) => event.status === 'APPROVED' && isCostEventInRealizedCostScope(event.eventDate) && event.eventDate.getUTCFullYear() === reportYear && event.eventDate.getUTCMonth() + 1 === reportMonth),
        legacyEntryCount: (reportYear === year ? input.actualEntries : input.previousActualEntries).filter((entry) => entry.year === reportYear && entry.month === reportMonth && isActualEntryInRealizedCostScope(entry.year, entry.month)).length,
        costsConfirmed,
        futureMonth,
        employerCosts: (reportYear === year ? input.employerCosts ?? [] : input.previousEmployerCosts ?? []).filter((row) => row.month === reportMonth),
        employerCostMissingCount: reportYear === year ? input.employerCostMissingByMonth?.[reportMonth - 1] ?? 0 : 0,
        contractCosts: (reportYear === year ? input.contractCosts ?? [] : input.previousContractCosts ?? []).filter((row) => row.month === reportMonth),
        employerCostMissingPeople: reportYear === year ? (input.employerCostMissingPeople ?? []).filter((row) => row.month === reportMonth).map((row) => row.label) : [],
      }),
    }
  }
  const yearMonths = Array.from({ length: 12 }, (_, index) => makeMonth(year, index + 1, input.revenue, realized))
  const months = yearMonths.slice(0, month)
  const selected = months[month - 1]
  const previous = makeMonth(year - 1, month, input.previousRevenue, previousRealized)
  const ytdRevenue = months.some((row) => row.revenue !== null) ? sum(months.map((row) => row.revenue ?? 0)) : null
  const ytdCosts = sum(months.map((row) => row.costs))
  const byCenter = FINANCE_COST_CENTERS.map((costCenterId: FinanceCostCenterId) => {
    const rows = input.revenue.filter((row) => row.year === year && row.month === month && row.costCenterId === costCenterId)
    const revenue = rows.length ? sum(rows.map((row) => row.amount)) : costCenterId === 'GLOBAL' ? 0 : null
    const costRows = realized.monthlyRows.filter((row) => row.month === month && row.costCenterId === costCenterId)
    const costs = sum(costRows.map((row) => row.amount))
    return {
      costCenterId, revenue, costs, result: revenue === null ? null : roundMoney(revenue - costs),
      complete: selected.channels.filter((row) => row.costCenterId === costCenterId).every((row) => row.status === 'complete') && selected.costsConfirmed && !selected.partialMonth && !selected.futureMonth,
      net: selected.net.centers.find((center) => center.costCenterId === costCenterId) ?? selected.net.centers[0],
    }
  })
  const unconverted = new Map<string, number>()
  let waitingPln = 0
  for (const invoice of input.waitingInvoices) {
    if (invoice.reportingGrossAmount != null) waitingPln += invoice.reportingGrossAmount
    else if (invoice.currency === 'PLN') waitingPln += invoice.grossAmount
    else unconverted.set(invoice.currency, (unconverted.get(invoice.currency) ?? 0) + invoice.grossAmount)
  }
  const ytdNetMonths = months.filter((row) => !row.futureMonth && row.net.resultNet !== null && row.net.revenueNet !== null && row.net.costsNet !== null)
  const ytdNetOmitted = months.filter((row) => row.futureMonth || row.net.resultNet === null).map((row) => row.month)
  return {
    period: input.period, today: input.today, selected, months, yearMonths, byCenter,
    ytd: { revenue: ytdRevenue, costs: ytdCosts, result: ytdRevenue === null ? null : roundMoney(ytdRevenue - ytdCosts), complete: months.every((row) => row.complete) },
    ytdNet: {
      revenue: ytdNetMonths.length ? sum(ytdNetMonths.map((row) => row.net.revenueNet ?? 0)) : null,
      costs: ytdNetMonths.length ? sum(ytdNetMonths.map((row) => row.net.costsNet ?? 0)) : null,
      result: ytdNetMonths.length ? sum(ytdNetMonths.map((row) => row.net.resultNet ?? 0)) : null,
      complete: months.length > 0 && ytdNetOmitted.length === 0,
      omittedMonths: ytdNetOmitted,
    },
    yoy: selected.complete && previous.complete ? { previous, revenueDelta: roundMoney(selected.revenue! - previous.revenue!), resultDelta: roundMoney(selected.result! - previous.result!) } : null,
    yoyNet: selected.complete && previous.complete && selected.net.resultNet !== null && previous.net.resultNet !== null && selected.net.revenueNet !== null && previous.net.revenueNet !== null
      ? { revenueDelta: roundMoney(selected.net.revenueNet - previous.net.revenueNet), resultDelta: roundMoney(selected.net.resultNet - previous.net.resultNet) }
      : null,
    yoyReason: selected.partialMonth ? 'Miesiąc w toku — bez porównania z pełnym miesiącem poprzedniego roku.' : 'Brak porównywalnych pełnych danych rzeczywistych za oba miesiące: wymagane pełne przychody oraz potwierdzone koszty zamkniętych okresów bez oczekujących dokumentów.',
    waiting: { count: input.waitingInvoices.length, plnAmount: roundMoney(waitingPln), unconverted: [...unconverted].map(([currency, amount]) => ({ currency, amount: roundMoney(amount) })) },
  }
}

export type ActualDashboardModel = ReturnType<typeof buildActualDashboard>
