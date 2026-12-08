import { getPolishHolidays } from '@/lib/hr/constants'
import type { CompanyHealth, FinanceCostCenterId, HealthPeriodResult } from './company-health'

export const HEALTH_PERIODS = [
  { id: 'month', label: 'Miesiąc' },
  { id: '3m', label: '3 miesiące' },
  { id: '6m', label: '6 miesięcy' },
  { id: 'year', label: 'Rok' },
] as const

export type HealthPeriodId = (typeof HEALTH_PERIODS)[number]['id']
export type HealthCardId = FinanceCostCenterId | 'COMPANY'
export interface PeriodMonth { year: number; month: number }
export interface MonthPercent extends PeriodMonth { percent: number | null }

export interface PeriodCard {
  revenue: number
  expenses: number
  result: number
  percent: number | null
  monthly: MonthPercent[]
}

export interface PeriodHealth {
  period: HealthPeriodId
  months: PeriodMonth[]
  cards: Record<HealthCardId, PeriodCard>
}

/** What a non-admin may receive: shares of the threshold, never amounts. */
export interface PeriodProgress {
  period: HealthPeriodId
  months: PeriodMonth[]
  cards: Record<HealthCardId, { percent: number | null; monthly: MonthPercent[] }>
}

interface PeriodInput {
  period: HealthPeriodId
  /** Last month of the period within `health.year`. */
  endMonth: number
  health: CompanyHealth
  /** The year before `health.year`: rolling periods and the cost average reach back into it. */
  previous: CompanyHealth
}

const CARD_IDS: HealthCardId[] = ['COMPANY', 'JAG', 'PUL', 'GLOBAL']
const AVERAGE_MONTHS = 3

export function parseHealthPeriod(value: string | undefined): HealthPeriodId {
  return HEALTH_PERIODS.find((period) => period.id === value)?.id ?? 'month'
}

function monthsBack({ year, month }: PeriodMonth, offset: number): PeriodMonth {
  const index = year * 12 + month - 1 - offset
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function periodMonths(period: HealthPeriodId, year: number, endMonth: number): PeriodMonth[] {
  const length = { month: 1, '3m': 3, '6m': 6, year: endMonth }[period]
  return Array.from({ length }, (_, index) => monthsBack({ year, month: endMonth }, length - 1 - index))
}

/** Share of the threshold covered by sales, rounded down so 99.9% never reads as reached. */
function percentOf(revenue: number, target: number): number | null {
  if (target <= 0) return null
  return Math.max(0, Math.floor((revenue / target) * 100 + 1e-9))
}

function monthResult(input: PeriodInput, card: HealthCardId, { year, month }: PeriodMonth): HealthPeriodResult | undefined {
  const source = year === input.health.year ? input.health : year === input.previous.year ? input.previous : undefined
  const series = card === 'COMPANY' ? source?.company : source?.byCostCenter[card]
  return series?.monthly[month - 1]
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0)
}

export function buildPeriodHealth(input: PeriodInput): PeriodHealth {
  const months = periodMonths(input.period, input.health.year, input.endMonth)
  const cards = Object.fromEntries(CARD_IDS.map((card) => {
    const results = months.map((month) => monthResult(input, card, month))
    const revenue = sum(results.map((row) => row?.revenue ?? 0))
    const expenses = sum(results.map((row) => row?.expenses ?? 0))
    return [card, {
      revenue,
      expenses,
      result: revenue - expenses,
      // A centre without sales (GLOBAL) has no threshold to cover.
      percent: card === 'GLOBAL' ? null : percentOf(revenue, expenses),
      monthly: months.map((month, index) => ({
        ...month,
        percent: card === 'GLOBAL' ? null : percentOf(results[index]?.revenue ?? 0, results[index]?.expenses ?? 0),
      })),
    }]
  })) as Record<HealthCardId, PeriodCard>
  return { period: input.period, months, cards }
}

/**
 * Progress towards break-even. A finished month is measured against its booked costs. The running
 * month is measured against the larger of its booked costs and the average of the three months
 * before it, so the bar does not look good only because invoices have not arrived yet.
 */
export function buildPeriodProgress(input: PeriodInput & { inProgress: boolean }): PeriodProgress {
  const months = periodMonths(input.period, input.health.year, input.endMonth)
  const last = months[months.length - 1]
  const cards = Object.fromEntries(CARD_IDS.map((card) => {
    const history = Array.from({ length: AVERAGE_MONTHS }, (_, index) => monthResult(input, card, monthsBack(last, index + 1))?.expenses ?? 0)
      .filter((expenses) => expenses > 0)
    const average = history.length ? sum(history) / history.length : 0
    const rows = months.map((month, index) => {
      const row = monthResult(input, card, month)
      const booked = row?.expenses ?? 0
      const running = input.inProgress && index === months.length - 1
      return { ...month, revenue: row?.revenue ?? 0, target: running ? Math.max(booked, average) : booked }
    })
    const share = (revenue: number, target: number) => card === 'GLOBAL' ? null : percentOf(revenue, target)
    return [card, {
      percent: share(sum(rows.map((row) => row.revenue)), sum(rows.map((row) => row.target))),
      monthly: rows.map(({ year, month, revenue, target }) => ({ year, month, percent: share(revenue, target) })),
    }]
  })) as PeriodProgress['cards']
  return { period: input.period, months, cards }
}

/** Percent of the month's salon working days (Monday–Saturday without holidays) reached by `day`. */
export function salesPace({ year, month, day }: PeriodMonth & { day: number }): number {
  const holidays = new Set(getPolishHolidays(year))
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const working = Array.from({ length: daysInMonth }, (_, index) => index + 1).filter((date) => {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`
    return new Date(Date.UTC(year, month - 1, date)).getUTCDay() !== 0 && !holidays.has(iso)
  })
  return Math.round((working.filter((date) => date <= day).length / working.length) * 100)
}
