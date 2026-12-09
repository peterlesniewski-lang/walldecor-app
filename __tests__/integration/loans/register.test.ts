// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, afterAll, it, expect } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { record, register } from '@/lib/loans/service'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Receipt } from '@/components/loans/receipt'
import { matchCopy, snapshot, status, defaultDue } from '@/lib/loans/model'

const dir = mkdtempSync(join(tmpdir(), 'wd-loans-')),
  file = join(dir, 'test.db'),
  url = 'file:' + file
const db = new PrismaClient({ datasources: { db: { url } } })
const issue = {
  kind: 'issue',
  centerId: 'PUL',
  customer: 'Test',
  phone: '000 000 000',
  issued: '2024-03-30',
  deposit: 40001,
  method: 'Karta',
  items: ['Arte Selva', 'Arte Lanai'],
}
beforeAll(async () => {
  writeFileSync(file, '')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  for (const id of ['PUL', 'JAG']) {
    await db.costCenter.create({ data: { id, name: id } })
    await db.employee.create({
      data: {
        id,
        firstName: 'Jan',
        lastName: id,
        email: id + '@employee.test',
        position: 'Salon',
        costCenterId: id,
        startDate: new Date(),
      },
    })
  }
  await db.employee.create({
    data: {
      id: 'installer',
      firstName: 'Jan',
      lastName: 'Test',
      email: 'installer@employee.test',
      position: 'Montaż',
      costCenterId: 'PUL',
      startDate: new Date(),
    },
  })
  for (const [id, role] of [
    ['admin', 'ADMIN'],
    ['PUL', 'EMPLOYEE'],
    ['JAG', 'MANAGER'],
    ['outside', 'EMPLOYEE'],
    ['installer', 'INSTALLER'],
  ]) {
    await db.user.create({
      data: {
        id,
        name: id,
        role,
        email: id + '@example.test',
        passwordHash: 'unused',
        employeeId: ['PUL', 'JAG', 'installer'].includes(id) ? id : null,
      },
    })
  }
}, 60000)
afterAll(async () => {
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})
it('adds three calendar days across clock and year changes', () => {
  expect(defaultDue('2024-03-30')).toBe('2024-04-02')
  expect(defaultDue('2026-12-30')).toBe('2027-01-02')
})
it('requires a deposit, validates salon scope on reads and writes, and checks current accounts', async () => {
  for (const id of [undefined, 'outside', 'installer']) await expect(register(db, id)).rejects.toThrow()
  await expect(record(db, 'PUL', { ...issue, deposit: 0 })).rejects.toThrow()
  await expect(record(db, 'PUL', { ...issue, centerId: 'JAG' })).rejects.toThrow()
  const jag = await record(db, 'JAG', { ...issue, centerId: 'JAG', due: '2024-04-06' })
  expect(jag.originalDue).toBe('2024-04-06')
  expect((await register(db, 'PUL')).loans.some((x) => x.id === jag.id)).toBe(false)
  expect((await register(db, 'admin')).loans.some((x) => x.id === jag.id)).toBe(true)
  await expect(
    record(db, 'PUL', { kind: 'deadline', id: jag.id, version: 0, due: '2024-04-10' }),
  ).rejects.toThrow()
  await db.user.update({ where: { id: 'JAG' }, data: { isActive: false } })
  await expect(register(db, 'JAG')).rejects.toThrow()
})
it('keeps historical receipts, releases individual copies and closes only after full settlement', async () => {
  const r = await record(db, 'PUL', issue)
  expect(r.staff).toBe('PUL')
  expect(status(r, '2024-04-02')).toBe('due')
  expect(status(r, '2024-04-03')).toBe('late')
  await expect(record(db, 'admin', { ...issue, items: [' ARTE   SELVA '] })).rejects.toThrow(/już/)
  await record(db, 'admin', { kind: 'deadline', id: r.id, version: 0, due: '2024-04-05' })
  const ret = {
    kind: 'return',
    id: r.id,
    version: 1,
    day: '2024-04-01',
    items: [r.items[0].id],
    refund: 10000,
    method: 'Gotówka',
  }
  await expect(record(db, 'PUL', { ...ret, refund: 40002 })).rejects.toThrow()
  await expect(record(db, 'PUL', { ...ret, method: null })).rejects.toThrow()
  const first = await record(db, 'PUL', ret)
  expect(snapshot(first).balance).toBe(30001)
  await expect(record(db, 'PUL', ret)).rejects.toThrow(/zmienił/)
  await expect(record(db, 'PUL', { ...ret, version: 2 })).rejects.toThrow()
  await record(db, 'PUL', { ...issue, issued: '2024-04-02', items: ['Arte Selva'] })
  const last = await record(db, 'PUL', {
    ...ret,
    version: 2,
    items: [r.items[1].id],
    refund: 0,
    method: null,
  })
  expect(status(last, '2024-04-02')).toBe('money')
  const closed = await record(db, 'admin', { ...ret, version: 3, items: [], refund: 30001 })
  expect(status(closed, '2024-04-02')).toBe('done')
  expect(snapshot(closed, 0).due).toBe('2024-04-02')
  expect(snapshot(closed, 2).due).toBe('2024-04-05')
  expect(snapshot(closed, 2).balance).toBe(30001)
  expect(snapshot(closed, 2).remaining.map((i) => i.name)).toEqual(['Arte Lanai'])
})

