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
