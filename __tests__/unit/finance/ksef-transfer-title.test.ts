import { describe, expect, it } from 'vitest'
import {
  COLLECTIVE_IDENTIFIER_PATTERN,
  TRANSFER_TITLE_LIMIT,
  buildTransferTitle,
  ksefNumberOf,
} from '@/lib/finance/ksef-transfer-title'

const SELLER_A = ['5265877635-20250626-010080DD2B5E-26', '5265877635-20261201-0200A1B2C3D4-7F', '5265877635-20261215-0300FFEE0011-0A', '5265877635-20261220-0400ABCDEF12-9C']
const SELLER_B = '1234563218-20261210-0100AA11BB22-3D'
const ksef = (externalId: string, invoiceNumber: string) => ({ invoiceNumber, externalId, supplierNip: externalId.slice(0, 10), supplierName: 'Dostawca' })

describe('ksefNumberOf', () => {
  it('should read a 35-character KSeF number', () => {
    expect(ksefNumberOf({ externalId: SELLER_A[0] })).toBe(SELLER_A[0])
  })

  it('should accept the 36-character KSeF 1.0 form with a split technical part', () => {
    expect(ksefNumberOf({ externalId: '5265877635-20250626-010080-DD2B5E-26' })).toBe('5265877635-20250626-010080-DD2B5E-26')
  })

  it.each([null, undefined, '', 'subiekt:30', 'ksef-1', '5265877635-20250626-010080dd2b5e-26', '0265877635-20250626-010080DD2B5E-26'])(
    'should treat %j as a document without a KSeF number', (externalId) => {
      expect(ksefNumberOf({ externalId })).toBeNull()
    })
})

describe('buildTransferTitle', () => {
  it('should put the KSeF number instead of the invoice number in the title', () => {
    expect(buildTransferTitle([ksef(SELLER_A[0], 'FV/1/2026')]).text).toBe(SELLER_A[0])
  })

  it('should separate several KSeF numbers with commas and fit three in the title limit', () => {
    const title = buildTransferTitle(SELLER_A.slice(0, 3).map((number, index) => ksef(number, `FV/${index}`)))
    expect(title.text).toBe(SELLER_A.slice(0, 3).join(', '))
    expect(title.text.length).toBeLessThanOrEqual(TRANSFER_TITLE_LIMIT)
  })

  it('should exceed the title limit with four KSeF numbers', () => {
    const title = buildTransferTitle(SELLER_A.map((number, index) => ksef(number, `FV/${index}`)))
    expect(title.text.length).toBeGreaterThan(TRANSFER_TITLE_LIMIT)
  })

  it('should keep the ordinary number for a document without a KSeF number', () => {
    const title = buildTransferTitle([
      ksef(SELLER_A[0], 'FV/1/2026'),
      { invoiceNumber: 'RE-2026-0042', externalId: 'subiekt:30', supplierNip: '5265877635', supplierName: 'Dostawca' },
    ])
    expect(title).toMatchObject({ text: `${SELLER_A[0]}, RE-2026-0042`, withoutKsefNumber: 1, supplierCount: 1 })
  })

  it('should keep plain invoice numbers when nothing comes from KSeF', () => {
    const title = buildTransferTitle([{ invoiceNumber: 'A', externalId: null }, { invoiceNumber: 'B', externalId: null }])
    expect(title).toMatchObject({ text: 'A, B', ksefNumbers: [], canUseCollectiveIdentifier: false })
  })

  it('should allow a collective identifier for two invoices of one seller', () => {
    expect(buildTransferTitle([ksef(SELLER_A[0], 'FV/1'), ksef(SELLER_A[1], 'FV/2')]).canUseCollectiveIdentifier).toBe(true)
  })

  it('should not allow a collective identifier for a single invoice', () => {
    expect(buildTransferTitle([ksef(SELLER_A[0], 'FV/1')]).canUseCollectiveIdentifier).toBe(false)
  })

  it('should not allow a collective identifier across two sellers and should count both', () => {
    const title = buildTransferTitle([ksef(SELLER_A[0], 'FV/1'), ksef(SELLER_B, 'FV/9')])
    expect(title).toMatchObject({ canUseCollectiveIdentifier: false, supplierCount: 2 })
  })

  it('should count the same KSeF document once', () => {
    const title = buildTransferTitle([ksef(SELLER_A[0], 'FV/1'), ksef(SELLER_A[0], 'FV/1')])
    expect(title).toMatchObject({ text: SELLER_A[0], ksefNumbers: [SELLER_A[0]], canUseCollectiveIdentifier: false })
  })

  it('should replace the KSeF numbers with an issued collective identifier and keep other documents', () => {
    const identifier = '5265877635-IZ202612-65ED02180000-E7'
    const title = buildTransferTitle([
      ...SELLER_A.map((number, index) => ksef(number, `FV/${index}`)),
      { invoiceNumber: 'PF/7', externalId: null, supplierNip: '5265877635' },
    ], identifier)
    expect(title.text).toBe(`${identifier}, PF/7`)
  })

  it('should recognise the collective identifier format from the KSeF documentation', () => {
    expect(COLLECTIVE_IDENTIFIER_PATTERN.test('1111111111-IZ202607-65ED02180000-E7')).toBe(true)
    expect(COLLECTIVE_IDENTIFIER_PATTERN.test(SELLER_A[0])).toBe(false)
  })
})
