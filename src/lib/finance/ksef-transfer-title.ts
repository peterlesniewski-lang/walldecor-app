import { normalizeSupplierNip } from '@/lib/finance/ksef-inbox'

/**
 * Transfer title for supplier invoices.
 *
 * From 1 January 2027 (art. 108g of the VAT act) an active VAT payer paying another active
 * VAT payer by transfer must put the invoice's KSeF number in the transfer title, or a
 * collective identifier ("identyfikator zbiorczy") issued by KSeF for several invoices of one
 * seller. Several numbers are separated by commas; a 140-character title holds three of them.
 * In a split-payment transfer the number goes into the 35-character invoice-number field
 * (art. 108a ust. 3), so several invoices always need the collective identifier there.
 * Documents outside KSeF (foreign suppliers, hand-entered ones) keep their ordinary number.
 */

/** Usual length limit of a bank transfer title. */
export const TRANSFER_TITLE_LIMIT = 140

/** `KsefNumber` pattern of the KSeF API 2.0 (35 characters; 36 for KSeF 1.0 numbers). */
export const KSEF_NUMBER_PATTERN = /^([1-9](\d[1-9]|[1-9]\d)\d{7})-(20[2-9][0-9]|2[1-9]\d{2}|[3-9]\d{3})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/

/** Collective identifier: seller NIP, `IZ` + year and month, 12 hex characters, CRC-8. */
export const COLLECTIVE_IDENTIFIER_PATTERN = /^\d{10}-IZ\d{6}-[0-9A-F]{12}-[0-9A-F]{2}$/

/** Fewest invoices KSeF accepts in one collective identifier. */
export const COLLECTIVE_IDENTIFIER_MIN_INVOICES = 2

export interface TransferTitleInvoice {
  invoiceNumber: string
  /** KSeF number for a KSeF document; other sources store their own reference or nothing. */
  externalId?: string | null
  supplierNip?: string | null
  supplierName?: string | null
}

/** The KSeF number of a document, or null when it has none (hand-entered, Subiekt, foreign). */
export function ksefNumberOf(invoice: Pick<TransferTitleInvoice, 'externalId'>): string | null {
  const value = invoice.externalId?.trim() ?? ''
  return KSEF_NUMBER_PATTERN.test(value) ? value : null
}

/** A KSeF number starts with the seller's NIP. */
function sellerNipOf(ksefNumber: string) {
  return ksefNumber.slice(0, 10)
}

function supplierKey(invoice: TransferTitleInvoice) {
  const ksefNumber = ksefNumberOf(invoice)
  if (ksefNumber) return `nip:${sellerNipOf(ksefNumber)}`
  const nip = normalizeSupplierNip(invoice.supplierNip)
  return nip ? `nip:${nip}` : `name:${(invoice.supplierName ?? '').trim().toLocaleLowerCase('pl')}`
}

export interface TransferTitle {
  /** KSeF numbers where the document has one, the ordinary invoice number otherwise. */
  text: string
  /** Distinct KSeF numbers in selection order. */
  ksefNumbers: string[]
  /** Selected documents without a KSeF number (their ordinary number is in the title). */
  withoutKsefNumber: number
  /** Distinct suppliers in the selection; one transfer pays one supplier. */
  supplierCount: number
  /** KSeF can issue one identifier for the KSeF documents: at least two, all of one seller. */
  canUseCollectiveIdentifier: boolean
}

export function buildTransferTitle(
  invoices: readonly TransferTitleInvoice[],
  /** A collective identifier already issued for exactly these KSeF documents. */
  collectiveIdentifier?: string | null,
): TransferTitle {
  const ksefNumbers = [...new Set(invoices.flatMap((invoice) => ksefNumberOf(invoice) ?? []))]
  const others = invoices.filter((invoice) => !ksefNumberOf(invoice)).map((invoice) => invoice.invoiceNumber)
  const sellers = new Set(ksefNumbers.map(sellerNipOf))
  const parts = collectiveIdentifier
    ? [collectiveIdentifier, ...others]
    : [...new Set(invoices.map((invoice) => ksefNumberOf(invoice) ?? invoice.invoiceNumber))]
  return {
    text: parts.join(', '),
    ksefNumbers,
    withoutKsefNumber: others.length,
    supplierCount: new Set(invoices.map(supplierKey)).size,
    canUseCollectiveIdentifier: ksefNumbers.length >= COLLECTIVE_IDENTIFIER_MIN_INVOICES && sellers.size === 1,
  }
}
