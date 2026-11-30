import type { Prisma, PrismaClient } from '@/generated/prisma'
import { summarizeInvoicePayments, type InvoiceMoneySummary, type InvoicePaymentInput } from './invoice-money'
import { isActiveInvoiceMoneyRow, type InvoiceMoneyScopeInput } from './invoice-money-scope'

/** One KSeF inbox row with the fields that decide whether it is still owed to the supplier. */
export type SupplierLiabilityInvoice = InvoicePaymentInput & InvoiceMoneyScopeInput

/**
 * Money still owed to suppliers according to the KSeF inbox (`/finance/ksef`).
 *
 * Same definition as the inbox "Niezapłacone dokumenty" summary and the `/finance` card:
 * every active document (`isActiveInvoiceMoneyRow`: not CANCELLED, no import draft or an
 * APPROVED one) whose payment status is not PAID, in every inbox status (NEW, MAPPED,
 * APPROVED, IGNORED). The amount is the known PLN amount (`reportingGrossAmount`, or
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

/** Only unpaid rows are needed; `summarizeSupplierLiabilities` applies the same filter again. */
export const SUPPLIER_LIABILITY_WHERE = { paymentStatus: { not: 'PAID' } } satisfies Prisma.KsefInvoiceWhereInput

export const SUPPLIER_LIABILITY_SELECT = {
  currency: true,
  grossAmount: true,
  reportingGrossAmount: true,
  paymentStatus: true,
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
