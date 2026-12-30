import { describe, expect, it } from 'vitest'
import { ksefPaymentState, resolveUnknownKsefPayment } from '@/lib/finance/ksef-payment-status'

const xml = (payment: string) => `<Faktura><Fa><Platnosc>${payment}</Platnosc></Fa></Faktura>`
const dueDate = new Date('2027-01-29T00:00:00.000Z')
const NO_MARKER = xml('<TerminPlatnosci><Termin>2027-01-29</Termin></TerminPlatnosci><FormaPlatnosci>6</FormaPlatnosci>')

describe('ksefPaymentState', () => {
  it('should be UNPAID when there is a due date and no payment marker', () => {
    expect(ksefPaymentState(NO_MARKER, dueDate)).toEqual({ paymentStatus: 'UNPAID', paidAt: null })
  })

  it('should stay UNKNOWN when there is neither a due date nor a payment marker', () => {
    expect(ksefPaymentState(xml(''), null)).toEqual({ paymentStatus: 'UNKNOWN', paidAt: null })
  })

  it('should stay UNKNOWN when the XML has not been read, even with a due date', () => {
    expect(ksefPaymentState(null, dueDate)).toEqual({ paymentStatus: 'UNKNOWN', paidAt: null })
  })

  it.each([
    ['PAID', '<Zaplacono>1</Zaplacono><DataZaplaty>2026-12-31</DataZaplaty>', new Date('2026-12-31T00:00:00.000Z')],
    ['PARTIAL', '<ZnacznikZaplatyCzesciowej>1</ZnacznikZaplatyCzesciowej>', null],
    ['PAID', '<ZnacznikZaplatyCzesciowej>2</ZnacznikZaplatyCzesciowej>', null],
  ])('should follow the seller marker (%s) over the due date', (paymentStatus, markers, paidAt) => {
    expect(ksefPaymentState(xml(markers), dueDate)).toEqual({ paymentStatus, paidAt })
  })

  it.each([
    '<Zaplacono>7</Zaplacono>',
    '<Zaplacono>1</Zaplacono><ZnacznikZaplatyCzesciowej>1</ZnacznikZaplatyCzesciowej>',
    '<DataZaplaty>2026-12-31</DataZaplaty>',
  ])('should stay UNKNOWN when the markers are unclear despite a due date (%s)', (markers) => {
    expect(ksefPaymentState(xml(markers), dueDate).paymentStatus).toBe('UNKNOWN')
  })
})

describe('resolveUnknownKsefPayment', () => {
  it('should replace UNKNOWN once the status can be read', () => {
    expect(resolveUnknownKsefPayment({ paymentStatus: 'UNKNOWN' }, NO_MARKER, dueDate)).toEqual({ paymentStatus: 'UNPAID', paidAt: null })
  })

  it.each(['PAID', 'UNPAID', 'PARTIAL'])('should never touch a stored %s status', (paymentStatus) => {
    expect(resolveUnknownKsefPayment({ paymentStatus }, xml('<Zaplacono>1</Zaplacono>'), dueDate)).toEqual({})
  })

  it('should write nothing when the status is still unknown', () => {
    expect(resolveUnknownKsefPayment({ paymentStatus: 'UNKNOWN' }, xml(''), null)).toEqual({})
  })

  it('should write nothing when the XML cannot be parsed', () => {
    expect(resolveUnknownKsefPayment({ paymentStatus: 'UNKNOWN' }, '<Faktura><Fa>', dueDate)).toEqual({})
  })
})
