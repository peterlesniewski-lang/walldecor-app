import type { Prisma } from '@/generated/prisma'
import { calculatePaymentAgingBucket } from './cost-control'
import { isOwedInvoice, openInvoiceMoney, summarizeInvoiceMoney, type InvoiceMoneyInput, type InvoiceMoneySummary } from './invoice-money'
import { hasUnknownPaidPart, openAmount, proportionalAmount } from './invoice-open-amount'
import { isActiveInvoiceMoneyRow } from './invoice-money-scope'
import { normalizeSupplierNip } from './ksef-inbox'

/**
 * Supplier card ("karta dostawcy"): one supplier's documents, what is still owed and how it
 * was settled, read from the KSeF inbox rows and their settlements. Owed amounts are what is
 * left after settlements, exactly as in the inbox and on the dashboard (`isOwedInvoice`,
 * `isActiveInvoiceMoneyRow`, `openAmount`). There is no supplier table: a supplier is its tax id.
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
  settledAmount: true,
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
const counted = (rows: readonly InvoiceMoneyInput[]): CountedMoney => ({ count: rows.length, ...summarizeInvoiceMoney(rows) })
/** What is still open on the given documents, after their settlements. */
const countedOpen = (rows: readonly LedgerInvoice[]): CountedMoney => counted(rows.map(openInvoiceMoney))

export interface SupplierSummary {
  key: string
  /** Name on the supplier's most recently issued document. */
  name: string
  taxId: string | null
  /** Search text that lists this supplier in the KSeF inbox. */
  inboxSearch: string
  documentCount: number
  /** Active documents still owed, at what is left after their settlements. */
  owed: CountedMoney
  /** Part of `owed` past its due date. */
  overdue: CountedMoney
  /** Owed documents marked PARTIAL or UNKNOWN without a recorded settlement: counted in full. */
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
    owed: countedOpen(open),
    overdue: countedOpen(open.filter((invoice) => isOverdue(invoice, now))),
    uncertainCount: open.filter(hasUnknownPaidPart).length,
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
  /** Sum of the recorded settlements, in the document's currency and with its sign. */
  settledAmount: number
  /** What is still open, in the document's currency: negative for a correction to apply. */
  openAmount: number
  state: LedgerDocumentState
  /** PARTIAL or UNKNOWN payment without a recorded settlement: still owed in full on this card. */
  uncertainPayment: boolean
  /** A correction of another document. */
  correction: boolean
  /**
   * Added from a file: its payment is changed in the import draft, so the payment buttons
   * (and a selection for a transfer) leave it out, exactly as in the KSeF inbox.
   */
  fromFile: boolean
}

/** A settlement row as the card needs it. */
export interface LedgerSettlement {
  id: string
  invoiceId: string
  kind: string
  amount: number
  settledAt: Date
  creditInvoiceId: string | null
  accountId: string | null
  accountAmount: number | null
}

/**
 * One line of the settlement history. PAYMENT and OFFSET are recorded settlements and can be
 * taken back one by one; LEGACY is a document marked as paid without a settlement (before
 * settlements existed, or by KSeF, Subiekt or an import draft).
 */
export interface LedgerPayment {
  /** Settlement id; null for a LEGACY line. */
  settlementId: string | null
  kind: 'PAYMENT' | 'OFFSET' | 'LEGACY'
  invoiceId: string
  invoiceNumber: string
  /** OFFSET: the correction applied against the invoice. */
  creditInvoiceNumber: string | null
  /** Null when the app marked the document as paid without a payment date. */
  paidAt: Date | null
  /** Due date of the document; kept when a LEGACY line is reopened. */
  dueDate: Date | null
  /** False for a document added from a file: its payment is changed in the import draft. */
  canChange: boolean
  /** In the document's currency. */
  currency: string
  amount: number
  /** Account the payment reduced; null when no balance was changed. */
  accountName: string | null
  /** What left the account when its currency differs from the document's (e.g. "430,00 PLN"). */
  accountAmount: { amount: number; currency: string } | null
}

