export interface SelectableKsefInvoice {
  id: string
  invoiceNumber: string
  grossAmount: number
  currency: string
  paymentStatus?: string
  /** KSeF number of a KSeF document; drives the transfer title (`ksef-transfer-title.ts`). */
  externalId?: string | null
  supplierNip?: string | null
  supplierName?: string | null
  /** Sum of recorded settlements; what a transfer still has to cover is the rest. */
  settledAmount?: number
}

export function selectedInvoiceTotals(invoices: SelectableKsefInvoice[]) {
  const amounts = new Map<string, number>()
  for (const invoice of invoices) {
    // Add integer minor units, keeping currencies and credit notes separate.
    amounts.set(invoice.currency, (amounts.get(invoice.currency) ?? 0) + Math.round(invoice.grossAmount * 100))
  }
  return [...amounts.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, cents]) => ({ currency, amount: cents / 100 }))
}

/** What the transfer still has to cover: unpaid documents at what is left after settlements. */
export function selectedOpenTotals(invoices: SelectableKsefInvoice[]) {
  return selectedInvoiceTotals(invoices.filter((invoice) => invoice.paymentStatus !== 'PAID').map((invoice) => ({
    ...invoice,
    grossAmount: (Math.round(invoice.grossAmount * 100) - Math.round((invoice.settledAmount ?? 0) * 100)) / 100,
  })))
}

/** True when a selected unpaid document has a recorded settlement, so open ≠ gross. */
export function hasPartlySettled(invoices: SelectableKsefInvoice[]) {
  return invoices.some((invoice) => invoice.paymentStatus !== 'PAID' && Math.round((invoice.settledAmount ?? 0) * 100) !== 0)
}

export function warsawToday() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date())
}

/** What a bulk payment did to the chosen account; null when no account was chosen. */
export interface BulkPaymentBalance {
  accountId: string
  accountName: string | null
  currency: string | null
  /** Total taken from the account by this batch. */
  amount: number
  newBalance: number | null
  /** Paid invoices that left the balance untouched, by reason. */
  skipped: { PARTIAL: number; CURRENCY: number }
}

export interface BulkPaymentResult {
  id: string
  outcome: 'paid' | 'already_paid' | 'failed'
  error?: string
}
