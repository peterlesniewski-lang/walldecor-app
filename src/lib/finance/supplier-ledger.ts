import type { Prisma } from '@/generated/prisma'
import { calculatePaymentAgingBucket } from './cost-control'
import { isOwedInvoice, summarizeInvoiceMoney, type InvoiceMoneySummary } from './invoice-money'
import { isActiveInvoiceMoneyRow } from './invoice-money-scope'
import { normalizeSupplierNip } from './ksef-inbox'

/**
 * Supplier card ("karta dostawcy"): one supplier's documents, what is still owed and what was
 * paid, read from the KSeF inbox rows. Stage 1 is a view only: amounts are full document
 * amounts, exactly as in the inbox and on the dashboard (`isOwedInvoice`,
 * `isActiveInvoiceMoneyRow`). There is no supplier table: a supplier is its tax id.
 */

export const SUPPLIER_LEDGER_SELECT = {
  id: true,
  supplierName: true,
  supplierNip: true,
  invoiceNumber: true,
  externalId: true,
  source: true,
  issueDate: true,
  dueDate: true,
  paidAt: true,
  currency: true,
  grossAmount: true,
  reportingGrossAmount: true,
  status: true,
  paymentStatus: true,
  documentStatus: true,
  correctsInvoiceId: true,
  paidFromAccountId: true,
  paidFromAmount: true,
  invoiceImportDraft: { select: { state: true } },
} satisfies Prisma.KsefInvoiceSelect

export type LedgerInvoice = Prisma.KsefInvoiceGetPayload<{ select: typeof SUPPLIER_LEDGER_SELECT }>

/** Shortest run of digits accepted as a tax id; anything shorter is treated as "no tax id". */
const MIN_TAX_ID_DIGITS = 7

/**
 * Identity of a supplier across documents. Digits of the tax id, the same comparison supplier
 * rules use (`normalizeSupplierNip`), so "PL 526-587-76-35" and "5265877635" are one supplier
 * and an EU VAT number keeps its supplier apart. Without a tax id the name decides.
 */
export function supplierKeyOf(invoice: Pick<LedgerInvoice, 'supplierNip' | 'supplierName'>): string {
  const digits = normalizeSupplierNip(invoice.supplierNip)
  if (digits.length >= MIN_TAX_ID_DIGITS) return `nip-${digits}`
  return `name-${invoice.supplierName.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()}`
}

export const supplierCardHref = (key: string) => `/finance/suppliers/${encodeURIComponent(key)}`

/** What the inbox search has to be given to list this supplier's documents. */
export function supplierInboxSearch(invoice: Pick<LedgerInvoice, 'supplierNip' | 'supplierName'>): string {
  const digits = normalizeSupplierNip(invoice.supplierNip)
  return digits.length >= MIN_TAX_ID_DIGITS ? digits : invoice.supplierName
}

type CountedMoney = InvoiceMoneySummary & { count: number }
const counted = (rows: readonly LedgerInvoice[]): CountedMoney => ({ count: rows.length, ...summarizeInvoiceMoney(rows) })

export interface SupplierSummary {
  key: string
  /** Name on the supplier's most recently issued document. */
  name: string
  taxId: string | null
  /** Search text that lists this supplier in the KSeF inbox. */
  inboxSearch: string
  documentCount: number
  /** Active documents still owed, at full document amounts. */
  owed: CountedMoney
  /** Part of `owed` past its due date. */
  overdue: CountedMoney
  /** Owed documents marked PARTIAL or UNKNOWN: counted in full, the paid part is not stored. */
  uncertainCount: number
  lastIssueDate: Date
  lastPaidAt: Date | null
}

const isCounted = (invoice: LedgerInvoice) => isActiveInvoiceMoneyRow(invoice)
const isOpen = (invoice: LedgerInvoice) => isCounted(invoice) && isOwedInvoice(invoice)
const isOverdue = (invoice: LedgerInvoice, now: Date) => isOpen(invoice) && calculatePaymentAgingBucket(invoice.dueDate, now) === 'OVERDUE'
const isPaid = (invoice: LedgerInvoice) => isCounted(invoice) && invoice.status !== 'IGNORED' && invoice.paymentStatus === 'PAID'

function summarizeSupplier(key: string, invoices: readonly LedgerInvoice[], now: Date): SupplierSummary {
  const latest = invoices.reduce((current, invoice) => (invoice.issueDate > current.issueDate ? invoice : current))
  const open = invoices.filter(isOpen)
  const lastPaidAt = invoices.filter(isPaid).reduce<Date | null>((current, invoice) => (
    invoice.paidAt && (current === null || invoice.paidAt > current) ? invoice.paidAt : current
  ), null)
  return {
    key,
    name: latest.supplierName,
    taxId: invoices.find((invoice) => invoice.supplierNip?.trim())?.supplierNip?.trim() ?? null,
    inboxSearch: supplierInboxSearch(latest),
    documentCount: invoices.length,
    owed: counted(open),
    overdue: counted(open.filter((invoice) => isOverdue(invoice, now))),
    uncertainCount: open.filter((invoice) => invoice.paymentStatus !== 'UNPAID').length,
    lastIssueDate: latest.issueDate,
    lastPaidAt,
  }
}

