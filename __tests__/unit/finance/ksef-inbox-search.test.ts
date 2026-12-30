import { describe, expect, it } from 'vitest'
import { ksefSearchWhere } from '@/lib/finance/supplier-liabilities'
import { parseKsefSearch } from '@/lib/validations/ksef-inbox'

describe('parseKsefSearch', () => {
  it('should accept a trimmed search text', () => {
    expect(parseKsefSearch('  5265877635 ')).toBe('5265877635')
  })

  it.each([undefined, '', '   ', ['a', 'b'], 'x'.repeat(101)])('should treat %j as no search', (value) => {
    expect(parseKsefSearch(value)).toBeUndefined()
  })
})

describe('ksefSearchWhere', () => {
  it('should search the supplier name and the tax id digits', () => {
    expect(ksefSearchWhere('PL 526-587-76-35')).toEqual({ OR: [{ supplierName: { contains: 'PL 526-587-76-35' } }, { supplierNip: { contains: '5265877635' } }] })
  })

  it('should search only the name when the text has no digits', () => {
    expect(ksefSearchWhere('Mardom')).toEqual({ OR: [{ supplierName: { contains: 'Mardom' } }] })
  })
})
