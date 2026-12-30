/**
 * What is still open on a supplier document ("pozostało do zapłaty").
 *
 * Settlements (payments, also partial, and corrections applied against invoices) add up in
 * `settledAmount`, in the document's currency and with its sign. PAID always means nothing
 * is open: statuses set before settlements existed, or by KSeF, Subiekt or an import draft,
 * have no settlement rows behind them.
 */

export interface OpenAmountInput {
  grossAmount: number
  settledAmount: number
  paymentStatus: string
}

const toCents = (value: number) => Math.round(value * 100)
// Rows read before the column existed (or built by hand) carry no settled amount: that is zero.
const settledCents = (invoice: Pick<OpenAmountInput, 'settledAmount'>) => toCents(invoice.settledAmount ?? 0)

/** Open amount in the document's currency: positive for an invoice, negative for a correction. */
export function openAmount(invoice: OpenAmountInput): number {
  if (invoice.paymentStatus === 'PAID') return 0
  return (toCents(invoice.grossAmount) - settledCents(invoice)) / 100
}

/** Payment status that follows from the recorded settlements. */
export function settledPaymentStatus(grossAmount: number, settledAmount: number): 'UNPAID' | 'PARTIAL' | 'PAID' {
  const settled = toCents(settledAmount)
  if (settled === 0) return 'UNPAID'
  return settled === toCents(grossAmount) ? 'PAID' : 'PARTIAL'
}

/**
 * The paid part is not known: PARTIAL or UNKNOWN (or any other non-UNPAID state) without a
 * recorded settlement. Such a document is still counted at its full amount.
 */
export function hasUnknownPaidPart(invoice: OpenAmountInput): boolean {
  return invoice.paymentStatus !== 'PAID' && invoice.paymentStatus !== 'UNPAID' && settledCents(invoice) === 0
}

/**
 * Part of an amount stated for the whole document (e.g. its PLN conversion) that falls on
 * `part` of the document amount. Null stays null; a zero-value document keeps the whole.
 */
export function proportionalAmount(whole: number | null | undefined, part: number, grossAmount: number): number | null {
  if (whole == null) return null
  if (toCents(grossAmount) === 0) return whole
  return Math.round((whole * toCents(part)) / toCents(grossAmount) * 100) / 100
}

/**
 * A KSeF document without a payment due date was paid on the spot (card, cash), so reading
 * its XML closes it. Not a correction: a negative document stays open until the owner
 * applies it against an invoice or records the refund. Nor a document with settlements.
 */
export function closesWithoutDueDate(invoice: OpenAmountInput): boolean {
  return invoice.paymentStatus !== 'PAID' && toCents(invoice.grossAmount) >= 0 && settledCents(invoice) === 0
}
