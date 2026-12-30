import { z } from 'zod'
import { normalizeSupplierNip } from '@/lib/finance/ksef-inbox'

export const VALID_KSEF_STATUSES = ['NEW', 'MAPPED', 'APPROVED', 'IGNORED'] as const
export const VALID_COST_CENTERS = ['JAG', 'PUL', 'GLOBAL'] as const
export const VALID_PAYMENT_STATUSES = ['UNPAID', 'PAID'] as const
/**
 * Payment filter of the inbox list. UNPAID and PAID match the stored status exactly;
 * OUTSTANDING is every active document not marked PAID (UNPAID, PARTIAL, UNKNOWN) —
 * the dashboard supplier liabilities (`SUPPLIER_LIABILITY_WHERE`). UNCERTAIN is the part
 * of OUTSTANDING the owner still has to settle: PARTIAL or UNKNOWN, counted at the full
 * document amount (`UNCERTAIN_PAYMENT_WHERE`).
 */
export const VALID_PAYMENT_FILTERS = ['OUTSTANDING', 'UNCERTAIN', 'UNPAID', 'PAID'] as const
export type KsefPaymentFilter = typeof VALID_PAYMENT_FILTERS[number]
export const VALID_PAYMENT_DEADLINES = ['OVERDUE', 'DUE_0_7', 'DUE_8_14', 'DUE_15_30', 'LATER', 'MISSING_DUE_DATE'] as const
export const VALID_DOCUMENT_STATUSES = ['ACTIVE', 'CORRECTED', 'CORRECTION', 'CANCELLED'] as const
/** EXCEPTION: classified by hand against the supplier's rule, which stayed unchanged. */
export const VALID_RULE_MATCH_STATUSES = ['NO_RULE', 'MATCHED', 'CONFLICT', 'EXCEPTION'] as const
export const VALID_KSEF_SORT_FIELDS = ['issueDate', 'invoiceNumber', 'supplierName', 'grossAmount', 'status', 'paymentStatus', 'dueDate', 'costCenterId'] as const
export const VALID_KSEF_SORT_DIRECTIONS = ['asc', 'desc'] as const
export type KsefInvoiceSortBy = typeof VALID_KSEF_SORT_FIELDS[number]
export type KsefInvoiceSortDir = typeof VALID_KSEF_SORT_DIRECTIONS[number]

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

const optionalTrimmedString = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || undefined : value),
  z.string().max(120).optional()
)

const optionalNonNegativeNumber = z.preprocess(
  (value) => (value === '' || value == null ? undefined : value),
  z.coerce.number().nonnegative().optional()
)

const optionalIsoDate = z.preprocess(
  (value) => typeof value === 'string' ? value.trim() || undefined : value,
  z.string().refine(isIsoDate, 'Podaj poprawną datę w formacie YYYY-MM-DD').optional()
)

export const KsefInvoiceCreateSchema = z.object({
  supplierName: z.string().trim().min(1, 'Podaj nazwę dostawcy'),
  supplierNip: z
    .string()
    .trim()
    .optional()
    .transform((value) => value ?? ''),
  invoiceNumber: z.string().trim().min(1, 'Podaj numer faktury'),
  issueDate: z.string().trim().refine(isIsoDate, 'Data musi mieć format YYYY-MM-DD'),
  grossAmount: z.coerce.number().positive('Kwota brutto musi być większa od zera'),
  netAmount: z.coerce.number().nonnegative('Kwota netto nie może być ujemna').optional(),
  vatAmount: z.coerce.number().nonnegative('VAT nie może być ujemny').optional(),
  currency: z.string().trim().length(3).default('PLN').transform((value) => value.toUpperCase()),
  notes: z.string().trim().optional(),
})

export const KsefInvoiceUpdateSchema = z.object({
  status: z.enum(VALID_KSEF_STATUSES).optional(),
  costCenterId: z.enum(VALID_COST_CENTERS).optional(),
  subCategoryId: z.string().trim().min(1).optional(),
  tagIds: z.array(z.string().trim().min(1)).optional(),
  notes: z.string().trim().optional(),
  /**
   * A supplier that already has a rule keeps it when one invoice is classified differently
   * (a one-off exception). `true` rewrites the rule with this classification instead.
   */
  updateSupplierRule: z.boolean().optional(),
})

