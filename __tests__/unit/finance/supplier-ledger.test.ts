import { describe, expect, it } from 'vitest'
import {
  buildSupplierLedger,
  summarizeSuppliers,
  supplierCardHref,
  supplierInboxSearch,
  supplierKeyOf,
  type LedgerInvoice,
  type LedgerSettlement,
} from '@/lib/finance/supplier-ledger'

const NOW = new Date('2026-12-30T11:00:00Z')
const day = (value: string) => new Date(`${value}T12:00:00Z`)
let sequence = 0

function invoice(overrides: Partial<LedgerInvoice> = {}): LedgerInvoice {
  sequence += 1
  return {
    id: `invoice-${sequence}`,
    supplierName: 'Mardom Decor Sp. z o.o.',
    supplierNip: '5265877635',
    invoiceNumber: `FV/${sequence}`,
    externalId: null,
    source: 'KSEF',
    issueDate: day('2026-12-01'),
    dueDate: day('2027-01-15'),
    paidAt: null,
    currency: 'PLN',
    grossAmount: 1000,
    reportingGrossAmount: null,
    status: 'MAPPED',
    paymentStatus: 'UNPAID',
    documentStatus: 'ACTIVE',
    correctsInvoiceId: null,
    paidFromAccountId: null,
    paidFromAmount: null,
    invoiceImportDraft: null,
    settledAmount: 0,
    ...overrides,
  }
}

const accounts = new Map([['nest', { name: 'Nest Bank', currency: 'PLN' }], ['eur', { name: 'Konto EUR', currency: 'EUR' }]])

describe('supplierKeyOf', () => {
  it('should treat differently written Polish NIPs as one supplier', () => {
    expect(supplierKeyOf({ supplierNip: 'PL 526-587-76-35', supplierName: 'A' })).toBe(supplierKeyOf({ supplierNip: '5265877635', supplierName: 'B' }))
  })

  it('should keep an EU VAT number as its own supplier', () => {
    expect(supplierKeyOf({ supplierNip: 'BE0412345678', supplierName: 'Orac NV' })).toBe('nip-0412345678')
  })

  it('should fall back to the name when there is no tax id', () => {
    expect(supplierKeyOf({ supplierNip: null, supplierName: '  Jan   Kowalski ' })).toBe('name-jan kowalski')
  })

  it('should ignore case and spacing in a name without a tax id', () => {
    expect(supplierKeyOf({ supplierNip: '', supplierName: 'JAN KOWALSKI' })).toBe(supplierKeyOf({ supplierNip: null, supplierName: 'Jan  Kowalski' }))
  })

  it('should not accept a few stray digits as a tax id', () => {
    expect(supplierKeyOf({ supplierNip: 'brak 12', supplierName: 'Sklep' })).toBe('name-sklep')
  })
})

describe('supplier links', () => {
  it('should encode the key in the card address', () => {
    expect(supplierCardHref('name-jan kowalski')).toBe('/finance/suppliers/name-jan%20kowalski')
  })

  it('should search the inbox by tax id digits when there is one', () => {
    expect(supplierInboxSearch({ supplierNip: 'PL 526-587-76-35', supplierName: 'Mardom' })).toBe('5265877635')
  })

  it('should search the inbox by name when there is no tax id', () => {
    expect(supplierInboxSearch({ supplierNip: null, supplierName: 'Jan Kowalski' })).toBe('Jan Kowalski')
  })
})

