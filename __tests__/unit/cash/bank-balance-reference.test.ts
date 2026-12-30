// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { PrismaClient } from '@/generated/prisma'
import {
  BANK_BALANCE_STALE_AFTER_DAYS,
  freshBankBalanceReference,
  loadBankBalanceReferences,
  summarizeBankBalanceReference,
  type BalanceHistoryRow,
} from '@/lib/cash/bank-balance-reference'

const at = (iso: string) => new Date(iso)
const typed = (iso: string, newBalance = 1000): BalanceHistoryRow => ({ previousBalance: 0, newBalance, reason: null, createdAt: at(iso) })
const paid = (iso: string, amount: number): BalanceHistoryRow => ({ previousBalance: 1000, newBalance: 1000 - amount, reason: 'INVOICE_PAYMENT', createdAt: at(iso) })
const undone = (iso: string, amount: number): BalanceHistoryRow => ({ previousBalance: 1000, newBalance: 1000 + amount, reason: 'INVOICE_PAYMENT_REVERSAL', createdAt: at(iso) })
const NOW = at('2026-12-30T11:00:00Z')

describe('summarizeBankBalanceReference', () => {
  it('should report a balance that was never typed in as stale with no date', () => {
    expect(summarizeBankBalanceReference([], NOW)).toEqual({ confirmedAt: null, ageDays: null, stale: true, paidSince: { count: 0, amount: 0 } })
  })

  it('should take the latest hand-typed entry as the reference point', () => {
    const reference = summarizeBankBalanceReference([typed('2026-12-20T08:00:00Z'), typed('2026-12-30T07:30:00Z'), typed('2026-12-28T08:00:00Z')], NOW)
    expect(reference.confirmedAt).toBe('2026-12-30T07:30:00.000Z')
  })

  it('should treat a balance typed in today as fresh', () => {
    expect(summarizeBankBalanceReference([typed('2026-12-30T07:30:00Z')], NOW)).toMatchObject({ ageDays: 0, stale: false })
  })

  it('should keep a balance fresh on the last allowed day', () => {
    expect(summarizeBankBalanceReference([typed('2026-12-27T07:30:00Z')], NOW)).toMatchObject({ ageDays: BANK_BALANCE_STALE_AFTER_DAYS, stale: false })
  })

  it('should mark a balance as stale one day after the allowed age', () => {
    expect(summarizeBankBalanceReference([typed('2026-12-26T07:30:00Z')], NOW)).toMatchObject({ ageDays: 4, stale: true })
  })

  it('should count days on the Warsaw calendar, not in 24-hour blocks', () => {
    // 23:30 in Warsaw on 29.12 and 00:30 on 30.12 are one calendar day apart.
    expect(summarizeBankBalanceReference([typed('2026-12-29T22:30:00Z')], at('2026-12-29T23:30:00Z')).ageDays).toBe(1)
  })

  it('should count days across the turn of the year', () => {
    expect(summarizeBankBalanceReference([typed('2026-12-31T10:00:00Z')], at('2027-01-02T10:00:00Z')).ageDays).toBe(2)
  })

  it('should add up invoices paid after the reference point', () => {
    const reference = summarizeBankBalanceReference([typed('2026-12-29T08:00:00Z'), paid('2026-12-29T09:00:00Z', 1567.13), paid('2026-12-30T09:00:00Z', 2578.77)], NOW)
    expect(reference.paidSince).toEqual({ count: 2, amount: 4145.9 })
  })

  it('should leave out invoices paid before the reference point', () => {
    const reference = summarizeBankBalanceReference([paid('2026-12-28T09:00:00Z', 500), typed('2026-12-29T08:00:00Z'), paid('2026-12-30T09:00:00Z', 200)], NOW)
    expect(reference.paidSince).toEqual({ count: 1, amount: 200 })
  })

  it('should cancel out a payment that was undone', () => {
    const reference = summarizeBankBalanceReference([typed('2026-12-29T08:00:00Z'), paid('2026-12-29T09:00:00Z', 300), undone('2026-12-29T10:00:00Z', 300), paid('2026-12-29T11:00:00Z', 120)], NOW)
    expect(reference.paidSince).toEqual({ count: 1, amount: 120 })
  })

  it('should report money added back when an earlier payment is undone after the reference point', () => {
    const reference = summarizeBankBalanceReference([paid('2026-12-28T09:00:00Z', 300), typed('2026-12-29T08:00:00Z'), undone('2026-12-30T09:00:00Z', 300)], NOW)
    expect(reference.paidSince).toEqual({ count: 0, amount: -300 })
  })

  it('should let a correction paid from the account raise the balance', () => {
    const reference = summarizeBankBalanceReference([typed('2026-12-29T08:00:00Z'), paid('2026-12-29T09:00:00Z', -80)], NOW)
    expect(reference.paidSince).toEqual({ count: 1, amount: -80 })
  })

  it('should count a zero-amount payment without changing the amount', () => {
    const reference = summarizeBankBalanceReference([typed('2026-12-29T08:00:00Z'), paid('2026-12-29T09:00:00Z', 0)], NOW)
    expect(reference.paidSince).toEqual({ count: 1, amount: 0 })
  })

  it('should add up every payment when the balance was never typed in', () => {
    const reference = summarizeBankBalanceReference([paid('2026-12-01T09:00:00Z', 100), paid('2026-12-29T09:00:00Z', 50)], NOW)
    expect(reference).toMatchObject({ confirmedAt: null, stale: true, paidSince: { count: 2, amount: 150 } })
  })

  it('should ignore balance changes with an unknown reason', () => {
    const other: BalanceHistoryRow = { previousBalance: 1000, newBalance: 400, reason: 'SOMETHING_ELSE', createdAt: at('2026-12-29T09:00:00Z') }
    expect(summarizeBankBalanceReference([typed('2026-12-29T08:00:00Z'), other], NOW).paidSince).toEqual({ count: 0, amount: 0 })
  })
})