export interface SupplierLedger {
  summary: SupplierSummary
  /** Money paid with a payment date in the current calendar year (Europe/Warsaw); offsets are not money. */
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
    settledAmount: invoice.settledAmount,
    openAmount: state === 'OPEN' || state === 'OVERDUE' ? openAmount(invoice) : 0,
    state,
    uncertainPayment: (state === 'OPEN' || state === 'OVERDUE') && hasUnknownPaidPart(invoice),
    correction: invoice.correctsInvoiceId !== null || invoice.grossAmount < 0,
    fromFile: invoice.invoiceImportDraft !== null,
  }
}

const warsawYear = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(value)
const byDateDesc = (left: Date | null, right: Date | null) => (right?.getTime() ?? -Infinity) - (left?.getTime() ?? -Infinity)

/**
 * The card of one supplier from that supplier's documents and their settlements.
 * `invoices` must not be empty.
 */
export function buildSupplierLedger(
  invoices: readonly LedgerInvoice[],
  accounts: ReadonlyMap<string, { name: string; currency: string }>,
  now = new Date(),
  settlements: readonly LedgerSettlement[] = [],
): SupplierLedger {
  const documents = invoices.map((invoice) => toDocument(invoice, now)).sort((left, right) => byDateDesc(left.issueDate, right.issueDate))
  const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]))
  const settledIds = new Set(settlements.flatMap((settlement) => [settlement.invoiceId, ...(settlement.creditInvoiceId ? [settlement.creditInvoiceId] : [])]))
  const year = warsawYear(now)

  // `money` is what the line adds to "paid this year"; an offset moves no money.
  type HistoryEntry = { line: LedgerPayment; money: InvoiceMoneyInput | null }
  const recorded = settlements.flatMap((settlement): HistoryEntry[] => {
    const invoice = byId.get(settlement.invoiceId)
    if (!invoice) return []
    const offset = settlement.kind === 'OFFSET'
    const account = settlement.accountId ? accounts.get(settlement.accountId) : undefined
    const foreignAccount = account && settlement.accountAmount !== null && account.currency.trim().toUpperCase() !== invoice.currency.trim().toUpperCase()
    return [{
      line: {
      settlementId: settlement.id,
      kind: offset ? 'OFFSET' : 'PAYMENT',
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      creditInvoiceNumber: settlement.creditInvoiceId ? byId.get(settlement.creditInvoiceId)?.invoiceNumber ?? null : null,
      paidAt: settlement.settledAt,
      dueDate: invoice.dueDate,
      canChange: invoice.invoiceImportDraft === null,
      currency: invoice.currency,
      amount: settlement.amount,
      accountName: account?.name ?? null,
      accountAmount: foreignAccount ? { amount: settlement.accountAmount!, currency: account.currency } : null,
      },
      money: offset ? null : {
        currency: invoice.currency,
        grossAmount: settlement.amount,
        reportingGrossAmount: proportionalAmount(invoice.reportingGrossAmount, settlement.amount, invoice.grossAmount),
      },
    }]
  })
  // Paid without a settlement row: shown as one line at the full document amount.
  const legacy = invoices.filter((invoice) => isPaid(invoice) && !settledIds.has(invoice.id)).map((invoice): HistoryEntry => ({
    line: {
    settlementId: null,
    kind: 'LEGACY',
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    creditInvoiceNumber: null,
    paidAt: invoice.paidAt,
    dueDate: invoice.dueDate,
    canChange: invoice.invoiceImportDraft === null,
    currency: invoice.currency,
    amount: invoice.grossAmount,
    accountName: null,
    accountAmount: null,
    },
    money: invoice,
  }))
  const history = [...recorded, ...legacy].sort((left, right) => byDateDesc(left.line.paidAt, right.line.paidAt))

  return {
    summary: summarizeSupplier(supplierKeyOf(invoices[0]), invoices, now),
    paidThisYear: counted(history.flatMap(({ line, money }) => (money && line.paidAt !== null && warsawYear(line.paidAt) === year ? [money] : []))),
    // Oldest due date first: what has to be paid soonest is on top; no due date goes last.
    open: documents
      .filter((document) => document.state === 'OPEN' || document.state === 'OVERDUE')
      .sort((left, right) => (left.dueDate?.getTime() ?? Infinity) - (right.dueDate?.getTime() ?? Infinity)),
    payments: history.map(({ line }) => line),
    documents,
  }
}
