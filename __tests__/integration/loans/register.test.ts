// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, afterAll, it, expect } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { record, register } from '@/lib/loans/service'
import { snapshot, status, defaultDue } from '@/lib/loans/model'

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
