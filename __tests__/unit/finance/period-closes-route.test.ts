// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { DELETE, POST } from '@/app/api/finance/period-closes/route'

const { db, adminAuth, reportAuth } = vi.hoisted(() => {
  const model = () => Object.fromEntries(['findMany', 'findUnique', 'upsert', 'delete', 'create'].map((method) => [method, vi.fn()]))
  return { db: { financePeriodClose: model(), costAuditLog: model(), $transaction: vi.fn() }, adminAuth: vi.fn(), reportAuth: vi.fn() }
})
vi.mock('@/lib/prisma', () => ({ prisma: db }))
vi.mock('@/lib/finance/finance-access', () => ({ requireFinanceAdmin: adminAuth, requireFinanceReportAccess: reportAuth }))

const request = (method: 'POST' | 'DELETE', body: unknown) => new NextRequest('http://localhost/api/finance/period-closes', {
  method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
})
const closed = { id: 'close-1', year: 2026, month: 8, source: 'MANUAL', closedById: 'admin-1', closedAt: new Date('2026-11-30T10:00:00Z'), note: null }

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  adminAuth.mockResolvedValue({ session: { user: { id: 'admin-1', role: 'ADMIN' } } })
  db.$transaction.mockImplementation(async (fn) => fn(db))
  db.financePeriodClose.findUnique.mockResolvedValue(null)
  db.financePeriodClose.upsert.mockImplementation(async ({ create }) => ({ id: 'close-1', ...create }))
  db.costAuditLog.create.mockResolvedValue({ id: 'audit-1' })
})
afterEach(() => vi.useRealTimers())

describe('closing a finance period', () => {
  it.each([401, 403])('should reject closing and reopening with auth status %s before any write', async (status) => {
    adminAuth.mockResolvedValue({ error: NextResponse.json({ error: 'Odmowa' }, { status }) })
    expect((await POST(request('POST', { year: 2026, month: 8 }))).status).toBe(status)
    expect((await DELETE(request('DELETE', { year: 2026, month: 8 }))).status).toBe(status)
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('should close a finished month and record who closed it', async () => {
    const response = await POST(request('POST', { year: 2026, month: 8 }))
    expect(response.status).toBe(200)
    expect(db.financePeriodClose.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { year_month: { year: 2026, month: 8 } },
      create: { year: 2026, month: 8, source: 'MANUAL', closedById: 'admin-1', note: null },
    }))
    expect(db.costAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'finance.period.close', actorId: 'admin-1' }) })
  })

  it('should close December of the previous year in January', async () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'))
    expect((await POST(request('POST', { year: 2026, month: 12 }))).status).toBe(200)
  })

  it.each([[2026, 11], [2026, 12], [2027, 1]])('should refuse to close %i-%i, which has not ended yet', async (year, month) => {
    const response = await POST(request('POST', { year, month }))
    expect(response.status).toBe(409)
    expect(db.financePeriodClose.upsert).not.toHaveBeenCalled()
  })

  it.each([{ year: 2026, month: 13 }, { year: '2026', month: 8 }, { month: 8 }, null])('should reject invalid period %j', async (body) => {
    expect((await POST(request('POST', body))).status).toBe(400)
    expect(db.financePeriodClose.upsert).not.toHaveBeenCalled()
  })
})

describe('reopening a finance period', () => {
  it('should reopen a closed month and record the previous close', async () => {
    db.financePeriodClose.findUnique.mockResolvedValue(closed)
    const response = await DELETE(request('DELETE', { year: 2026, month: 8 }))
    expect(response.status).toBe(200)
    expect(db.financePeriodClose.delete).toHaveBeenCalledWith({ where: { id: 'close-1' } })
    expect(db.costAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'finance.period.reopen', beforeJson: JSON.stringify(closed) }) })
  })

  it('should answer 404 for a month that is not closed', async () => {
    const response = await DELETE(request('DELETE', { year: 2026, month: 8 }))
    expect(response.status).toBe(404)
    expect(db.financePeriodClose.delete).not.toHaveBeenCalled()
  })
})