describe('freshBankBalanceReference', () => {
  it('should describe a balance typed in just now', () => {
    expect(freshBankBalanceReference(NOW)).toEqual({ confirmedAt: NOW.toISOString(), ageDays: 0, stale: false, paidSince: { count: 0, amount: 0 } })
  })
})

describe('loadBankBalanceReferences on SQLite', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bank-balance-reference-test-'))
  const databaseUrl = `file:${join(directory, 'test.db')}`
  let db: PrismaClient

  const entry = (accountId: string, iso: string, reason: string | null, previousBalance: number, newBalance: number) => db.cashBalanceHistory.create({
    data: { accountId, previousBalance, newBalance, changedBy: 'Właściciel', reason, invoiceId: reason ? 'invoice' : null, createdAt: at(iso) },
  })

  beforeAll(() => {
    execFileSync('sqlite3', [join(directory, 'test.db'), 'VACUUM;'])
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], {
      env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'pipe',
    })
    db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  }, 60_000)

  beforeEach(async () => {
    await db.cashBalanceHistory.deleteMany()
    await db.cashAccount.deleteMany()
    await db.cashAccount.createMany({ data: [
      { id: 'nest', name: 'Nest Bank', balance: 1000, order: 0 },
      { id: 'mbank', name: 'mBank', balance: 2000, order: 1 },
      { id: 'new', name: 'Nowe konto', balance: 0, order: 2 },
    ] })
  })

  afterAll(async () => {
    await db?.$disconnect()
    rmSync(directory, { recursive: true, force: true })
  })

  it('should return nothing for an empty list of accounts', async () => {
    expect((await loadBankBalanceReferences(db, [], NOW)).size).toBe(0)
  })

  it('should keep each account to its own reference point and payments', async () => {
    await entry('nest', '2026-12-29T08:00:00Z', null, 900, 1000)
    await entry('nest', '2026-12-29T09:00:00Z', 'INVOICE_PAYMENT', 1000, 700)
    await entry('mbank', '2026-12-20T08:00:00Z', null, 0, 2000)
    await entry('mbank', '2026-12-19T09:00:00Z', 'INVOICE_PAYMENT', 2500, 2000)
    await entry('mbank', '2026-12-30T09:00:00Z', 'INVOICE_PAYMENT', 2000, 1950)

    const references = await loadBankBalanceReferences(db, ['nest', 'mbank', 'new'], NOW)

    expect(references.get('nest')).toEqual({ confirmedAt: '2026-12-29T08:00:00.000Z', ageDays: 1, stale: false, paidSince: { count: 1, amount: 300 } })
    expect(references.get('mbank')).toEqual({ confirmedAt: '2026-12-20T08:00:00.000Z', ageDays: 10, stale: true, paidSince: { count: 1, amount: 50 } })
    expect(references.get('new')).toEqual({ confirmedAt: null, ageDays: null, stale: true, paidSince: { count: 0, amount: 0 } })
  })

  it('should not load accounts it was not asked about', async () => {
    await entry('mbank', '2026-12-29T08:00:00Z', null, 0, 2000)
    expect([...(await loadBankBalanceReferences(db, ['nest'], NOW)).keys()]).toEqual(['nest'])
  })

  it('should start counting again after the balance is typed in a second time', async () => {
    await entry('nest', '2026-12-28T08:00:00Z', null, 900, 1000)
    await entry('nest', '2026-12-28T09:00:00Z', 'INVOICE_PAYMENT', 1000, 700)
    await entry('nest', '2026-12-30T08:00:00Z', null, 700, 5000)

    expect((await loadBankBalanceReferences(db, ['nest'], NOW)).get('nest')).toMatchObject({ ageDays: 0, paidSince: { count: 0, amount: 0 } })
  })
})
