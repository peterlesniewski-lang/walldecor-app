// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { PrismaClient } from '@/generated/prisma'
import { NextRequest } from 'next/server'
import { PATCH } from '@/app/api/finance/ksef/invoices/[id]/payment/route'
import { POST } from '@/app/api/finance/ksef/invoices/bulk-payment/route'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'

const state = vi.hoisted(() => ({ db: null as unknown as PrismaClient }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/lib/finance/finance-access', () => ({ requireFinanceAdmin: vi.fn() }))

const directory = mkdtempSync(join(tmpdir(), 'ksef-payment-balance-test-'))
const databaseUrl = `file:${join(directory, 'test.db')}`

const pay = (id: string, body: Record<string, unknown>) => PATCH(
  new NextRequest(`http://localhost/api/finance/ksef/invoices/${id}/payment`, { method: 'PATCH', body: JSON.stringify(body) }),
  { params: Promise.resolve({ id }) },
)
const payMany = (invoiceIds: string[], accountId?: string) => POST(new NextRequest('http://localhost/api/finance/ksef/invoices/bulk-payment', {
  method: 'POST', body: JSON.stringify({ invoiceIds, paidDate: '2026-12-29', ...(accountId ? { accountId } : {}) }),
}))
const balance = async (id: string) => (await state.db.cashAccount.findUniqueOrThrow({ where: { id } })).balance
const invoiceRow = (id: string) => state.db.ksefInvoice.findUniqueOrThrow({ where: { id } })
const history = (accountId: string) => state.db.cashBalanceHistory.findMany({ where: { accountId }, orderBy: { createdAt: 'asc' } })

beforeAll(() => {
  execFileSync('sqlite3', [join(directory, 'test.db'), 'VACUUM;'])
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'pipe',
  })
  state.db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
}, 60_000)

beforeEach(async () => {
  vi.mocked(requireFinanceAdmin).mockResolvedValue({ session: { user: { id: 'test-admin', name: 'Właściciel', role: 'ADMIN' } } } as never)
  const db = state.db
  await db.costAuditLog.deleteMany()
  await db.cashBalanceHistory.deleteMany()
  await db.ksefInvoice.deleteMany()
  await db.salonCashSettings.deleteMany()
  await db.cashAccount.deleteMany()
  await db.costCenter.deleteMany()
  await db.cashAccount.createMany({ data: [
    { id: 'nest', name: 'Nest Bank', currency: 'PLN', type: 'bank', balance: 50_000, order: 0 },
    { id: 'mbank', name: 'mBank', currency: 'PLN', type: 'bank', balance: 10_000, order: 1 },
    { id: 'eur', name: 'Konto EUR', currency: 'EUR', type: 'bank', balance: 2_000, order: 2 },
    { id: 'closed', name: 'Stare konto', currency: 'PLN', type: 'bank', balance: 100, order: 3, isActive: false },
    { id: 'till', name: 'Kasa JAG', currency: 'PLN', type: 'cash', balance: 800, order: 4 },
  ] })
  await db.costCenter.create({ data: { id: 'JAG', name: 'Jagiellońska' } })
  await db.salonCashSettings.create({ data: { costCenterId: 'JAG', cashAccountId: 'till', targetFloatCents: 50_000, initialCashCents: 80_000, startDate: '2026-01-01' } })
  const issueDate = new Date('2026-12-01T00:00:00Z')
  const row = (id: string, data: { grossAmount: number } & Record<string, unknown>) => ({ id, supplierName: 'Dostawca', invoiceNumber: id, issueDate, status: 'APPROVED', ...data })
  await db.ksefInvoice.createMany({ data: [
    row('a', { grossAmount: 1194.23 }),
    row('b', { grossAmount: 0.1 }),
    row('c', { grossAmount: 0.2 }),
    row('correction', { grossAmount: -100, documentStatus: 'CORRECTION' }),
    row('partial', { grossAmount: 4100, paymentStatus: 'PARTIAL' }),
    row('eur-converted', { grossAmount: 512, currency: 'EUR', reportingGrossAmount: 2201.6 }),
    row('eur-raw', { grossAmount: 300, currency: 'EUR' }),
    row('already-paid', { grossAmount: 700, paymentStatus: 'PAID', paidAt: issueDate }),
  ] })
})

afterAll(async () => {
  await state.db?.$disconnect()
  rmSync(directory, { recursive: true, force: true })
})

