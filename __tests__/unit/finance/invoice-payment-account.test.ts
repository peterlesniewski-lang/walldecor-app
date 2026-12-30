import { describe, expect, it } from 'vitest'
import { defaultPaymentAccountId, paymentDeduction } from '@/lib/finance/invoice-payment-account'

const pln = { currency: 'PLN' }
const eur = { currency: 'EUR' }
const invoice = (data: Partial<Parameters<typeof paymentDeduction>[0]> = {}) => ({ currency: 'PLN', grossAmount: 1194.23, paymentStatus: 'UNPAID', ...data })

describe('paymentDeduction', () => {
  it('should take the gross amount of a PLN invoice from a PLN account', () => {
    expect(paymentDeduction(invoice(), pln)).toEqual({ amount: 1194.23 })
  })

  it('should take the nominal amount of a EUR invoice from a EUR account', () => {
    expect(paymentDeduction(invoice({ currency: 'EUR', grossAmount: 512, reportingGrossAmount: 2201.6 }), eur)).toEqual({ amount: 512 })
  })

  it('should take the PLN conversion of a foreign invoice from a PLN account', () => {
    expect(paymentDeduction(invoice({ currency: 'EUR', grossAmount: 512, reportingGrossAmount: 2201.6 }), pln)).toEqual({ amount: 2201.6 })
  })

  it('should leave the balance alone for a foreign invoice without a PLN conversion', () => {
    expect(paymentDeduction(invoice({ currency: 'EUR', grossAmount: 512, reportingGrossAmount: null }), pln)).toEqual({ skipped: 'CURRENCY' })
  })

  it('should leave the balance alone for a PLN invoice paid from a EUR account', () => {
    expect(paymentDeduction(invoice(), eur)).toEqual({ skipped: 'CURRENCY' })
  })

  it('should leave the balance alone for a partially paid invoice, whose paid part is unknown', () => {
    expect(paymentDeduction(invoice({ paymentStatus: 'PARTIAL' }), pln)).toEqual({ skipped: 'PARTIAL' })
  })

  it('should deduct the full amount of an invoice with an unknown payment status', () => {
    expect(paymentDeduction(invoice({ paymentStatus: 'UNKNOWN' }), pln)).toEqual({ amount: 1194.23 })
  })

  it('should return money for a correction with a negative amount', () => {
    expect(paymentDeduction(invoice({ grossAmount: -100 }), pln)).toEqual({ amount: -100 })
  })

  it('should deduct nothing for a zero invoice', () => {
    expect(paymentDeduction(invoice({ grossAmount: 0 }), pln)).toEqual({ amount: 0 })
  })

  it('should round the amount to whole grosze', () => {
    expect(paymentDeduction(invoice({ grossAmount: 0.1 + 0.2 }), pln)).toEqual({ amount: 0.3 })
  })
})

describe('defaultPaymentAccountId', () => {
  it('should pick the first bank account in PLN', () => {
    expect(defaultPaymentAccountId([
      { id: 'cash', currency: 'PLN', type: 'cash' }, { id: 'eur', currency: 'EUR', type: 'bank' },
      { id: 'nest', currency: 'PLN', type: 'bank' }, { id: 'mbank', currency: 'PLN', type: 'bank' },
    ])).toBe('nest')
  })

  it('should fall back to the first account when there is no PLN bank account', () => {
    expect(defaultPaymentAccountId([{ id: 'eur', currency: 'EUR', type: 'bank' }])).toBe('eur')
  })

  it('should pick nothing when there are no accounts', () => {
    expect(defaultPaymentAccountId([])).toBeNull()
  })
})
