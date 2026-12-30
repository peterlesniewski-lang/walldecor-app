import { describe, expect, it } from 'vitest'
import { closesWithoutDueDate, hasUnknownPaidPart, openAmount, proportionalAmount, settledPaymentStatus } from '@/lib/finance/invoice-open-amount'
import { openInvoiceMoney, summarizeInvoicePayments, type InvoicePaymentInput } from '@/lib/finance/invoice-money'

const NOW = new Date('2026-12-30T11:00:00Z')
const row = (overrides: Partial<InvoicePaymentInput> = {}): InvoicePaymentInput => ({
  currency: 'PLN', grossAmount: 1000, reportingGrossAmount: null, paymentStatus: 'UNPAID', settledAmount: 0, dueDate: new Date('2027-01-15T12:00:00Z'), status: 'MAPPED', ...overrides,
})

describe('openAmount', () => {
  it('should be the whole amount when nothing was settled', () => {
    expect(openAmount({ grossAmount: 1000, settledAmount: 0, paymentStatus: 'UNPAID' })).toBe(1000)
  })

  it('should be what is left after a partial payment', () => {
    expect(openAmount({ grossAmount: 1000, settledAmount: 400, paymentStatus: 'PARTIAL' })).toBe(600)
  })

  it('should be zero for a paid document even without recorded settlements', () => {
    expect(openAmount({ grossAmount: 1000, settledAmount: 0, paymentStatus: 'PAID' })).toBe(0)
  })

  it('should be negative for a correction and shrink as it is applied', () => {
    expect(openAmount({ grossAmount: -150, settledAmount: -50, paymentStatus: 'PARTIAL' })).toBe(-100)
  })

  it('should be zero for a zero-value document', () => {
    expect(openAmount({ grossAmount: 0, settledAmount: 0, paymentStatus: 'UNPAID' })).toBe(0)
  })

  it('should subtract in whole grosze without floating point drift', () => {
    expect(openAmount({ grossAmount: 0.3, settledAmount: 0.1, paymentStatus: 'PARTIAL' })).toBe(0.2)
  })

  it('should treat a row without a settled amount as nothing settled', () => {
    expect(openAmount({ grossAmount: 80, paymentStatus: 'UNPAID' } as never)).toBe(80)
  })
})

describe('settledPaymentStatus', () => {
  it.each([[1000, 0, 'UNPAID'], [1000, 400, 'PARTIAL'], [1000, 1000, 'PAID'], [-150, -50, 'PARTIAL'], [-150, -150, 'PAID'], [0.3, 0.1 + 0.2, 'PAID']] as const)(
    'should derive the status for %d settled by %d', (gross, settled, status) => {
      expect(settledPaymentStatus(gross, settled)).toBe(status)
    })
})

describe('hasUnknownPaidPart', () => {
  it('should flag a "partially paid" document without a recorded amount', () => {
    expect(hasUnknownPaidPart({ grossAmount: 1000, settledAmount: 0, paymentStatus: 'PARTIAL' })).toBe(true)
  })

  it('should flag an unknown payment status', () => {
    expect(hasUnknownPaidPart({ grossAmount: 1000, settledAmount: 0, paymentStatus: 'UNKNOWN' })).toBe(true)
  })

  it('should not flag a partial payment with a recorded amount', () => {
    expect(hasUnknownPaidPart({ grossAmount: 1000, settledAmount: 400, paymentStatus: 'PARTIAL' })).toBe(false)
  })

  it.each(['UNPAID', 'PAID'])('should not flag a document that is %s', (paymentStatus) => {
    expect(hasUnknownPaidPart({ grossAmount: 1000, settledAmount: 0, paymentStatus })).toBe(false)
  })
})