describe('paying a single invoice from an account', () => {
  it('should reduce the account balance by the invoice amount and report the new balance', async () => {
    const response = await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    expect((await response.json()).balanceChange).toEqual({ accountId: 'nest', accountName: 'Nest Bank', currency: 'PLN', amount: 1194.23, newBalance: 48805.77 })
    expect(await balance('nest')).toBe(48805.77)
  })

  it('should remember on the invoice which account paid it and how much', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await invoiceRow('a')).toMatchObject({ paymentStatus: 'PAID', paidFromAccountId: 'nest', paidFromAmount: 1194.23 })
  })

  it('should write the reason and the invoice into the balance history', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await history('nest')).toMatchObject([{ previousBalance: 50_000, newBalance: 48805.77, changedBy: 'Właściciel', reason: 'INVOICE_PAYMENT', invoiceId: 'a' }])
  })

  it('should leave every balance alone when no account is chosen', async () => {
    const response = await pay('a', { paymentStatus: 'PAID' })
    expect((await response.json()).balanceChange).toBeNull()
    expect({ nest: await balance('nest'), paidFrom: (await invoiceRow('a')).paidFromAccountId }).toEqual({ nest: 50_000, paidFrom: null })
  })

  it('should return the money to the same account when the payment is undone', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    const response = await pay('a', { paymentStatus: 'UNPAID' })
    expect((await response.json()).balanceChange).toMatchObject({ accountId: 'nest', amount: -1194.23, newBalance: 50_000 })
    expect(await balance('nest')).toBe(50_000)
    expect(await invoiceRow('a')).toMatchObject({ paymentStatus: 'UNPAID', paidFromAccountId: null, paidFromAmount: null })
    expect((await history('nest')).at(-1)).toMatchObject({ reason: 'INVOICE_PAYMENT_REVERSAL', invoiceId: 'a' })
  })

  it('should return the money to the paying account even when another account is selected now', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    await pay('a', { paymentStatus: 'UNPAID', accountId: 'mbank' })
    expect({ nest: await balance('nest'), mbank: await balance('mbank') }).toEqual({ nest: 50_000, mbank: 10_000 })
  })

  it('should not touch any balance when undoing a payment that never used an account', async () => {
    const response = await pay('already-paid', { paymentStatus: 'UNPAID' })
    expect((await response.json()).balanceChange).toBeNull()
    expect(await balance('nest')).toBe(50_000)
  })

  it('should not charge an invoice that is already paid a second time', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await balance('nest')).toBe(48805.77)
  })

  it('should keep the balance and say why for a partially paid invoice', async () => {
    const response = await pay('partial', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await response.json()).toMatchObject({ balanceChange: null, balanceSkipped: 'PARTIAL', invoice: { paymentStatus: 'PAID' } })
    expect(await balance('nest')).toBe(50_000)
  })

  it('should take the PLN conversion of a foreign invoice from a PLN account', async () => {
    await pay('eur-converted', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await balance('nest')).toBe(47798.4)
  })

  it('should take the nominal amount of a EUR invoice from the EUR account', async () => {
    await pay('eur-raw', { paymentStatus: 'PAID', accountId: 'eur' })
    expect(await balance('eur')).toBe(1700)
  })

  it('should keep the balance for a foreign invoice without a PLN conversion', async () => {
    const response = await pay('eur-raw', { paymentStatus: 'PAID', accountId: 'nest' })
    expect((await response.json()).balanceSkipped).toBe('CURRENCY')
    expect(await balance('nest')).toBe(50_000)
  })

  it('should add a paid correction to the balance', async () => {
    await pay('correction', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await balance('nest')).toBe(50_100)
  })

  it.each([
    ['an account run by the salon cash register', 'till'],
    ['an inactive account', 'closed'],
    ['an unknown account', 'missing'],
  ])('should refuse %s and leave the invoice unpaid', async (_name, accountId) => {
    const response = await pay('a', { paymentStatus: 'PAID', accountId })
    expect(response.status).toBe(409)
    expect((await invoiceRow('a')).paymentStatus).toBe('UNPAID')
  })

  it('should answer 404 for an invoice that does not exist', async () => {
    expect((await pay('nope', { paymentStatus: 'PAID', accountId: 'nest' })).status).toBe(404)
  })
})

describe('paying several invoices from an account', () => {
  it('should reduce the balance by the sum of the paid invoices without floating point drift', async () => {
    const response = await payMany(['b', 'c'], 'nest')
    expect((await response.json()).balance).toEqual({ accountId: 'nest', accountName: 'Nest Bank', currency: 'PLN', amount: 0.3, newBalance: 49999.7, skipped: { PARTIAL: 0, CURRENCY: 0 } })
    expect(await balance('nest')).toBe(49999.7)
  })

  it('should net a correction against the invoices paid in the same batch', async () => {
    await payMany(['a', 'correction'], 'nest')
    expect(await balance('nest')).toBe(48905.77)
  })

  it('should skip already paid invoices and report the ones that left the balance alone', async () => {
    const response = await payMany(['a', 'already-paid', 'partial', 'eur-raw'], 'nest')
    const body = await response.json()
    expect(body.balance).toMatchObject({ amount: 1194.23, newBalance: 48805.77, skipped: { PARTIAL: 1, CURRENCY: 1 } })
    expect(body.results.map((result: { outcome: string }) => result.outcome)).toEqual(['paid', 'already_paid', 'paid', 'paid'])
  })

  it('should write one history entry per paid invoice so each can be undone on its own', async () => {
    await payMany(['b', 'c'], 'nest')
    expect((await history('nest')).map((entry) => entry.invoiceId).sort()).toEqual(['b', 'c'])
    await pay('b', { paymentStatus: 'UNPAID' })
    expect(await balance('nest')).toBe(49999.8)
  })

  it('should leave balances alone when the batch has no account', async () => {
    const response = await payMany(['a', 'b'])
    expect((await response.json()).balance).toBeNull()
    expect(await balance('nest')).toBe(50_000)
  })

  it('should refuse the whole batch for an account that cannot pay invoices', async () => {
    const response = await payMany(['a', 'b'], 'till')
    expect(response.status).toBe(409)
    expect((await invoiceRow('a')).paymentStatus).toBe('UNPAID')
  })
})
