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

import { POST as createUser } from '@/app/api/users/route'
import { POST as match } from '@/app/api/users/hr-match/route'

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

const card = {
  firstName: 'Anna',
  lastName: 'Nowak',
  position: 'Doradca',
  costCenterId: 'PUL',
  startDate: '2026-03-29',
}
const request = (body: object) =>
  new NextRequest('http://localhost/api/users', { method: 'POST', body: JSON.stringify(body) })
const edit = (id: string, body: object) => PATCH(request(body), { params: Promise.resolve({ id }) })

it('creates an active salon card and account together, supports detaching without deleting HR history', async () => {
  const email = 'Anna@Example.test'
  const response = await createUser(
    request({ email, username: 'anna', name: 'Anna Nowak', newEmployee: card }),
  )
  expect(response.status).toBe(201)
  const user = await response.json()
  expect(user.temporaryPassword).toBeTruthy()
  await expect(readCashierBootstrap(db, user.id)).rejects.toMatchObject({ status: 403 })
  // Simulate completing the mandatory first password change.
  await db.user.update({ where: { id: user.id }, data: { mustChangePassword: false } })
  expect((await readCashierBootstrap(db, user.id)).selectedCostCenterId).toBe('PUL')
  expect(await db.employee.findUnique({ where: { id: user.employeeId } })).toMatchObject({
    email: email.toLowerCase(),
    active: true,
    startDate: new Date(card.startDate),
    position: card.position,
  })
  expect((await edit(user.id, { employeeId: null, previousEmployeeId: user.employeeId })).status).toBe(200)
  expect(await db.employee.count({ where: { id: user.employeeId } })).toBe(1)
  await expect(readCashierBootstrap(db, user.id)).rejects.toMatchObject({ status: 403 })
})

it('checks duplicates including inactive cards regardless of email case and restricts lookup to admins', async () => {
  const email = 'INACTIVE@employee.test'
  state.role = 'EMPLOYEE'
  try {
    expect((await match(request({ email }))).status).toBe(403)
    expect(
      (await createUser(request({ email, name: 'Test', username: 'blocked', newEmployee: card }))).status,
    ).toBe(403)
  } finally {
    state.role = 'ADMIN'
  }
  expect(await (await match(request({ email }))).json()).toMatchObject([{ id: 'inactive', active: false }])
  expect(
    (await createUser(request({ email, name: 'Test', username: 'blocked', newEmployee: card }))).status,
  ).toBe(409)
  expect(await db.user.count({ where: { email } })).toBe(0)
})

it('rolls back stale assignments and creates a JAG card on an existing account', async () => {
  const email = 'edit@example.test'
  const { id } = await db.user.create({
    data: { email, name: 'Test', role: 'EMPLOYEE', passwordHash: 'unused' },
  })
  const body = {
    previousEmployeeId: null,
    expectedEmail: email,
    newEmployee: { ...card, costCenterId: 'JAG' },
  }
  expect((await edit(id, { ...body, previousEmployeeId: 'stale' })).status).toBe(409)
  expect((await edit(id, { ...body, expectedEmail: 'old@example.test' })).status).toBe(409)
  expect(await db.employee.count({ where: { email } })).toBe(0)
  expect((await edit(id, body)).status).toBe(200)
  expect((await readCashierBootstrap(db, id)).selectedCostCenterId).toBe('JAG')
  expect((await edit(id, body)).status).toBe(409)
  expect(await db.employee.count({ where: { email } })).toBe(1)
})

it('rejects invalid salons, dates, mixed modes and unlinking installers', async () => {
  for (const diff of [{ costCenterId: 'GLOBAL' }, { startDate: '2026-02-30' }, { position: ' ' }]) {
    expect(
      (
        await createUser(
          request({
            username: 'invalid',
            name: 'Test',
            email: 'bad@example.test',
            newEmployee: { ...card, ...diff },
          }),
        )
      ).status,
    ).toBe(400)
  }
  expect(
    (
      await createUser(
        request({
          username: 'mixed',
          name: 'Test',
          email: 'mixed@example.test',
          employeeId: 'JAG',
          newEmployee: card,
        }),
      )
    ).status,
  ).toBe(400)
  const res = await createUser(
    request({
      username: 'installer',
      name: 'Test',
      email: 'install@example.test',
      role: 'INSTALLER',
      newEmployee: card,
    }),
  )
  expect(res.status).toBe(201)
  const user = await res.json()
  expect((await edit(user.id, { previousEmployeeId: user.employeeId, employeeId: null })).status).toBe(400)
})

it('grants both salons without changing payroll, rejects stale edits and revokes immediately', async () => {
  const res = await createUser(
    request({
      username: 'dual',
      name: 'Test Dual',
      email: 'dual@example.test',
      newEmployee: card,
      salonAccess: 'BOTH',
    }),
  )
  expect(res.status).toBe(201)
  const { id, employeeId } = await res.json()
  await db.user.update({ where: { id }, data: { mustChangePassword: false } })
  await expect(readCashierBootstrap(db, id)).rejects.toMatchObject({ code: 'SELECT_SALON' })
  for (const costCenterId of ['PUL', 'JAG']) {
    const view = await readCashierBootstrap(db, id, { costCenterId })
    expect(view.selectedCostCenterId).toBe(costCenterId)
    expect(view.centers).toHaveLength(2)
    expect(view.actor.role).toBe('EMPLOYEE')
    expect(view.accounts).toEqual([])
  }
  const assignment = {
    employeeId,
    previousEmployeeId: employeeId,
    previousSalonAccess: 'BOTH',
    salonAccess: 'JAG',
  }
  state.role = 'MANAGER'
  try {
    expect((await edit(id, assignment)).status).toBe(403)
  } finally {
    state.role = 'ADMIN'
  }
  expect((await edit(id, assignment)).status).toBe(200)
  expect((await edit(id, assignment)).status).toBe(409)
  await expect(readCashierBootstrap(db, id, { costCenterId: 'PUL' })).rejects.toMatchObject({ status: 403 })
  expect((await readCashierBootstrap(db, id)).selectedCostCenterId).toBe('JAG')
  expect((await db.employee.findUniqueOrThrow({ where: { id: employeeId } })).costCenterId).toBe('PUL')
  expect((await edit(id, { ...assignment, previousSalonAccess: 'JAG', salonAccess: null })).status).toBe(200)
  expect((await readCashierBootstrap(db, id)).selectedCostCenterId).toBe('PUL')
  await expect(readCashierBootstrap(db, id, { costCenterId: 'JAG' })).rejects.toMatchObject({ status: 403 })
})