it('waives only architect deposits and closes after the last sample returns', async () => {
  const input = {
    ...issue,
    method: 'Biuro archi',
    office: ' Studio Łuk ',
    deposit: 0,
    items: ['Archi A', 'Archi B'],
  }
  await expect(record(db, 'PUL', { ...input, deposit: 1 })).rejects.toThrow()
  const loan = await record(db, 'PUL', input)
  const ret = {
    kind: 'return',
    id: loan.id,
    day: loan.issued,
    version: 0,
    items: [loan.items[0].id],
    refund: 0,
    method: null,
  }
  await expect(record(db, 'PUL', { ...ret, refund: 1, method: 'Karta' })).rejects.toThrow()
  await expect(record(db, 'PUL', { ...ret, method: 'Biuro archi' })).rejects.toThrow()
  const partial = await record(db, 'PUL', ret)
  expect(status(partial, loan.issued)).toBe('open')
  const closed = await record(db, 'PUL', { ...ret, version: 1, items: [loan.items[1].id] })
  expect(status(closed, loan.issued)).toBe('done')
  expect(closed.office).toBe('Studio Łuk')
  for (const version of [0, 1, 2]) {
    const html = renderToStaticMarkup(createElement(Receipt, { loan: closed, version }))
    expect(html).toContain('Studio Łuk')
    expect(html).toContain('Biuro archi')
    expect(html).toContain('Bez kaucji')
    expect(html).toContain('0,00')
    expect(html).not.toMatch(/Zwrócono tym razem|Pozostało do rozliczenia/)
  }
})

async function library(prefix: string) {
  await db.libraryCenter.upsert({
    where: { id: 'PUL' },
    create: { id: 'PUL', enabled: true },
    update: { enabled: true },
  })
  const collection = await db.libraryCollection.create({
    data: {
      name: 'Arte Lanai',
      brand: 'Arte',
      aliases: 'Dawna nazwa',
      tags: 'roślinny',
      searchText: 'Mauna 81510 japandi plecionka\nMaui 81530 tropikalny',
      copies: {
        create: ['ready', 'ready', 'pending', 'repair', 'retired', 'ready'].map((status, i) => ({
          code: prefix + i,
          centerId: i === 5 ? 'JAG' : 'PUL',
          status,
        })),
      },
    },
    include: { copies: { orderBy: { code: 'asc' } } },
  })
  return collection
}

it('scopes the picker, matches one design and rejects stale, invalid or mixed issues atomically', async () => {
  const { copies, id } = await library('scope')
  const [first, second, ...excluded] = copies
  const view = await register(db, 'PUL')
  const visible = view.copies.filter((c) => c.code.startsWith('scope'))
  expect(visible.map((c) => c.id)).toEqual([first.id, second.id])
  expect(matchCopy(visible[0], 'Dawna roslinny SCOPE0 Arte 81510 japandi')).toContain('Mauna')
  expect(matchCopy(visible[0], 'japandi + tropikalny')).toBeUndefined()
  for (const items of [
    issue.items,
    [first.id, first.id],
    [first.id, 'Lanai'],
    ...excluded.map((c) => [first.id, c.id]),
  ])
    await expect(record(db, 'PUL', { ...issue, items })).rejects.toThrow()
  await expect(
    record(db, 'admin', { ...issue, centerId: 'JAG', items: [excluded.at(-1)!.id] }),
  ).rejects.toThrow()
  await record(db, 'admin', { ...issue, centerId: 'JAG', items: ['Still free text'] })
  await db.libraryCollection.update({ where: { id }, data: { archived: true } })
  await expect(record(db, 'PUL', { ...issue, items: [first.id] })).rejects.toThrow()
  expect(await db.sampleLoanItem.count({ where: { copyId: first.id } })).toBe(0)
})

