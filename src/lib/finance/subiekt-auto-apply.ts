import type { PrismaClient, Revenue, SubiektRevenueSnapshot } from '@/generated/prisma'
import { savedGrossMatchesSubiekt } from '@/lib/finance/revenue-net'
import { upsertRevenueEntry } from '@/lib/finance/revenue-store'
import { aggregateSnapshots, subiektAsOfDate, type SubiektCostCenterId, type SubiektRevenueCell } from '@/lib/finance/subiekt-revenue'
import { COST_CENTER_CHANNELS, revenueWarsawToday, type RevenueChannel } from '@/lib/validations/revenue'

/**
 * Automatic "Zastosuj" of the scheduled Subiekt read (owner decision of 04.12.2026).
 *
 * The current and the previous month always follow Subiekt. An older month follows it only when
 * its saved revenue was equal to the reading before this one, i.e. it came from Subiekt: revenue
 * entered by hand (2025 holds whole-company totals booked on Puławska) is never overwritten.
 */
const SALONS: SubiektCostCenterId[] = ['JAG', 'PUL']

type SavedRevenue = Pick<Revenue, 'year' | 'month' | 'costCenterId' | 'channel' | 'amount' | 'asOfDate'>

export interface SubiektAutoApplyEntry {
  year: number
  month: number
  costCenterId: SubiektCostCenterId
  channel: RevenueChannel
  amount: number
  asOfDate: string
  /** Saved amount before the run; null when the cell was empty. */
  previousAmount: number | null
  /** False when only the freshness date moves. */
  amountChanged: boolean
}

const monthIndex = (year: number, month: number) => year * 12 + month - 1
const cents = (value: number) => Math.round(value * 100)

/** Pure decision: which revenue cells the scheduled read writes. */
export function planSubiektAutoApply(input: {
  cells: SubiektRevenueCell[]
  previousCells: SubiektRevenueCell[]
  saved: SavedRevenue[]
  now: Date
}): SubiektAutoApplyEntry[] {
  const today = revenueWarsawToday(input.now)
  const current = monthIndex(Number(today.slice(0, 4)), Number(today.slice(5, 7)))
  const entries: SubiektAutoApplyEntry[] = []
  const months = [...new Set(input.cells.map((cell) => monthIndex(cell.year, cell.month)))].sort((a, b) => a - b)
  for (const index of months) {
    const year = Math.floor(index / 12)
    const month = (index % 12) + 1
    const asOfDate = subiektAsOfDate(year, month, input.now)
    if (!asOfDate) continue
    const recent = index >= current - 1
    for (const costCenterId of SALONS) {
      const ofSalon = <T extends { year: number; month: number; costCenterId: string }>(rows: T[]) =>
        rows.filter((row) => row.year === year && row.month === month && row.costCenterId === costCenterId)
      const cells = ofSalon(input.cells)
      // No documents of the salon at all is not proof of zero sales; leave its revenue alone.
      if (cells.length === 0) continue
      const saved = ofSalon(input.saved)
      if (!recent && !savedGrossMatchesSubiekt(saved, ofSalon(input.previousCells))) continue
      for (const channel of COST_CENTER_CHANNELS[costCenterId]) {
        const cell = cells.find((row) => row.channel === channel)
        const before = saved.find((row) => row.channel === channel)
        if (!cell && !before) continue
        // A saved channel whose documents disappeared from Subiekt becomes zero.
        const amount = cell?.grossAmount ?? 0
        const amountChanged = !before || cents(before.amount) !== cents(amount)
        if (!amountChanged && before?.asOfDate === asOfDate) continue
        entries.push({ year, month, costCenterId, channel, amount, asOfDate, previousAmount: before?.amount ?? null, amountChanged })
      }
    }
  }
  return entries
}

/**
 * Runs inside the transaction that stored the reading, so revenue and reading change together.
 * Changed amounts are written to CostAuditLog with the previous values.
 */
export async function applySubiektReading(
  tx: Pick<PrismaClient, 'subiektRevenueSnapshot' | 'revenue' | 'costAuditLog'>,
  previousSnapshots: SubiektRevenueSnapshot[],
  now: Date,
): Promise<SubiektAutoApplyEntry[]> {
  const cells = aggregateSnapshots(await tx.subiektRevenueSnapshot.findMany()).cells
  const years = [...new Set(cells.map((cell) => cell.year))]
  const saved = await tx.revenue.findMany({ where: { year: { in: years } } })
  const entries = planSubiektAutoApply({ cells, previousCells: aggregateSnapshots(previousSnapshots).cells, saved, now })
  for (const { year, month, costCenterId, channel, amount, asOfDate } of entries) {
    await upsertRevenueEntry(tx, { year, month, costCenterId, channel, amount, asOfDate })
  }
  const changed = entries.filter((entry) => entry.amountChanged)
  if (changed.length > 0) {
    const key = ({ year, month, costCenterId, channel }: SubiektAutoApplyEntry) => ({ year, month, costCenterId, channel })
    await tx.costAuditLog.create({ data: {
      action: 'revenue.subiekt.auto_apply',
      beforeJson: JSON.stringify(changed.map((entry) => ({ ...key(entry), amount: entry.previousAmount }))),
      afterJson: JSON.stringify(changed.map((entry) => ({ ...key(entry), amount: entry.amount, asOfDate: entry.asOfDate }))),
    } })
  }
  return entries
}

const SALON_NAMES: Record<SubiektCostCenterId, string> = { JAG: 'Jagiellońska', PUL: 'Puławska' }

/** "zapisano zmiany: Jagiellońska 12.2026; Puławska 11.2026, 12.2026" or a statement that nothing changed. */
export function describeSubiektAutoApply(entries: SubiektAutoApplyEntry[]): string {
  const changed = entries.filter((entry) => entry.amountChanged)
  if (changed.length === 0) return 'przychody były już zgodne'
  const bySalon = SALONS.flatMap((salon) => {
    const months = [...new Set(changed.filter((entry) => entry.costCenterId === salon).map((entry) => `${String(entry.month).padStart(2, '0')}.${entry.year}`))]
    return months.length ? [`${SALON_NAMES[salon]} ${months.join(', ')}`] : []
  })
  return `zapisano zmiany: ${bySalon.join('; ')}`
}
