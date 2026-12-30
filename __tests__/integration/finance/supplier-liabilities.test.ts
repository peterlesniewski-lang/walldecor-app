// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { loadSupplierLiabilities } from '@/lib/finance/supplier-liabilities'
import { loadActualDashboardData } from '@/lib/finance/actual-dashboard-data'
import { GET as invoicesGET } from '@/app/api/finance/ksef/invoices/route'
import KsefInboxPage from '@/app/(dashboard)/finance/ksef/page'

const state = vi.hoisted(() => ({ db: null as unknown as PrismaClient }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/lib/finance/finance-access', () => ({ requireFinanceAdmin: async () => ({ session: { user: { id: 'admin', role: 'ADMIN' } } }) }))
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: { id: 'admin', role: 'ADMIN' } }) }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))

const directory = mkdtempSync(join(tmpdir(), 'supplier-liabilities-'))
const databaseUrl = `file:${join(directory, 'test.db')}`
const NOW = new Date('2026-11-30T12:00:00Z')

beforeAll(async () => {
  execFileSync('sqlite3', [join(directory, 'test.db'), 'VACUUM;'])
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], { env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'pipe' })
  state.db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  const db = state.db
  await db.costCenter.createMany({ data: ['JAG', 'PUL', 'GLOBAL'].map((id) => ({ id, name: id })) })
  const issueDate = new Date('2026-11-02T00:00:00Z')
  const row = (invoiceNumber: string, data: Record<string, unknown>) => ({ supplierName: 'Dostawca', invoiceNumber, issueDate, grossAmount: 0, ...data })
  await db.ksefInvoice.createMany({ data: [
    row('UNPAID-OVERDUE', { grossAmount: 1000, status: 'NEW', dueDate: new Date('2026-11-20T00:00:00Z') }),
    row('PAID', { grossAmount: 500, status: 'APPROVED', paymentStatus: 'PAID', paidAt: issueDate }),
    row('PARTIAL', { grossAmount: 300, status: 'MAPPED', paymentStatus: 'PARTIAL', dueDate: new Date('2026-12-10T00:00:00Z') }),
    row('PARTLY-SETTLED', { grossAmount: 1000, status: 'MAPPED', paymentStatus: 'PARTIAL', settledAmount: 400, dueDate: new Date('2026-12-10T00:00:00Z') }),
    row('CANCELLED', { grossAmount: 999, status: 'NEW', documentStatus: 'CANCELLED' }),
    row('EUR-CONVERTED', { grossAmount: 100, currency: 'EUR', reportingGrossAmount: 430.5, status: 'APPROVED' }),
    row('EUR-UNCONVERTED', { grossAmount: 200, currency: 'EUR', status: 'APPROVED' }),
    row('IGNORED', { grossAmount: 50, status: 'IGNORED' }),
    row('CORRECTION', { grossAmount: -100, status: 'APPROVED', documentStatus: 'CORRECTION' }),
    row('SUBIEKT-FOREIGN', { grossAmount: 250, status: 'APPROVED', source: 'SUBIEKT', supplierName: 'Foreign supplier' }),
  ] })
  const actor = await db.user.create({ data: {
    id: 'liabilities-admin', name: 'Admin', email: 'liabilities-admin@example.test', role: 'ADMIN', passwordHash: 'test', isActive: true, mustChangePassword: false,
  } })
  const batch = await db.invoiceImportBatch.create({ data: { ownerUserId: actor.id } })
  for (const [index, [draftState, grossAmount]] of ([['OPEN', 700], ['ARCHIVED', 800], ['APPROVED', 900]] as const).entries()) {
    const invoice = await db.ksefInvoice.create({ data: row(`IMPORT-${draftState}`, { grossAmount, status: draftState === 'APPROVED' ? 'APPROVED' : 'NEW' }) })
    const attachment = await db.invoiceAttachment.create({ data: {
      storageKey: `liabilities-${index}.bin`, sha256: String(index).repeat(64), originalName: `invoice-${index}.pdf`,
      mimeType: 'application/pdf', byteSize: 100, pageCount: 1, state: 'READY', createdById: actor.id,
    } })
    await db.invoiceImportDraft.create({ data: { batchId: batch.id, attachmentId: attachment.id, invoiceId: invoice.id, state: draftState } })
  }
  // The legacy hand-entered value must neither be read nor removed.
  await db.cashLiabilitySnapshot.create({ data: { amount: 999_999, notes: 'Wpis ręczny z Subiekta', createdBy: 'Piotr' } })
  await db.cashAccount.create({ data: { name: 'Rachunek bieżący', balance: 10_000 } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))
}, 60_000)

afterAll(async () => {
  vi.unstubAllGlobals()
  await state.db?.$disconnect()
  rmSync(directory, { recursive: true, force: true })
})

// UNPAID-OVERDUE 1000 + PARTIAL 300 + PARTLY-SETTLED 600 (1000 less the 400 recorded)
// + EUR-CONVERTED 430.50 + CORRECTION −100 + SUBIEKT-FOREIGN 250 + IMPORT-APPROVED 900;
// EUR-UNCONVERTED counted but listed separately. IGNORED 50 is outside the business and is
// not owed. Only PARTIAL has an unknown paid part.
const EXPECTED = {
  plnAmount: 3380.5,
  count: 8,
  uncertainCount: 1,
  unconvertedCount: 1,
  unconvertedByCurrency: [{ currency: 'EUR', amount: 200, count: 1 }],
  overdue: { count: 1, plnAmount: 1000, unconvertedCount: 0, unconvertedByCurrency: [] },
}

