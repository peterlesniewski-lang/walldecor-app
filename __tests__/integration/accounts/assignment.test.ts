// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { readCashierBootstrap } from '@/lib/cashier/service'

const state = vi.hoisted(() => ({ role: 'ADMIN', db: null as PrismaClient | null }))
vi.mock('next-auth', () => ({
  getServerSession: async () => ({ user: { id: 'operator', role: state.role } }),
}))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return state.db
  },
}))
import { PATCH } from '@/app/api/users/[id]/route'

const dir = mkdtempSync(join(tmpdir(), 'wd-assignment-'))
const file = join(dir, 'test.db')
writeFileSync(file, '')
const url = 'file:' + file
const db = new PrismaClient({ datasources: { db: { url } } })
state.db = db

beforeAll(async () => {
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  for (const id of ['PUL', 'JAG']) await db.costCenter.create({ data: { id, name: id } })
  for (const id of ['PUL', 'JAG', 'inactive']) {
    await db.employee.create({
      data: {
        id,
        firstName: 'Test',
        lastName: id,
        email: id + '@employee.test',
        position: 'Salon',
        startDate: new Date(),
        costCenterId: id === 'JAG' ? id : 'PUL',
        active: id !== 'inactive',
      },
    })
  }
  for (const id of ['manager', 'other']) {
    await db.user.create({
      data: { id, name: id, role: 'MANAGER', email: id + '@example.test', passwordHash: 'unused' },
    })
  }
}, 60000)

afterAll(async () => {
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})

function assign(employeeId: string, previousEmployeeId: string | null, id = 'manager') {
  return PATCH(
    new NextRequest('http://localhost/api/users/' + id, {
      method: 'PATCH',
      body: JSON.stringify({ employeeId, previousEmployeeId }),
    }),
    { params: Promise.resolve({ id }) },
  )
}

it('links and moves a live account without taking another account’s card or overwriting newer changes', async () => {
  state.role = 'MANAGER'
  expect((await assign('PUL', null)).status).toBe(403)
  state.role = 'ADMIN'
  expect((await assign('inactive', null)).status).toBe(400)
  const first = await assign('PUL', null)
  expect(first.status).toBe(200)
  expect(await first.json()).toMatchObject({ employee: { active: true, costCenterId: 'PUL' } })
  expect((await readCashierBootstrap(db, 'manager')).selectedCostCenterId).toBe('PUL')
  expect((await assign('PUL', null, 'other')).status).toBe(409)
  expect((await assign('JAG', null)).status).toBe(409)
  expect((await assign('JAG', 'PUL')).status).toBe(200)
  await expect(readCashierBootstrap(db, 'manager', { costCenterId: 'PUL' })).rejects.toMatchObject({
    status: 403,
  })
  expect((await readCashierBootstrap(db, 'manager')).selectedCostCenterId).toBe('JAG')
  expect((await assign('PUL', null, 'other')).status).toBe(200)
})
