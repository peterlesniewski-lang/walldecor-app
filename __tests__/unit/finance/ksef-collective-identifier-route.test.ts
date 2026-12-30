import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/finance/ksef/collective-identifier/route'
import { KsefApiError } from '@/lib/finance/ksef-client'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'

const prismaMock = vi.hoisted(() => ({
  appSetting: { findMany: vi.fn() },
  ksefInvoice: { findMany: vi.fn() },
  costAuditLog: { createMany: vi.fn() },
}))

const ksefClientMock = vi.hoisted(() => ({
  authenticateWithToken: vi.fn(),
  generateCollectiveIdentifier: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }))

vi.mock('@/lib/finance/finance-access', () => ({
  requireFinanceAdmin: vi.fn(async () => ({ session: { user: { id: 'admin', role: 'ADMIN' } } })),
}))

vi.mock('@/lib/finance/ksef-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/finance/ksef-client')>()
  return {
    ...actual,
    KsefApiClient: vi.fn(function KsefApiClient() {
      return ksefClientMock
    }),
  }
})

const NUMBERS = ['5265877635-20261201-0200A1B2C3D4-7F', '5265877635-20261215-0300FFEE0011-0A']
const IDENTIFIER = '5265877635-IZ202612-65ED02180000-E7'
const invoice = (id: string, externalId: string | null, extra: Record<string, unknown> = {}) => ({
  id, invoiceNumber: `FV/${id}`, externalId, supplierNip: '5265877635', supplierName: 'Dostawca', documentStatus: 'ACTIVE', ...extra,
})
const request = (body: unknown) => new NextRequest('http://localhost/api/finance/ksef/collective-identifier', {
  method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
})

describe('POST /api/finance/ksef/collective-identifier', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.ksefInvoice.findMany.mockResolvedValue([invoice('a', NUMBERS[0]), invoice('b', NUMBERS[1])])
    prismaMock.appSetting.findMany.mockResolvedValue([
      { key: 'ksef_enabled', value: 'true' },
      { key: 'ksef_environment', value: 'production' },
      { key: 'ksef_company_nip', value: '1234563218' },
      { key: 'ksef_token', value: 'token' },
    ])
    prismaMock.costAuditLog.createMany.mockResolvedValue({ count: 2 })
    ksefClientMock.authenticateWithToken.mockResolvedValue({ accessToken: { token: 'access-token' } })
    ksefClientMock.generateCollectiveIdentifier.mockResolvedValue(IDENTIFIER)
  })

  it('should ask KSeF for one identifier covering the selected invoices and return it', async () => {
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ collectiveIdentifierNumber: IDENTIFIER, invoiceCount: 2 })
    expect(ksefClientMock.generateCollectiveIdentifier).toHaveBeenCalledWith({ accessToken: 'access-token', ksefNumbers: NUMBERS })
  })

  it('should record the identifier in the audit log of every covered invoice', async () => {
    await POST(request({ invoiceIds: ['a', 'b'] }))

    expect(prismaMock.costAuditLog.createMany).toHaveBeenCalledWith({
      data: ['a', 'b'].map((invoiceId) => ({
        invoiceId, action: 'payment.collective-identifier', actorId: 'admin',
        afterJson: JSON.stringify({ collectiveIdentifierNumber: IDENTIFIER, ksefNumbers: NUMBERS }),
      })),
    })
  })

  it('should still return the identifier when the audit write fails', async () => {
    prismaMock.costAuditLog.createMany.mockRejectedValue(new Error('disk full'))
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))
    expect((await response.json()).collectiveIdentifierNumber).toBe(IDENTIFIER)
  })

  it('should refuse a non-admin before reading anything', async () => {
    vi.mocked(requireFinanceAdmin).mockResolvedValueOnce({ error: new Response(null, { status: 403 }) } as never)
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))
    expect(response.status).toBe(403)
    expect(prismaMock.ksefInvoice.findMany).not.toHaveBeenCalled()
  })

  it.each([
    ['a single invoice', { invoiceIds: ['a'] }],
    ['no body', null],
  ])('should reject %s without calling KSeF', async (_name, body) => {
    const response = await POST(request(body))
    expect(response.status).toBe(400)
    expect(ksefClientMock.generateCollectiveIdentifier).not.toHaveBeenCalled()
  })

  it.each([
    ['invoices of two sellers', [invoice('a', NUMBERS[0]), invoice('b', '1234563218-20261210-0100AA11BB22-3D')], 400],
    ['a document without a KSeF number', [invoice('a', NUMBERS[0]), invoice('b', 'subiekt:30')], 400],
    ['the same KSeF document twice', [invoice('a', NUMBERS[0]), invoice('b', NUMBERS[0])], 400],
    ['a cancelled invoice', [invoice('a', NUMBERS[0]), invoice('b', NUMBERS[1], { documentStatus: 'CANCELLED' })], 400],
    ['an invoice that no longer exists', [invoice('a', NUMBERS[0])], 404],
  ])('should refuse %s without calling KSeF', async (_name, rows, status) => {
    prismaMock.ksefInvoice.findMany.mockResolvedValue(rows)
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))
    expect(response.status).toBe(status)
    expect(ksefClientMock.authenticateWithToken).not.toHaveBeenCalled()
  })

  it('should refuse when the KSeF integration is switched off', async () => {
    prismaMock.appSetting.findMany.mockResolvedValue([{ key: 'ksef_enabled', value: 'false' }])
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))
    expect(response.status).toBe(400)
    expect(ksefClientMock.authenticateWithToken).not.toHaveBeenCalled()
  })

  it('should explain the fallback when KSeF rejects the request', async () => {
    ksefClientMock.generateCollectiveIdentifier.mockRejectedValue(new KsefApiError(400, JSON.stringify({ detail: 'Faktury różnych sprzedawców.' })))
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))
    expect(response.status).toBe(502)
    expect((await response.json()).error).toMatch(/podaj numery KSeF faktur.*Faktury różnych sprzedawców/)
    expect(prismaMock.costAuditLog.createMany).not.toHaveBeenCalled()
  })

  it('should pass the KSeF rate limit through as 429', async () => {
    ksefClientMock.generateCollectiveIdentifier.mockRejectedValue(new KsefApiError(429, '{}'))
    expect((await POST(request({ invoiceIds: ['a', 'b'] }))).status).toBe(429)
  })

  it('should not accept a response that is not a collective identifier', async () => {
    ksefClientMock.generateCollectiveIdentifier.mockResolvedValue('not-an-identifier')
    const response = await POST(request({ invoiceIds: ['a', 'b'] }))
    expect(response.status).toBe(502)
    expect(prismaMock.costAuditLog.createMany).not.toHaveBeenCalled()
  })
})