describe('supplier liabilities on SQLite', () => {
  it('should sum unpaid active supplier invoices from the KSeF inbox', async () => {
    expect(await loadSupplierLiabilities(state.db, NOW)).toEqual(EXPECTED)
  })

  it('should match the unpaid summary of the KSeF inbox list API', async () => {
    const response = await invoicesGET(new NextRequest('http://localhost/api/finance/ksef/invoices'))
    const body = await response.json() as { unpaidAmountSummary: unknown; unpaidCount: number; uncertainPaymentCount: number }
    const liabilities = await loadSupplierLiabilities(state.db, NOW)
    expect({ summary: body.unpaidAmountSummary, count: body.unpaidCount, uncertain: body.uncertainPaymentCount }).toEqual({
      summary: { plnAmount: liabilities.plnAmount, unconvertedCount: liabilities.unconvertedCount, unconvertedByCurrency: liabilities.unconvertedByCurrency },
      count: liabilities.count,
      uncertain: liabilities.uncertainCount,
    })
  })

  it('should list behind the uncertain filter only documents without a recorded paid amount', async () => {
    const response = await invoicesGET(new NextRequest('http://localhost/api/finance/ksef/invoices?paymentStatus=UNCERTAIN'))
    const body = await response.json() as { total: number; invoices: Array<{ invoiceNumber: string }> }
    expect(body.invoices.map((invoice) => invoice.invoiceNumber)).toEqual(['PARTIAL'])
    expect(body.total).toBe(EXPECTED.uncertainCount)
  })

  it('should feed the dashboard instead of the hand-entered liability snapshot', async () => {
    const data = await loadActualDashboardData({ year: 2026, month: 11 }, 'liabilities-admin', NOW)
    expect(data.supplierLiabilities).toEqual(EXPECTED)
    expect(data).not.toHaveProperty('latestLiability')
  })

  it('should keep the legacy hand-entered liability rows untouched', async () => {
    await loadActualDashboardData({ year: 2026, month: 11 }, 'liabilities-admin', NOW)
    expect(await state.db.cashLiabilitySnapshot.findMany({ select: { amount: true, notes: true } })).toEqual([{ amount: 999_999, notes: 'Wpis ręczny z Subiekta' }])
  })

  it('should list exactly the liability invoices with the OUTSTANDING inbox filter', async () => {
    const response = await invoicesGET(new NextRequest('http://localhost/api/finance/ksef/invoices?paymentStatus=OUTSTANDING&pageSize=200'))
    const body = await response.json() as { total: number; invoices: Array<{ invoiceNumber: string }>; unpaidCount: number; unpaidAmountSummary: { plnAmount: number } }
    const liabilities = await loadSupplierLiabilities(state.db, NOW)
    expect(body.invoices.map((invoice) => invoice.invoiceNumber).sort()).toEqual([
      'CORRECTION', 'EUR-CONVERTED', 'EUR-UNCONVERTED', 'IMPORT-APPROVED', 'PARTIAL', 'PARTLY-SETTLED', 'SUBIEKT-FOREIGN', 'UNPAID-OVERDUE',
    ])
    expect({ total: body.total, unpaidCount: body.unpaidCount, amount: body.unpaidAmountSummary.plnAmount })
      .toEqual({ total: liabilities.count, unpaidCount: liabilities.count, amount: liabilities.plnAmount })
  })

  it('should keep the UNPAID inbox filter as the exact stored status', async () => {
    const response = await invoicesGET(new NextRequest('http://localhost/api/finance/ksef/invoices?paymentStatus=UNPAID&pageSize=200'))
    const numbers = (await response.json() as { invoices: Array<{ invoiceNumber: string }> }).invoices.map((invoice) => invoice.invoiceNumber)
    expect({ partial: numbers.includes('PARTIAL'), cancelled: numbers.includes('CANCELLED') }).toEqual({ partial: false, cancelled: true })
  })

  it('should reject an unknown payment filter in the list API', async () => {
    const response = await invoicesGET(new NextRequest('http://localhost/api/finance/ksef/invoices?paymentStatus=PARTIAL'))
    expect(response.status).toBe(400)
  })

  it('should render the inbox page already filtered when the URL asks for outstanding invoices', async () => {
    const page = await KsefInboxPage({ searchParams: Promise.resolve({ paymentStatus: 'OUTSTANDING' }) })
    expect(page.props).toMatchObject({
      initialPaymentStatus: 'OUTSTANDING', initialTotal: 8, initialUnpaidCount: 8,
      initialUnpaidAmountSummary: { plnAmount: 3380.5, unconvertedByCurrency: [{ currency: 'EUR', amount: 200, count: 1 }] },
    })
  })

  it.each([['BOGUS'], [['OUTSTANDING', 'PAID']]])('should render the unfiltered inbox for the invalid URL value %j', async (paymentStatus) => {
    const page = await KsefInboxPage({ searchParams: Promise.resolve({ paymentStatus }) })
    expect(page.props).toMatchObject({ initialPaymentStatus: 'ALL', initialTotal: 13 })
  })

  it('should drop an invoice from the liabilities once it is marked as paid', async () => {
    await state.db.ksefInvoice.updateMany({ where: { invoiceNumber: 'UNPAID-OVERDUE' }, data: { paymentStatus: 'PAID', paidAt: NOW } })
    expect(await loadSupplierLiabilities(state.db, NOW)).toMatchObject({ plnAmount: 2380.5, count: 7, overdue: { count: 0 } })
  })
})
