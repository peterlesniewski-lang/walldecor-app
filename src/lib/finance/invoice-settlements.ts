import type { InvoiceSettlement, KsefInvoice, Prisma } from '@/generated/prisma'
import { chargeAccount, refundAccount, type BalanceChange, type PaymentDeductionSkip } from './invoice-payment-account'
import { hasUnknownPaidPart, openAmount, settledPaymentStatus } from './invoice-open-amount'
import { supplierKeyOf } from './supplier-ledger'

/**
 * Settlements of supplier documents ("rozliczenia"): a payment, also a partial one, and a
 * correction applied against an invoice. This module is the only writer of
 * `InvoiceSettlement`, and with every change it keeps the document in step:
 * `settledAmount`, `paymentStatus` (UNPAID → PARTIAL → PAID) and `paidAt`.
 *
 * A PAID document without settlement rows was marked before settlements existed, or by KSeF,
 * Subiekt or an import draft; nothing is open on it and there is nothing to undo row by row.
 */

export const SETTLEMENT_PAYMENT = 'PAYMENT'
export const SETTLEMENT_OFFSET = 'OFFSET'

/** A settlement the caller asked for cannot be recorded; the message is shown to the owner. */
export class SettlementError extends Error {}

type SettlementDb = Pick<Prisma.TransactionClient, 'ksefInvoice' | 'invoiceSettlement' | 'cashAccount' | 'cashBalanceHistory'>
type InvoiceWithDraft = KsefInvoice & { invoiceImportDraft: { id: string } | null }

export interface SettlementBalance {
  /** What the settlement did to the paying account; null when no balance changed. */
  balanceChange: BalanceChange | null
  /** Why a chosen account kept its balance; null when it changed or none was chosen. */
  balanceSkipped: PaymentDeductionSkip | null
}

const toCents = (value: number) => Math.round(value * 100)
const formatAmount = (value: number, currency: string) =>
  `${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`

async function loadInvoice(db: SettlementDb, id: string): Promise<InvoiceWithDraft> {
  const invoice = await db.ksefInvoice.findUnique({ where: { id }, include: { invoiceImportDraft: { select: { id: true } } } })
  if (!invoice) throw new SettlementError('Faktura nie istnieje.')
  return invoice
}

function assertSettleable(invoice: InvoiceWithDraft) {
  if (invoice.documentStatus === 'CANCELLED') throw new SettlementError('Faktura jest anulowana.')
  if (invoice.invoiceImportDraft) throw new SettlementError('Dokument dodany z pliku rozlicza się w szkicu importu w skrzynce KSeF.')
  if (invoice.status === 'IGNORED') throw new SettlementError('Dokument jest ignorowany. Najpierw go przywróć.')
}

/**
 * Moves the document's settled amount by `deltaCents` and derives its payment state. The
 * guard on `updatedAt` makes a concurrent change fail the operation instead of being overwritten.
 */
async function applySettled(db: SettlementDb, invoice: KsefInvoice, deltaCents: number, settledAt: Date | null) {
  const settledAmount = (toCents(invoice.settledAmount) + deltaCents) / 100
  const paymentStatus = settledPaymentStatus(invoice.grossAmount, settledAmount)
  const updated = await db.ksefInvoice.updateMany({
    where: { id: invoice.id, updatedAt: invoice.updatedAt, invoiceImportDraft: { is: null } },
    data: { settledAmount, paymentStatus, paidAt: paymentStatus === 'PAID' ? settledAt ?? invoice.paidAt ?? new Date() : null },
  })
  if (updated.count !== 1) throw new SettlementError('Faktura zmieniła się w trakcie operacji. Odśwież stronę i spróbuj ponownie.')
}

/** Marks a document as paid without a settlement row: nothing (known) was left to record. */
async function markPaidWithoutSettlement(db: SettlementDb, invoice: KsefInvoice, settledAt: Date) {
  const updated = await db.ksefInvoice.updateMany({
    where: { id: invoice.id, updatedAt: invoice.updatedAt, invoiceImportDraft: { is: null } },
    data: { paymentStatus: 'PAID', paidAt: settledAt },
  })
  if (updated.count !== 1) throw new SettlementError('Faktura zmieniła się w trakcie operacji. Odśwież stronę i spróbuj ponownie.')
}