export const KsefInvoiceQuerySchema = z.object({
  status: z.enum(VALID_KSEF_STATUSES).optional(),
  paymentStatus: z.enum(VALID_PAYMENT_FILTERS).optional(),
  paymentDeadline: z.enum(VALID_PAYMENT_DEADLINES).optional(),
  documentStatus: z.enum(VALID_DOCUMENT_STATUSES).optional(),
  ruleMatchStatus: z.enum(VALID_RULE_MATCH_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().refine((value) => [50, 100, 200].includes(value), {
    message: 'Liczba pozycji na stronie musi wynosić 50, 100 albo 200',
  }).default(50),
  search: optionalTrimmedString,
  amountMin: optionalNonNegativeNumber,
  amountMax: optionalNonNegativeNumber,
  issueDateFrom: optionalIsoDate,
  issueDateTo: optionalIsoDate,
  sortBy: z.enum(VALID_KSEF_SORT_FIELDS).default('issueDate'),
  sortDir: z.enum(VALID_KSEF_SORT_DIRECTIONS).default('desc'),
}).refine(
  (data) => data.amountMin == null || data.amountMax == null || data.amountMin <= data.amountMax,
  {
    message: 'Kwota od nie może być większa niż kwota do',
    path: ['amountMax'],
  }
).refine(
  (data) => !data.issueDateFrom || !data.issueDateTo || data.issueDateFrom <= data.issueDateTo,
  { message: 'Data od nie może być późniejsza niż data do.', path: ['issueDateTo'] }
)

const KsefPaymentFilterSchema = z.enum(VALID_PAYMENT_FILTERS)

/** Payment filter from a page URL: a single valid value, otherwise no filter (never an error). */
export function parseKsefPaymentFilter(value: string | string[] | undefined): KsefPaymentFilter | undefined {
  return typeof value === 'string' ? KsefPaymentFilterSchema.safeParse(value).data : undefined
}

/** Inbox search text read from the page URL; anything unusable means no search, never an error. */
export function parseKsefSearch(value: string | string[] | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const search = value.trim()
  return search.length > 0 && search.length <= 100 ? search : undefined
}

export const KsefInvoicePaymentSchema = z.object({
  paymentStatus: z.enum(VALID_PAYMENT_STATUSES),
  paidAt: z.string().datetime().optional().nullable(),
  dueDate: z.string().datetime().optional().nullable(),
  /** Cash account the payment comes from; its balance drops by the invoice amount. Absent = balance untouched. */
  accountId: z.string().trim().min(1).max(128).nullish(),
})

export const KsefBulkPaymentSchema = z.object({
  invoiceIds: z.array(z.string().trim().min(1).max(128)).min(1).max(200),
  paidDate: z.string().refine(isIsoDate, 'Podaj poprawną datę płatności'),
  /** Cash account the payments come from; its balance drops by the paid invoices. Absent = balance untouched. */
  accountId: z.string().trim().min(1).max(128).nullish(),
})

const settlementAmount = z.number().finite().refine((value) => Math.round(value * 100) !== 0, 'Podaj kwotę różną od zera')

/**
 * One settlement of a document: a payment of part (or all) of it, or a correction applied
 * against it. Amounts are in the document's currency.
 */
export const InvoiceSettlementSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('PAYMENT'),
    amount: settlementAmount,
    date: z.string().refine(isIsoDate, 'Podaj poprawną datę płatności'),
    /** Cash account the payment comes from. Absent = balance untouched. */
    accountId: z.string().trim().min(1).max(128).nullish(),
  }),
  z.object({
    kind: z.literal('OFFSET'),
    /** The correction applied against the invoice. */
    creditInvoiceId: z.string().trim().min(1).max(128),
    amount: settlementAmount.refine((value) => value > 0, 'Podaj kwotę większą od zera'),
    date: z.string().refine(isIsoDate, 'Podaj poprawną datę rozliczenia'),
  }),
])

/** Invoices of one seller that should share a collective identifier (one transfer title). */
export const KsefCollectiveIdentifierSchema = z.object({
  invoiceIds: z.array(z.string().trim().min(1).max(128)).min(2).max(200),
})

export const KsefInvoiceCurrencyConversionSchema = z.object({
  reportingGrossAmount: z.coerce.number().positive('Kwota brutto PLN musi być większa od zera'),
  reportingNetAmount: z.coerce.number().nonnegative('Kwota netto PLN nie może być ujemna').optional().nullable(),
  reportingVatAmount: z.coerce.number().nonnegative('VAT PLN nie może być ujemny').optional().nullable(),
  currencyConversionNote: z.string().trim().min(3, 'Dodaj krótką notatkę kursową'),
})

/** Fills the missing net of a PLN document (e.g. a hand-entered invoice); VAT defaults to gross − net. */
export const KsefInvoiceNetFillSchema = z.object({
  netAmount: z.number().finite().nonnegative('Kwota netto nie może być ujemna'),
  vatAmount: z.number().finite().nonnegative('VAT nie może być ujemny').nullish(),
})

export const KsefSupplierRuleCreateSchema = z
  .object({
    supplierNamePattern: z.string().trim().optional(),
    supplierNip: z
      .string()
      .trim()
      .optional()
      .transform((value) => normalizeSupplierNip(value)),
    costCenterId: z.enum(VALID_COST_CENTERS),
    subCategoryId: z.string().trim().min(1).optional(),
    tagIds: z.array(z.string().trim().min(1)).optional(),
    priority: z.coerce.number().int().positive().optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.supplierNamePattern || data.supplierNip), {
    message: 'Podaj NIP dostawcy albo wzorzec nazwy',
    path: ['supplierNamePattern'],
  })

export type KsefInvoiceCreateInput = z.infer<typeof KsefInvoiceCreateSchema>
export type KsefInvoiceUpdateInput = z.infer<typeof KsefInvoiceUpdateSchema>
export type KsefInvoicePaymentInput = z.infer<typeof KsefInvoicePaymentSchema>
export type KsefInvoiceCurrencyConversionInput = z.infer<typeof KsefInvoiceCurrencyConversionSchema>
export type KsefInvoiceNetFillInput = z.infer<typeof KsefInvoiceNetFillSchema>
export type KsefSupplierRuleCreateInput = z.infer<typeof KsefSupplierRuleCreateSchema>
