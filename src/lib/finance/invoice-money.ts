import { calculatePaymentAgingBucket, type PaymentAgingBucket } from './cost-control'
import { hasUnknownPaidPart, openAmount, proportionalAmount } from './invoice-open-amount'

export interface InvoiceMoneyInput {
  currency: string
  grossAmount: number
  reportingGrossAmount?: number | null
}

export interface InvoiceMoneySummary {
  plnAmount: number
  unconvertedCount: number
  unconvertedByCurrency: Array<{ currency: string; amount: number; count: number }>
}

export const INVOICE_PAYMENT_AGING_BUCKETS: readonly PaymentAgingBucket[] = [
  'OVERDUE', 'DUE_0_7', 'DUE_8_14', 'DUE_15_30', 'LATER', 'MISSING_DUE_DATE',
]

/** Reporting amounts are already PLN. Nominal foreign amounts are never PLN. */
export function summarizeInvoiceMoney(invoices: readonly InvoiceMoneyInput[]): InvoiceMoneySummary {
  let plnCents = 0
  let unconvertedCount = 0
  const unconverted = new Map<string, { cents: number; count: number }>()
  for (const invoice of invoices) {
    const currency = invoice.currency.trim().toUpperCase()
    const plnAmount = invoice.reportingGrossAmount ?? (currency === 'PLN' ? invoice.grossAmount : null)
    if (plnAmount !== null) {
      plnCents += Math.round(plnAmount * 100)
    } else {
      unconvertedCount++
      const current = unconverted.get(currency) ?? { cents: 0, count: 0 }
      current.cents += Math.round(invoice.grossAmount * 100)
      current.count++
      unconverted.set(currency, current)
    }
  }
  return {
    plnAmount: plnCents / 100,
    unconvertedCount,
    unconvertedByCurrency: [...unconverted].sort(([left], [right]) => left.localeCompare(right)).map(([currency, row]) => ({
      currency, amount: row.cents / 100, count: row.count,
    })),
  }
}

export interface InvoicePaymentInput extends InvoiceMoneyInput {
  paymentStatus: string
  /** Sum of recorded settlements (`KsefInvoice.settledAmount`); the owed amount is what is left. */
  settledAmount: number
  dueDate: Date | null
  /** Inbox status. An IGNORED document is outside the business and is never owed. */
  status?: string | null
}

/** Still owed to the supplier: not marked as paid and not ignored by the owner. */
export function isOwedInvoice(invoice: Pick<InvoicePaymentInput, 'paymentStatus' | 'status'>) {
  return invoice.paymentStatus !== 'PAID' && invoice.status !== 'IGNORED'
}

/** The open part of a document as a money row: what is left after recorded settlements. */
export function openInvoiceMoney(invoice: InvoiceMoneyInput & Pick<InvoicePaymentInput, 'paymentStatus' | 'settledAmount'>): InvoiceMoneyInput {
  const open = openAmount(invoice)
  return {
    currency: invoice.currency,
    grossAmount: open,
    reportingGrossAmount: proportionalAmount(invoice.reportingGrossAmount, open, invoice.grossAmount),
  }
}

/** Owed amounts are what is left after recorded settlements. A document whose paid part is
 * not recorded (PARTIAL/UNKNOWN without a settlement) is counted in full; consumers must
 * disclose uncertainPaymentCount. */
export function summarizeInvoicePayments(invoices: readonly InvoicePaymentInput[], now = new Date()) {
  const unpaid = invoices.filter(isOwedInvoice)
  const byBucket = new Map<PaymentAgingBucket, InvoicePaymentInput[]>(
    INVOICE_PAYMENT_AGING_BUCKETS.map((bucket) => [bucket, []]),
  )
  for (const invoice of unpaid) byBucket.get(calculatePaymentAgingBucket(invoice.dueDate, now))!.push(invoice)
  const paymentAging = Object.fromEntries(INVOICE_PAYMENT_AGING_BUCKETS.map((bucket) => {
    const rows = byBucket.get(bucket)!
    return [bucket, { count: rows.length, ...summarizeInvoiceMoney(rows.map(openInvoiceMoney)) }]
  })) as Record<PaymentAgingBucket, InvoiceMoneySummary & { count: number }>
  return {
    gross: summarizeInvoiceMoney(invoices),
    unpaid: summarizeInvoiceMoney(unpaid.map(openInvoiceMoney)),
    unpaidCount: unpaid.length,
    uncertainPaymentCount: unpaid.filter(hasUnknownPaidPart).length,
    paymentAging,
  }
}
