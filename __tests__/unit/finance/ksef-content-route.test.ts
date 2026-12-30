import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/finance/ksef/invoices/[id]/content/route'
import { KsefApiError } from '@/lib/finance/ksef-client'

const prismaMock = vi.hoisted(() => ({
  appSetting: {
    findMany: vi.fn(),
  },
  ksefInvoice: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
}))

const ksefClientMock = vi.hoisted(() => ({
  authenticateWithToken: vi.fn(),
  downloadInvoiceXml: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
}))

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

describe('GET /api/finance/ksef/invoices/[id]/content', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.ksefInvoice.findUnique.mockResolvedValue({
      id: 'invoice-1',
      externalId: 'KSEF-1',
      issueDate: new Date('2026-07-01T00:00:00.000Z'),
      dueDate: null,
      bankAccount: null,
      grossAmount: 100, paymentStatus: 'UNPAID',
      paidAt: null,
    })
    prismaMock.ksefInvoice.update.mockResolvedValue({
      id: 'invoice-1',
      externalId: 'KSEF-1',
      dueDate: new Date('2026-07-21T00:00:00.000Z'),
      bankAccount: '12345678901234567890123456',
    })
    prismaMock.appSetting.findMany.mockResolvedValue([
      { key: 'ksef_enabled', value: 'true' },
      { key: 'ksef_environment', value: 'test' },
      { key: 'ksef_company_nip', value: '5210000000' },
      { key: 'ksef_token', value: 'token' },
    ])
    ksefClientMock.authenticateWithToken.mockResolvedValue({
      accessToken: { token: 'access-token', validUntil: '2026-07-01T12:00:00Z' },
    })
    ksefClientMock.downloadInvoiceXml.mockResolvedValue(`<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Fa>
    <Platnosc>
      <TerminPlatnosci>
        <Termin>2026-07-21</Termin>
      </TerminPlatnosci>
      <RachunekBankowy>
        <NrRB>12 3456 7890 1234 5678 9012 3456</NrRB>
      </RachunekBankowy>
    </Platnosc>
  </Fa>
</Faktura>`)
  })

  it('should reject a Subiekt GT invoice without contacting KSeF', async () => {
    prismaMock.ksefInvoice.findUnique.mockResolvedValue({
      id: 'invoice-subiekt', source: 'SUBIEKT', externalId: 'subiekt:30', xmlContent: null,
      issueDate: new Date('2026-10-03T00:00:00.000Z'), dueDate: null, bankAccount: null, grossAmount: 100, paymentStatus: 'UNPAID', paidAt: null,
    })

    const response = await GET(new Request('http://localhost'), { params: Promise.resolve({ id: 'invoice-subiekt' }) })

    expect({
      status: response.status,
      error: (await response.json()).error,
      ksefCalls: ksefClientMock.authenticateWithToken.mock.calls.length + ksefClientMock.downloadInvoiceXml.mock.calls.length,
      updates: prismaMock.ksefInvoice.update.mock.calls.length,
    }).toEqual({ status: 400, error: 'Faktura z Subiekta GT nie ma XML KSeF.', ksefCalls: 0, updates: 0 })
  })

  it('returns cached invoice XML without calling KSeF again', async () => {
    prismaMock.ksefInvoice.findUnique.mockResolvedValue({
      id: 'invoice-1',
      externalId: 'KSEF-1',
      issueDate: new Date('2026-07-01T00:00:00.000Z'),
      dueDate: new Date('2026-07-21T00:00:00.000Z'),
      bankAccount: '12345678901234567890123456',
      grossAmount: 100, paymentStatus: 'UNPAID',
      paidAt: null,
      xmlContent: '<cached-invoice />',
      xmlFetchedAt: new Date('2026-07-02T08:00:00.000Z'),
    })

    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: 'invoice-1' }),
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.xml).toBe('<cached-invoice />')
    expect(body.invoice).toMatchObject({ id: 'invoice-1' })
    expect(prismaMock.appSetting.findMany).not.toHaveBeenCalled()
    expect(ksefClientMock.authenticateWithToken).not.toHaveBeenCalled()
    expect(ksefClientMock.downloadInvoiceXml).not.toHaveBeenCalled()
    expect(prismaMock.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it('persists payment due date and bank account parsed from invoice XML', async () => {
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: 'invoice-1' }),
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(prismaMock.ksefInvoice.update).toHaveBeenCalledWith({
      where: { id: 'invoice-1' },
      data: expect.objectContaining({
        dueDate: new Date('2026-07-21T00:00:00.000Z'),
        bankAccount: '12345678901234567890123456',
        paymentDetailsFetchedAt: expect.any(Date),
        xmlContent: expect.stringContaining('<Faktura'),
        xmlFetchedAt: expect.any(Date),
      }),
    })
    expect(body.invoice).toMatchObject({
      id: 'invoice-1',
      dueDate: '2026-07-21T00:00:00.000Z',
      bankAccount: '12345678901234567890123456',
    })
  })

  it.each(['UNKNOWN', 'UNPAID'])('should not close a stored %s invoice only because its XML has no payment due date', async (paymentStatus) => {
    ksefClientMock.downloadInvoiceXml.mockResolvedValue(
      '<?xml version="1.0"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><Platnosc /></Fa></Faktura>'
    )
    prismaMock.ksefInvoice.findUnique.mockResolvedValue({
      id: 'invoice-1', source: 'KSEF', externalId: 'KSEF-1', xmlContent: null, issueDate: new Date('2026-07-01T00:00:00.000Z'),
      dueDate: null, bankAccount: null, grossAmount: 100, settledAmount: 0, paymentStatus, paidAt: null,
    })

    const response = await GET(new Request('http://localhost'), { params: Promise.resolve({ id: 'invoice-1' }) })

    expect(response.status).toBe(200)
    expect(prismaMock.ksefInvoice.update.mock.calls[0][0].data).not.toHaveProperty('paymentStatus')
  })

  it('returns a clear rate-limit response when XML is not cached locally', async () => {
    ksefClientMock.downloadInvoiceXml.mockRejectedValue(new KsefApiError(
      429,
      JSON.stringify({
        title: 'Too Many Requests',
        status: 429,
        detail: 'Przekroczono limit 64 żądań na godzinę. Spróbuj ponownie po 29 minutach.',
      })
    ))

    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: 'invoice-1' }),
    })
    const body = await response.json()

    expect(response.status).toBe(429)
    expect(body.error).toContain('XML tej faktury nie jest jeszcze w lokalnym cache')
    expect(body.error).toContain('Przekroczono limit 64 żądań na godzinę')
    expect(prismaMock.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it('should mark an UNKNOWN invoice as UNPAID when the fetched XML has a due date', async () => {
    prismaMock.ksefInvoice.findUnique.mockResolvedValue({
      id: 'invoice-1', source: 'KSEF', externalId: 'KSEF-1', xmlContent: null, issueDate: new Date('2026-07-01T00:00:00.000Z'),
      dueDate: null, bankAccount: null, grossAmount: 100, settledAmount: 0, paymentStatus: 'UNKNOWN', paidAt: null,
    })

    await GET(new Request('http://localhost'), { params: Promise.resolve({ id: 'invoice-1' }) })

    expect(prismaMock.ksefInvoice.update.mock.calls[0][0].data).toMatchObject({ paymentStatus: 'UNPAID', paidAt: null })
  })
})
