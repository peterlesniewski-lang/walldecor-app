import { describe, expect, it, vi } from 'vitest'
import {
  buildActualEntryFromKsefInvoice,
  findMatchingSupplierRule,
  normalizeSupplierNip,
  resolveSupplierRuleMatch,
  supplierMatchesRule,
} from '@/lib/finance/ksef-inbox'
import { applySupplierRulesToNewInvoices } from '@/lib/finance/ksef-rule-application'
import {
  KsefInvoiceCreateSchema,
  KsefInvoiceCurrencyConversionSchema,
  KsefInvoicePaymentSchema,
  KsefInvoiceQuerySchema,
  parseKsefPaymentFilter,
} from '@/lib/validations/ksef-inbox'
import { ksefPaymentFilterWhere, SUPPLIER_LIABILITY_WHERE } from '@/lib/finance/supplier-liabilities'

describe('normalizeSupplierNip', () => {
  it('removes non-digit separators from a Polish NIP', () => {
    expect(normalizeSupplierNip('525-000-71-33')).toBe('5250007133')
    expect(normalizeSupplierNip(' PL 525 000 71 33 ')).toBe('5250007133')
  })
})

describe('KsefInvoiceCreateSchema', () => {
  it.each([' DE 123-ABC ', ' GB1234567890 ', ' PL 525 000 71 33 '])(
    'preserves the original tax identifier including letters and internal separators: %s', (supplierNip) => {
      expect(KsefInvoiceCreateSchema.parse({
        supplierName: 'Dostawca', supplierNip, invoiceNumber: 'FV/1', issueDate: '2026-09-10', grossAmount: 123,
      }).supplierNip).toBe(supplierNip.trim())
    },
  )

  it.each([undefined, '', '   '])('keeps an omitted or empty tax identifier empty for storage as null: %s', (supplierNip) => {
    expect(KsefInvoiceCreateSchema.parse({
      supplierName: 'Dostawca', supplierNip, invoiceNumber: 'FV/1', issueDate: '2026-09-10', grossAmount: 123,
    }).supplierNip).toBe('')
  })

  it('accepts a valid manually entered supplier invoice', () => {
    const result = KsefInvoiceCreateSchema.safeParse({
      supplierName: 'Google Cloud Poland sp. z o.o.',
      supplierNip: '5250007133',
      invoiceNumber: 'FV/07/2026/1',
      issueDate: '2026-07-01',
      grossAmount: 1230,
      netAmount: 1000,
      vatAmount: 230,
      currency: 'PLN',
    })

    expect(result.success).toBe(true)
  })

  it('rejects an invoice without a supplier, valid date, or positive amount', () => {
    const result = KsefInvoiceCreateSchema.safeParse({
      supplierName: '',
      supplierNip: '',
      invoiceNumber: 'FV/07/2026/1',
      issueDate: '01-07-2026',
      grossAmount: 0,
      currency: 'PLN',
    })

    expect(result.success).toBe(false)
  })
})

describe('KsefInvoiceQuerySchema', () => {
  it('accepts pagination options for 50, 100, and 200 rows per page', () => {
    expect(KsefInvoiceQuerySchema.parse({ page: '2', pageSize: '100' })).toMatchObject({
      page: 2,
      pageSize: 100,
      sortBy: 'issueDate',
      sortDir: 'desc',
    })

    expect(KsefInvoiceQuerySchema.safeParse({ pageSize: '50' }).success).toBe(true)
    expect(KsefInvoiceQuerySchema.safeParse({ pageSize: '200' }).success).toBe(true)
  })

  it('accepts supplier search and gross amount range filters', () => {
    expect(KsefInvoiceQuerySchema.parse({
      search: '  525-000-71-33  ',
      amountMin: '100.50',
      amountMax: '500',
    })).toMatchObject({
      page: 1,
      pageSize: 50,
      search: '525-000-71-33',
      amountMin: 100.5,
      amountMax: 500,
      sortBy: 'issueDate',
      sortDir: 'desc',
    })
  })

  it('accepts payment and payment deadline filters', () => {
    expect(KsefInvoiceQuerySchema.parse({
      paymentStatus: 'UNPAID',
      paymentDeadline: 'DUE_0_7',
      pageSize: '100',
    })).toMatchObject({
      paymentStatus: 'UNPAID',
      paymentDeadline: 'DUE_0_7',
      pageSize: 100,
    })
  })

  it('accepts the OUTSTANDING payment filter for every document not marked as paid', () => {
    expect(KsefInvoiceQuerySchema.parse({ paymentStatus: 'OUTSTANDING' })).toMatchObject({ paymentStatus: 'OUTSTANDING' })
  })

  it.each(['PARTIAL', 'UNKNOWN', 'outstanding', 'ALL', ''])('rejects the unknown payment filter value %j in the list API query', (paymentStatus) => {
    expect(KsefInvoiceQuerySchema.safeParse({ paymentStatus }).success).toBe(false)
  })

  it('accepts invoice sorting options', () => {
    expect(KsefInvoiceQuerySchema.parse({
      sortBy: 'grossAmount',
      sortDir: 'asc',
    })).toMatchObject({
      sortBy: 'grossAmount',
      sortDir: 'asc',
    })
  })
})