describe('summarizeSuppliers', () => {
  it('should return no suppliers for an empty inbox', () => {
    expect(summarizeSuppliers([], NOW)).toEqual([])
  })

  it('should group documents by supplier and add up what is owed', () => {
    const [mardom] = summarizeSuppliers([invoice({ grossAmount: 1000 }), invoice({ grossAmount: 250.5, supplierNip: 'PL5265877635' })], NOW)
    expect(mardom).toMatchObject({ key: 'nip-5265877635', documentCount: 2, owed: { count: 2, plnAmount: 1250.5 } })
  })

  it('should put the supplier owed the most first', () => {
    const suppliers = summarizeSuppliers([
      invoice({ grossAmount: 100 }),
      invoice({ supplierName: 'Orac NV', supplierNip: 'BE0412345678', grossAmount: 900 }),
    ], NOW)
    expect(suppliers.map((supplier) => supplier.name)).toEqual(['Orac NV', 'Mardom Decor Sp. z o.o.'])
  })

  it('should order suppliers owed nothing by name', () => {
    const suppliers = summarizeSuppliers([
      invoice({ supplierName: 'Żabka', supplierNip: '1111111111', paymentStatus: 'PAID' }),
      invoice({ supplierName: 'Arte', supplierNip: '2222222222', paymentStatus: 'PAID' }),
    ], NOW)
    expect(suppliers.map((supplier) => supplier.name)).toEqual(['Arte', 'Żabka'])
  })

  it('should take the name from the most recently issued document', () => {
    const [supplier] = summarizeSuppliers([
      invoice({ supplierName: 'Mardom Decor (stara nazwa)', issueDate: day('2026-01-10') }),
      invoice({ supplierName: 'Mardom Decor Sp. z o.o.', issueDate: day('2026-12-10') }),
    ], NOW)
    expect(supplier.name).toBe('Mardom Decor Sp. z o.o.')
  })

  it('should not count paid, ignored, cancelled or unreviewed documents as owed', () => {
    const [supplier] = summarizeSuppliers([
      invoice({ grossAmount: 100 }),
      invoice({ grossAmount: 200, paymentStatus: 'PAID' }),
      invoice({ grossAmount: 400, status: 'IGNORED' }),
      invoice({ grossAmount: 800, documentStatus: 'CANCELLED' }),
      invoice({ grossAmount: 1600, invoiceImportDraft: { state: 'OPEN' } }),
    ], NOW)
    expect(supplier).toMatchObject({ documentCount: 5, owed: { count: 1, plnAmount: 100 } })
  })

  it('should net an unpaid correction against the invoices', () => {
    const [supplier] = summarizeSuppliers([invoice({ grossAmount: 1000 }), invoice({ grossAmount: -150 })], NOW)
    expect(supplier.owed).toMatchObject({ count: 2, plnAmount: 850 })
  })

  it('should report an amount of zero for a supplier with only a zero-value document', () => {
    const [supplier] = summarizeSuppliers([invoice({ grossAmount: 0 })], NOW)
    expect(supplier.owed).toMatchObject({ count: 1, plnAmount: 0 })
  })

  it('should count as overdue only owed documents past their due date', () => {
    const [supplier] = summarizeSuppliers([
      invoice({ grossAmount: 100, dueDate: day('2026-12-29') }),
      invoice({ grossAmount: 200, dueDate: day('2026-12-30') }),
      invoice({ grossAmount: 400, dueDate: day('2026-12-01'), paymentStatus: 'PAID' }),
      invoice({ grossAmount: 800, dueDate: null }),
    ], NOW)
    expect(supplier.overdue).toMatchObject({ count: 1, plnAmount: 100 })
  })

  it('should treat a due date in the previous year as overdue after the turn of the year', () => {
    const [supplier] = summarizeSuppliers([invoice({ dueDate: day('2026-12-31') })], new Date('2027-01-01T11:00:00Z'))
    expect(supplier.overdue.count).toBe(1)
  })

  it('should keep foreign amounts without a conversion out of the PLN total', () => {
    const [supplier] = summarizeSuppliers([
      invoice({ supplierName: 'Orac NV', supplierNip: 'BE0412345678', currency: 'EUR', grossAmount: 500 }),
      invoice({ supplierName: 'Orac NV', supplierNip: 'BE0412345678', currency: 'EUR', grossAmount: 100, reportingGrossAmount: 430 }),
    ], NOW)
    expect(supplier.owed).toEqual({ count: 2, plnAmount: 430, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'EUR', amount: 500, count: 1 }] })
  })

  it('should count partially paid and unknown payments as owed in full and flag them', () => {
    const [supplier] = summarizeSuppliers([invoice({ grossAmount: 300, paymentStatus: 'PARTIAL' }), invoice({ grossAmount: 200, paymentStatus: 'UNKNOWN' }), invoice({ grossAmount: 100 })], NOW)
    expect(supplier).toMatchObject({ uncertainCount: 2, owed: { count: 3, plnAmount: 600 } })
  })

  it('should report the latest payment date and none when nothing was paid', () => {
    const suppliers = summarizeSuppliers([
      invoice({ paymentStatus: 'PAID', paidAt: day('2026-11-05') }),
      invoice({ paymentStatus: 'PAID', paidAt: day('2026-12-20') }),
      invoice({ supplierName: 'Arte', supplierNip: '2222222222' }),
    ], NOW)
    expect(suppliers.find((supplier) => supplier.name === 'Arte')?.lastPaidAt).toBeNull()
    expect(suppliers.find((supplier) => supplier.key === 'nip-5265877635')?.lastPaidAt).toEqual(day('2026-12-20'))
  })
})

