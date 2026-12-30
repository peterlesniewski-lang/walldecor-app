import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as LIST_INVOICES } from '@/app/api/finance/ksef/invoices/route'
import { PATCH } from '@/app/api/finance/ksef/invoices/[id]/route'
import { applySupplierRuleToNewInvoices } from '@/lib/finance/ksef-rule-application'

const txMock = vi.hoisted(() => ({
  $executeRaw: vi.fn(async () => 1),
  aiQueueLease: {
    findUniqueOrThrow: vi.fn(async () => ({ id: 'shared-ai', updatedAt: new Date() })),
  },
  invoiceImportDraft: {
    findUnique: vi.fn(async () => null),
  },
  ksefInvoice: {
    update: vi.fn(),
    findUnique: vi.fn(),
  },
  ksefInvoicePart: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  },
  ksefInvoicePartTag: {
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
  ksefInvoicePartAllocation: {
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
  ksefSupplierRule: {
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}))

const prismaMock = vi.hoisted(() => ({
  ksefInvoice: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    groupBy: vi.fn(),
  },
  $transaction: vi.fn(async (callback: (tx: typeof txMock) => unknown) => callback(txMock)),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
}))

vi.mock('@/lib/finance/finance-access', () => ({
  requireFinanceAdmin: vi.fn(async () => ({
    session: { user: { id: 'admin-1', role: 'ADMIN' } },
  })),
}))

vi.mock('@/lib/finance/ksef-rule-application', () => ({
  applySupplierRuleToNewInvoices: vi.fn(async () => 2),
}))

function request(body: unknown) {
  return new NextRequest('http://localhost/api/finance/ksef/invoices/invoice-1', {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('GET /api/finance/ksef/invoices', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.ksefInvoice.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
    prismaMock.ksefInvoice.count.mockResolvedValue(0)
    prismaMock.ksefInvoice.groupBy.mockResolvedValue([])
  })

  it('lists newest invoices first instead of grouping by status first', async () => {
    const response = await LIST_INVOICES(new NextRequest('http://localhost/api/finance/ksef/invoices'))

    expect(response.status).toBe(200)
    expect(prismaMock.ksefInvoice.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      orderBy: [{ issueDate: 'desc' }, { invoiceNumber: 'asc' }, { status: 'asc' }],
    }))
  })

  it('applies requested invoice sorting from query parameters', async () => {
    const response = await LIST_INVOICES(new NextRequest('http://localhost/api/finance/ksef/invoices?sortBy=grossAmount&sortDir=asc'))

    expect(response.status).toBe(200)
    expect(prismaMock.ksefInvoice.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      orderBy: [{ grossAmount: 'asc' }, { issueDate: 'desc' }, { invoiceNumber: 'asc' }],
    }))
  })

  it('reports only active known PLN and keeps unconverted and uncertain payment metadata', async () => {
    prismaMock.ksefInvoice.findMany.mockReset()
    prismaMock.ksefInvoice.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { currency: 'PLN', grossAmount: 100, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: null },
        { currency: 'EUR', grossAmount: 20, reportingGrossAmount: null, paymentStatus: 'UNKNOWN', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: null },
        { currency: 'USD', grossAmount: 30, reportingGrossAmount: 120, paymentStatus: 'PARTIAL', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: { state: 'APPROVED' } },
        { currency: 'PLN', grossAmount: 0, reportingGrossAmount: null, paymentStatus: 'PAID', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: null },
        { currency: 'PLN', grossAmount: -2, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'CORRECTION', invoiceImportDraft: null },
        { currency: 'EUR', grossAmount: 50, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'CANCELLED', invoiceImportDraft: null },
        { currency: 'GBP', grossAmount: 70, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: { state: 'ARCHIVED' } },
      ])

    const response = await LIST_INVOICES(new NextRequest('http://localhost/api/finance/ksef/invoices'))
    const body = await response.json()

    expect(body.grossAmountTotal).toBe(218)
    expect(body.grossAmountSummary).toEqual({
      plnAmount: 218,
      unconvertedCount: 1,
      unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }],
    })
    expect(body.unpaidAmountTotal).toBe(218)
    expect(body.unpaidAmountSummary).toEqual({
      plnAmount: 218,
      unconvertedCount: 1,
      unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }],
    })
    expect(body.unpaidCount).toBe(4)
    expect(body.uncertainPaymentCount).toBe(2)
    expect(prismaMock.ksefInvoice.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      include: expect.objectContaining({ invoiceImportDraft: { select: expect.objectContaining({ id: true, state: true, dataJson: true,
        ksefReconciliations: { select: expect.objectContaining({ snapshotJson: true, snapshotHash: true }) },
      }) } }),
    }))
    expect(body.paymentAging.MISSING_DUE_DATE).toEqual({
      count: 4,
      grossAmount: 218,
      plnAmount: 218,
      unconvertedCount: 1,
      unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }],
    })
    expect(prismaMock.ksefInvoice.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      select: expect.objectContaining({
        currency: true,
        documentStatus: true,
        invoiceImportDraft: { select: { state: true } },
      }),
    }))
  })

  it('includes every owed document in deadline filters and leaves out ignored ones', async () => {
    prismaMock.ksefInvoice.findMany.mockReset()
    prismaMock.ksefInvoice.findMany
      .mockResolvedValueOnce([{ id: 'unknown-1', dueDate: null }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])

    const response = await LIST_INVOICES(new NextRequest('http://localhost/api/finance/ksef/invoices?paymentDeadline=MISSING_DUE_DATE'))

    expect(response.status).toBe(200)
    expect(prismaMock.ksefInvoice.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { AND: [{ paymentStatus: { not: 'PAID' }, status: { not: 'IGNORED' } }] },
    }))
  })
})