export interface PaymentCommand {
  invoiceId: string
  /** Part of the document being paid, in its currency and with its sign. */
  amount: number
  settledAt: Date
  /** Cash account the money comes from; null leaves every balance as it is. */
  accountId: string | null
  changedBy: string
}

async function payAmount(db: SettlementDb, invoice: InvoiceWithDraft, command: PaymentCommand): Promise<SettlementBalance & { settlement: InvoiceSettlement }> {
  let balanceChange: BalanceChange | null = null
  let balanceSkipped: PaymentDeductionSkip | null = null
  let account: { accountId: string; accountAmount: number } | null = null
  if (command.accountId) {
    const charge = await chargeAccount(db, invoice, command.accountId, command.amount, command.changedBy)
    if ('skipped' in charge) balanceSkipped = charge.skipped
    else {
      balanceChange = charge.change
      account = { accountId: command.accountId, accountAmount: charge.accountAmount }
    }
  }
  const settlement = await db.invoiceSettlement.create({
    data: { invoiceId: invoice.id, kind: SETTLEMENT_PAYMENT, amount: command.amount, settledAt: command.settledAt, createdBy: command.changedBy, ...account },
  })
  await applySettled(db, invoice, toCents(command.amount), command.settledAt)
  return { settlement, balanceChange, balanceSkipped }
}

/**
 * Records a payment of part (or all) of what is open on a document. The amount must have the
 * document's sign and may not exceed what is open: an overpayment is not kept here.
 */
export async function recordPayment(db: SettlementDb, command: PaymentCommand) {
  const invoice = await loadInvoice(db, command.invoiceId)
  assertSettleable(invoice)
  const open = toCents(openAmount(invoice))
  const amount = toCents(command.amount)
  if (open === 0) throw new SettlementError('Dokument jest już rozliczony.')
  if (amount === 0 || Math.sign(amount) !== Math.sign(open) || Math.abs(amount) > Math.abs(open)) {
    throw new SettlementError(`Kwota musi mieścić się w kwocie pozostałej do rozliczenia: ${formatAmount(open / 100, invoice.currency)}.`)
  }
  return payAmount(db, invoice, { ...command, amount: amount / 100 })
}

export type FullSettlementOutcome = SettlementBalance & { outcome: 'paid' | 'already_paid' }

/**
 * "Zapłacona": pays whatever is still open. A document marked "częściowo zapłacona" before
 * amounts were recorded is closed without a settlement, because the part already paid is
 * unknown; the chosen account then keeps its balance (`balanceSkipped: 'PARTIAL'`).
 */
export async function settleInFull(db: SettlementDb, command: Omit<PaymentCommand, 'amount'>): Promise<FullSettlementOutcome> {
  const invoice = await loadInvoice(db, command.invoiceId)
  if (invoice.paymentStatus === 'PAID') return { outcome: 'already_paid', balanceChange: null, balanceSkipped: null }
  if (invoice.documentStatus === 'CANCELLED') throw new SettlementError('Faktura jest anulowana.')
  if (invoice.invoiceImportDraft) throw new SettlementError('Dokument dodany z pliku rozlicza się w szkicu importu w skrzynce KSeF.')
  const open = openAmount(invoice)
  if (invoice.paymentStatus === 'PARTIAL' && hasUnknownPaidPart(invoice)) {
    await markPaidWithoutSettlement(db, invoice, command.settledAt)
    return { outcome: 'paid', balanceChange: null, balanceSkipped: command.accountId ? 'PARTIAL' : null }
  }
  if (toCents(open) === 0) {
    await markPaidWithoutSettlement(db, invoice, command.settledAt)
    return { outcome: 'paid', balanceChange: null, balanceSkipped: null }
  }
  const { balanceChange, balanceSkipped } = await payAmount(db, invoice, { ...command, amount: open })
  return { outcome: 'paid', balanceChange, balanceSkipped }
}

