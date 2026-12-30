import type { PrismaClient } from '@/generated/prisma'
import { INVOICE_PAYMENT_REASON, INVOICE_PAYMENT_REVERSAL_REASON } from '@/lib/finance/invoice-payment-account'

/**
 * The app does not know what comes into a bank account: a balance is a number the owner types
 * in from the bank. That number is the reference point. Invoices paid from the app afterwards
 * lower it, incoming money is not added, so until the next figure from the bank the balance
 * shows less than there is, never more (owner's decision, 30.12.2026).
 *
 * This module says how old the reference point is and what the app has taken off it since.
 */

/** Days after which a balance typed in from the bank is shown as out of date. */
export const BANK_BALANCE_STALE_AFTER_DAYS = 3

export interface BalanceHistoryRow {
  previousBalance: number
  newBalance: number
  /** null = typed in by hand; otherwise the reason the app changed the balance. */
  reason: string | null
  createdAt: Date
}

export interface BankBalanceReference {
  /** When the balance was last typed in from the bank (ISO); null = never. */
  confirmedAt: string | null
  /** Whole days since then on the Europe/Warsaw calendar; null when never confirmed. */
  ageDays: number | null
  /** Older than `BANK_BALANCE_STALE_AFTER_DAYS`, or never typed in from the bank. */
  stale: boolean
  /**
   * Invoice payments marked in the app since the reference point: `count` payments still in
   * force (undone ones cancel out) and `amount` taken off the balance (negative = added back).
   */
  paidSince: { count: number; amount: number }
}

const PAYMENT_REASONS: readonly string[] = [INVOICE_PAYMENT_REASON, INVOICE_PAYMENT_REVERSAL_REASON]

function warsawDate(value: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value)
}

function calendarDaysBetween(from: Date, to: Date) {
  return Math.round((Date.parse(`${warsawDate(to)}T00:00:00Z`) - Date.parse(`${warsawDate(from)}T00:00:00Z`)) / 86_400_000)
}

/** Reference point of one account from its balance history (any order). */
export function summarizeBankBalanceReference(history: readonly BalanceHistoryRow[], now = new Date()): BankBalanceReference {
  const confirmed = history
    .filter((row) => row.reason === null)
    .reduce<Date | null>((latest, row) => (latest === null || row.createdAt > latest ? row.createdAt : latest), null)
  const since = history.filter((row) => row.reason !== null && PAYMENT_REASONS.includes(row.reason) && (confirmed === null || row.createdAt > confirmed))
  const payments = since.filter((row) => row.reason === INVOICE_PAYMENT_REASON).length
  const amount = Math.round(since.reduce((sum, row) => sum + (row.previousBalance - row.newBalance), 0) * 100) / 100
  const ageDays = confirmed === null ? null : Math.max(0, calendarDaysBetween(confirmed, now))
  return {
    confirmedAt: confirmed?.toISOString() ?? null,
    ageDays,
    stale: ageDays === null || ageDays > BANK_BALANCE_STALE_AFTER_DAYS,
    paidSince: { count: Math.max(0, payments - (since.length - payments)), amount },
  }
}

/** A balance the owner has just typed in: fresh, with nothing taken off it yet. */
export function freshBankBalanceReference(now = new Date()): BankBalanceReference {
  return { confirmedAt: now.toISOString(), ageDays: 0, stale: false, paidSince: { count: 0, amount: 0 } }
}

/** Reference points for the given accounts, keyed by account id. */
export async function loadBankBalanceReferences(
  db: Pick<PrismaClient, 'cashBalanceHistory'>,
  accountIds: readonly string[],
  now = new Date(),
): Promise<Map<string, BankBalanceReference>> {
  const references = new Map<string, BankBalanceReference>()
  if (accountIds.length === 0) return references
  const confirmations = await db.cashBalanceHistory.groupBy({
    by: ['accountId'],
    where: { accountId: { in: [...accountIds] }, reason: null },
    _max: { createdAt: true },
  })
  const confirmedAt = new Map(confirmations.map((row) => [row.accountId, row._max.createdAt]))
  const payments = await db.cashBalanceHistory.findMany({
    where: {
      reason: { in: [...PAYMENT_REASONS] },
      OR: accountIds.map((accountId) => {
        const since = confirmedAt.get(accountId)
        return since ? { accountId, createdAt: { gt: since } } : { accountId }
      }),
    },
    select: { accountId: true, previousBalance: true, newBalance: true, reason: true, createdAt: true },
  })
  for (const accountId of accountIds) {
    const since = confirmedAt.get(accountId)
    const rows: BalanceHistoryRow[] = payments.filter((row) => row.accountId === accountId)
    if (since) rows.push({ previousBalance: 0, newBalance: 0, reason: null, createdAt: since })
    references.set(accountId, summarizeBankBalanceReference(rows, now))
  }
  return references
}
