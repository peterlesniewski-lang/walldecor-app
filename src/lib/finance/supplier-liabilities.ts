import type { Prisma, PrismaClient } from '@/generated/prisma'
import type { KsefPaymentFilter } from '@/lib/validations/ksef-inbox'
import { summarizeInvoicePayments, type InvoiceMoneySummary, type InvoicePaymentInput } from './invoice-money'
import { isActiveInvoiceMoneyRow, type InvoiceMoneyScopeInput } from './invoice-money-scope'

/** One KSeF inbox row with the fields that decide whether it is still owed to the supplier. */
export type SupplierLiabilityInvoice = InvoicePaymentInput & InvoiceMoneyScopeInput

/**
 * Money still owed to suppliers according to the KSeF inbox (`/finance/ksef`).
 *
 * Same definition as the inbox "Niezapłacone dokumenty" summary and the `/finance` card:
 * every active document (`isActiveInvoiceMoneyRow`: not CANCELLED, no import draft or an
 * APPROVED one) whose payment status is not PAID, in the inbox statuses NEW, MAPPED and
 * APPROVED. An IGNORED document is outside the business and is not owed (owner's decision,
 * 29.12.2026). The amount is the known PLN amount (`reportingGrossAmount`, or
 * `grossAmount` for PLN documents); foreign documents without a PLN conversion are listed
 * per currency in `unconvertedByCurrency` and never converted here.
 */
export interface SupplierLiabilities extends InvoiceMoneySummary {
  /** Active documents not marked as paid. */
  count: number
  /** PARTIAL or UNKNOWN payment status: counted at the full document amount (no paid part is stored). */
  uncertainCount: number
  /** Part of the above past its due date (business date in Europe/Warsaw). */
  overdue: InvoiceMoneySummary & { count: number }
}

/**
 * Database form of the liability definition: `isOwedInvoice` (not PAID, not IGNORED) plus
 * `isActiveInvoiceMoneyRow` (not CANCELLED; no import draft or an APPROVED one).
 * `summarizeSupplierLiabilities` applies the same rules again, so both stay in step.
 */
export const SUPPLIER_LIABILITY_WHERE = {
  paymentStatus: { not: 'PAID' },
  status: { not: 'IGNORED' },
  documentStatus: { not: 'CANCELLED' },
  OR: [{ invoiceImportDraft: { is: null } }, { invoiceImportDraft: { is: { state: 'APPROVED' } } }],
} satisfies Prisma.KsefInvoiceWhereInput

/**
 * Liabilities whose paid part is unknown: PARTIAL or UNKNOWN (any status other than PAID and
 * UNPAID) without a recorded settlement, the documents `uncertainCount` counts
 * (`hasUnknownPaidPart`). Same activity scope as the liabilities.
 */
export const UNCERTAIN_PAYMENT_WHERE = {
  ...SUPPLIER_LIABILITY_WHERE,
  paymentStatus: { notIn: ['PAID', 'UNPAID'] },
  settledAmount: 0,
} satisfies Prisma.KsefInvoiceWhereInput

/** The inbox payment filter whose list is exactly the supplier liabilities. */
export const SUPPLIER_LIABILITY_PAYMENT_FILTER = 'OUTSTANDING' satisfies KsefPaymentFilter

/** The inbox payment filter listing the documents behind `uncertainCount`. */
export const UNCERTAIN_PAYMENT_FILTER = 'UNCERTAIN' satisfies KsefPaymentFilter

/** KSeF inbox opened with the supplier liabilities filter switched on. */
export const SUPPLIER_LIABILITIES_INBOX_HREF = `/finance/ksef?paymentStatus=${SUPPLIER_LIABILITY_PAYMENT_FILTER}`

/** KSeF inbox listing only the partially paid documents and those with an unknown payment status. */
export const UNCERTAIN_PAYMENTS_INBOX_HREF = `/finance/ksef?paymentStatus=${UNCERTAIN_PAYMENT_FILTER}`

/** Prisma condition for an inbox payment filter (list API and server-rendered first page). */
export function ksefPaymentFilterWhere(filter: KsefPaymentFilter): Prisma.KsefInvoiceWhereInput {
  if (filter === SUPPLIER_LIABILITY_PAYMENT_FILTER) return SUPPLIER_LIABILITY_WHERE
  if (filter === UNCERTAIN_PAYMENT_FILTER) return UNCERTAIN_PAYMENT_WHERE
  return { paymentStatus: filter }
}

/**
 * Prisma condition for the inbox text search: supplier name, or tax id when the text has
 * digits (list API and server-rendered first page, e.g. the link from a supplier card).
 */
export function ksefSearchWhere(search: string): Prisma.KsefInvoiceWhereInput {
  const digits = search.replace(/\D/g, '')
  return {
    OR: [
      { supplierName: { contains: search } },
      ...(digits ? [{ supplierNip: { contains: digits } }] : []),
    ],
  }
}

export const SUPPLIER_LIABILITY_SELECT = {
  currency: true,
  grossAmount: true,
  reportingGrossAmount: true,
  paymentStatus: true,
  settledAmount: true,
  status: true,
  dueDate: true,
  documentStatus: true,
  invoiceImportDraft: { select: { state: true } },
} satisfies Prisma.KsefInvoiceSelect

export function summarizeSupplierLiabilities(
  invoices: readonly SupplierLiabilityInvoice[],
  now = new Date(),
): SupplierLiabilities {
  const summary = summarizeInvoicePayments(invoices.filter(isActiveInvoiceMoneyRow), now)
  return {
    ...summary.unpaid,
    count: summary.unpaidCount,
    uncertainCount: summary.uncertainPaymentCount,
    overdue: summary.paymentAging.OVERDUE,
  }
}

export const NO_SUPPLIER_LIABILITIES: SupplierLiabilities = summarizeSupplierLiabilities([])

/**
 * Account balance after supplier liabilities. Unknown when the balance itself is unknown
 * (e.g. missing EUR rate). Unconverted foreign liabilities are not subtracted: callers must
 * show them next to the result instead of guessing a rate.
 */
export function cashAfterSupplierLiabilities(
  accountsTotalPln: number | null,
  liabilities: Pick<SupplierLiabilities, 'plnAmount'>,
): number | null {
  if (accountsTotalPln === null) return null
  return Math.round((accountsTotalPln - liabilities.plnAmount) * 100) / 100
}

export async function loadSupplierLiabilities(
  db: Pick<PrismaClient, 'ksefInvoice'>,
  now = new Date(),
): Promise<SupplierLiabilities> {
  const rows = await db.ksefInvoice.findMany({ where: SUPPLIER_LIABILITY_WHERE, select: SUPPLIER_LIABILITY_SELECT })
  return summarizeSupplierLiabilities(rows, now)
}