export interface OffsetCommand {
  /** The invoice whose open amount the correction reduces. */
  invoiceId: string
  /** The correction (a document with a negative open amount) being applied. */
  creditInvoiceId: string
  /** Part of the invoice covered by the correction; positive. */
  amount: number
  settledAt: Date
  changedBy: string
}

/** Applies a correction against an invoice of the same supplier, in whole or in part. */
export async function recordOffset(db: SettlementDb, command: OffsetCommand): Promise<InvoiceSettlement> {
  if (command.invoiceId === command.creditInvoiceId) throw new SettlementError('Korekty nie można rozliczyć z nią samą.')
  const invoice = await loadInvoice(db, command.invoiceId)
  const credit = await loadInvoice(db, command.creditInvoiceId)
  assertSettleable(invoice)
  assertSettleable(credit)
  if (supplierKeyOf(invoice) !== supplierKeyOf(credit)) throw new SettlementError('Korekta i faktura muszą być od tego samego dostawcy.')
  if (invoice.currency.trim().toUpperCase() !== credit.currency.trim().toUpperCase()) {
    throw new SettlementError('Korekta i faktura muszą być w tej samej walucie.')
  }
  const open = toCents(openAmount(invoice))
  const available = -toCents(openAmount(credit))
  if (open <= 0) throw new SettlementError('Ta faktura nie ma już kwoty do zapłaty.')
  if (available <= 0) throw new SettlementError('Ta korekta nie ma już kwoty do rozliczenia.')
  const amount = toCents(command.amount)
  const limit = Math.min(open, available)
  if (amount <= 0 || amount > limit) {
    throw new SettlementError(`Kwota musi być większa od zera i nie większa niż ${formatAmount(limit / 100, invoice.currency)}.`)
  }
  const settlement = await db.invoiceSettlement.create({
    data: {
      invoiceId: invoice.id, kind: SETTLEMENT_OFFSET, amount: amount / 100, settledAt: command.settledAt,
      creditInvoiceId: credit.id, createdBy: command.changedBy,
    },
  })
  await applySettled(db, invoice, amount, command.settledAt)
  await applySettled(db, credit, -amount, command.settledAt)
  return settlement
}

/**
 * Takes one settlement back: the document (and the correction of an offset) is open again by
 * that amount and a payment returns to its account exactly what it took.
 */
export async function undoSettlement(db: SettlementDb, settlementId: string, changedBy: string): Promise<{ settlement: InvoiceSettlement; balanceChange: BalanceChange | null }> {
  const settlement = await db.invoiceSettlement.findUnique({ where: { id: settlementId } })
  if (!settlement) throw new SettlementError('To rozliczenie już nie istnieje. Odśwież stronę.')
  const invoice = await loadInvoice(db, settlement.invoiceId)
  const balanceChange = settlement.accountId && settlement.accountAmount != null
    ? await refundAccount(db, settlement.invoiceId, settlement.accountId, settlement.accountAmount, changedBy)
    : null
  await db.invoiceSettlement.delete({ where: { id: settlement.id } })
  await applySettled(db, invoice, -toCents(settlement.amount), null)
  if (settlement.creditInvoiceId) {
    const credit = await loadInvoice(db, settlement.creditInvoiceId)
    await applySettled(db, credit, toCents(settlement.amount), null)
  }
  return { settlement, balanceChange }
}

/**
 * "Cofnij płatność" / "Niezapłacona": takes back every settlement the document takes part in,
 * as the settled invoice or as the correction applied elsewhere. Returns the balance changes.
 */
export async function undoAllSettlements(db: SettlementDb, invoiceId: string, changedBy: string): Promise<BalanceChange[]> {
  const settlements = await db.invoiceSettlement.findMany({
    where: { OR: [{ invoiceId }, { creditInvoiceId: invoiceId }] },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  })
  const changes: BalanceChange[] = []
  for (const { id } of settlements) {
    const { balanceChange } = await undoSettlement(db, id, changedBy)
    if (balanceChange) changes.push(balanceChange)
  }
  return changes
}
