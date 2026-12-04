import { describe, expect, it } from 'vitest'
import { describeSubiektAutoApply, planSubiektAutoApply } from '@/lib/finance/subiekt-auto-apply'
import type { SubiektRevenueCell } from '@/lib/finance/subiekt-revenue'

const NOW = new Date('2026-12-04T08:00:00Z')
type Row = [year: number, month: number, costCenterId: 'JAG' | 'PUL', channel: 'SALON' | 'MONTAZ', amount: number]
const cells = (...rows: Row[]): SubiektRevenueCell[] => rows.map(([year, month, costCenterId, channel, grossAmount]) => ({ year, month, costCenterId, channel, grossAmount, netAmount: grossAmount / 1.1, documentCount: 1 }))
const saved = (asOfDate: string | null, ...rows: Row[]) => rows.map(([year, month, costCenterId, channel, amount]) => ({ year, month, costCenterId, channel, amount, asOfDate }))
const plan = (input: Partial<Parameters<typeof planSubiektAutoApply>[0]>) => planSubiektAutoApply({ cells: [], previousCells: [], saved: [], now: NOW, ...input })
const written = (input: Partial<Parameters<typeof planSubiektAutoApply>[0]>) => plan(input).map((entry) => [entry.month, entry.costCenterId, entry.channel, entry.amount, entry.asOfDate])

describe('automatic saving of the Subiekt reading', () => {
  it('should fill the current month of both salons as of today', () => {
    expect(written({ cells: cells([2026, 12, 'JAG', 'SALON', 100], [2026, 12, 'PUL', 'MONTAZ', 200]) })).toEqual([
      [12, 'JAG', 'SALON', 100, '2026-12-04'], [12, 'PUL', 'MONTAZ', 200, '2026-12-04'],
    ])
  })

  it('should take late documents into the previous month as of its last day', () => {
    expect(written({ cells: cells([2026, 11, 'PUL', 'SALON', 110]), saved: saved('2026-11-30', [2026, 11, 'PUL', 'SALON', 100]) }))
      .toEqual([[11, 'PUL', 'SALON', 110, '2026-11-30']])
  })

  it('should treat December as the previous month in January', () => {
    expect(written({ now: new Date('2027-01-02T08:00:00Z'), cells: cells([2026, 12, 'PUL', 'SALON', 110]), saved: saved('2026-12-31', [2026, 12, 'PUL', 'SALON', 100]) }))
      .toEqual([[12, 'PUL', 'SALON', 110, '2026-12-31']])
  })

  it('should follow Subiekt in the current month over an amount typed by hand', () => {
    expect(written({ cells: cells([2026, 12, 'JAG', 'SALON', 100]), saved: saved('2026-12-03', [2026, 12, 'JAG', 'SALON', 999]) }))
      .toEqual([[12, 'JAG', 'SALON', 100, '2026-12-04']])
  })

  it('should never overwrite an older month entered by hand', () => {
    const reading = cells([2025, 12, 'PUL', 'SALON', 206397.08], [2025, 12, 'PUL', 'MONTAZ', 109846.53], [2025, 12, 'JAG', 'SALON', 25169.66])
    expect(plan({ cells: reading, previousCells: reading, saved: saved(null, [2025, 12, 'PUL', 'SALON', 336413], [2025, 12, 'PUL', 'MONTAZ', 0]) })).toEqual([])
  })

  it('should not fill an older month that has no saved revenue', () => {
    const reading = cells([2026, 5, 'JAG', 'SALON', 100])
    expect(plan({ cells: reading, previousCells: reading })).toEqual([])
  })

  it('should correct an older month whose saved amounts came from Subiekt', () => {
    expect(written({
      cells: cells([2026, 9, 'JAG', 'SALON', 90], [2026, 9, 'JAG', 'MONTAZ', 60]),
      previousCells: cells([2026, 9, 'JAG', 'SALON', 100], [2026, 9, 'JAG', 'MONTAZ', 50]),
      saved: saved('2026-09-30', [2026, 9, 'JAG', 'SALON', 100], [2026, 9, 'JAG', 'MONTAZ', 50]),
    })).toEqual([[9, 'JAG', 'SALON', 90, '2026-09-30'], [9, 'JAG', 'MONTAZ', 60, '2026-09-30']])
  })

  it('should write nothing when a past month is already equal', () => {
    const reading = cells([2026, 11, 'PUL', 'SALON', 100])
    expect(plan({ cells: reading, previousCells: reading, saved: saved('2026-11-30', [2026, 11, 'PUL', 'SALON', 100]) })).toEqual([])
  })

  it('should move only the freshness date of the current month on a day without sales', () => {
    expect(plan({ cells: cells([2026, 12, 'PUL', 'SALON', 100]), saved: saved('2026-12-03', [2026, 12, 'PUL', 'SALON', 100]) }))
      .toMatchObject([{ amount: 100, asOfDate: '2026-12-04', amountChanged: false }])
  })

  it('should zero a channel whose documents disappeared while the salon still has sales', () => {
    expect(written({ cells: cells([2026, 12, 'JAG', 'SALON', 100]), saved: saved('2026-12-04', [2026, 12, 'JAG', 'SALON', 100], [2026, 12, 'JAG', 'MONTAZ', 40]) }))
      .toEqual([[12, 'JAG', 'MONTAZ', 0, '2026-12-04']])
  })

  it('should keep the revenue of a salon missing from the reading', () => {
    expect(plan({ cells: cells([2026, 12, 'PUL', 'SALON', 100]), saved: saved('2026-12-04', [2026, 12, 'JAG', 'SALON', 70], [2026, 12, 'PUL', 'SALON', 100]) })).toEqual([])
  })

  it('should save a negative month of corrections', () => {
    expect(written({ cells: cells([2026, 12, 'JAG', 'SALON', -50]) })).toEqual([[12, 'JAG', 'SALON', -50, '2026-12-04']])
  })

  it('should skip a month that has not started', () => {
    expect(plan({ cells: cells([2027, 1, 'JAG', 'SALON', 10]) })).toEqual([])
  })
})

describe('describeSubiektAutoApply', () => {
  it('should name the salons and months with changed amounts', () => {
    const entries = plan({ cells: cells([2026, 11, 'PUL', 'SALON', 1], [2026, 12, 'PUL', 'SALON', 2], [2026, 12, 'PUL', 'MONTAZ', 3], [2026, 12, 'JAG', 'SALON', 4]) })
    expect(describeSubiektAutoApply(entries)).toBe('zapisano zmiany: Jagiellońska 12.2026; Puławska 11.2026, 12.2026')
  })

  it('should say that revenue already matched when only the date moved', () => {
    expect(describeSubiektAutoApply(plan({ cells: cells([2026, 12, 'PUL', 'SALON', 100]), saved: saved('2026-12-03', [2026, 12, 'PUL', 'SALON', 100]) }))).toBe('przychody były już zgodne')
  })
})