describe('KsefInvoicePaymentSchema', () => {
  it('accepts paid status with optional due date', () => {
    expect(KsefInvoicePaymentSchema.parse({
      paymentStatus: 'PAID',
      paidAt: '2026-07-01T10:00:00.000Z',
      dueDate: '2026-07-15T00:00:00.000Z',
    })).toMatchObject({
      paymentStatus: 'PAID',
      paidAt: '2026-07-01T10:00:00.000Z',
      dueDate: '2026-07-15T00:00:00.000Z',
    })
  })
})

describe('KsefInvoiceCurrencyConversionSchema', () => {
  it('requires positive PLN gross amount and a conversion note', () => {
    expect(KsefInvoiceCurrencyConversionSchema.safeParse({
      reportingGrossAmount: 430,
      reportingNetAmount: 350,
      reportingVatAmount: 80,
      currencyConversionNote: 'EUR x 4.30',
    }).success).toBe(true)

    expect(KsefInvoiceCurrencyConversionSchema.safeParse({
      reportingGrossAmount: 0,
      currencyConversionNote: '',
    }).success).toBe(false)
  })
})

describe('findMatchingSupplierRule', () => {
  const rules = [
    {
      id: 'rule-name',
      supplierNamePattern: 'google',
      supplierNip: null,
      costCenterId: 'GLOBAL',
      subCategoryId: 'sub-google',
      active: true,
    },
    {
      id: 'rule-nip',
      supplierNamePattern: null,
      supplierNip: '5250007133',
      costCenterId: 'JAG',
      subCategoryId: 'sub-jag',
      active: true,
    },
  ]

  it('matches normalized supplier NIP before supplier name patterns', () => {
    const match = findMatchingSupplierRule(
      { supplierName: 'Google Cloud Poland', supplierNip: '525-000-71-33' },
      rules
    )

    expect(match?.id).toBe('rule-nip')
  })

  it('falls back to case-insensitive supplier name pattern matching', () => {
    const match = findMatchingSupplierRule(
      { supplierName: 'GOOGLE Ireland Ltd', supplierNip: '' },
      rules
    )

    expect(match?.id).toBe('rule-name')
  })

  it('checks whether one rule matches a supplier invoice', () => {
    expect(supplierMatchesRule(
      { supplierName: 'Decodore sp. z o.o.', supplierNip: '951-260-75-66' },
      {
        id: 'rule-decodore',
        supplierNamePattern: null,
        supplierNip: '9512607566',
        costCenterId: 'GLOBAL',
        subCategoryId: 'sub-goods',
        active: true,
      }
    )).toBe(true)
  })
})

describe('resolveSupplierRuleMatch', () => {
  it('prefers exact NIP over supplier name rules', () => {
    const decision = resolveSupplierRuleMatch(
      { supplierName: 'Google Ireland Ltd', supplierNip: '525-000-71-33' },
      [
        { id: 'name', supplierNamePattern: 'google', supplierNip: null, costCenterId: 'GLOBAL', subCategoryId: 'sub-name', active: true, priority: 10 },
        { id: 'nip', supplierNamePattern: null, supplierNip: '5250007133', costCenterId: 'JAG', subCategoryId: 'sub-nip', active: true, priority: 100 },
      ]
    )

    expect(decision.status).toBe('MATCHED')
    expect(decision.status === 'MATCHED' ? decision.rule.id : null).toBe('nip')
  })

  it('prefers exact normalized supplier name over a partial name rule', () => {
    const decision = resolveSupplierRuleMatch(
      { supplierName: 'ACME Sp. z o.o.', supplierNip: null },
      [
        { id: 'partial', supplierNamePattern: 'acme', supplierNip: null, costCenterId: 'GLOBAL', subCategoryId: 'sub-partial', active: true, priority: 100 },
        { id: 'exact', supplierNamePattern: 'acme sp. z o.o.', supplierNip: null, costCenterId: 'PUL', subCategoryId: 'sub-exact', active: true, priority: 100 },
      ]
    )

    expect(decision.status).toBe('MATCHED')
    expect(decision.status === 'MATCHED' ? decision.rule.id : null).toBe('exact')
  })

  it('returns conflict for equally specific rules with equal priority', () => {
    const decision = resolveSupplierRuleMatch(
      { supplierName: 'REMI Spółka Jawna', supplierNip: null },
      [
        { id: 'a', supplierNamePattern: 'remi', supplierNip: null, costCenterId: 'GLOBAL', subCategoryId: 'sub-a', active: true, priority: 100 },
        { id: 'b', supplierNamePattern: 'remi spółka', supplierNip: null, costCenterId: 'JAG', subCategoryId: 'sub-b', active: true, priority: 100 },
      ]
    )

    expect(decision.status).toBe('CONFLICT')
    expect(decision.status === 'CONFLICT' ? decision.rules.map((rule) => rule.id) : []).toEqual(['a', 'b'])
  })
})

