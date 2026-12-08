import { describe, expect, it } from 'vitest'
import { buildCompanyHealth, type FinanceCostCenterId } from '@/lib/finance/company-health'
import { buildPeriodHealth, buildPeriodProgress, parseHealthPeriod, periodMonths, salesPace } from '@/lib/finance/health-periods'

const rows = (amounts: Record<number, number>, costCenterId: FinanceCostCenterId = 'JAG') =>
  Object.entries(amounts).map(([month, amount]) => ({ costCenterId, month: Number(month), amount }))
const health = (year: number, revenue: Record<number, number>, expenses: Record<number, number>) =>
  buildCompanyHealth({ year, currentMonth: 12, revenue: rows(revenue), expenses: rows(expenses) })
const empty = (year: number) => health(year, {}, {})

describe('health periods', () => {
  it('should fall back to the month view for an unknown period', () => {
    expect(parseHealthPeriod('decade')).toBe('month')
  })

  it('should count rolling months back across the turn of the year', () => {
    expect(periodMonths('3m', 2027, 1)).toEqual([{ year: 2026, month: 11 }, { year: 2026, month: 12 }, { year: 2027, month: 1 }])
  })

  it('should start the year view in January', () => {
    expect(periodMonths('year', 2026, 3)).toEqual([{ year: 2026, month: 1 }, { year: 2026, month: 2 }, { year: 2026, month: 3 }])
  })

  it('should divide summed sales by summed costs instead of averaging monthly percentages', () => {
    const result = buildPeriodHealth({
      period: '3m', endMonth: 12, previous: empty(2025),
      health: health(2026, { 10: 150, 11: 220, 12: 83 }, { 10: 130, 11: 110, 12: 141 }),
    })
    expect(result.cards.COMPANY).toMatchObject({ revenue: 453, expenses: 381, result: 72, percent: 118 })
  })

  const progress = (booked: number, revenue = 60) => buildPeriodProgress({
    period: 'month', endMonth: 12, inProgress: true, previous: empty(2025),
    health: health(2026, { 12: revenue }, { 9: 120, 10: 130, 11: 110, 12: booked }),
  }).cards.JAG.percent

  it('should use the three-month average cost while the month has booked less', () => {
    expect(progress(40)).toBe(50)
  })

  it('should raise the target once booked costs exceed the average', () => {
    expect(progress(150)).toBe(40)
  })

  it('should average closed months of the previous year in January', () => {
    const result = buildPeriodProgress({
      period: 'month', endMonth: 1, inProgress: true,
      previous: health(2026, {}, { 10: 100, 11: 100, 12: 100 }),
      health: health(2027, { 1: 50 }, { 1: 10 }),
    })
    expect(result.cards.JAG.percent).toBe(50)
  })

  it('should use booked costs for a finished month', () => {
    const result = buildPeriodProgress({
      period: 'month', endMonth: 12, inProgress: false, previous: empty(2025),
      health: health(2026, { 12: 60 }, { 9: 120, 10: 120, 11: 120, 12: 40 }),
    })
    expect(result.cards.JAG.percent).toBe(150)
  })

  it('should not round a result below the threshold up to 100 percent', () => {
    expect(progress(1000, 999)).toBe(99)
  })

  it('should not show negative progress after a sales correction', () => {
    expect(progress(100, -20)).toBe(0)
  })

  it('should have no percentage without any costs', () => {
    const result = buildPeriodProgress({ period: 'month', endMonth: 12, inProgress: true, health: empty(2026), previous: empty(2025) })
    expect(result.cards.JAG.percent).toBe(null)
  })

  it('should expose percentages only, never amounts', () => {
    const result = buildPeriodProgress({
      period: '3m', endMonth: 12, inProgress: true, previous: empty(2025),
      health: health(2026, { 12: 61_234 }, { 12: 98_765 }),
    })
    expect(JSON.stringify(result)).not.toMatch(/61234|98765|revenue|expenses|result/)
  })

  it('should measure sales pace in salon working days (Monday to Saturday, no holidays)', () => {
    // December 2026: 27 Mon–Sat days minus holidays on 24, 25 and 26 = 24; 7 of them by the 8th.
    expect(salesPace({ year: 2026, month: 12, day: 8 })).toBe(29)
  })
})