it('preserves the issued receipt after rename and frees only the returned ID regardless of deposit', async () => {
  const {
    copies: [a, b],
    id,
  } = await library('print')
  const r = await record(db, 'PUL', { ...issue, items: [b.id, a.id] })
  expect(r.items.map((i) => i.activeKey)).toEqual(['copy:' + b.id, 'copy:' + a.id])
  const print = (loan: typeof r) => renderToStaticMarkup(createElement(Receipt, { loan, version: 0 }))
  const before = print(r)
  expect(before).toContain('Arte Lanai · ' + b.code)
  await expect(
    db.sampleLoanItem.create({
      data: { loanId: r.id, name: 'duplicate', copyId: b.id, activeKey: 'different' },
    }),
  ).rejects.toMatchObject({ code: 'P2002' })
  await db.libraryCollection.update({ where: { id }, data: { name: 'Nowa nazwa' } })
  const ret = await record(db, 'PUL', {
    kind: 'return',
    id: r.id,
    version: 0,
    day: issue.issued,
    items: [r.items[0].id],
    refund: 100,
    method: 'Karta',
  })
  expect(snapshot(ret).balance).toBe(issue.deposit - 100)
  const view = await register(db, 'PUL')
  expect(print(view.loans.find((l) => l.id === r.id)!)).toBe(before)
  expect(view.copies.find((c) => c.id === a.id)?.busy).toBe(true)
  expect(view.copies.find((c) => c.id === b.id)?.busy).toBe(false)
  expect((await record(db, 'PUL', { ...issue, items: [b.id] })).items[0].name).toBe('Nowa nazwa')
})

it('allows concurrent issues of distinct copies but only one issue of the same copy', async () => {
  const {
    copies: [a, b],
  } = await library('parallel')
  const {
    copies: [c],
  } = await library('collision')
  const other = new PrismaClient({ datasources: { db: { url } } })
  try {
    const issueOne = (client: PrismaClient, id: number) => record(client, 'PUL', { ...issue, items: [id] })
    await Promise.all([issueOne(db, a.id), issueOne(other, b.id)])
    const attempts = await Promise.allSettled([issueOne(db, c.id), issueOne(other, c.id)])
    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(attempts.find((r) => r.status === 'rejected')?.reason.message).toMatch(/zajęty|zmienił/)
    expect(await db.sampleLoanItem.count({ where: { copyId: c.id } })).toBe(1)
  } finally {
    await other.$disconnect()
  }
}, 30000)

it('isolates dual-salon registers and updates, including after access is revoked', async () => {
  const id = 'dual'
  await db.employee.create({
    data: {
      id,
      firstName: 'Test',
      lastName: id,
      email: 'two@employee.test',
      position: 'Salon',
      startDate: new Date(),
      costCenterId: 'PUL',
    },
  })
  await db.user.create({
    data: {
      id,
      name: id,
      role: 'MANAGER',
      email: 'two@example.test',
      passwordHash: 'unused',
      employeeId: id,
      salonAccess: 'BOTH',
    },
  })
  const loan = await record(db, id, { ...issue, centerId: 'JAG', items: ['Dual test'] })
  await expect(register(db, id)).rejects.toThrow()
  expect((await register(db, id, 'PUL')).loans.every((r) => r.centerId === 'PUL')).toBe(true)
  expect((await register(db, id, 'JAG')).loans.some((r) => r.id === loan.id)).toBe(true)
  const change = { kind: 'deadline', id: loan.id, version: loan.version, due: '2024-04-15' }
  await expect(record(db, id, change, 'PUL')).rejects.toThrow()
  await expect(record(db, id, change)).rejects.toThrow()
  await record(db, id, change, 'JAG')
  await db.user.update({ where: { id }, data: { salonAccess: null } })
  await expect(register(db, id, 'JAG')).rejects.toThrow()
  await expect(record(db, id, { ...issue, centerId: 'JAG', items: ['Blocked'] })).rejects.toThrow()
})

it('returns actionable field errors for malformed issues and duplicate manual names', async () => {
  await expect(record(db, 'PUL', { ...issue, phone: 'Kowalski', customer: ' ' })).rejects.toMatchObject({
    fields: { phone: expect.stringMatching(/numer telefonu/), customer: expect.stringMatching(/imię/) },
  })
  await expect(
    record(db, 'PUL', { ...issue, items: ['Arte', ' arte '], due: '2024-01-01' }),
  ).rejects.toMatchObject({
    fields: { book1: expect.stringMatching(/już/), due: expect.stringMatching(/wydania/) },
  })
})