describe('PATCH /api/finance/ksef/invoices/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    txMock.invoiceImportDraft.findUnique.mockResolvedValue(null)
    txMock.ksefInvoice.findUnique.mockResolvedValueOnce({
      id: 'invoice-1',
      status: 'NEW',
      supplierNip: '5250007133',
      supplierName: 'Dostawca Testowy',
      invoiceNumber: 'FV/1/2026',
      grossAmount: 123,
      reportingGrossAmount: null,
      subCategoryId: null,
    })
    txMock.ksefInvoice.update.mockResolvedValue({
      id: 'invoice-1',
      status: 'MAPPED',
      supplierNip: '5250007133',
      supplierName: 'Dostawca Testowy',
      invoiceNumber: 'FV/1/2026',
      grossAmount: 123,
      reportingGrossAmount: null,
      subCategoryId: null,
    })
    txMock.ksefInvoice.findUnique.mockResolvedValueOnce({
      id: 'invoice-1',
      status: 'MAPPED',
      parts: [],
    })
    txMock.ksefInvoicePart.findMany.mockResolvedValue([])
    txMock.ksefInvoicePart.create.mockResolvedValue({ id: 'part-1' })
    txMock.ksefSupplierRule.findFirst.mockResolvedValue(null)
    txMock.ksefSupplierRule.create.mockResolvedValue({
      id: 'rule-1',
      supplierNip: '5250007133',
      supplierNamePattern: 'Dostawca Testowy',
      costCenterId: 'GLOBAL',
      subCategoryId: null,
      active: true,
      tags: [{ tagId: 'tag-goods' }],
    })
  })

  it('creates a supplier rule from tag-based classification without requiring legacy subcategory', async () => {
    const response = await PATCH(
      request({ costCenterId: 'GLOBAL', tagIds: ['tag-goods'] }),
      { params: Promise.resolve({ id: 'invoice-1' }) }
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(txMock.ksefSupplierRule.create).toHaveBeenCalledWith({
      data: {
        supplierNip: '5250007133',
        supplierNamePattern: 'Dostawca Testowy',
        costCenterId: 'GLOBAL',
        subCategoryId: null,
        active: true,
        tags: { create: [{ tagId: 'tag-goods' }] },
      },
      include: { tags: true },
    })
    expect(applySupplierRuleToNewInvoices).toHaveBeenCalledWith(
      txMock,
      expect.objectContaining({ id: 'rule-1', subCategoryId: null, tags: [{ tagId: 'tag-goods' }] })
    )
    expect(body.appliedCount).toBe(2)
    expect(body.ruleOutcome).toBe('CREATED')
  })

  const existingRule = {
    id: 'rule-pul',
    supplierNip: '5250007133',
    supplierNamePattern: 'Dostawca Testowy',
    costCenterId: 'PUL',
    subCategoryId: null,
    active: true,
    tags: [{ tagId: 'tag-goods' }],
  }

  it('should keep the supplier rule when one invoice is classified to another cost centre', async () => {
    txMock.ksefSupplierRule.findFirst.mockResolvedValue(existingRule)

    const response = await PATCH(
      request({ costCenterId: 'JAG', tagIds: ['tag-goods'] }),
      { params: Promise.resolve({ id: 'invoice-1' }) }
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(txMock.ksefInvoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'MAPPED', costCenterId: 'JAG', ruleMatchStatus: 'EXCEPTION', supplierRuleId: 'rule-pul' }),
    }))
    expect(txMock.ksefInvoicePartAllocation.create).toHaveBeenCalledWith({
      data: { partId: 'part-1', costCenterId: 'JAG', percent: 100 },
    })
    expect(txMock.ksefSupplierRule.update).not.toHaveBeenCalled()
    expect(txMock.ksefSupplierRule.create).not.toHaveBeenCalled()
    expect(applySupplierRuleToNewInvoices).not.toHaveBeenCalled()
    expect(body).toMatchObject({ ruleOutcome: 'KEPT', appliedCount: 0 })
  })

  it('should mark an invoice that follows the kept rule as matched, not as an exception', async () => {
    txMock.ksefSupplierRule.findFirst.mockResolvedValue(existingRule)

    await PATCH(request({ costCenterId: 'PUL', tagIds: ['tag-goods'] }), { params: Promise.resolve({ id: 'invoice-1' }) })

    expect(txMock.ksefInvoice.update.mock.calls[0][0].data).toMatchObject({ ruleMatchStatus: 'MATCHED', supplierRuleId: 'rule-pul' })
  })

  it('should mark different tags on the same cost centre as an exception', async () => {
    txMock.ksefSupplierRule.findFirst.mockResolvedValue(existingRule)

    await PATCH(request({ costCenterId: 'PUL', tagIds: ['tag-transport'] }), { params: Promise.resolve({ id: 'invoice-1' }) })

    expect(txMock.ksefInvoice.update.mock.calls[0][0].data.ruleMatchStatus).toBe('EXCEPTION')
  })

  it('should leave an unresolved rule conflict marked as a conflict', async () => {
    txMock.ksefSupplierRule.findFirst.mockResolvedValue(existingRule)
    txMock.ksefInvoice.findUnique.mockReset()
    txMock.ksefInvoice.findUnique.mockResolvedValueOnce({
      id: 'invoice-1', status: 'NEW', ruleMatchStatus: 'CONFLICT', supplierNip: '5250007133', supplierName: 'Dostawca Testowy',
      invoiceNumber: 'FV/1/2026', grossAmount: 123, reportingGrossAmount: null, subCategoryId: null,
    })

    await PATCH(request({ costCenterId: 'JAG', tagIds: ['tag-goods'] }), { params: Promise.resolve({ id: 'invoice-1' }) })

    expect(txMock.ksefInvoice.update.mock.calls[0][0].data).not.toHaveProperty('ruleMatchStatus')
  })

  it('should rewrite the supplier rule only when the caller asks for it', async () => {
    txMock.ksefSupplierRule.findFirst.mockResolvedValue(existingRule)
    txMock.ksefSupplierRule.update.mockResolvedValue({ ...existingRule, costCenterId: 'JAG' })

    const response = await PATCH(
      request({ costCenterId: 'JAG', tagIds: ['tag-goods'], updateSupplierRule: true }),
      { params: Promise.resolve({ id: 'invoice-1' }) }
    )
    const body = await response.json()

    expect(txMock.ksefSupplierRule.update).toHaveBeenCalledWith({
      where: { id: 'rule-pul' },
      data: {
        costCenterId: 'JAG',
        subCategoryId: null,
        tags: { deleteMany: {}, create: [{ tagId: 'tag-goods' }] },
      },
      include: { tags: true },
    })
    expect(applySupplierRuleToNewInvoices).toHaveBeenCalledWith(txMock, expect.objectContaining({ id: 'rule-pul', costCenterId: 'JAG' }))
    expect(txMock.ksefInvoice.update.mock.calls[0][0].data).toMatchObject({ ruleMatchStatus: 'MATCHED', supplierRuleId: 'rule-pul' })
    expect(body).toMatchObject({ ruleOutcome: 'UPDATED', appliedCount: 2 })
  })

  it('should keep a legacy subcategory rule when one invoice gets another cost centre', async () => {
    txMock.ksefSupplierRule.findFirst.mockResolvedValue({ ...existingRule, subCategoryId: 'sub-goods', tags: [] })

    const response = await PATCH(
      request({ costCenterId: 'JAG', subCategoryId: 'sub-goods' }),
      { params: Promise.resolve({ id: 'invoice-1' }) }
    )

    expect(txMock.ksefSupplierRule.update).not.toHaveBeenCalled()
    expect(txMock.ksefInvoice.update.mock.calls[0][0].data.ruleMatchStatus).toBe('EXCEPTION')
    expect((await response.json()).ruleOutcome).toBe('KEPT')
  })

  it('should ignore an invoice without touching its classification or any rule', async () => {
    const response = await PATCH(request({ status: 'IGNORED' }), { params: Promise.resolve({ id: 'invoice-1' }) })

    expect(txMock.ksefInvoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'IGNORED', costCenterId: undefined }),
    }))
    expect(txMock.ksefSupplierRule.findFirst).not.toHaveBeenCalled()
    expect((await response.json()).ruleOutcome).toBe('NONE')
  })

  describe('restoring an ignored invoice', () => {
    function ignoredInvoice(classification: { costCenterId: string | null; subCategoryId?: string | null }) {
      txMock.ksefInvoice.findUnique.mockReset()
      txMock.ksefInvoice.findUnique.mockResolvedValueOnce({
        id: 'invoice-1', status: 'IGNORED', supplierNip: '5250007133', supplierName: 'Dostawca Testowy',
        invoiceNumber: 'FV/1/2026', grossAmount: 123, reportingGrossAmount: null,
        subCategoryId: null, ...classification,
      })
    }
    const restore = () => PATCH(request({ status: 'NEW' }), { params: Promise.resolve({ id: 'invoice-1' }) })
    const savedStatus = () => txMock.ksefInvoice.update.mock.calls[0][0].data.status

    it('should bring it back as mapped when its tag classification survived', async () => {
      ignoredInvoice({ costCenterId: 'PUL' })
      txMock.ksefInvoicePart.count.mockResolvedValue(1)
      await restore()
      expect(savedStatus()).toBe('MAPPED')
    })

    it('should bring it back as mapped when it has a legacy subcategory', async () => {
      ignoredInvoice({ costCenterId: 'PUL', subCategoryId: 'sub-goods' })
      await restore()
      expect(savedStatus()).toBe('MAPPED')
    })

    it('should bring it back as new when it was never classified', async () => {
      ignoredInvoice({ costCenterId: null })
      await restore()
      expect(savedStatus()).toBe('NEW')
    })

    it('should bring it back as new when it has a cost centre but no tags', async () => {
      ignoredInvoice({ costCenterId: 'PUL' })
      txMock.ksefInvoicePart.count.mockResolvedValue(0)
      await restore()
      expect(savedStatus()).toBe('NEW')
    })
  })
})