/** Every supplier in the inbox, the one owed the most first, then by name. */
export function summarizeSuppliers(invoices: readonly LedgerInvoice[], now = new Date()): SupplierSummary[] {
  const groups = new Map<string, LedgerInvoice[]>()
  for (const invoice of invoices) {
    const key = supplierKeyOf(invoice)
    const group = groups.get(key)
    if (group) group.push(invoice)
    else groups.set(key, [invoice])
  }
  return [...groups]
    .map(([key, rows]) => summarizeSupplier(key, rows, now))
    .sort((left, right) => right.owed.plnAmount - left.owed.plnAmount
      || right.owed.unconvertedCount - left.owed.unconvertedCount
      || left.name.localeCompare(right.name, 'pl'))
}

/** How a document stands on the supplier card. */
export type LedgerDocumentState = 'OPEN' | 'OVERDUE' | 'PAID' | 'IGNORED' | 'CANCELLED' | 'IN_REVIEW'

export interface LedgerDocument {
  id: string
  invoiceNumber: string
  /** KSeF number when the document came from KSeF. */
  ksefNumber: string | null
  issueDate: Date
  dueDate: Date | null
  paidAt: Date | null
  currency: string
  grossAmount: number
  /** Amount in PLN when known (PLN document or a recorded conversion). */
  plnAmount: number | null
  state: LedgerDocumentState
  /** PARTIAL or UNKNOWN payment: still owed in full on this card. */
  uncertainPayment: boolean
  /** A correction of another document. */
  correction: boolean
}

export interface LedgerPayment {
  invoiceId: string
  invoiceNumber: string
  /** Null when the app marked the document as paid without a payment date. */
  paidAt: Date | null
  currency: string
  amount: number
  /** Account the payment reduced; null when no balance was changed. */
  accountName: string | null
}

export interface SupplierLedger {
  summary: SupplierSummary
  /** Paid documents with a payment date in the current calendar year (Europe/Warsaw). */
  paidThisYear: CountedMoney
  open: LedgerDocument[]
  payments: LedgerPayment[]
  documents: LedgerDocument[]
}

const KSEF_SOURCE = 'KSEF'

function documentState(invoice: LedgerInvoice, now: Date): LedgerDocumentState {
  if (invoice.documentStatus === 'CANCELLED') return 'CANCELLED'
  if (!isCounted(invoice)) return 'IN_REVIEW'
  if (invoice.status === 'IGNORED') return 'IGNORED'
  if (invoice.paymentStatus === 'PAID') return 'PAID'
  return isOverdue(invoice, now) ? 'OVERDUE' : 'OPEN'
}

function toDocument(invoice: LedgerInvoice, now: Date): LedgerDocument {
  const state = documentState(invoice, now)
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    ksefNumber: invoice.source === KSEF_SOURCE ? invoice.externalId : null,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    paidAt: invoice.paidAt,
    currency: invoice.currency,
    grossAmount: invoice.grossAmount,
    plnAmount: invoice.reportingGrossAmount ?? (invoice.currency.trim().toUpperCase() === 'PLN' ? invoice.grossAmount : null),
    state,
    uncertainPayment: (state === 'OPEN' || state === 'OVERDUE') && invoice.paymentStatus !== 'UNPAID',
    correction: invoice.correctsInvoiceId !== null || invoice.grossAmount < 0,
  }
}

const warsawYear = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(value)
const byDateDesc = (left: Date | null, right: Date | null) => (right?.getTime() ?? -Infinity) - (left?.getTime() ?? -Infinity)

/** The card of one supplier from that supplier's documents. `invoices` must not be empty. */
export function buildSupplierLedger(
  invoices: readonly LedgerInvoice[],
  accounts: ReadonlyMap<string, { name: string; currency: string }>,
  now = new Date(),
): SupplierLedger {
  const documents = invoices.map((invoice) => toDocument(invoice, now)).sort((left, right) => byDateDesc(left.issueDate, right.issueDate))
  const paid = invoices.filter(isPaid)
  const year = warsawYear(now)
  return {
    summary: summarizeSupplier(supplierKeyOf(invoices[0]), invoices, now),
    paidThisYear: counted(paid.filter((invoice) => invoice.paidAt !== null && warsawYear(invoice.paidAt) === year)),
    // Oldest due date first: what has to be paid soonest is on top; no due date goes last.
    open: documents
      .filter((document) => document.state === 'OPEN' || document.state === 'OVERDUE')
      .sort((left, right) => (left.dueDate?.getTime() ?? Infinity) - (right.dueDate?.getTime() ?? Infinity)),
    payments: paid
      .map((invoice) => {
        // A payment that reduced a balance is known in that account's currency; otherwise
        // only the document amount is known.
        const account = invoice.paidFromAccountId && invoice.paidFromAmount !== null ? accounts.get(invoice.paidFromAccountId) : undefined
        return {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          paidAt: invoice.paidAt,
          currency: account ? account.currency : invoice.currency,
          amount: account ? invoice.paidFromAmount! : invoice.grossAmount,
          accountName: account?.name ?? null,
        }
      })
      .sort((left, right) => byDateDesc(left.paidAt, right.paidAt)),
    documents,
  }
}
