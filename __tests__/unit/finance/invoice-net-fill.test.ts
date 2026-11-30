// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { fillMissingInvoiceNet } from '@/lib/finance/invoice-net-fill'

const { tx, auth, guard } = vi.hoisted(() => {
  const model = () => Object.fromEntries(['findUnique', 'findMany', 'update', 'create'].map((method) => [method, vi.fn()]))
  return { tx: { ksefInvoice: model(), costEvent: model(), financePeriodClose: model(), costAuditLog: model() }, auth: vi.fn(), guard: vi.fn() }
})
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/finance/finance-access', () => ({ requireFinanceAdmin: auth }))
vi.mock('@/lib/ai/queue', () => ({ withAiQueueMutation: async (_db: unknown, _clock: unknown, operation: (db: typeof tx) => unknown) => operation(tx) }))
vi.mock('@/lib/invoice-import/legacy-write-guard', () => ({ assertLegacyInvoiceWriteAllowed: guard, invoiceImportReviewRequiredResponse: () => null }))
const { PATCH } = await import('@/app/api/finance/ksef/invoices/[id]/net/route')

const invoice = (patch: Record<string, unknown> = {}) => ({ id: 'inv-1', currency: 'PLN', documentStatus: 'ACTIVE', grossAmount: 700, netAmount: null, vatAmount: null, ...patch })
const event = (id: string, date = '2026-10-09T00:00:00Z') => ({ id, eventDate: new Date(date) })
const fill = (netAmount: number, vatAmount?: number | null) => fillMissingInvoiceNet(tx as never, { invoiceId: 'inv-1', netAmount, vatAmount, actorId: 'admin-1' })
const request = (body: unknown) => new NextRequest('http://localhost/api/finance/ksef/invoices/inv-1/net', { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
const params = { params: Promise.resolve({ id: 'inv-1' }) }

beforeEach(() => {
  vi.resetAllMocks()
  auth.mockResolvedValue({ session: { user: { id: 'admin-1', role: 'ADMIN' } } })
  tx.ksefInvoice.findUnique.mockResolvedValue(invoice())
  tx.costEvent.findMany.mockResolvedValue([event('ce-1')])
  tx.financePeriodClose.findUnique.mockResolvedValue(null)
})

describe('filling the missing net of a document', () => {
  it('should set net 700 and VAT 0 on a VAT-exempt invoice and on its approved cost', async () => {
    expect(await fill(700)).toEqual({ kind: 'success', invoiceId: 'inv-1', netAmount: 700, vatAmount: 0, costEventIds: ['ce-1'] })
    expect(tx.ksefInvoice.update).toHaveBeenCalledWith({ where: { id: 'inv-1' }, data: { netAmount: 700, vatAmount: 0 } })
    expect(tx.costEvent.update).toHaveBeenCalledWith({ where: { id: 'ce-1' }, data: { netAmount: 700, vatAmount: 0 } })
  })

  it('should record who filled the net and what it was before', async () => {
    await fill(700)
    expect(tx.costAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'invoice.net.fill', actorId: 'admin-1', invoiceId: 'inv-1', costEventId: 'ce-1',
      beforeJson: JSON.stringify({ netAmount: null, vatAmount: null }),
    }) })
  })

  it('should only touch live costs that still lack a net', async () => {
    await fill(700)
    expect(tx.costEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { sourceInvoiceId: 'inv-1', status: { in: ['APPROVED', 'DRAFT'] }, netAmount: null } }))
  })

  it('should take VAT from gross minus net when VAT is not given', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValue(invoice({ grossAmount: 123 }))
    expect(await fill(100)).toMatchObject({ kind: 'success', netAmount: 100, vatAmount: 23 })
  })

  it('should refuse net and VAT that do not add up to gross', async () => {
    expect(await fill(600, 50)).toMatchObject({ kind: 'error', status: 400 })
    expect(tx.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it('should refuse a net above the gross', async () => {
    expect(await fill(700.01)).toMatchObject({ kind: 'error', status: 400 })
  })

  it('should refuse a zero net for a positive gross', async () => {
    expect(await fill(0)).toMatchObject({ kind: 'error', status: 400 })
  })

  it('should never overwrite a net that is already known', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValue(invoice({ netAmount: 650 }))
    expect(await fill(700)).toMatchObject({ kind: 'error', status: 409 })
    expect(tx.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it('should send a foreign-currency invoice to the PLN conversion instead', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValue(invoice({ currency: 'EUR' }))
    expect(await fill(700)).toMatchObject({ kind: 'error', status: 400 })
  })

  it('should refuse a cancelled document', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValue(invoice({ documentStatus: 'CANCELLED' }))
    expect(await fill(700)).toMatchObject({ kind: 'error', status: 409 })
  })

  it('should not change a cost in a closed period, even at the December–January boundary', async () => {
    tx.costEvent.findMany.mockResolvedValue([event('ce-1', '2026-12-31T00:00:00Z')])
    tx.financePeriodClose.findUnique.mockImplementation(async ({ where }) => where.year_month.year === 2026 && where.year_month.month === 12 ? { id: 'close' } : null)
    expect(await fill(700)).toEqual({ kind: 'error', status: 409, error: 'Okres 12.2026 jest zamknięty. Otwórz go ponownie na dashboardzie, aby zmienić koszt.' })
    expect(tx.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it('should fill an invoice that is not approved yet without any cost', async () => {
    tx.costEvent.findMany.mockResolvedValue([])
    expect(await fill(700)).toMatchObject({ kind: 'success', costEventIds: [] })
    expect(tx.costEvent.update).not.toHaveBeenCalled()
  })

  it('should answer 404 for an unknown invoice', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValue(null)
    expect(await fill(700)).toMatchObject({ kind: 'error', status: 404 })
  })
})

describe('PATCH /api/finance/ksef/invoices/[id]/net', () => {
  it.each([401, 403])('should reject auth status %s before any write', async (status) => {
    auth.mockResolvedValue({ error: NextResponse.json({ error: 'Odmowa' }, { status }) })
    expect((await PATCH(request({ netAmount: 700 }), params)).status).toBe(status)
    expect(tx.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it.each([{ netAmount: -1 }, { netAmount: '700' }, {}, null])('should reject invalid body %j', async (body) => {
    expect((await PATCH(request(body), params)).status).toBe(400)
    expect(tx.ksefInvoice.update).not.toHaveBeenCalled()
  })

  it('should fill the net inside the guarded write and return the updated invoice', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValueOnce(invoice()).mockResolvedValueOnce(invoice({ netAmount: 700, vatAmount: 0 }))
    const response = await PATCH(request({ netAmount: 700 }), params)
    expect(response.status).toBe(200)
    expect(guard).toHaveBeenCalledWith(tx, 'inv-1')
    expect(await response.json()).toMatchObject({ invoice: { netAmount: 700, vatAmount: 0 }, costEventIds: ['ce-1'] })
  })

  it('should pass a refusal through with its status', async () => {
    tx.ksefInvoice.findUnique.mockResolvedValue(invoice({ netAmount: 650 }))
    const response = await PATCH(request({ netAmount: 700 }), params)
    expect([response.status, (await response.json()).error]).toEqual([409, 'Faktura ma już kwotę netto.'])
  })
})