describe('applySupplierRulesToNewInvoices', () => {
  it('does not auto-map foreign-currency invoices before PLN conversion', async () => {
    const updateMany = vi.fn()
    const db = {
      ksefInvoice: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'inv-eur',
            supplierName: 'AWS EMEA SARL',
            supplierNip: 'IE6388047V',
            currency: 'EUR',
            reportingGrossAmount: null,
          },
        ]),
        updateMany,
      },
    }

    const applied = await applySupplierRulesToNewInvoices(db as never, [
      { id: 'aws', supplierNamePattern: 'aws', supplierNip: null, costCenterId: 'GLOBAL', subCategoryId: 'sub-saas', active: true },
    ])

    expect(applied).toBe(0)
    expect(updateMany).not.toHaveBeenCalled()
    expect(db.ksefInvoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'NEW', invoiceImportDraft: { is: null } },
    }))
  })

  it('marks rule conflicts without assigning supplier rule or classification', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 })
    const db = {
      ksefInvoice: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'inv-1', supplierName: 'REMI Spółka Jawna', supplierNip: null },
        ]),
        updateMany,
      },
    }

    const applied = await applySupplierRulesToNewInvoices(db as never, [
      { id: 'a', supplierNamePattern: 'remi', supplierNip: null, costCenterId: 'GLOBAL', subCategoryId: 'sub-a', active: true, priority: 100 },
      { id: 'b', supplierNamePattern: 'remi spółka', supplierNip: null, costCenterId: 'JAG', subCategoryId: 'sub-b', active: true, priority: 100 },
    ])

    expect(applied).toBe(0)
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'inv-1', status: 'NEW', invoiceImportDraft: { is: null } },
      data: {
        status: 'NEW',
        costCenterId: null,
        subCategoryId: null,
        supplierRuleId: null,
        ruleMatchStatus: 'CONFLICT',
      },
    })
  })

  it('does not rebuild tagged parts when an imported relation wins the conditional-update race', async () => {
    const db = {
      ksefInvoice: {
        findMany: vi.fn().mockResolvedValue([{
          id: 'inv-race', invoiceNumber: 'FV/1', grossAmount: 100,
          supplierName: 'REMI Spółka Jawna', supplierNip: null,
        }]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      ksefInvoicePart: { findMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
      ksefInvoicePartTag: { deleteMany: vi.fn(), createMany: vi.fn() },
      ksefInvoicePartAllocation: { deleteMany: vi.fn(), create: vi.fn() },
    }

    const applied = await applySupplierRulesToNewInvoices(db as never, [{
      id: 'rule', supplierNamePattern: 'remi', supplierNip: null,
      costCenterId: 'GLOBAL', subCategoryId: null, active: true,
      tags: [{ tagId: 'tag-fixed' }],
    }])

    expect(applied).toBe(0)
    expect(db.ksefInvoice.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'inv-race', status: 'NEW', invoiceImportDraft: { is: null } },
    }))
    expect(db.ksefInvoicePart.findMany).not.toHaveBeenCalled()
    expect(db.ksefInvoicePart.create).not.toHaveBeenCalled()
  })
})

describe('buildActualEntryFromKsefInvoice', () => {
  it('converts approved invoice data into a monthly actual-cost upsert payload', () => {
    const actual = buildActualEntryFromKsefInvoice({
      issueDate: new Date('2026-07-15T12:00:00.000Z'),
      grossAmount: 123.456,
      costCenterId: 'GLOBAL',
      subCategoryId: 'sub-cost',
    })

    expect(actual).toEqual({
      year: 2026,
      month: 7,
      amount: 123.46,
      costCenterId: 'GLOBAL',
      subCategoryId: 'sub-cost',
    })
  })
})

describe('parseKsefPaymentFilter', () => {
  it.each(['OUTSTANDING', 'UNCERTAIN', 'UNPAID', 'PAID'] as const)('should read the payment filter %s from a page URL', (value) => {
    expect(parseKsefPaymentFilter(value)).toBe(value)
  })

  it.each([undefined, '', 'PARTIAL', 'outstanding', 'ALL', ['OUTSTANDING', 'PAID']])('should fall back to no filter for %j instead of failing', (value) => {
    expect(parseKsefPaymentFilter(value)).toBeUndefined()
  })
})

describe('ksefPaymentFilterWhere', () => {
  it('should map OUTSTANDING to the supplier liability condition', () => {
    expect(ksefPaymentFilterWhere('OUTSTANDING')).toBe(SUPPLIER_LIABILITY_WHERE)
  })

  it('should map UNCERTAIN to active liabilities that are neither paid nor plainly unpaid and have no recorded settlement', () => {
    expect(ksefPaymentFilterWhere('UNCERTAIN')).toEqual({
      ...SUPPLIER_LIABILITY_WHERE,
      paymentStatus: { notIn: ['PAID', 'UNPAID'] },
      settledAmount: 0,
    })
  })

  it.each(['UNPAID', 'PAID'] as const)('should keep %s as an exact stored payment status', (value) => {
    expect(ksefPaymentFilterWhere(value)).toEqual({ paymentStatus: value })
  })
})
