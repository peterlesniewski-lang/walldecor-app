import type { Prisma } from '@/generated/prisma'
import { proportionalAmount } from './invoice-open-amount'

/**
 * Paying a supplier invoice from the app reduces the balance of the cash account it was paid
 * from, so "środki po zobowiązaniach" stays true the moment an invoice is marked as paid
 * (owner's decision, 29.12.2026). Undoing the payment returns exactly the recorded amount.
 *
 * Only payments the owner records by hand go through here, each as a settlement
 * (`invoice-settlements.ts`), which is the only caller of `chargeAccount` / `refundAccount`.
 * Automatic statuses (KSeF XML, documents without a due date, imported drafts) never touch a
 * balance. A balance typed in by hand on the dashboard stays the correction of last resort.
 */

export const INVOICE_PAYMENT_REASON = 'INVOICE_PAYMENT'
export const INVOICE_PAYMENT_REVERSAL_REASON = 'INVOICE_PAYMENT_REVERSAL'

export interface PaymentAccount {
  id: string
  name: string
  currency: string
  balance: number
}

export interface PayableInvoice {
  currency: string
  grossAmount: number
  reportingGrossAmount?: number | null
}

/**
 * Why a payment did not change the balance:
 * PARTIAL — part of the invoice was paid earlier and the app does not know how much;
 * CURRENCY — the invoice amount is not known in the account's currency.
 */
export type PaymentDeductionSkip = 'PARTIAL' | 'CURRENCY'

export type PaymentDeduction = { amount: number } | { skipped: PaymentDeductionSkip }

function roundCents(value: number) {
  return Math.round(value * 100) / 100
}

/**
 * What leaves the account when `amount` of the invoice (in the invoice's currency; by default
 * the whole document) is paid from it, in the account's currency. A correction (negative
 * amount) increases the balance, which nets it against the invoices paid in the same transfer.
 * A foreign invoice paid from a PLN account takes the matching part of its PLN conversion.
 */
export function paymentDeduction(invoice: PayableInvoice, account: Pick<PaymentAccount, 'currency'>, amount = invoice.grossAmount): PaymentDeduction {
  const invoiceCurrency = invoice.currency.trim().toUpperCase()
  const accountCurrency = account.currency.trim().toUpperCase()
  if (invoiceCurrency === accountCurrency) return { amount: roundCents(amount) }
  if (accountCurrency === 'PLN' && invoice.reportingGrossAmount != null) {
    return { amount: proportionalAmount(invoice.reportingGrossAmount, amount, invoice.grossAmount) ?? 0 }
  }
  return { skipped: 'CURRENCY' }
}

/** The account payments come from unless the owner picks another: the first bank account in PLN. */
export function defaultPaymentAccountId(accounts: ReadonlyArray<Pick<PaymentAccount, 'id' | 'currency'> & { type?: string }>): string | null {
  const preferred = accounts.find((account) => account.type === 'bank' && account.currency === 'PLN')
  return (preferred ?? accounts[0])?.id ?? null
}

/** Accounts an invoice can be paid from: active and not driven by the salon cash register. */
export const PAYMENT_ACCOUNT_WHERE = {
  isActive: true,
  salonCashSettings: { is: null },
} satisfies Prisma.CashAccountWhereInput

export class PaymentAccountError extends Error {}

export interface BalanceChange {
  accountId: string
  accountName: string
  currency: string
  /** Positive = money left the account; negative = money came back. */
  amount: number
  newBalance: number
}

type BalanceDb = Pick<Prisma.TransactionClient, 'cashAccount' | 'cashBalanceHistory'>

async function moveBalance(
  db: BalanceDb,
  account: PaymentAccount,
  amount: number,
  entry: { changedBy: string; reason: string; invoiceId: string },
): Promise<BalanceChange> {
  const newBalance = roundCents(account.balance - amount)
  // Guard on the balance just read: a concurrent change must fail the payment, not be overwritten.
  const updated = await db.cashAccount.updateMany({ where: { id: account.id, balance: account.balance }, data: { balance: newBalance } })
  if (updated.count !== 1) throw new PaymentAccountError('Saldo konta zmieniło się w międzyczasie. Odśwież stronę i spróbuj ponownie.')
  await db.cashBalanceHistory.create({ data: { accountId: account.id, previousBalance: account.balance, newBalance, ...entry } })
  return { accountId: account.id, accountName: account.name, currency: account.currency, amount, newBalance }
}

/** The account to pay from, or an error when it cannot be used for invoice payments. */
export async function requirePaymentAccount(db: BalanceDb, accountId: string): Promise<PaymentAccount> {
  const account = await db.cashAccount.findFirst({
    where: { id: accountId, ...PAYMENT_ACCOUNT_WHERE },
    select: { id: true, name: true, currency: true, balance: true },
  })
  if (!account) throw new PaymentAccountError('Z tego konta nie można opłacać faktur. Wybierz inne konto albo „Nie pomniejszaj salda”.')
  return account
}

/**
 * Takes `amount` of the invoice from the account. Returns the balance change and what left
 * the account (to be stored on the settlement), or the reason the balance stayed as it was.
 */
export async function chargeAccount(
  db: BalanceDb,
  invoice: PayableInvoice & { id: string },
  accountId: string,
  amount: number,
  changedBy: string,
): Promise<{ change: BalanceChange; accountAmount: number } | { skipped: PaymentDeductionSkip }> {
  const account = await requirePaymentAccount(db, accountId)
  const deduction = paymentDeduction(invoice, account, amount)
  if ('skipped' in deduction) return deduction
  const change = await moveBalance(db, account, deduction.amount, { changedBy, reason: INVOICE_PAYMENT_REASON, invoiceId: invoice.id })
  return { change, accountAmount: deduction.amount }
}

/** Returns to the account what a settlement took from it. Null when the account is gone. */
export async function refundAccount(
  db: BalanceDb,
  invoiceId: string,
  accountId: string,
  accountAmount: number,
  changedBy: string,
): Promise<BalanceChange | null> {
  // The money goes back even to an account switched off since the payment.
  const account = await db.cashAccount.findUnique({
    where: { id: accountId },
    select: { id: true, name: true, currency: true, balance: true },
  })
  if (!account) return null
  return moveBalance(db, account, -accountAmount, { changedBy, reason: INVOICE_PAYMENT_REVERSAL_REASON, invoiceId })
}
