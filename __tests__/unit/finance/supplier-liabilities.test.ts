import { describe, expect, it } from 'vitest'
import { summarizeInvoicePayments } from '@/lib/finance/invoice-money'
import { isActiveInvoiceMoneyRow } from '@/lib/finance/invoice-money-scope'
import {
  NO_SUPPLIER_LIABILITIES,
  cashAfterSupplierLiabilities,
  summarizeSupplierLiabilities,
  type SupplierLiabilityInvoice,
} from '@/lib/finance/supplier-liabilities'

const NOW = new Date('2026-11-30T12:00:00Z')

type Row = SupplierLiabilityInvoice & { status?: string }
function invoice(overrides: Partial<Row> = {}): Row {
  return {
    currency: 'PLN',
    grossAmount: 100,
    reportingGrossAmount: null,
    paymentStatus: 'UNPAID',
    dueDate: null,
    documentStatus: 'ACTIVE',
    invoiceImportDraft: null,
    status: 'APPROVED',
    ...overrides,
  }
}

describe('summarizeSupplierLiabilities', () => {
  it('should report zero liabilities when there are no invoices', () => {
    expect(summarizeSupplierLiabilities([], NOW)).toEqual({
      plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [], count: 0, uncertainCount: 0,
      overdue: { plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [], count: 0 },
    })
  })

  it('should expose the empty summary as a reusable constant', () => {
    expect(NO_SUPPLIER_LIABILITIES).toEqual(summarizeSupplierLiabilities([]))
  })

  it('should count an unpaid PLN invoice at its gross amount', () => {
    expect(summarizeSupplierLiabilities([invoice({ grossAmount: 1234.56 })], NOW)).toMatchObject({ plnAmount: 1234.56, count: 1 })
  })

  it('should leave out invoices marked as paid', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 500, paymentStatus: 'PAID' }), invoice({ grossAmount: 70 })], NOW)
    expect(result).toMatchObject({ plnAmount: 70, count: 1 })
  })

  it('should count a partially paid invoice at the full document amount and flag it as uncertain', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 300, paymentStatus: 'PARTIAL' })], NOW)
    expect(result).toMatchObject({ plnAmount: 300, count: 1, uncertainCount: 1 })
  })

  it('should count an invoice with unknown payment status as owed and flag it as uncertain', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 40, paymentStatus: 'UNKNOWN' })], NOW)
    expect(result).toMatchObject({ plnAmount: 40, count: 1, uncertainCount: 1 })
  })

  it('should not flag plain unpaid invoices as uncertain', () => {
    expect(summarizeSupplierLiabilities([invoice()], NOW).uncertainCount).toBe(0)
  })

  it('should leave out cancelled documents even when they are not paid', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 999, documentStatus: 'CANCELLED' })], NOW)
    expect(result).toMatchObject({ plnAmount: 0, count: 0 })
  })

  it('should let an unpaid correction (negative amount) reduce the liabilities', () => {
    const result = summarizeSupplierLiabilities([
      invoice({ grossAmount: 1000 }),
      invoice({ grossAmount: -250.5, documentStatus: 'CORRECTION' }),
    ], NOW)
    expect(result).toMatchObject({ plnAmount: 749.5, count: 2 })
  })

  it('should use the PLN conversion of a foreign invoice when it is present', () => {
    const result = summarizeSupplierLiabilities([invoice({ currency: 'EUR', grossAmount: 100, reportingGrossAmount: 430.12 })], NOW)
    expect(result).toMatchObject({ plnAmount: 430.12, unconvertedCount: 0, count: 1 })
  })

  it('should list a foreign invoice without conversion separately instead of guessing a rate', () => {
    const result = summarizeSupplierLiabilities([
      invoice({ grossAmount: 10 }),
      invoice({ currency: 'EUR', grossAmount: 1200 }),
      invoice({ currency: 'eur', grossAmount: 50 }),
    ], NOW)
    expect(result).toMatchObject({
      plnAmount: 10, count: 3, unconvertedCount: 2,
      unconvertedByCurrency: [{ currency: 'EUR', amount: 1250, count: 2 }],
    })
  })

  it('should treat a stored zero PLN conversion as converted, unlike a missing one (null vs 0)', () => {
    const result = summarizeSupplierLiabilities([
      invoice({ currency: 'EUR', grossAmount: 80, reportingGrossAmount: 0 }),
      invoice({ currency: 'EUR', grossAmount: 90, reportingGrossAmount: null }),
    ], NOW)
    expect(result).toMatchObject({ plnAmount: 0, unconvertedByCurrency: [{ currency: 'EUR', amount: 90, count: 1 }] })
  })

  it('should leave out invoices whose import draft is still open or archived', () => {
    const result = summarizeSupplierLiabilities([
      invoice({ grossAmount: 700, invoiceImportDraft: { state: 'OPEN' } }),
      invoice({ grossAmount: 800, invoiceImportDraft: { state: 'ARCHIVED' } }),
    ], NOW)
    expect(result).toMatchObject({ plnAmount: 0, count: 0 })
  })

  it('should count invoices whose import draft is approved', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 900, invoiceImportDraft: { state: 'APPROVED' } })], NOW)
    expect(result).toMatchObject({ plnAmount: 900, count: 1 })
  })

  it('should count unpaid invoices regardless of their cost classification status', () => {
    const rows = ['NEW', 'MAPPED', 'APPROVED'].map((status) => invoice({ grossAmount: 25, status }))
    expect(summarizeSupplierLiabilities(rows, NOW)).toMatchObject({ plnAmount: 75, count: 3 })
  })

  it('should not count an ignored invoice as owed, even when it is unpaid and overdue', () => {
    const rows = [
      invoice({ grossAmount: 25, status: 'MAPPED' }),
      invoice({ grossAmount: 3200, status: 'IGNORED', dueDate: new Date('2026-11-01T00:00:00Z') }),
      invoice({ grossAmount: 40, status: 'IGNORED', paymentStatus: 'UNKNOWN' }),
    ]
    expect(summarizeSupplierLiabilities(rows, NOW)).toMatchObject({ plnAmount: 25, count: 1, uncertainCount: 0, overdue: { count: 0, plnAmount: 0 } })
  })

  it('should sum amounts in whole grosze without floating point drift', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 0.1 }), invoice({ grossAmount: 0.2 })], NOW)
    expect(result.plnAmount).toBe(0.3)
  })

  it('should match the KSeF inbox unpaid summary for the same rows', () => {
    const rows = [
      invoice({ grossAmount: 10, dueDate: new Date('2026-11-01T00:00:00Z') }),
      invoice({ grossAmount: 20, paymentStatus: 'PAID' }),
      invoice({ grossAmount: 30, paymentStatus: 'PARTIAL' }),
      invoice({ grossAmount: 40, documentStatus: 'CANCELLED' }),
      invoice({ currency: 'EUR', grossAmount: 50 }),
      invoice({ grossAmount: 60, invoiceImportDraft: { state: 'OPEN' } }),
    ]
    const inbox = summarizeInvoicePayments(rows.filter(isActiveInvoiceMoneyRow), NOW)
    const result = summarizeSupplierLiabilities(rows, NOW)
    expect(result).toEqual({
      ...inbox.unpaid,
      count: inbox.unpaidCount,
      uncertainCount: inbox.uncertainPaymentCount,
      overdue: inbox.paymentAging.OVERDUE,
    })
  })
})

