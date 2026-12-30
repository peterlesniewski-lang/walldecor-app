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
import { POST as SETTLE } from '@/app/api/finance/ksef/invoices/[id]/settlements/route'
import { DELETE as UNDO } from '@/app/api/finance/ksef/settlements/[id]/route'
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
const settlements = (invoiceId: string) => state.db.invoiceSettlement.findMany({ where: { invoiceId }, orderBy: { createdAt: 'asc' } })
const settle = (id: string, body: Record<string, unknown>) => SETTLE(
  new NextRequest(`http://localhost/api/finance/ksef/invoices/${id}/settlements`, { method: 'POST', body: JSON.stringify({ date: '2026-12-29', ...body }) }),
  { params: Promise.resolve({ id }) },
)
const undo = (id: string) => UNDO(new NextRequest(`http://localhost/api/finance/ksef/settlements/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) })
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
  await db.invoiceSettlement.deleteMany()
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
    row('big', { grossAmount: 1000, supplierNip: '5265877635' }),
    row('credit', { grossAmount: -150, supplierNip: 'PL 526-587-76-35' }),
    row('credit-other', { grossAmount: -150, supplierNip: '1111111111' }),
    row('credit-eur', { grossAmount: -150, currency: 'EUR', supplierNip: '5265877635' }),
    row('ignored', { grossAmount: 500, status: 'IGNORED' }),
    row('cancelled', { grossAmount: 500, documentStatus: 'CANCELLED' }),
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

  it('should record the payment as a settlement with the account and what left it', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    expect(await invoiceRow('a')).toMatchObject({ paymentStatus: 'PAID', settledAmount: 1194.23 })
    expect(await settlements('a')).toMatchObject([{ kind: 'PAYMENT', amount: 1194.23, accountId: 'nest', accountAmount: 1194.23, createdBy: 'Właściciel' }])
  })

  it('should record a payment without an account as a settlement that changes no balance', async () => {
    await pay('a', { paymentStatus: 'PAID' })
    expect(await settlements('a')).toMatchObject([{ kind: 'PAYMENT', amount: 1194.23, accountId: null, accountAmount: null }])
  })

  it('should remove the settlement when the payment is undone', async () => {
    await pay('a', { paymentStatus: 'PAID', accountId: 'nest' })
    await pay('a', { paymentStatus: 'UNPAID' })
    expect(await settlements('a')).toEqual([])
    expect(await invoiceRow('a')).toMatchObject({ paymentStatus: 'UNPAID', settledAmount: 0, paidAt: null })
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

describe('paying part of an invoice', () => {
  it('should record the part, leave the rest open and mark the invoice partially paid', async () => {
    const response = await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'nest' })
    expect(response.status).toBe(201)
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'PARTIAL', settledAmount: 400, paidAt: null })
    expect(await balance('nest')).toBe(49_600)
  })

  it('should close the invoice when the parts add up to the whole amount', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'nest' })
    await settle('big', { kind: 'PAYMENT', amount: 600, accountId: 'mbank', date: '2026-12-30' })
    const invoice = await invoiceRow('big')
    expect(invoice).toMatchObject({ paymentStatus: 'PAID', settledAmount: 1000 })
    expect(invoice.paidAt?.toISOString().slice(0, 10)).toBe('2026-12-30')
    expect([await balance('nest'), await balance('mbank')]).toEqual([49_600, 9_400])
  })

  it('should add parts in whole grosze without floating point drift', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 0.1 })
    await settle('big', { kind: 'PAYMENT', amount: 0.2 })
    expect((await invoiceRow('big')).settledAmount).toBe(0.3)
  })

  it('should refuse a part larger than what is left', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400 })
    const response = await settle('big', { kind: 'PAYMENT', amount: 600.01, accountId: 'nest' })
    expect(response.status).toBe(409)
    expect((await response.json()).error).toContain('600,00 PLN')
    expect(await balance('nest')).toBe(50_000)
  })

  it('should refuse a negative part on an invoice', async () => {
    expect((await settle('big', { kind: 'PAYMENT', amount: -10 })).status).toBe(409)
  })

  it('should refuse a zero amount as invalid input', async () => {
    expect((await settle('big', { kind: 'PAYMENT', amount: 0 })).status).toBe(400)
  })

  it('should refuse a payment on a document that is already settled', async () => {
    const response = await settle('already-paid', { kind: 'PAYMENT', amount: 10 })
    expect(response.status).toBe(409)
    expect((await response.json()).error).toBe('Dokument jest już rozliczony.')
  })

  it.each(['ignored', 'cancelled'])('should refuse a payment on an %s document', async (id) => {
    expect((await settle(id, { kind: 'PAYMENT', amount: 10 })).status).toBe(409)
  })

  it('should refuse an account that cannot pay invoices and record nothing', async () => {
    expect((await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'till' })).status).toBe(409)
    expect(await settlements('big')).toEqual([])
  })

  it('should take the matching part of the PLN conversion for a foreign invoice', async () => {
    await settle('eur-converted', { kind: 'PAYMENT', amount: 128, accountId: 'nest' })
    expect(await balance('nest')).toBe(49_449.6)
    expect(await settlements('eur-converted')).toMatchObject([{ amount: 128, accountAmount: 550.4 }])
  })

  it('should record the refund of a correction and add it to the balance', async () => {
    await settle('credit', { kind: 'PAYMENT', amount: -150, accountId: 'nest' })
    expect(await invoiceRow('credit')).toMatchObject({ paymentStatus: 'PAID', settledAmount: -150 })
    expect(await balance('nest')).toBe(50_150)
  })

  it('should start counting a formerly "partially paid" invoice from the first recorded part', async () => {
    await settle('partial', { kind: 'PAYMENT', amount: 1100 })
    expect(await invoiceRow('partial')).toMatchObject({ paymentStatus: 'PARTIAL', settledAmount: 1100 })
  })

  it('should pay only what is left when a partly paid invoice is marked as paid', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'nest' })
    const body = await (await pay('big', { paymentStatus: 'PAID', accountId: 'mbank' })).json()
    expect(body.balanceChange).toMatchObject({ accountId: 'mbank', amount: 600 })
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'PAID', settledAmount: 1000 })
  })

  it('should pay only what is left in a bulk payment', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400 })
    const body = await (await payMany(['big'], 'nest')).json()
    expect(body.balance).toMatchObject({ amount: 600, newBalance: 49_400, skipped: { PARTIAL: 0, CURRENCY: 0 } })
  })

  it('should return every part to its own account when the invoice is set back to unpaid', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'nest' })
    await settle('big', { kind: 'PAYMENT', amount: 600, accountId: 'mbank' })
    await pay('big', { paymentStatus: 'UNPAID' })
    expect([await balance('nest'), await balance('mbank')]).toEqual([50_000, 10_000])
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'UNPAID', settledAmount: 0 })
  })
})

describe('taking one settlement back', () => {
  it('should reopen that part and return the money to its account', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'nest' })
    await settle('big', { kind: 'PAYMENT', amount: 600, accountId: 'mbank' })
    const [first] = await settlements('big')
    const response = await undo(first.id)
    expect(response.status).toBe(200)
    expect((await response.json()).balanceChange).toMatchObject({ accountId: 'nest', amount: -400, newBalance: 50_000 })
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'PARTIAL', settledAmount: 600, paidAt: null })
    expect(await balance('mbank')).toBe(9_400)
  })

  it('should return the money to an account switched off since the payment', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400, accountId: 'nest' })
    await state.db.cashAccount.update({ where: { id: 'nest' }, data: { isActive: false } })
    await undo((await settlements('big'))[0].id)
    expect(await balance('nest')).toBe(50_000)
  })

  it('should answer 404 for a settlement that does not exist', async () => {
    expect((await undo('missing')).status).toBe(404)
  })

  it('should write the undo into the audit log', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 400 })
    await undo((await settlements('big'))[0].id)
    const actions = (await state.db.costAuditLog.findMany({ where: { invoiceId: 'big' }, orderBy: { createdAt: 'asc' } })).map((entry) => entry.action)
    expect(actions).toEqual(['settlement.payment', 'settlement.undo'])
  })
})

describe('applying a correction against an invoice', () => {
  const offset = (amount: number, creditInvoiceId = 'credit', invoiceId = 'big') => settle(invoiceId, { kind: 'OFFSET', creditInvoiceId, amount })

  it('should reduce the invoice and use up the correction in full', async () => {
    expect((await offset(150)).status).toBe(201)
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'PARTIAL', settledAmount: 150 })
    expect(await invoiceRow('credit')).toMatchObject({ paymentStatus: 'PAID', settledAmount: -150 })
    expect(await settlements('big')).toMatchObject([{ kind: 'OFFSET', amount: 150, creditInvoiceId: 'credit', accountId: null }])
  })

  it('should apply only part of the correction and keep the rest available', async () => {
    await offset(50)
    expect(await invoiceRow('credit')).toMatchObject({ paymentStatus: 'PARTIAL', settledAmount: -50 })
    expect((await offset(100)).status).toBe(201)
    expect((await invoiceRow('credit')).paymentStatus).toBe('PAID')
  })

  it('should not touch any account balance', async () => {
    await offset(150)
    expect([await balance('nest'), await balance('mbank')]).toEqual([50_000, 10_000])
  })

  it('should refuse more than the correction has left', async () => {
    const response = await offset(150.01)
    expect(response.status).toBe(409)
    expect((await response.json()).error).toContain('150,00 PLN')
  })

  it('should refuse more than the invoice has left', async () => {
    await settle('big', { kind: 'PAYMENT', amount: 900 })
    expect((await offset(150)).status).toBe(409)
  })

  it('should refuse a correction of another supplier', async () => {
    const response = await offset(100, 'credit-other')
    expect(response.status).toBe(409)
    expect((await response.json()).error).toBe('Korekta i faktura muszą być od tego samego dostawcy.')
  })

  it('should refuse a correction in another currency', async () => {
    expect((await (await offset(100, 'credit-eur')).json()).error).toBe('Korekta i faktura muszą być w tej samej walucie.')
  })

  it('should refuse an invoice used as the correction', async () => {
    expect((await offset(100, 'a')).status).toBe(409)
  })

  it('should refuse a correction applied against itself', async () => {
    expect((await offset(100, 'credit', 'credit')).status).toBe(409)
  })

  it('should refuse a correction that is already marked as paid', async () => {
    await pay('credit', { paymentStatus: 'PAID' })
    expect((await (await offset(100)).json()).error).toBe('Ta korekta nie ma już kwoty do rozliczenia.')
  })

  it('should refuse a zero or negative amount as invalid input', async () => {
    expect((await offset(0)).status).toBe(400)
    expect((await offset(-10)).status).toBe(400)
  })

  it('should reopen both documents when the offset is taken back', async () => {
    await offset(150)
    await undo((await settlements('big'))[0].id)
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'UNPAID', settledAmount: 0 })
    expect(await invoiceRow('credit')).toMatchObject({ paymentStatus: 'UNPAID', settledAmount: 0, paidAt: null })
  })

  it('should release the correction when the invoice is set back to unpaid', async () => {
    await offset(150)
    await pay('big', { paymentStatus: 'UNPAID' })
    expect(await invoiceRow('credit')).toMatchObject({ paymentStatus: 'UNPAID', settledAmount: 0 })
  })

  it('should reopen the invoice when the correction itself is set back to unpaid', async () => {
    await offset(150)
    await pay('credit', { paymentStatus: 'UNPAID' })
    expect(await invoiceRow('big')).toMatchObject({ paymentStatus: 'UNPAID', settledAmount: 0 })
    expect(await settlements('big')).toEqual([])
  })

  it('should let the rest of the invoice be paid after the correction', async () => {
    await offset(150)
    const body = await (await pay('big', { paymentStatus: 'PAID', accountId: 'nest' })).json()
    expect(body.balanceChange).toMatchObject({ amount: 850, newBalance: 49_150 })
    expect((await invoiceRow('big')).paymentStatus).toBe('PAID')
  })
})
