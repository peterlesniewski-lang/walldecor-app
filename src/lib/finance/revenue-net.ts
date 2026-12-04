import { roundMoney } from '@/lib/finance/ksef-inbox'

/**
 * Net revenue of one salon and month. Net is never derived from gross with a VAT rate:
 * it comes from the Subiekt GT reading when the saved gross matches it to the cent,
 * otherwise from a net entered by hand for exactly the gross it was entered against.
 */

/** Net entered by hand for one salon and month; valid only while the gross it was entered for is unchanged. */
export interface RevenueNetBasis {
  netAmount: number
  grossAmountSnapshot: number
}

/** Subiekt GT reading of one salon, month and channel (mapped warehouses only). */
export interface SubiektRevenueNetCell {
  year: number
  month: number
  costCenterId: string
  channel: string
  grossAmount: number
  netAmount: number
}

export type RevenueNetSource = 'subiekt' | 'manual'

export type CenterRevenueNet =
  | { status: 'confirmed'; net: number; source: RevenueNetSource; subiektGross: null }
  | { status: 'missing' | 'stale' | 'unsupported'; net: null; source: null; subiektGross: number | null }

const cents = (value: number) => Math.round(value * 100)

/** Same sign as gross, never above it; zero net only for zero gross. */
export function isValidNetForGross(gross: number, net: number) {
  if (!Number.isFinite(gross) || !Number.isFinite(net)) return false
  if (Math.abs(net) > Math.abs(gross) + 0.011) return false
  if (net === 0) return gross === 0
  return Math.sign(net) === Math.sign(gross)
}

/** Hand-entered net, or null when the gross it was entered for has changed. */
export function resolveRevenueNet(gross: number, basis: RevenueNetBasis | null) {
  if (!basis || !Number.isFinite(basis.netAmount) || basis.netAmount < 0 || cents(gross) !== cents(basis.grossAmountSnapshot)) return null
  if (gross < 0 || basis.netAmount > gross + 0.011 || (gross > 0 && basis.netAmount === 0)) return null
  return roundMoney(basis.netAmount)
}

/** True when every channel of the saved gross equals the reading to the cent (a channel absent on one side counts as zero). */
export function savedGrossMatchesSubiekt(
  rows: ReadonlyArray<{ channel?: string; amount: number }>,
  cells: ReadonlyArray<Pick<SubiektRevenueNetCell, 'channel' | 'grossAmount'>>,
): boolean {
  if (rows.length === 0 || cells.length === 0) return false
  const saved = new Map<string, number>()
  for (const row of rows) saved.set(row.channel ?? '', (saved.get(row.channel ?? '') ?? 0) + cents(row.amount))
  const read = new Map<string, number>()
  for (const cell of cells) read.set(cell.channel, (read.get(cell.channel) ?? 0) + cents(cell.grossAmount))
  return [...new Set([...saved.keys(), ...read.keys()])].every((channel) => (saved.get(channel) ?? 0) === (read.get(channel) ?? 0))
}

/** Net of the Subiekt reading when the saved gross matches it; null when the reading and the saved revenue differ. */
export function subiektRevenueNet(
  rows: ReadonlyArray<{ channel?: string; amount: number }>,
  cells: ReadonlyArray<Pick<SubiektRevenueNetCell, 'channel' | 'grossAmount' | 'netAmount'>>,
): number | null {
  if (!savedGrossMatchesSubiekt(rows, cells)) return null
  const gross = roundMoney(rows.reduce((sum, row) => sum + row.amount, 0))
  const net = roundMoney(cells.reduce((sum, cell) => sum + cell.netAmount, 0))
  return isValidNetForGross(gross, net) ? net : null
}

/** Callers pass the saved revenue rows of one salon and month (at least one) and that salon's Subiekt cells. */
export function resolveCenterRevenueNet(input: {
  rows: ReadonlyArray<{ channel?: string; amount: number }>
  subiekt: ReadonlyArray<Pick<SubiektRevenueNetCell, 'channel' | 'grossAmount' | 'netAmount'>>
  basis: RevenueNetBasis | null
}): CenterRevenueNet {
  const fromSubiekt = subiektRevenueNet(input.rows, input.subiekt)
  if (fromSubiekt !== null) return { status: 'confirmed', net: fromSubiekt, source: 'subiekt', subiektGross: null }
  const gross = roundMoney(input.rows.reduce((sum, row) => sum + row.amount, 0))
  const subiektGross = input.subiekt.length ? roundMoney(input.subiekt.reduce((sum, cell) => sum + cell.grossAmount, 0)) : null
  if (gross < 0) return { status: 'unsupported', net: null, source: null, subiektGross }
  if (!input.basis) return { status: 'missing', net: null, source: null, subiektGross }
  const manual = resolveRevenueNet(gross, input.basis)
  return manual === null
    ? { status: 'stale', net: null, source: null, subiektGross }
    : { status: 'confirmed', net: manual, source: 'manual', subiektGross: null }
}