describe('proportionalAmount', () => {
  it('should take the matching part of a PLN conversion', () => {
    expect(proportionalAmount(430, 25, 100)).toBe(107.5)
  })

  it('should keep a missing conversion missing', () => {
    expect(proportionalAmount(null, 25, 100)).toBeNull()
  })

  it('should keep the whole for a zero-value document', () => {
    expect(proportionalAmount(0, 0, 0)).toBe(0)
  })

  it('should give the whole conversion for the whole document', () => {
    expect(proportionalAmount(2201.6, 512, 512)).toBe(2201.6)
  })
})

describe('closesWithoutDueDate', () => {
  it('should close an unpaid invoice that has no payment term', () => {
    expect(closesWithoutDueDate({ grossAmount: 80, settledAmount: 0, paymentStatus: 'UNPAID' })).toBe(true)
  })

  it('should close a zero-value document', () => {
    expect(closesWithoutDueDate({ grossAmount: 0, settledAmount: 0, paymentStatus: 'UNPAID' })).toBe(true)
  })

  it('should leave a correction open', () => {
    expect(closesWithoutDueDate({ grossAmount: -80, settledAmount: 0, paymentStatus: 'UNPAID' })).toBe(false)
  })

  it('should leave a document with recorded settlements as it is', () => {
    expect(closesWithoutDueDate({ grossAmount: 80, settledAmount: 30, paymentStatus: 'PARTIAL' })).toBe(false)
  })

  it('should not touch a paid document', () => {
    expect(closesWithoutDueDate({ grossAmount: 80, settledAmount: 0, paymentStatus: 'PAID' })).toBe(false)
  })
})

describe('owed amounts after settlements', () => {
  it('should count a partly paid invoice at what is left', () => {
    const summary = summarizeInvoicePayments([row({ paymentStatus: 'PARTIAL', settledAmount: 400 }), row({ grossAmount: 200 })], NOW)
    expect(summary.unpaid.plnAmount).toBe(800)
    expect(summary.unpaidCount).toBe(2)
  })

  it('should keep the full amounts in the invoice total', () => {
    const summary = summarizeInvoicePayments([row({ paymentStatus: 'PARTIAL', settledAmount: 400 })], NOW)
    expect(summary.gross.plnAmount).toBe(1000)
  })

  it('should not call a partial payment with a recorded amount uncertain', () => {
    const summary = summarizeInvoicePayments([row({ paymentStatus: 'PARTIAL', settledAmount: 400 }), row({ paymentStatus: 'PARTIAL' }), row({ paymentStatus: 'UNKNOWN' })], NOW)
    expect(summary.uncertainPaymentCount).toBe(2)
  })

  it('should put what is left into the aging bucket of the invoice', () => {
    const summary = summarizeInvoicePayments([row({ paymentStatus: 'PARTIAL', settledAmount: 400, dueDate: new Date('2026-12-01T12:00:00Z') })], NOW)
    expect(summary.paymentAging.OVERDUE).toMatchObject({ count: 1, plnAmount: 600 })
  })

  it('should count the unused part of a correction as a negative amount', () => {
    const summary = summarizeInvoicePayments([row(), row({ grossAmount: -150, paymentStatus: 'PARTIAL', settledAmount: -50 })], NOW)
    expect(summary.unpaid.plnAmount).toBe(900)
  })

  it('should take the matching part of the PLN conversion of a foreign invoice', () => {
    expect(openInvoiceMoney(row({ currency: 'EUR', grossAmount: 100, reportingGrossAmount: 430, paymentStatus: 'PARTIAL', settledAmount: 25 })))
      .toEqual({ currency: 'EUR', grossAmount: 75, reportingGrossAmount: 322.5 })
  })

  it('should keep a foreign invoice without a conversion out of the PLN total, at what is left', () => {
    const summary = summarizeInvoicePayments([row({ currency: 'EUR', grossAmount: 100, paymentStatus: 'PARTIAL', settledAmount: 25 })], NOW)
    expect(summary.unpaid).toEqual({ plnAmount: 0, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'EUR', amount: 75, count: 1 }] })
  })
})