describe('overdue supplier liabilities', () => {
  it('should mark an invoice due before today as overdue', () => {
    const result = summarizeSupplierLiabilities([invoice({ grossAmount: 75, dueDate: new Date('2026-11-29T00:00:00Z') })], NOW)
    expect(result.overdue).toMatchObject({ count: 1, plnAmount: 75 })
  })

  it('should not mark an invoice without a due date as overdue', () => {
    const result = summarizeSupplierLiabilities([invoice({ dueDate: null })], NOW)
    expect(result.overdue.count).toBe(0)
  })

  it('should not mark an invoice due on 31 December as overdue late on 31 December in Warsaw', () => {
    const lateDecember31 = new Date('2026-12-31T22:30:00Z') // 23:30 in Warsaw
    const result = summarizeSupplierLiabilities([invoice({ dueDate: new Date('2026-12-31T00:00:00Z') })], lateDecember31)
    expect(result.overdue.count).toBe(0)
  })

  it('should mark an invoice due on 31 December as overdue once it is 1 January in Warsaw', () => {
    const earlyJanuary1 = new Date('2026-12-31T23:30:00Z') // 00:30 on 1 January in Warsaw
    const result = summarizeSupplierLiabilities([invoice({ dueDate: new Date('2026-12-31T00:00:00Z') })], earlyJanuary1)
    expect(result.overdue.count).toBe(1)
  })

  it('should count only past months as overdue across a full year of due dates', () => {
    const rows = Array.from({ length: 12 }, (_, index) => invoice({ grossAmount: 10, dueDate: new Date(Date.UTC(2026, index, 15)) }))
    const result = summarizeSupplierLiabilities(rows, new Date('2026-07-01T10:00:00Z'))
    expect(result).toMatchObject({ count: 12, plnAmount: 120, overdue: { count: 6, plnAmount: 60 } })
  })
})

describe('cashAfterSupplierLiabilities', () => {
  it('should be unknown when the account balance is unknown', () => {
    expect(cashAfterSupplierLiabilities(null, { plnAmount: 100 })).toBeNull()
  })

  it('should equal the balance when nothing is owed', () => {
    expect(cashAfterSupplierLiabilities(250_000, NO_SUPPLIER_LIABILITIES)).toBe(250_000)
  })

  it('should subtract the PLN liabilities rounded to grosze', () => {
    expect(cashAfterSupplierLiabilities(300_000.1, { plnAmount: 70_944.71 })).toBe(229_055.39)
  })

  it('should go negative when liabilities exceed the balance', () => {
    expect(cashAfterSupplierLiabilities(1_000, { plnAmount: 1_500.25 })).toBe(-500.25)
  })

  it('should add back a net credit from corrections', () => {
    expect(cashAfterSupplierLiabilities(1_000, { plnAmount: -200 })).toBe(1_200)
  })
})