describe('buildSupplierLedger', () => {
  it('should list owed documents with the earliest due date first and missing dates last', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'LATE', dueDate: day('2027-02-01') }),
      invoice({ invoiceNumber: 'NO-DATE', dueDate: null }),
      invoice({ invoiceNumber: 'SOON', dueDate: day('2026-12-20') }),
      invoice({ invoiceNumber: 'PAID', paymentStatus: 'PAID' }),
    ], accounts, NOW)
    expect(ledger.open.map((document) => document.invoiceNumber)).toEqual(['SOON', 'LATE', 'NO-DATE'])
  })

  it('should describe how each document stands', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'OPEN' }),
      invoice({ invoiceNumber: 'OVERDUE', dueDate: day('2026-12-01') }),
      invoice({ invoiceNumber: 'PAID', paymentStatus: 'PAID' }),
      invoice({ invoiceNumber: 'IGNORED', status: 'IGNORED' }),
      invoice({ invoiceNumber: 'CANCELLED', documentStatus: 'CANCELLED' }),
      invoice({ invoiceNumber: 'REVIEW', invoiceImportDraft: { state: 'OPEN' } }),
    ], accounts, NOW)
    expect(Object.fromEntries(ledger.documents.map((document) => [document.invoiceNumber, document.state]))).toEqual({
      OPEN: 'OPEN', OVERDUE: 'OVERDUE', PAID: 'PAID', IGNORED: 'IGNORED', CANCELLED: 'CANCELLED', REVIEW: 'IN_REVIEW',
    })
  })

  it('should show every document, newest first', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'OLD', issueDate: day('2026-01-05') }),
      invoice({ invoiceNumber: 'NEW', issueDate: day('2026-12-05') }),
      invoice({ invoiceNumber: 'MID', issueDate: day('2026-06-05'), status: 'IGNORED' }),
    ], accounts, NOW)
    expect(ledger.documents.map((document) => document.invoiceNumber)).toEqual(['NEW', 'MID', 'OLD'])
  })

  it('should show the KSeF number only for documents that came from KSeF', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'KSEF', externalId: '5265877635-20261201-0200A1B2C3D4-7F' }),
      invoice({ invoiceNumber: 'SUBIEKT', source: 'SUBIEKT', externalId: 'subiekt:123', issueDate: day('2026-11-01') }),
    ], accounts, NOW)
    expect(ledger.documents.map((document) => document.ksefNumber)).toEqual(['5265877635-20261201-0200A1B2C3D4-7F', null])
  })

  it('should mark corrections', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'KOR-LINK', correctsInvoiceId: 'invoice-x', issueDate: day('2026-12-03') }),
      invoice({ invoiceNumber: 'KOR-MINUS', grossAmount: -50, issueDate: day('2026-12-02') }),
      invoice({ invoiceNumber: 'FV', issueDate: day('2026-12-01') }),
    ], accounts, NOW)
    expect(ledger.documents.map((document) => document.correction)).toEqual([true, true, false])
  })

  it('should flag documents added from a file, whose payment is changed in the import draft', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'PDF', invoiceImportDraft: { state: 'APPROVED' }, issueDate: day('2026-12-02') }),
      invoice({ invoiceNumber: 'KSEF', issueDate: day('2026-12-01') }),
    ], accounts, NOW)
    expect(ledger.documents.map((document) => document.fromFile)).toEqual([true, false])
  })

  it('should give the PLN amount only when it is known', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'PLN', grossAmount: 123.45, issueDate: day('2026-12-03') }),
      invoice({ invoiceNumber: 'EUR-CONVERTED', currency: 'EUR', grossAmount: 100, reportingGrossAmount: 430, issueDate: day('2026-12-02') }),
      invoice({ invoiceNumber: 'EUR', currency: 'EUR', grossAmount: 100, issueDate: day('2026-12-01') }),
    ], accounts, NOW)
    expect(ledger.documents.map((document) => document.plnAmount)).toEqual([123.45, 430, null])
  })

  const settlement = (overrides: Partial<LedgerSettlement> & Pick<LedgerSettlement, 'invoiceId'>): LedgerSettlement => ({
    id: `set-${overrides.invoiceId}-${overrides.amount ?? 0}`, kind: 'PAYMENT', amount: 100, settledAt: day('2026-12-29'),
    creditInvoiceId: null, accountId: null, accountAmount: null, ...overrides,
  })

  it('should list recorded settlements and documents paid without one, newest first', () => {
    const paidLegacy = invoice({ id: 'legacy', invoiceNumber: 'A', paymentStatus: 'PAID', paidAt: day('2026-11-05'), grossAmount: 300 })
    const paidRecorded = invoice({ id: 'recorded', invoiceNumber: 'B', paymentStatus: 'PAID', paidAt: day('2026-12-29'), grossAmount: 1567.13, settledAmount: 1567.13 })
    const ledger = buildSupplierLedger([paidLegacy, paidRecorded, invoice({ invoiceNumber: 'OPEN' })], accounts, NOW, [
      settlement({ id: 'set-b', invoiceId: 'recorded', amount: 1567.13, accountId: 'nest', accountAmount: 1567.13 }),
    ])
    expect(ledger.payments).toMatchObject([
      { settlementId: 'set-b', kind: 'PAYMENT', invoiceNumber: 'B', paidAt: day('2026-12-29'), currency: 'PLN', amount: 1567.13, accountName: 'Nest Bank', accountAmount: null },
      { settlementId: null, kind: 'LEGACY', invoiceNumber: 'A', paidAt: day('2026-11-05'), currency: 'PLN', amount: 300, accountName: null },
    ])
  })

  it('should list every part of an invoice paid in parts', () => {
    const partly = invoice({ id: 'big', invoiceNumber: 'BIG', paymentStatus: 'PARTIAL', grossAmount: 1000, settledAmount: 700 })
    const ledger = buildSupplierLedger([partly], accounts, NOW, [
      settlement({ id: 'p1', invoiceId: 'big', amount: 400, settledAt: day('2026-12-20') }),
      settlement({ id: 'p2', invoiceId: 'big', amount: 300, settledAt: day('2026-12-28') }),
    ])
    expect(ledger.payments.map((line) => [line.settlementId, line.amount])).toEqual([['p2', 300], ['p1', 400]])
    expect(ledger.open[0]).toMatchObject({ openAmount: 300, settledAmount: 700 })
    expect(ledger.summary.owed).toMatchObject({ count: 1, plnAmount: 300 })
  })

  it('should name the correction of an offset and keep it out of the money paid', () => {
    const big = invoice({ id: 'big', invoiceNumber: 'BIG', paymentStatus: 'PARTIAL', grossAmount: 1000, settledAmount: 150 })
    const credit = invoice({ id: 'kor', invoiceNumber: 'KOR/1', paymentStatus: 'PAID', grossAmount: -150, settledAmount: -150 })
    const ledger = buildSupplierLedger([big, credit], accounts, NOW, [settlement({ id: 'o1', invoiceId: 'big', kind: 'OFFSET', amount: 150, creditInvoiceId: 'kor' })])
    expect(ledger.payments).toMatchObject([{ settlementId: 'o1', kind: 'OFFSET', invoiceNumber: 'BIG', creditInvoiceNumber: 'KOR/1', amount: 150, accountName: null }])
    expect(ledger.paidThisYear).toMatchObject({ count: 0, plnAmount: 0 })
    expect(ledger.summary.owed).toMatchObject({ count: 1, plnAmount: 850 })
  })

  it('should keep an unused part of a correction as a negative open amount', () => {
    const credit = invoice({ id: 'kor', invoiceNumber: 'KOR/1', paymentStatus: 'PARTIAL', grossAmount: -150, settledAmount: -50 })
    const ledger = buildSupplierLedger([credit, invoice({ grossAmount: 1000 })], accounts, NOW)
    expect(ledger.open.find((document) => document.invoiceNumber === 'KOR/1')).toMatchObject({ openAmount: -100, correction: true })
    expect(ledger.summary.owed.plnAmount).toBe(900)
  })

  it('should show what left a PLN account for a foreign invoice next to the document amount', () => {
    const foreign = invoice({ id: 'eur', currency: 'EUR', grossAmount: 100, reportingGrossAmount: 430, paymentStatus: 'PAID', paidAt: day('2026-12-29'), settledAmount: 100 })
    const ledger = buildSupplierLedger([foreign], accounts, NOW, [settlement({ invoiceId: 'eur', amount: 100, accountId: 'nest', accountAmount: 430 })])
    expect(ledger.payments[0]).toMatchObject({ currency: 'EUR', amount: 100, accountName: 'Nest Bank', accountAmount: { amount: 430, currency: 'PLN' } })
    expect(ledger.paidThisYear).toMatchObject({ count: 1, plnAmount: 430 })
  })

  it('should show no account when the paying account no longer exists', () => {
    const paid = invoice({ id: 'x', paymentStatus: 'PAID', paidAt: day('2026-12-29'), settledAmount: 1000 })
    const ledger = buildSupplierLedger([paid], accounts, NOW, [settlement({ invoiceId: 'x', amount: 1000, accountId: 'gone', accountAmount: 1000 })])
    expect(ledger.payments[0]).toMatchObject({ accountName: null, accountAmount: null })
  })

  it('should add up parts paid this year, not whole invoices', () => {
    const partly = invoice({ id: 'big', paymentStatus: 'PARTIAL', grossAmount: 1000, settledAmount: 700 })
    const ledger = buildSupplierLedger([partly], accounts, NOW, [
      settlement({ id: 'old', invoiceId: 'big', amount: 400, settledAt: day('2025-12-20') }),
      settlement({ id: 'new', invoiceId: 'big', amount: 300, settledAt: day('2026-03-02') }),
    ])
    expect(ledger.paidThisYear).toMatchObject({ count: 1, plnAmount: 300 })
  })

  it('should say that a line of a document added from a file cannot be changed here', () => {
    const fromFile = invoice({ paymentStatus: 'PAID', paidAt: day('2026-12-01'), invoiceImportDraft: { state: 'APPROVED' } })
    expect(buildSupplierLedger([fromFile], accounts, NOW).payments[0]).toMatchObject({ kind: 'LEGACY', canChange: false })
  })

  it('should put payments without a date at the end', () => {
    const ledger = buildSupplierLedger([
      invoice({ invoiceNumber: 'NO-DATE', paymentStatus: 'PAID', paidAt: null }),
      invoice({ invoiceNumber: 'DATED', paymentStatus: 'PAID', paidAt: day('2026-03-01') }),
    ], accounts, NOW)
    expect(ledger.payments.map((payment) => payment.invoiceNumber)).toEqual(['DATED', 'NO-DATE'])
  })

  it('should leave ignored and cancelled documents out of the payment history', () => {
    const ledger = buildSupplierLedger([
      invoice({ paymentStatus: 'PAID', paidAt: day('2026-12-01'), status: 'IGNORED' }),
      invoice({ paymentStatus: 'PAID', paidAt: day('2026-12-01'), documentStatus: 'CANCELLED' }),
    ], accounts, NOW)
    expect(ledger.payments).toEqual([])
  })

  it('should add up payments dated in the current year only', () => {
    const ledger = buildSupplierLedger([
      invoice({ paymentStatus: 'PAID', paidAt: day('2026-01-02'), grossAmount: 100 }),
      invoice({ paymentStatus: 'PAID', paidAt: day('2026-12-30'), grossAmount: 200 }),
      invoice({ paymentStatus: 'PAID', paidAt: day('2025-12-31'), grossAmount: 400 }),
      invoice({ paymentStatus: 'PAID', paidAt: null, grossAmount: 800 }),
    ], accounts, NOW)
    expect(ledger.paidThisYear).toMatchObject({ count: 2, plnAmount: 300 })
  })

  it('should start a new year with nothing paid yet', () => {
    const ledger = buildSupplierLedger([invoice({ paymentStatus: 'PAID', paidAt: day('2026-12-31'), grossAmount: 200 })], accounts, new Date('2027-01-01T11:00:00Z'))
    expect(ledger.paidThisYear).toMatchObject({ count: 0, plnAmount: 0 })
  })

  it('should carry the same summary as the supplier list', () => {
    const rows = [invoice({ grossAmount: 100 }), invoice({ grossAmount: 50, dueDate: day('2026-12-01') })]
    expect(buildSupplierLedger(rows, accounts, NOW).summary).toEqual(summarizeSuppliers(rows, NOW)[0])
  })
})
